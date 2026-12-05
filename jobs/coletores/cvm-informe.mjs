// Informe diario de fundos da CVM (dados abertos, ODbL) -> public.fundo_cota, so para os fundos do universo.
// ZIP mensal baixado para a MEMORIA, lido em fluxo (nunca extraido para disco), com tetos de entradas, de bytes
// descomprimidos e de razao de compressao (SEG-16). CSV ';' em ISO-8859-1 (windows-1252), decimal com ponto.
// Layouts aceitos (NC: nenhuma chamada real): o atual (CNPJ_FUNDO_CLASSE, ID_SUBCLASSE) e o antigo (CNPJ_FUNDO).
// Linhas de SUBCLASSE sao ignoradas (a cota por subclasse nao representa o fundo; H-11.5).
import { ErroColeta } from "../lib/erros.mjs";
import { dataSaoPaulo } from "../lib/calendario.mjs";
import { exigirSemBloqueio } from "../lib/execucao.mjs";
import { abrirEntradaZip, listarZip } from "../lib/zip.mjs";
import { dataIso, decimalPonto, dividirCsv, indiceColunas, inteiro, linhasDe, soDigitos } from "../lib/texto.mjs";
import { baixarComCursor, mapaAtivos } from "./comum.mjs";

export const FONTE = "cvm-informe";
const MAX_DESCOMPRIMIDO = 400 * 1024 * 1024;
const LOTE = 1000;

export const caminhoMes = (aaaamm) => `/dados/FI/DOC/INF_DIARIO/DADOS/inf_diario_fi_${aaaamm}.zip`;
export function mesesParaColetar(hoje) {
  const atual = hoje.slice(0, 7).replace("-", "");
  if (Number(hoje.slice(8, 10)) > 7) return [atual];
  const d = new Date(`${hoje.slice(0, 8)}01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return [d.toISOString().slice(0, 7).replace("-", ""), atual];
}

/** Le a entrada CSV do ZIP e devolve linhas validas dos CNPJs pedidos (Set de 14 digitos). */
export async function interpretarInforme(zip, aaaamm, cnpjs, hoje) {
  const nome = new RegExp(`^inf_diario_fi_${aaaamm}\\.csv$`);
  const entradas = listarZip(zip, /^inf_diario_fi_\d{6}\.csv$/, { maxTotal: MAX_DESCOMPRIMIDO });
  const alvo = entradas.find((e) => nome.test(e.nome));
  if (!alvo) throw new ErroColeta("zip_invalido");
  let idx = null;
  const porChave = new Map();
  let rejeitadas = 0;
  for await (const linha of linhasDe(abrirEntradaZip(zip, alvo, { maxBytes: MAX_DESCOMPRIMIDO }), { encoding: "windows-1252" })) {
    const c = dividirCsv(linha, ";");
    if (!idx) {
      idx = indiceColunas(c);
      if (!["dt_comptc", "vl_quota"].every((k) => idx.has(k)) || !(idx.has("cnpj_fundo_classe") || idx.has("cnpj_fundo"))) throw new ErroColeta("parse");
      continue;
    }
    const cnpj = soDigitos(c[idx.get("cnpj_fundo_classe") ?? idx.get("cnpj_fundo")]);
    if (!cnpjs.has(cnpj)) continue;
    const sub = idx.has("id_subclasse") ? (c[idx.get("id_subclasse")] ?? "").trim() : "";
    if (sub !== "") continue;
    const data = dataIso(c[idx.get("dt_comptc")]);
    const cota = decimalPonto(c[idx.get("vl_quota")]);
    if (!data || data > hoje || data < "2000-01-01" || cota === null || !(Number(cota) > 0) || Number(cota) >= 1e15) { rejeitadas++; continue; }
    const pos = (k, max) => {
      const v = idx.has(k) ? decimalPonto(c[idx.get(k)]) : null;
      return v !== null && Number(v) >= 0 && Number(v) < max ? v : null;
    };
    const cot = idx.has("nr_cotst") ? inteiro(c[idx.get("nr_cotst")]) : null;
    porChave.set(`${cnpj}|${data}`, {
      cnpj, data, cota, pl: pos("vl_patrim_liq", 1e18), captacao: pos("captc_dia", 1e18), resgate: pos("resg_dia", 1e18),
      cotistas: cot !== null && Number(cot) < 2147483647 ? cot : null,
    });
  }
  if (!idx) throw new ErroColeta("parse");
  return { linhas: [...porChave.values()], rejeitadas };
}

export async function coletarInforme(ctx, { modo, forcar = false }) {
  const { db } = ctx;
  const agora = ctx.agora();
  await exigirSemBloqueio(db, FONTE, agora, forcar);
  const hoje = dataSaoPaulo(agora);
  const fundos = (await mapaAtivos(db, ["fundo"])).filter((a) => /^\d{14}$/.test(a.codigo));
  const universo = new Set((await ctx.universo()).filter((u) => u.classe === "fundo").map((u) => u.codigo));
  const alvos = fundos.filter((a) => universo.has(a.codigo));
  const meses = mesesParaColetar(hoje);
  if (modo === "plano") return { itens: 0, requisicoes: 0, extra: { plano: { fundos: alvos.length, meses } } };
  if (alvos.length === 0) throw new ErroColeta("sem_pendencia");

  const porCnpj = new Map(alvos.map((a) => [a.codigo, a.id]));
  const cnpjs = new Set(porCnpj.keys());
  let requisicoes = 0;
  let itens = 0;
  let rejeitadas = 0;
  for (const aaaamm of meses) {
    let dl;
    try {
      dl = await baixarComCursor(ctx, FONTE, `${ctx.base(FONTE)}${caminhoMes(aaaamm)}`, `inf_diario_fi_${aaaamm}.zip`, { forcar, tipo: "application/zip" });
    } catch (e) {
      // mes ainda nao publicado (404) e esperado no inicio do mes: segue com os demais
      if (e instanceof ErroColeta && e.codigo === "http_404" && meses.length > 1) { requisicoes++; continue; }
      throw Object.assign(e, { requisicoes: requisicoes + (e.requisicoes ?? 0), itens });
    }
    requisicoes += dl.requisicoes;
    if (dl.semMudanca) continue;
    let r;
    try {
      r = await interpretarInforme(dl.corpo, aaaamm, cnpjs, hoje);
    } catch (e) {
      throw Object.assign(e, { requisicoes, itens });
    }
    rejeitadas += r.rejeitadas;
    if (modo === "validar") continue;
    for (let i = 0; i < r.linhas.length; i += LOTE) {
      const l = r.linhas.slice(i, i + LOTE);
      const res = await db.transacao((tx) =>
        tx.query(
          `with r as (
             insert into public.fundo_cota (ativo_id, data, cota, patrimonio_liquido, cotistas, captacao_dia, resgate_dia, fonte_id, coletado_em)
             select x.ativo, x.data, x.cota, x.pl, x.cotistas, x.captacao, x.resgate, $8::text, now()
               from unnest($1::uuid[], $2::date[], $3::numeric[], $4::numeric[], $5::int[], $6::numeric[], $7::numeric[])
                    as x(ativo, data, cota, pl, cotistas, captacao, resgate)
             on conflict (ativo_id, data) do update
               set cota = excluded.cota, patrimonio_liquido = excluded.patrimonio_liquido, cotistas = excluded.cotistas,
                   captacao_dia = excluded.captacao_dia, resgate_dia = excluded.resgate_dia, coletado_em = excluded.coletado_em
               where (public.fundo_cota.cota, public.fundo_cota.patrimonio_liquido, public.fundo_cota.cotistas, public.fundo_cota.captacao_dia, public.fundo_cota.resgate_dia)
                     is distinct from (excluded.cota, excluded.patrimonio_liquido, excluded.cotistas, excluded.captacao_dia, excluded.resgate_dia)
             returning 1)
           select count(*)::int as n from r`,
          [l.map((x) => porCnpj.get(x.cnpj)), l.map((x) => x.data), l.map((x) => x.cota), l.map((x) => x.pl), l.map((x) => x.cotistas), l.map((x) => x.captacao), l.map((x) => x.resgate), FONTE],
        ),
      );
      itens += res.rows[0].n;
    }
    if (modo === "gravar") {
      await dl.confirmar();
      await db.query("update public.ativo set situacao = 'ativo' where id = any ($1::uuid[]) and situacao = 'pendente'", [[...porCnpj.values()]]);
    }
  }
  return { itens, requisicoes, parcial: rejeitadas > 0, codigoParcial: rejeitadas > 0 ? "validacao" : null };
}
