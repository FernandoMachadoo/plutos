// Vinculo noticia -> ativo por dicionario (ativo_alias). SEG-37: NUNCA monta expressao regular com termo externo;
// a busca e por sequencia de tokens normalizados, com orcamento de tempo por titulo.
import { performance } from "node:perf_hooks";
import { formasRazaoSocial, normalizarBusca } from "./texto.mjs";

const MOTIVO = Object.freeze({
  ticker: { motivo: "ticker_no_titulo", confianca: "alta", peso: 3 },
  razao_social: { motivo: "razao_social_no_titulo", confianca: "media", peso: 2 },
  apelido: { motivo: "sugerido", confianca: "baixa", peso: 1 },
});
export const MAX_VINCULOS_POR_NOTICIA = 10;

/** @param {Array<{ativoId: string, termo: string, tipo: 'ticker'|'razao_social'|'apelido'}>} aliases */
export function criarIndiceAlias(aliases) {
  const porPrimeiro = new Map();
  for (const a of aliases) {
    if (!MOTIVO[a.tipo]) continue;
    for (const forma of a.tipo === "razao_social" ? formasRazaoSocial(a.termo) : [a.termo]) {
      const tokens = normalizarBusca(forma).split(" ").filter(Boolean);
      if (tokens.length === 0 || tokens.join("").length < 3) continue;
      const lista = porPrimeiro.get(tokens[0]) ?? [];
      lista.push({ ativoId: a.ativoId, termo: a.termo, tipo: a.tipo, tokens });
      porPrimeiro.set(tokens[0], lista);
    }
  }
  return porPrimeiro;
}

/**
 * @returns Array<{ativoId, termo, motivo, confianca}> (um por ativo, o de maior peso; ate 10)
 */
export function vincular(indice, texto, { orcamentoMs = 50, agora = () => performance.now() } = {}) {
  const t0 = agora();
  const toks = normalizarBusca(texto).split(" ").filter(Boolean);
  const achados = new Map();
  for (let i = 0; i < toks.length; i++) {
    if (agora() - t0 > orcamentoMs) break;
    const candidatos = indice.get(toks[i]);
    if (!candidatos) continue;
    for (const c of candidatos) {
      if (i + c.tokens.length > toks.length) continue;
      let ok = true;
      for (let j = 1; j < c.tokens.length; j++) {
        if (toks[i + j] !== c.tokens[j]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const m = MOTIVO[c.tipo];
      const atual = achados.get(c.ativoId);
      if (!atual || m.peso > atual.peso) achados.set(c.ativoId, { ativoId: c.ativoId, termo: c.termo.slice(0, 120), ...m });
    }
  }
  return [...achados.values()]
    .sort((a, b) => b.peso - a.peso)
    .slice(0, MAX_VINCULOS_POR_NOTICIA)
    .map(({ ativoId, termo, motivo, confianca }) => ({ ativoId, termo, motivo, confianca }));
}
