// Coletor do Tesouro Direto (Tesouro Transparente, CSV aberto, ODbL) -> public.tesouro_preco.
// HTTP condicional (ETag / Last-Modified) e hash do conteudo em coleta_cursor evitam baixar/processar 14 MB a toa.
// Layout esperado (NC: nenhuma chamada real): delimitador ';', decimal com virgula, datas dd/mm/aaaa, colunas
// "Tipo Titulo; Data Vencimento; Data Base; Taxa Compra Manha; Taxa Venda Manha; PU Compra Manha; PU Venda Manha".
import { createHash } from "node:crypto";
import { ErroColeta } from "../lib/erros.mjs";
import { dataSaoPaulo, somaDiasIso } from "../lib/calendario.mjs";
import { exigirSemBloqueio, gravarCursor, lerCursor } from "../lib/execucao.mjs";
import { dataBr, decimalBr, dividirCsv, indiceColunas, linhasDe, sanitizarNome } from "../lib/texto.mjs";

export const FONTE = "tesouro";
export const RECURSO = "PrecoTaxaTesouroDireto.csv";
// Caminho do recurso no CKAN do Tesouro Transparente (NC: confirmar na primeira execucao autorizada).
export const CAMINHO_CSV =
  "/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv";
const COLUNAS = {
  titulo: ["tipo titulo", "tipo título"],
  vencimento: ["data vencimento"],
  base: ["data base"],
  taxaC: ["taxa compra manha", "taxa compra manhã"],
  taxaV: ["taxa venda manha", "taxa venda manhã"],
  puC: ["pu compra manha", "pu compra manhã"],
  puV: ["pu venda manha", "pu venda manhã"],
};
const LOTE = 1000;

const achar = (idx, nomes) => nomes.map((n) => idx.get(n)).find((i) => i !== undefined);

/** Interpreta o CSV (Buffer) e devolve {linhas, rejeitadas}; so linhas com data_base >= `desde`. */
export async function interpretarCsvTesouro(corpo, { desde, hoje }) {
  let idx = null;
  const col = {};
  const mapa = new Map();
  let rejeitadas = 0;
  for await (const linha of linhasDe(corpo, { encoding: "utf-8" })) {
    const campos = dividirCsv(linha, ";");
    if (!idx) {
      idx = indiceColunas(campos);
      for (const [k, nomes] of Object.entries(COLUNAS)) {
        col[k] = achar(idx, nomes);
        if (col[k] === undefined) throw new ErroColeta("parse");
      }
      continue;
    }
    const base = dataBr(campos[col.base]);
    if (!base || base > hoje) { rejeitadas++; continue; }
    if (base < desde) continue;
    const venc = dataBr(campos[col.vencimento]);
    const titulo = sanitizarNome(campos[col.titulo], 80);
    const num = (i, max, minExcl) => {
      const t = campos[i]?.trim() ?? "";
      if (t === "") return { v: null, ruim: false };
      const d = decimalBr(t);
      if (d === null || !(Number(d) < max)) return { v: null, ruim: true };
      return minExcl !== undefined && !(Number(d) > minExcl) ? { v: null, ruim: false } : { v: d, ruim: false };
    };
    const tc = num(col.taxaC, 1000), tv = num(col.taxaV, 1000), pc = num(col.puC, 1e12, 0), pv = num(col.puV, 1e12, 0);
    if (!venc || venc < "2000-01-01" || !titulo || [tc, tv, pc, pv].some((x) => x.ruim) || (tc.v !== null && Number(tc.v) <= -100) || (tv.v !== null && Number(tv.v) <= -100)) {
      rejeitadas++;
      continue;
    }
    mapa.set(`${titulo}|${venc}|${base}`, { titulo, vencimento: venc, base, taxaC: tc.v, taxaV: tv.v, puC: pc.v, puV: pv.v });
  }
  if (!idx) throw new ErroColeta("parse");
  return { linhas: [...mapa.values()], rejeitadas };
}

export async function coletarTesouro(ctx, { modo, forcar = false }) {
  const { db } = ctx;
  const agora = ctx.agora();
  await exigirSemBloqueio(db, FONTE, agora, forcar);
  const hoje = dataSaoPaulo(agora);
  const cursor = await lerCursor(db, FONTE, RECURSO);
  const ult = (await db.query("select max(data_base)::text as m from public.tesouro_preco")).rows[0]?.m;
  const desde = ult ? somaDiasIso(ult, -10) : somaDiasIso(hoje, -400);
  if (modo === "plano") return { itens: 0, requisicoes: 0, extra: { plano: { desde, condicional: Boolean(cursor?.etag || cursor?.last_modified) } } };

  let requisicoes = 0;
  const resp = await ctx.obter(
    FONTE,
    `${ctx.base(FONTE)}${CAMINHO_CSV}`,
    { headers: { Accept: "text/csv" }, condicional: forcar ? undefined : { etag: cursor?.etag ?? undefined, lastModified: cursor?.last_modified ?? undefined } },
    { antes: async () => { requisicoes++; } },
  );
  if (resp.status === 304) return { itens: 0, requisicoes, extra: { semMudanca: true } };
  const hash = createHash("sha256").update(resp.corpo).digest("hex");
  if (!forcar && cursor?.hash === hash) {
    if (modo === "gravar") await gravarCursor(db, FONTE, RECURSO, { etag: resp.headers.etag ?? null, last_modified: resp.headers["last-modified"] ?? null, tamanho: resp.corpo.length, hash });
    return { itens: 0, requisicoes, extra: { semMudanca: true } };
  }
  let r;
  try {
    r = await interpretarCsvTesouro(resp.corpo, { desde, hoje });
  } catch (e) {
    throw Object.assign(e, { requisicoes });
  }
  if (modo === "validar") return { itens: 0, requisicoes, extra: { linhas: r.linhas.length, rejeitadas: r.rejeitadas } };

  let itens = 0;
  for (let i = 0; i < r.linhas.length; i += LOTE) {
    const l = r.linhas.slice(i, i + LOTE);
    const res = await db.transacao((tx) =>
      tx.query(
        `with r as (
           insert into public.tesouro_preco (titulo, vencimento, data_base, taxa_compra, taxa_venda, pu_compra, pu_venda, fonte_id, coletado_em)
           select x.titulo, x.venc, x.base, x.tc, x.tv, x.pc, x.pv, $8::text, now()
             from unnest($1::text[], $2::date[], $3::date[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[]) as x(titulo, venc, base, tc, tv, pc, pv)
           on conflict (titulo, vencimento, data_base) do update
             set taxa_compra = excluded.taxa_compra, taxa_venda = excluded.taxa_venda, pu_compra = excluded.pu_compra,
                 pu_venda = excluded.pu_venda, coletado_em = excluded.coletado_em
             where (public.tesouro_preco.taxa_compra, public.tesouro_preco.taxa_venda, public.tesouro_preco.pu_compra, public.tesouro_preco.pu_venda)
                   is distinct from (excluded.taxa_compra, excluded.taxa_venda, excluded.pu_compra, excluded.pu_venda)
           returning 1)
         select count(*)::int as n from r`,
        [l.map((x) => x.titulo), l.map((x) => x.vencimento), l.map((x) => x.base), l.map((x) => x.taxaC), l.map((x) => x.taxaV), l.map((x) => x.puC), l.map((x) => x.puV), FONTE],
      ),
    );
    itens += res.rows[0].n;
  }
  await gravarCursor(db, FONTE, RECURSO, { etag: resp.headers.etag ?? null, last_modified: resp.headers["last-modified"] ?? null, tamanho: resp.corpo.length, hash });
  return { itens, requisicoes, parcial: r.rejeitadas > 0, codigoParcial: r.rejeitadas > 0 ? "validacao" : null, extra: { rejeitadas: r.rejeitadas } };
}
