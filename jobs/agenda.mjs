// Agenda "por pendencia" (plano 3.5): nao ha horarios fixos. A cada tick calcula, a partir do relogio, do calendario e
// do que ja foi coletado, QUAIS jobs estao devidos. Funcao pura (`calcularPendencias`) + leitura do estado no banco.
import { dataSaoPaulo, diaDaSemana, dentroDaJanelaDeCotacao, horarioPregao, minutosDoDia, somaDiasIso } from "./lib/calendario.mjs";
import { JOB_FONTE } from "./lib/execucao.mjs";

const MIN = 60000;
const HORA = 60 * MIN;

/**
 * @typedef {object} Estado
 * @property {Date} agora
 * @property {boolean} pregaoHoje
 * @property {number} semCatalogo itens do universo ainda sem `ativo`
 * @property {number} rvCobertos ativos de renda variavel cobertos pela brapi no universo
 * @property {number} lacunasHistorico ativos cobertos com fechamento anterior ao alvo
 * @property {string|null} ultimoCdi
 * @property {string} ultimoPregaoAnterior
 * @property {number} fundos
 * @property {number} ativosNoticias
 * @property {Map<string, {ok: Date|null, tentativa: Date|null, puladaDesab: Date|null}>} execs
 * @property {Map<string, {habilitada: boolean, termos_revisados: boolean}>} fontes
 * @property {Record<string, {backoffAte?: number, disjuntorAte?: number, ritmo2x?: boolean, canarioSemHorario?: boolean}>} marcas
 */

const idade = (d, agora) => (d ? agora.getTime() - d.getTime() : Infinity);

/** @param {Estado} e @returns {Array<{job: string, motivo: string}>} */
export function calcularPendencias(e) {
  const { agora } = e;
  const hoje = dataSaoPaulo(agora);
  const out = [];
  const ex = (job) => e.execs.get(job) ?? { ok: null, tentativa: null, puladaDesab: null };
  const marca = (fonte) => e.marcas[fonte] ?? {};
  const epoch = Math.floor(agora.getTime() / 1000);

  const permitido = (job) => {
    const fonte = JOB_FONTE[job];
    if (!fonte) return true;
    const f = e.fontes.get(fonte);
    if (!f || !f.habilitada || !f.termos_revisados) {
      // fonte desligada: registra a recusa no maximo uma vez a cada 6 h (sem ruido de 288 linhas por dia)
      return idade(ex(job).puladaDesab, agora) >= 6 * HORA;
    }
    const m = marca(fonte);
    return !((m.disjuntorAte ?? 0) > epoch || (m.backoffAte ?? 0) > epoch);
  };
  const add = (job, motivo) => {
    if (permitido(job)) out.push({ job, motivo });
  };

  if (e.semCatalogo > 0) add("catalogo", "ativos_sem_cadastro");

  if (e.rvCobertos > 0) {
    const fator = marca("brapi").ritmo2x ? 2 : 1;
    const janela = dentroDaJanelaDeCotacao(agora, e.pregaoHoje);
    const idadePassada = idade(ex("cotacoes").ok, agora);
    if (janela && idadePassada >= 30 * MIN * fator) add("cotacoes", "passada_de_30_min");
    else if (janela && !marca("brapi").canarioSemHorario && idadePassada >= 10 * MIN && idade(ex("canario").tentativa, agora) >= 10 * MIN * fator) {
      add("canario", "verificar_horario_da_fonte");
    }
    if (e.lacunasHistorico > 0 && idade(ex("historico").tentativa, agora) >= 3 * HORA) add("historico", "fechamento_ou_lacuna");
  }

  const esperado = e.pregaoHoje && minutosDoDia(agora) >= 19 * 60 + 30 ? hoje : e.ultimoPregaoAnterior;
  if ((e.ultimoCdi === null || e.ultimoCdi < esperado) && idade(ex("indicadores").tentativa, agora) >= 3 * HORA) add("indicadores", "serie_sem_ultimo_valor");

  if (idade(ex("tesouro").ok, agora) >= 6 * HORA && idade(ex("tesouro").tentativa, agora) >= HORA) add("tesouro", "verificar_atualizacao");

  const dow = diaDaSemana(hoje);
  if (e.fundos > 0 && dow !== 0 && minutosDoDia(agora) >= 8 * 60 + 30 && idade(ex("fundos").ok, agora) >= 20 * HORA && idade(ex("fundos").tentativa, agora) >= 2 * HORA) {
    add("fundos", "informe_diario");
  }

  if (e.ativosNoticias > 0) {
    if (idade(ex("noticias-ipe").ok, agora) >= 12 * HORA && idade(ex("noticias-ipe").tentativa, agora) >= HORA) add("noticias-ipe", "documentos_cvm");
    const fator = marca("gdelt").ritmo2x ? 2 : 1;
    if (idade(ex("noticias-gdelt").tentativa, agora) >= 4 * HORA * fator) add("noticias-gdelt", "noticias_gdelt");
  }
  return out;
}

const RV = ["acao", "fii", "etf", "bdr"];

/** Le do banco tudo o que `calcularPendencias` precisa. Somente leitura. */
export async function lerEstado(db, agora, universo, brapiFonte) {
  const hoje = dataSaoPaulo(agora);
  const pr = (await db.query("select private.pregao_aberto($1::date) as hoje, private.ultimo_pregao($2::date) as anterior", [hoje, somaDiasIso(hoje, -1)])).rows[0];
  const execs = new Map();
  for (const r of (
    await db.query(
      `select job,
              max(fim) filter (where status in ('ok', 'parcial')) as ok,
              max(inicio) filter (where status in ('ok', 'parcial', 'falha')) as tentativa,
              max(inicio) filter (where status = 'pulada' and erro_codigo = 'fonte_desabilitada') as pulada_desab
         from public.execucao_coleta where inicio > $1::timestamptz - interval '3 days' group by job`,
      [agora.toISOString()], // relogio injetavel (CR-9): a janela segue o mesmo "agora" das pendencias
    )
  ).rows) {
    execs.set(r.job, { ok: r.ok ? new Date(r.ok) : null, tentativa: r.tentativa ? new Date(r.tentativa) : null, puladaDesab: r.pulada_desab ? new Date(r.pulada_desab) : null });
  }
  const marcas = {};
  const hojeNum = Number(hoje.replaceAll("-", ""));
  for (const r of (await db.query("select fonte_id, recurso, tamanho from public.coleta_cursor where recurso in ('backoff', 'disjuntor', 'ritmo', 'canario-sem-horario')")).rows) {
    const m = (marcas[r.fonte_id] ??= {});
    const v = r.tamanho == null ? 0 : Number(r.tamanho);
    if (r.recurso === "backoff") m.backoffAte = v;
    else if (r.recurso === "disjuntor") m.disjuntorAte = v;
    else if (r.recurso === "ritmo") m.ritmo2x = v === hojeNum;
    else m.canarioSemHorario = v === hojeNum;
  }
  const fontes = new Map((await db.query("select id, habilitada, termos_revisados from public.fonte")).rows.map((f) => [f.id, f]));

  const rv = universo.filter((u) => RV.includes(u.classe));
  const cobertos = brapiFonte
    ? rv.filter((u) => brapiFonte.classes_cobertas?.includes(u.classe) && /^[A-Z]{4}[0-9]{1,2}$/.test(u.codigo) && (brapiFonte.cobertura === "ampla" || (brapiFonte.ativos_cobertos ?? []).includes(u.codigo)))
    : [];
  const ativos = (await db.query("select classe, codigo, situacao from public.ativo where classe = any ($1::text[])", [[...RV, "fundo"]])).rows;
  const chave = (c) => `${c.classe}|${c.codigo}`;
  const catalogo = new Map(ativos.map((a) => [chave(a), a]));
  const semCatalogo = universo.filter((u) => !catalogo.has(chave(u))).length;

  const fechado = e_apos_fechamento(agora, pr.hoje);
  const alvo = pr.hoje && fechado ? hoje : String(pr.anterior).slice(0, 10);
  let lacunas = 0;
  if (cobertos.length) {
    const r = await db.query(
      `select a.codigo, max(h.data)::text as ultima from public.ativo a
         left join public.cotacao_historico h on h.ativo_id = a.id and h.fonte_id = 'brapi'
        where a.classe = any ($1::text[]) and a.codigo = any ($2::text[]) and a.situacao not in ('inativo', 'sem_dado') group by a.codigo`,
      [RV, cobertos.map((c) => c.codigo)],
    );
    lacunas = r.rows.filter((x) => (x.ultima ?? "0000-00-00") < alvo).length;
  }
  const cdi = (await db.query("select max(data_ref)::text as m from public.serie_indice where serie = 'cdi'")).rows[0]?.m ?? null;
  return {
    agora,
    pregaoHoje: pr.hoje === true,
    semCatalogo,
    rvCobertos: cobertos.filter((c) => catalogo.get(chave(c))?.situacao !== "sem_dado" && catalogo.has(chave(c))).length,
    lacunasHistorico: lacunas,
    ultimoCdi: cdi,
    ultimoPregaoAnterior: String(pr.anterior).slice(0, 10),
    fundos: universo.filter((u) => u.classe === "fundo").length,
    ativosNoticias: rv.length,
    execs,
    fontes,
    marcas,
    alvoHistorico: alvo,
  };
}

function e_apos_fechamento(agora, pregaoHoje) {
  if (!pregaoHoje) return false;
  return minutosDoDia(agora) >= horarioPregao(dataSaoPaulo(agora)).fechamento + 40;
}
