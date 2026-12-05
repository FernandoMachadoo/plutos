// Noticias OFICIAIS: CVM IPE (fatos relevantes, comunicados ao mercado, avisos aos acionistas). Dados abertos (ODbL).
// So metadados: titulo, link do documento, data. Rotulo `fato_oficial` + sinal `documento_oficial` vem do CODIGO da
// fonte (SEG-38) e so vale se o link estiver em HOSTS_LINK_OFICIAL (senao o item e descartado). So entram itens que
// se vinculam a um ativo do dicionario (por CNPJ ou por nome/ticker): o resto do IPE (milhares de itens) e ignorado.
import { ErroColeta } from "../lib/erros.mjs";
import { dataSaoPaulo, somaDiasIso } from "../lib/calendario.mjs";
import { exigirSemBloqueio } from "../lib/execucao.mjs";
import { abrirEntradaZip, listarZip } from "../lib/zip.mjs";
import { canonizarUrl, dataIso, dividirCsv, indiceColunas, linhasDe, sanitizarTitulo, soDigitos, veiculoDoHost } from "../lib/texto.mjs";
import { vincular } from "../lib/vinculo.mjs";
import { HOSTS_LINK_OFICIAL } from "./fontes.mjs";
import { baixarComCursor, mapaAtivos } from "./comum.mjs";
import { TETO_POR_DIA, TETO_POR_EXECUCAO, carregarIndiceAlias, gravarNoticia, totalDoDia } from "./noticias.mjs";

export const FONTE = "cvm-ipe";
const CATEGORIAS = new Set(["fato relevante", "comunicado ao mercado", "aviso aos acionistas"]);
const MAX_DESCOMPRIMIDO = 500 * 1024 * 1024;
const JANELA_DIAS = 45;

export const caminhoAno = (ano) => `/dados/CIA_ABERTA/DOC/IPE/DADOS/ipe_cia_aberta_${ano}.zip`;
const normCat = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

function instante(texto) {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2})(?::\d{2})?)?$/.exec(String(texto ?? "").trim());
  if (!m || !dataIso(m[1])) return null;
  return `${m[1]}T${m[2] ?? "12:00"}:00-03:00`;
}

/** Itens do IPE ja filtrados (categoria, janela, link oficial) e vinculados. */
export async function interpretarIpe(zip, ano, { indice, porCnpj, desde, hoje }) {
  const entradas = listarZip(zip, /^ipe_cia_aberta_\d{4}\.csv$/, { maxTotal: MAX_DESCOMPRIMIDO });
  const alvo = entradas.find((e) => e.nome === `ipe_cia_aberta_${ano}.csv`);
  if (!alvo) throw new ErroColeta("zip_invalido");
  let idx = null;
  const itens = [];
  let descartados = 0;
  for await (const linha of linhasDe(abrirEntradaZip(zip, alvo, { maxBytes: MAX_DESCOMPRIMIDO }), { encoding: "windows-1252" })) {
    const c = dividirCsv(linha, ";");
    if (!idx) {
      idx = indiceColunas(c);
      if (!["categoria", "assunto", "data_entrega", "link_download", "nome_companhia"].every((k) => idx.has(k))) throw new ErroColeta("parse");
      continue;
    }
    const get = (k) => (idx.has(k) ? (c[idx.get(k)] ?? "") : "");
    const categoria = normCat(get("categoria"));
    if (!CATEGORIAS.has(categoria)) continue;
    const quando = instante(get("data_entrega"));
    const dia = quando?.slice(0, 10);
    if (!quando || dia > hoje || dia < desde) continue;
    const url = canonizarUrl(get("link_download"), { hostsPermitidos: HOSTS_LINK_OFICIAL[FONTE] });
    const titulo = sanitizarTitulo(`${get("categoria").trim()}: ${get("assunto").trim() || get("nome_companhia").trim()}`);
    if (!url || !titulo) { descartados++; continue; }
    const vinculos = [];
    const ativoCnpj = porCnpj.get(soDigitos(get("cnpj_companhia")));
    if (ativoCnpj) vinculos.push({ ativoId: ativoCnpj, termo: "CNPJ", motivo: "documento_oficial", confianca: "alta" });
    for (const v of vincular(indice, `${get("nome_companhia")} ${get("assunto")}`)) {
      if (!vinculos.some((x) => x.ativoId === v.ativoId)) vinculos.push({ ...v, motivo: "documento_oficial", confianca: v.confianca === "alta" ? "alta" : "media" });
    }
    if (vinculos.length === 0) continue;
    itens.push({ url, titulo, veiculo: veiculoDoHost(url), idioma: "pt", publicadoEm: quando, fonteId: FONTE, tipoConteudo: "fato_oficial", sinalTipo: "documento_oficial", vinculos: vinculos.slice(0, 10) });
  }
  if (!idx) throw new ErroColeta("parse");
  itens.sort((a, b) => b.publicadoEm.localeCompare(a.publicadoEm));
  return { itens, descartados };
}

export async function coletarIpe(ctx, { modo, forcar = false }) {
  const { db } = ctx;
  const agora = ctx.agora();
  await exigirSemBloqueio(db, FONTE, agora, forcar);
  const hoje = dataSaoPaulo(agora);
  const anos = hoje.slice(5, 7) === "01" && Number(hoje.slice(8, 10)) <= 15 ? [String(Number(hoje.slice(0, 4)) - 1), hoje.slice(0, 4)] : [hoje.slice(0, 4)];
  if (modo === "plano") return { itens: 0, requisicoes: 0, extra: { plano: { anos } } };

  const { indice } = await carregarIndiceAlias(db);
  const ativos = await mapaAtivos(db, ["acao", "fii", "etf", "bdr"]);
  const porCnpj = new Map(ativos.filter((a) => a.cnpj).map((a) => [soDigitos(a.cnpj), a.id]));
  const desde = somaDiasIso(hoje, -JANELA_DIAS);
  let requisicoes = 0;
  let gravadas = 0;
  let descartados = 0;
  const limite = Math.min(TETO_POR_EXECUCAO, Math.max(0, TETO_POR_DIA - (await totalDoDia(db))));
  for (const ano of anos) {
    let dl;
    try {
      dl = await baixarComCursor(ctx, FONTE, `${ctx.base(FONTE)}${caminhoAno(ano)}`, `ipe_cia_aberta_${ano}.zip`, { forcar, tipo: "application/zip" });
    } catch (e) {
      throw Object.assign(e, { requisicoes: requisicoes + (e.requisicoes ?? 0), itens: gravadas });
    }
    requisicoes += dl.requisicoes;
    if (dl.semMudanca) continue;
    let r;
    try {
      r = await interpretarIpe(dl.corpo, ano, { indice, porCnpj, desde, hoje });
    } catch (e) {
      throw Object.assign(e, { requisicoes, itens: gravadas });
    }
    descartados += r.descartados;
    if (modo === "validar") continue;
    for (const item of r.itens) {
      if (gravadas >= limite) { descartados++; continue; }
      if (await gravarNoticia(db, item)) gravadas++;
    }
    await dl.confirmar();
  }
  return { itens: gravadas, requisicoes, parcial: descartados > 0, codigoParcial: descartados > 0 ? "validacao" : null };
}
