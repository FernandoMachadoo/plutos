// Leitura de linhas em fluxo, CSV com limites (SEG-15), numeros e datas estritos, e sanitizacao de texto/URL
// vindos de fontes externas (SEG-30, SEG-31). Tudo puro e sem I/O de rede.
import { Readable } from "node:stream";
import { ErroColeta } from "./erros.mjs";

export const LIMITES_CSV = Object.freeze({ maxLinha: 64 * 1024, maxColunas: 100 });

/** Itera as linhas de um Readable/Buffer decodificando com `encoding` (ex.: "windows-1252" para a CVM). */
export async function* linhasDe(origem, { encoding = "utf-8", maxLinha = LIMITES_CSV.maxLinha } = {}) {
  const fluxo = Buffer.isBuffer(origem) ? Readable.from([origem]) : origem;
  const dec = new TextDecoder(encoding, { fatal: false });
  let resto = Buffer.alloc(0);
  for await (const chunk of fluxo) {
    resto = resto.length ? Buffer.concat([resto, chunk]) : chunk;
    let ini = 0;
    let fim;
    while ((fim = resto.indexOf(0x0a, ini)) !== -1) {
      if (fim - ini > maxLinha) throw new ErroColeta("parse");
      const linha = dec.decode(resto.subarray(ini, fim)).replace(/\r$/, "");
      ini = fim + 1;
      if (linha !== "") yield linha;
    }
    resto = resto.subarray(ini);
    if (resto.length > maxLinha) throw new ErroColeta("parse");
  }
  if (resto.length) {
    const linha = dec.decode(resto).replace(/\r$/, "");
    if (linha !== "") yield linha;
  }
}

/** Divide uma linha CSV. Aspas nao fechadas, colunas demais ou linha grande = ErroColeta('parse'). */
export function dividirCsv(linha, delim = ";", { maxColunas = LIMITES_CSV.maxColunas, maxLinha = LIMITES_CSV.maxLinha } = {}) {
  if (linha.length > maxLinha) throw new ErroColeta("parse");
  const cols = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const c = linha[i];
    if (aspas) {
      if (c === '"') {
        if (linha[i + 1] === '"') {
          atual += '"';
          i++;
        } else aspas = false;
      } else atual += c;
    } else if (c === '"' && atual === "") aspas = true;
    else if (c === delim) {
      cols.push(atual);
      atual = "";
      if (cols.length >= maxColunas) throw new ErroColeta("parse");
    } else atual += c;
  }
  if (aspas) throw new ErroColeta("parse");
  cols.push(atual);
  if (cols.length > maxColunas) throw new ErroColeta("parse");
  return cols;
}

/** Mapa nome-de-coluna (sem BOM, minusculo) -> indice. */
export function indiceColunas(cabecalho) {
  const m = new Map();
  cabecalho.forEach((c, i) => m.set(c.replace(/^\ufeff/, "").trim().toLowerCase(), i));
  return m;
}

// ---------------------------------------------------------------- numeros e datas (strings estritas, sem float)
/** "1.234,56" / "12,5" / "-3" -> "1234.56". Rejeita "1,23e5", "--5", "1,2,3". */
export function decimalBr(texto) {
  const t = String(texto ?? "").trim();
  if (t === "") return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,10})?$/.test(t) || /^-?\d{1,18}(,\d{1,10})?$/.test(t)) return t.replace(/\./g, "").replace(",", ".");
  return null;
}
/** "12.345678" / "-3" -> mesma string. */
export function decimalPonto(texto) {
  const t = String(texto ?? "").trim();
  return /^-?\d{1,18}(\.\d{1,10})?$/.test(t) ? t : null;
}
export function inteiro(texto) {
  const t = String(texto ?? "").trim();
  return /^\d{1,15}$/.test(t) ? t : null;
}
const valida = (a, m, d) => {
  const x = new Date(Date.UTC(a, m - 1, d));
  return x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
};
export function dataBr(texto) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto ?? "").trim());
  return m && valida(+m[3], +m[2], +m[1]) ? `${m[3]}-${m[2]}-${m[1]}` : null;
}
export function dataIso(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(texto ?? "").trim());
  return m && valida(+m[1], +m[2], +m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
export const soDigitos = (t) => String(t ?? "").replace(/\D/g, "");

// ---------------------------------------------------------------- texto e URL externos
const ENTIDADES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** Decodifica entidades UMA vez (nao recursivamente); o resultado e sempre tratado como texto. */
export function decodificarEntidades(t) {
  return t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,6});/gi, (m, e) => {
    if (e[0] === "#") {
      const cp = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : "";
    }
    return ENTIDADES[e.toLowerCase()] ?? m;
  });
}
/** Titulo: NFC, sem controles C0/C1, bidirecionais, zero-width e marcas de tag; espacos colapsados; ate `max` pontos de codigo. */
export function sanitizarTitulo(texto, max = 300) {
  if (typeof texto !== "string") return null;
  let t = decodificarEntidades(texto).normalize("NFC");
  t = t.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2028\u2029\ufeff\ufff9-\ufffb]/gu, " ");
  t = t.replace(/[\u{e0000}-\u{e007f}]/gu, "").replace(/\s+/g, " ").trim();
  const pontos = [...t];
  if (pontos.length > max) t = pontos.slice(0, max).join("").trim();
  return t.length > 0 ? t : null;
}
/** Nome/termo curto (ativo.nome, alias). */
export const sanitizarNome = (t, max = 120) => sanitizarTitulo(t, max);

const RASTREIO = /^(utm_[a-z0-9_]*|fbclid|gclid|mc_[a-z0-9_]*|mkt_tok|igshid|ref_src)$/i;
/**
 * URL canonica de noticia: https (ou http se `permitirHttp`), sem userinfo, ate 2048 caracteres, sem controles,
 * host que nao seja IP literal, sem parametros de rastreamento e sem fragmento. null se recusada.
 */
export function canonizarUrl(texto, { permitirHttp = false, hostsPermitidos } = {}) {
  if (typeof texto !== "string" || texto.length > 2048 || /[\u0000- \u007f-\u009f]/.test(texto)) return null;
  let u;
  try {
    u = new URL(texto.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && !(permitirHttp && u.protocol === "http:")) return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[") || !host.includes(".")) return null;
  if (hostsPermitidos && !hostsPermitidos.includes(host)) return null;
  u.hash = "";
  for (const k of [...u.searchParams.keys()]) if (RASTREIO.test(k)) u.searchParams.delete(k);
  const s = u.toString();
  return s.length <= 2048 ? s : null;
}
/** Veiculo = host (punycode ja vem do URL). Nunca um campo de texto livre da fonte (SEG-39). */
export function veiculoDoHost(urlCanonica) {
  try {
    return new URL(urlCanonica).hostname.replace(/^www\./, "").slice(0, 120);
  } catch {
    return null;
  }
}

const RE_CLASSE_ACAO = /\s+(pfd|on|pn[a-d]?|unt)$/i;
const RE_SOCIEDADE = /\s+s\s?[./]?\s?a\.?$/i;
/**
 * Formas de busca de uma razao social. A fonte de cotacoes devolve nomes como "Petroleo Brasileiro SA Pfd", que
 * nunca aparecem assim em documento ou titulo. Com nucleo de 2+ palavras vale o nucleo ("Petroleo Brasileiro");
 * com uma so palavra ("Vale") o nucleo e comum demais: exige o sufixo societario, nas grafias "S.A." e "SA".
 */
export function formasRazaoSocial(nome) {
  const semClasse = String(nome ?? "").trim().replace(RE_CLASSE_ACAO, "");
  const nucleo = semClasse.replace(RE_SOCIEDADE, "").trim();
  if (nucleo.split(/\s+/).length >= 2) return [nucleo];
  return nucleo && nucleo !== semClasse ? [`${nucleo} S.A.`, `${nucleo} SA`] : [semClasse];
}

/** Tokeniza para busca de termos: maiusculas sem acento, separadores viram espaco. */
export function normalizarBusca(t) {
  return String(t ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim();
}
