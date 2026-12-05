// Coletor de cotacoes da brapi (plano gratuito: 15.000 req/mes, 1 ticker por requisicao, atraso de 30 min).
//  * Fonte DESLIGADA por padrao no banco: o runner recusa rodar com habilitada=false ou termos_revisados=false.
//  * Chave por `Authorization: Bearer` (nunca na URL). Sem chave: so os ativos da cobertura 'restrita' da fonte
//    (modo de testes: 4 tickers, 20 req/min -> espaco de 3,5 s).
//  * Cota: reserva atomica por requisicao (governador). Nunca cria `ativo` (SEG-25) nem escolhe fonte_id/origem pela
//    resposta (SEG-29). Idempotente: upserts que nao regridem coletado_em.
//  * Canario: consulta 1 ticker liquido; se o horario de mercado da resposta mudou, dispara a passada completa.
//    Se a resposta nao trouxer horario, a passada fixa de 30 min continua valendo.
// ATENCAO (NC): o formato da resposta abaixo segue a documentacao publica da brapi lida de memoria; nenhuma chamada
// real foi feita. O parser e estrito (qualquer divergencia = item rejeitado) e isolado em `interpretarResposta`:
// a primeira execucao real autorizada deve ser `coleta:brapi -- --canario` com 1 ticker.
import { ErroColeta } from "../lib/erros.mjs";
import { criarRitmo, lerUsoCota, reservarCota, selecionarParaColetar } from "../lib/cota.mjs";
import { dataSaoPaulo, horarioPregao, minutosDoDia, somaDiasIso } from "../lib/calendario.mjs";
import { exigirSemBloqueio, fatorRitmo, gravarMarca, aaaammdd } from "../lib/execucao.mjs";
import { sanitizarNome } from "../lib/texto.mjs";

export const FONTE = "brapi";
const RE_TICKER = /^[A-Z]{4}[0-9]{1,2}$/;
const TETO_FALHAS_SEGUIDAS = 5;
const RANGES = new Set(["5d", "1mo", "3mo"]);

const finito = (x) => typeof x === "number" && Number.isFinite(x);
const dec = (x, casas = 6) => (finito(x) ? x.toFixed(casas) : null);
const precoValido = (x) => finito(x) && x > 0 && x < 1e7;

/** Converte horario de mercado (epoch s/ms ou ISO) em Date; null se ausente; 'invalido' se fora do plausivel. */
export function converterHorario(v, agora) {
  if (v === undefined || v === null || v === "") return null;
  let ms;
  if (typeof v === "number" || (typeof v === "string" && /^\d{9,13}$/.test(v))) {
    const n = Number(v);
    ms = n > 1e12 ? n : n * 1000;
  } else if (typeof v === "string") ms = Date.parse(v);
  else return "invalido";
  if (!Number.isFinite(ms) || ms < Date.UTC(1986, 0, 1) || ms > agora.getTime() + 5 * 60000) return "invalido";
  return new Date(ms);
}

function dataDoPonto(v) {
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (!finito(n)) return null;
  const ms = n > 1e12 ? n : n * 1000;
  return new Date(ms).toISOString().slice(0, 10); // epoch ao meio-dia UTC: a data UTC e a do pregao
}

/**
 * Interpreta o corpo (Buffer) para UM ticker pedido. Devolve {atual, historico[], nome, rejeitados} ou lanca ErroColeta('parse').
 * Ticker diferente do pedido ou moeda diferente de BRL: item descartado (rejeitados++), sem gravar nada.
 */
export function interpretarResposta(corpo, tickerPedido, agora) {
  let j;
  try {
    j = JSON.parse(corpo.toString("utf8"));
  } catch {
    throw new ErroColeta("parse");
  }
  if (profundidade(j) > 20) throw new ErroColeta("parse");
  const r = Array.isArray(j?.results) && j.results.length > 0 ? j.results[0] : null;
  if (!r || typeof r !== "object") throw new ErroColeta("parse");
  const sim = typeof r.symbol === "string" ? r.symbol.trim().toUpperCase() : "";
  if (sim !== tickerPedido) return { atual: null, historico: [], nome: null, rejeitados: 1, motivo: "simbolo_divergente" };
  if (r.currency !== undefined && r.currency !== "BRL") return { atual: null, historico: [], nome: null, rejeitados: 1, motivo: "moeda" };

  let rejeitados = 0;
  let atual = null;
  const horario = converterHorario(r.regularMarketTime, agora);
  if (horario === "invalido") rejeitados++;
  else if (precoValido(r.regularMarketPrice)) {
    const v = r.regularMarketChangePercent;
    atual = {
      preco: dec(r.regularMarketPrice),
      variacao: finito(v) && v > -100 && v <= 10000 ? dec(v) : null,
      volume: finito(r.regularMarketVolume) && r.regularMarketVolume >= 0 && r.regularMarketVolume < 1e24 ? dec(Math.trunc(r.regularMarketVolume), 0) : null,
      referencia: horario,
    };
  } else rejeitados++;

  const hoje = dataSaoPaulo(agora);
  const porData = new Map();
  for (const p of Array.isArray(r.historicalDataPrice) ? r.historicalDataPrice.slice(0, 400) : []) {
    const d = p && typeof p === "object" ? dataDoPonto(p.date) : null;
    const { open: o, high: h, low: l, close: c } = p ?? {};
    const ok =
      d && d >= "1986-01-01" && d <= hoje && precoValido(c) && [o, h, l].every((x) => x === undefined || x === null || precoValido(x)) &&
      (h == null || l == null || l <= h) && (l == null || (c >= l && (o == null || o >= l))) && (h == null || (c <= h && (o == null || o <= h)));
    if (!ok || porData.has(d)) {
      rejeitados++;
      continue;
    }
    porData.set(d, {
      data: d, abertura: dec(o ?? null), maxima: dec(h ?? null), minima: dec(l ?? null), fechamento: dec(c),
      ajustado: precoValido(p.adjustedClose) ? dec(p.adjustedClose) : null,
      volume: finito(p.volume) && p.volume >= 0 && p.volume < 1e24 ? dec(Math.trunc(p.volume), 0) : null,
    });
  }
  const nome = sanitizarNome(typeof r.longName === "string" ? r.longName : typeof r.shortName === "string" ? r.shortName : "");
  return { atual, historico: [...porData.values()].sort((a, b) => a.data.localeCompare(b.data)), nome, rejeitados };
}

function profundidade(v, n = 0) {
  if (n > 20 || v === null || typeof v !== "object") return n;
  let max = n;
  for (const x of Array.isArray(v) ? v : Object.values(v)) max = Math.max(max, profundidade(x, n + 1));
  return max;
}

export function urlCotacao(base, ticker, range) {
  if (!RE_TICKER.test(ticker)) throw new ErroColeta("url_recusada");
  const q = range && RANGES.has(range) ? `?range=${range}&interval=1d` : "";
  return `${base}/api/quote/${ticker}${q}`;
}

/** Faixa do historico: 5d (lacuna curta), 1mo, 3mo (carga inicial; limite do plano gratuito). */
export function rangeParaLacuna(ultimaDataIso, hoje) {
  if (!ultimaDataIso) return "3mo";
  const dias = (Date.parse(hoje) - Date.parse(ultimaDataIso)) / 86400000;
  return dias <= 5 ? "5d" : dias <= 28 ? "1mo" : "3mo";
}

// ---------------------------------------------------------------- persistencia (uma transacao por ativo)
/** Mantem so as datas que o BANCO considera dia de pregao (o gatilho recusa as demais com RB002 e abortaria o lote). */
export async function filtrarDiasDePregao(db, historico) {
  if (historico.length === 0) return { validos: [], descartados: 0 };
  const r = await db.query("select d::text as d from private.dias_pregao($1::date, $2::date) as d", [historico[0].data, historico[historico.length - 1].data]);
  const dias = new Set(r.rows.map((x) => x.d));
  const validos = historico.filter((h) => dias.has(h.data));
  return { validos, descartados: historico.length - validos.length };
}

async function gravarAtivo(db, ativo, dados, origemHistorico) {
  let gravadas = 0;
  await db.transacao(async (tx) => {
    if (dados.atual) {
      const r = await tx.query(
        `insert into public.cotacao_atual (ativo_id, preco, variacao_pct, volume, referencia_em, coletado_em, fonte_id)
         values ($1::uuid, $2::numeric, $3::numeric, $4::numeric, $5::timestamptz, now(), $6::text)
         on conflict (ativo_id) do update
           set preco = excluded.preco, variacao_pct = excluded.variacao_pct, volume = excluded.volume,
               referencia_em = excluded.referencia_em, coletado_em = excluded.coletado_em, fonte_id = excluded.fonte_id
           where excluded.coletado_em > public.cotacao_atual.coletado_em
         returning 1`,
        [ativo.id, dados.atual.preco, dados.atual.variacao, dados.atual.volume, dados.atual.referencia?.toISOString() ?? null, FONTE],
      );
      gravadas += r.rowCount ?? 0;
    }
    if (dados.historico.length > 0) {
      const h = dados.historico;
      const r = await tx.query(
        `insert into public.cotacao_historico
           (ativo_id, data, fonte_id, abertura, maxima, minima, fechamento, fechamento_ajustado, volume, ajustado, origem, coletado_em)
         select $1::uuid, x.data, $2::text, x.abertura, x.maxima, x.minima, x.fechamento, x.ajustado, x.volume, false, $3::text, now()
           from unnest($4::date[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[])
                as x(data, abertura, maxima, minima, fechamento, ajustado, volume)
         on conflict (ativo_id, data, fonte_id) do update
           set abertura = excluded.abertura, maxima = excluded.maxima, minima = excluded.minima,
               fechamento = excluded.fechamento, fechamento_ajustado = excluded.fechamento_ajustado,
               volume = excluded.volume, origem = excluded.origem, coletado_em = excluded.coletado_em
           where excluded.coletado_em > public.cotacao_historico.coletado_em
         returning 1`,
        [
          ativo.id, FONTE, origemHistorico, h.map((x) => x.data), h.map((x) => x.abertura), h.map((x) => x.maxima),
          h.map((x) => x.minima), h.map((x) => x.fechamento), h.map((x) => x.ajustado), h.map((x) => x.volume),
        ],
      );
      gravadas += r.rowCount ?? 0;
    }
    await tx.query(
      "update public.ativo set situacao = 'ativo', nome = coalesce(nome, $2::text) where id = $1::uuid and situacao <> 'inativo'",
      [ativo.id, dados.nome],
    );
    if (dados.nome) {
      await tx.query(
        "insert into public.ativo_alias (ativo_id, termo, tipo) select $1::uuid, $2::text, 'razao_social' where char_length($2::text) >= 2 on conflict do nothing",
        [ativo.id, dados.nome],
      );
    }
  });
  return gravadas;
}

// ---------------------------------------------------------------- selecao do que coletar
function cobre(fonte, u) {
  if (!fonte.classes_cobertas?.includes(u.classe) || !RE_TICKER.test(u.codigo)) return false;
  return fonte.cobertura === "ampla" || (fonte.ativos_cobertos ?? []).includes(u.codigo);
}

async function ativosDoUniverso(ctx, fonte) {
  const universo = (await ctx.universo()).filter((u) => cobre(fonte, u));
  if (universo.length === 0) return { universo, ids: new Map() };
  const r = await ctx.db.query(
    `select a.id, a.codigo, a.situacao from public.ativo a
      where a.classe = any ($1::text[]) and a.codigo = any ($2::text[]) and a.situacao <> 'inativo'`,
    [[...new Set(universo.map((u) => u.classe))], universo.map((u) => u.codigo)],
  );
  return { universo, ids: new Map(r.rows.map((x) => [x.codigo, x])) };
}

/**
 * @param {any} ctx contexto (lib/contexto.mjs)
 * @param {{fonte: any, modo: string, tipo: 'cotacoes'|'historico'|'canario', forcar?: boolean, apenas?: string[], alvoData?: string}} p
 */
export async function coletarBrapi(ctx, { fonte, modo, tipo, forcar = false, apenas, alvoData }) {
  const { db, config } = ctx;
  const agora = ctx.agora();
  const token = config.segredos?.brapi ?? null;
  if (fonte.requer_chave && !token && fonte.cobertura !== "restrita") throw new ErroColeta("fonte_sem_chave");
  await exigirSemBloqueio(db, FONTE, agora, forcar);

  const { universo, ids } = await ativosDoUniverso(ctx, fonte);
  const uso = await lerUsoCota(db, fonte, agora);
  const fator = await fatorRitmo(db, FONTE, agora);
  const hoje = dataSaoPaulo(agora);

  let alvos; // [{codigo, range?}]
  if (tipo === "canario") {
    const c = config.canarioTicker;
    const u = universo.find((x) => x.codigo === c) ?? universo.find((x) => x.origem === "carteira");
    alvos = u ? [{ codigo: u.codigo }] : [];
  } else if (tipo === "historico") {
    const r = await db.query(
      `select a.codigo, max(h.data)::text as ultima from public.ativo a
         left join public.cotacao_historico h on h.ativo_id = a.id and h.fonte_id = $2::text
        where a.codigo = any ($1::text[]) group by a.codigo`,
      [universo.map((u) => u.codigo), FONTE],
    );
    const ultimo = new Map(r.rows.map((x) => [x.codigo, x.ultima]));
    let limiteData = alvoData;
    if (!limiteData) {
      const cal = (await db.query("select private.ultimo_pregao($1::date) as d, private.pregao_aberto($2::date) as p", [somaDiasIso(hoje, -1), hoje])).rows[0];
      limiteData = cal.p && minutosDoDia(agora) >= horarioPregao(hoje).fechamento + 40 ? hoje : String(cal.d).slice(0, 10);
    }
    alvos = universo
      .filter((u) => (ultimo.get(u.codigo) ?? "0000-00-00") < limiteData)
      .map((u) => ({ codigo: u.codigo, range: rangeParaLacuna(ultimo.get(u.codigo) ?? null, hoje), inicial: !ultimo.get(u.codigo) }));
  } else {
    const r = await db.query(
      `select a.codigo, c.coletado_em from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where c.fonte_id = $1::text`,
      [FONTE],
    );
    const ultima = new Map(r.rows.map((x) => [x.codigo, new Date(x.coletado_em)]));
    alvos = forcar
      ? universo.map((u) => ({ codigo: u.codigo }))
      : selecionarParaColetar({ universo, ultima, agora, nivel: uso.nivel, fatorRitmo: fator }).map((u) => ({ codigo: u.codigo }));
  }
  alvos = alvos.filter((a) => ids.has(a.codigo));
  if (Array.isArray(apenas)) alvos = alvos.filter((a) => apenas.includes(a.codigo));

  if (modo === "plano" || modo === "validar") {
    return { itens: 0, requisicoes: 0, extra: { plano: { alvos: alvos.length, universo: universo.length, cota_pct: uso.pct, cota_nivel: uso.nivel, com_chave: Boolean(token) } } };
  }
  if (uso.nivel === "parada" && !forcar) throw new ErroColeta("cota_esgotada", { pulada: true });
  if (alvos.length === 0) return { itens: 0, requisicoes: 0, extra: { semAlvo: true } };

  const ritmo = criarRitmo({ intervaloMs: token ? 0 : 3500, sleep: (ms) => ctx.sleep(ms) });
  let itens = 0;
  let requisicoes = 0;
  let rejeitados = 0;
  let seguidas = 0;
  let ultimoErro = null;
  let codigoParcial = null;
  let mudou = false;
  let semHorario = false;
  const finalizar = (e) => Object.assign(e, { itens, requisicoes });

  for (const alvo of alvos) {
    const ativo = ids.get(alvo.codigo);
    await ritmo.aguardar();
    try {
      const url = urlCotacao(ctx.base(FONTE), alvo.codigo, alvo.range);
      const resp = await ctx.obter(
        FONTE,
        url,
        {
          headers: { Accept: "application/json" },
          authorization: token ? { segredo: token, host: new URL(ctx.base(FONTE)).hostname } : undefined,
        },
        { antes: async () => { await reservarCota(db, fonte, 1, ctx.agora()); requisicoes++; } },
      );
      const dados = interpretarResposta(resp.corpo, alvo.codigo, ctx.agora());
      rejeitados += dados.rejeitados;
      if (!dados.atual && dados.historico.length === 0) {
        seguidas++;
      } else {
        if (tipo === "canario") {
          semHorario = dados.atual ? dados.atual.referencia === null : false;
          if (dados.atual?.referencia) {
            const ant = await db.query("select referencia_em from public.cotacao_atual where ativo_id = $1::uuid", [ativo.id]);
            const antes = ant.rows[0]?.referencia_em ? new Date(ant.rows[0].referencia_em) : null;
            mudou = !antes || dados.atual.referencia.getTime() > antes.getTime();
          }
        }
        const f = await filtrarDiasDePregao(db, dados.historico);
        rejeitados += f.descartados;
        await gravarAtivo(db, ativo, { ...dados, historico: f.validos }, alvo.inicial ? "carga_inicial" : "coleta_diaria");
        itens++;
        seguidas = 0;
      }
    } catch (e) {
      if (!(e instanceof ErroColeta)) throw finalizar(e);
      if (e.codigo === "cota_esgotada") {
        codigoParcial = "cota_esgotada";
        break;
      }
      if (["http_401", "http_403", "http_429", "banco_indisponivel"].includes(e.codigo)) throw finalizar(e);
      if (e.codigo === "http_404") {
        await db.query("update public.ativo set situacao = 'sem_dado' where id = $1::uuid and situacao <> 'inativo'", [ativo.id]);
      }
      rejeitados++;
      ultimoErro = e;
      if (++seguidas >= TETO_FALHAS_SEGUIDAS) throw finalizar(e);
    }
  }
  if (itens === 0 && ultimoErro && codigoParcial === null) throw finalizar(ultimoErro); // nada deu certo: e falha, nao parcial
  if (tipo === "canario") {
    if (semHorario) await gravarMarca(db, FONTE, "canario-sem-horario", aaaammdd(agora));
    return { itens, requisicoes, parcial: false, extra: { mudou, semHorario } };
  }
  return { itens, requisicoes, parcial: rejeitados > 0 || codigoParcial !== null, codigoParcial: codigoParcial ?? (rejeitados > 0 ? "validacao" : null), extra: { rejeitados } };
}

