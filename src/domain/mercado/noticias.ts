/**
 * Regras puras de exibicao de noticias (m2-telas-mercado.md, secao 7, e SEG-30 a SEG-39).
 * O texto de noticia e dado de terceiros: aqui so se decide O QUE mostrar e COM QUE ROTULO.
 * O React escapa o texto; nada vira HTML.
 */

/** Fontes de documentos oficiais: so elas podem exibir o rotulo "Fato oficial" (SEG-38). */
export const FONTES_FATO_OFICIAL: readonly string[] = ["cvm-ipe", "sec-edgar"];

export type TipoConteudo = "fato_oficial" | "noticia" | "opiniao";

export type RotuloConteudo = "Fato oficial" | "Notícia" | "Opinião";

/** O rotulo depende do tipo gravado E da fonte: um item GDELT com titulo "FATO RELEVANTE" continua "Notícia". */
export function rotuloDoConteudo(tipo: TipoConteudo, fonteId: string): RotuloConteudo {
  if (tipo === "fato_oficial") return FONTES_FATO_OFICIAL.includes(fonteId) ? "Fato oficial" : "Notícia";
  return tipo === "opiniao" ? "Opinião" : "Notícia";
}

const CONTROLE = /[\u0000-\u001f\u007f-\u009f]/;
const IP_V4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Valida a URL de uma noticia na SAIDA (SEG-31): so http(s), ate 2048 caracteres, sem usuario/senha,
 * sem controles nem espacos, host que nao seja IP literal. Devolve a URL normalizada ou null (sem link).
 */
export function urlSegura(bruta: string): string | null {
  if (bruta.length === 0 || bruta.length > 2048 || CONTROLE.test(bruta) || /\s/.test(bruta)) return null;
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username !== "" || url.password !== "") return null;
  const host = url.hostname;
  if (host === "" || host.startsWith("[") || IP_V4.test(host) || host === "localhost") return null;
  return url.href;
}

/** Veiculo = host da URL (sem "www."), nunca texto livre da fonte (SEG-39). IDN aparece em punycode. */
export function veiculoDaUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

const IDIOMAS: Record<string, string> = { en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", zh: "Chinês" };

/** Nome do idioma para o chip; portugues nao ganha chip (null). */
export function chipIdioma(idioma: string): string | null {
  if (idioma === "pt") return null;
  return IDIOMAS[idioma] ?? idioma.toUpperCase();
}

export type MotivoVinculo = "ticker_no_titulo" | "razao_social_no_titulo" | "documento_oficial" | "sugerido";
export type Confianca = "alta" | "media" | "baixa";

const ROTULO_CONFIANCA: Record<Confianca, string> = { alta: "alta", media: "média", baixa: "baixa" };

/** Frase da "Leitura do PLUTOS": montada SO de campos gravados (motivo, confianca, fonte), nunca de texto da materia. */
export function fraseDoVinculo(o: { codigo: string; motivo: MotivoVinculo; fonteId: string }): string {
  switch (o.motivo) {
    case "ticker_no_titulo":
      return `Ligada a ${o.codigo} porque o título cita o código.`;
    case "razao_social_no_titulo":
      return `Ligada a ${o.codigo} porque o título cita o nome da empresa.`;
    case "documento_oficial":
      return `Documento oficial desta empresa na ${o.fonteId === "sec-edgar" ? "SEC" : "CVM"}.`;
    case "sugerido":
      return "Ligação sugerida pelo PLUTOS; pode estar errada. Confira na fonte.";
  }
}

export const textoConfianca = (c: Confianca) => `Confiança da ligação: ${ROTULO_CONFIANCA[c]}.`;

export function frasesTom(tom: "positivo" | "neutro" | "negativo" | null, idioma: string, tomHabilitado: boolean): string | null {
  if (!tomHabilitado) return null;
  if (tom) return `Tom do texto: ${tom} (indicativo), segundo um modelo automático. O tom não indica o efeito sobre o preço.`;
  return idioma !== "pt" ? "Tom não avaliado." : null;
}
