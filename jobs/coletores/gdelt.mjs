// Noticias por metadados via GDELT DOC 2.0 (uso livre com citacao ao GDELT Project). Limite de taxa NAO documentado
// e o GDELT ja devolveu 429: uma consulta por vez, >= 10 s entre elas (dobra depois de qualquer 429 no dia), e o
// primeiro 429 ENCERRA a execucao (status `pulada`, backoff persistido) em vez de esperar.
//  * A consulta e montada SOMENTE com termos do dicionario (ativo_alias), escapados e com ate 200 caracteres (SEG-39).
//  * Veiculo = host da URL (nunca o campo de texto da resposta); rotulo sempre `noticia` (SEG-38).
//  * Uma consulta por ativo; os ativos mais "atrasados" (cursor) vao primeiro; maximo de consultas por execucao.
import { ErroColeta } from "../lib/erros.mjs";
import { criarRitmo } from "../lib/cota.mjs";
import { exigirSemBloqueio, fatorRitmo, gravarCursor } from "../lib/execucao.mjs";
import { canonizarUrl, formasRazaoSocial, normalizarBusca, sanitizarTitulo, veiculoDoHost } from "../lib/texto.mjs";
import { vincular } from "../lib/vinculo.mjs";
import { TETO_POR_DIA, TETO_POR_EXECUCAO, carregarIndiceAlias, gravarNoticia, totalDoDia } from "./noticias.mjs";

export const FONTE = "gdelt";
export const MAX_CONSULTAS_POR_EXECUCAO = 5;
const IDIOMAS = { portuguese: "pt", english: "en", spanish: "es", french: "fr", german: "de", italian: "it" };

/** Monta a consulta a partir de termos do dicionario. Remove tudo que nao e letra, numero, espaco, ponto, & ou hifen. */
export function montarConsulta(termos, maxChars = 200) {
  const limpos = [];
  for (const t of termos) {
    const s = String(t).normalize("NFC").replace(/[^\p{L}\p{N} .&-]/gu, " ").replace(/\s+/g, " ").trim();
    if (s.length >= 3 && s.length <= 60 && !limpos.includes(s)) limpos.push(s);
  }
  const partes = [];
  let tamanho = 22; // "()" + " sourcelang:portuguese"
  for (const s of limpos) {
    const acrescimo = s.length + 2 + (partes.length ? 4 : 0);
    if (tamanho + acrescimo > maxChars) break;
    partes.push(`"${s}"`);
    tamanho += acrescimo;
  }
  return partes.length ? `(${partes.join(" OR ")}) sourcelang:portuguese` : null;
}

function instanteGdelt(t) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(String(t ?? ""));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return d.toISOString().slice(0, 19) === `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` ? d : null;
}

/** Interpreta o corpo; devolve itens {url, titulo, veiculo, idioma, publicadoEm} validos e a contagem de descartados. */
export function interpretarGdelt(corpo, agora) {
  let j;
  try {
    j = JSON.parse(corpo.toString("utf8") || "{}");
  } catch {
    throw new ErroColeta("parse");
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) throw new ErroColeta("parse");
  const lista = Array.isArray(j.articles) ? j.articles.slice(0, 250) : !("articles" in j) ? [] : null;
  if (lista === null) throw new ErroColeta("parse");
  const itens = [];
  let descartados = 0;
  const vistos = new Set();
  for (const a of lista) {
    const url = a && typeof a.url === "string" ? canonizarUrl(a.url) : null;
    const titulo = a && typeof a.title === "string" ? sanitizarTitulo(a.title) : null;
    const quando = a ? instanteGdelt(a.seendate) : null;
    if (!url || !titulo || !quando || quando.getTime() > agora.getTime() + 5 * 60000 || quando.getUTCFullYear() < 1986) { descartados++; continue; }
    const chaveTitulo = normalizarBusca(titulo);
    if (vistos.has(url) || vistos.has(chaveTitulo)) { descartados++; continue; }
    vistos.add(url);
    vistos.add(chaveTitulo);
    const idioma = IDIOMAS[String(a.language ?? "").toLowerCase()] ?? "und";
    itens.push({ url, titulo, veiculo: veiculoDoHost(url), idioma, publicadoEm: quando.toISOString() });
  }
  return { itens, descartados };
}

export async function coletarGdelt(ctx, { modo, forcar = false, maxConsultas = MAX_CONSULTAS_POR_EXECUCAO, intervaloMs = 10000 }) {
  const { db } = ctx;
  const agora = ctx.agora();
  await exigirSemBloqueio(db, FONTE, agora, forcar);
  const universo = (await ctx.universo()).filter((u) => ["acao", "fii", "etf", "bdr"].includes(u.classe));
  const { indice, aliases } = await carregarIndiceAlias(db);
  const ativos = (
    await db.query(
      `select a.id, a.codigo, c.atualizado_em from public.ativo a
        left join public.coleta_cursor c on c.fonte_id = $3::text and c.recurso = 'gdelt:' || a.id::text
       where a.classe = any ($1::text[]) and a.codigo = any ($2::text[]) and a.situacao <> 'inativo'
       order by c.atualizado_em asc nulls first, a.codigo`,
      [["acao", "fii", "etf", "bdr"], universo.map((u) => u.codigo), FONTE],
    )
  ).rows;
  const termosDe = (id) => aliases.filter((x) => x.ativo_id === id).flatMap((x) => (x.tipo === "razao_social" ? formasRazaoSocial(x.termo) : [x.termo]));
  const alvos = ativos.map((a) => ({ ...a, consulta: montarConsulta(termosDe(a.id)) })).filter((a) => a.consulta).slice(0, maxConsultas);
  if (modo === "plano") return { itens: 0, requisicoes: 0, extra: { plano: { consultas: alvos.length } } };
  if (alvos.length === 0) throw new ErroColeta("sem_pendencia");

  const ritmo = criarRitmo({ intervaloMs: intervaloMs * (await fatorRitmo(db, FONTE, agora)), sleep: (ms) => ctx.sleep(ms) });
  const limite = Math.min(TETO_POR_EXECUCAO, Math.max(0, TETO_POR_DIA - (await totalDoDia(db))));
  let requisicoes = 0;
  let gravadas = 0;
  let descartados = 0;
  let falhas = 0;
  let ultimoErro = null;
  for (const alvo of alvos) {
    await ritmo.aguardar();
    try {
      const q = encodeURIComponent(alvo.consulta);
      const resp = await ctx.obter(
        FONTE,
        `${ctx.base(FONTE)}/api/v2/doc/doc?query=${q}&mode=artlist&format=json&maxrecords=50&sort=datedesc&timespan=3d`,
        { headers: { Accept: "application/json" } },
        { antes: async () => { requisicoes++; }, retry: { maxRetentativas: 1, esperaMaxS: 0 } },
      );
      const r = interpretarGdelt(resp.corpo, ctx.agora());
      descartados += r.descartados;
      if (modo === "gravar") {
        for (const it of r.itens) {
          if (gravadas >= limite) { descartados++; continue; }
          const vinculos = vincular(indice, it.titulo).slice(0, 10);
          if (!vinculos.some((v) => v.ativoId === alvo.id)) vinculos.unshift({ ativoId: alvo.id, termo: termosDe(alvo.id)[0] ?? alvo.codigo, motivo: "sugerido", confianca: "baixa" });
          if (await gravarNoticia(db, { ...it, fonteId: FONTE, tipoConteudo: "noticia", sinalTipo: null, vinculos: vinculos.slice(0, 10) })) gravadas++;
        }
        await gravarCursor(db, FONTE, `gdelt:${alvo.id}`, { tamanho: r.itens.length });
      }
    } catch (e) {
      if (!(e instanceof ErroColeta)) throw Object.assign(e, { requisicoes, itens: gravadas });
      if (["http_429", "http_401", "http_403", "banco_indisponivel"].includes(e.codigo)) throw Object.assign(e, { requisicoes, itens: gravadas });
      falhas++; // consulta isolada: as demais continuam
      ultimoErro = e;
    }
  }
  // nenhuma consulta respondeu: e falha (nao conta como coleta ok na agenda nem no status das fontes)
  if (falhas === alvos.length) throw Object.assign(ultimoErro, { requisicoes, itens: gravadas });
  return { itens: gravadas, requisicoes, parcial: falhas > 0 || descartados > 0, codigoParcial: ultimoErro?.codigo ?? (descartados > 0 ? "validacao" : null) };
}
