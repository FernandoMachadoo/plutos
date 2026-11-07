/** Leitura de CSV sem dependencias: decodificacao, separador e RFC 4180. */

export const LIMITE_BYTES = 1024 * 1024; // 1 MB
export const LIMITE_LINHAS = 2000;
/** Colunas do cabecalho (sem contar as vazias do fim, comuns em planilhas exportadas). O modelo tem 16. */
export const LIMITE_COLUNAS = 50;
/** Tamanho maximo de um nome de coluna devolvido ao navegador. */
export const LIMITE_NOME_COLUNA = 80;

/** Remove as celulas vazias do fim (";;;;" que o Excel acrescenta). */
export function semVaziasNoFim(celulas: readonly string[]): string[] {
  let fim = celulas.length;
  while (fim > 0 && (celulas[fim - 1] ?? "").trim() === "") fim--;
  return celulas.slice(0, fim);
}

export type Separador = ";" | ",";
export type Codificacao = "utf-8" | "windows-1252";

export type ResultadoDecodificacao =
  | { ok: true; texto: string; codificacao: Codificacao }
  | { ok: false; motivo: "binario" };

/**
 * UTF-8 (com ou sem BOM) estrito; se falhar, Windows-1252. Byte nulo = conteudo
 * binario (planilha .xlsx renomeada, PDF, UTF-16): recusa.
 */
export function decodificarArquivo(bytes: Uint8Array): ResultadoDecodificacao {
  if (bytes.includes(0)) return { ok: false, motivo: "binario" };
  try {
    // O BOM e removido pelo decodificador (ignoreBOM = false).
    const texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { ok: true, texto, codificacao: "utf-8" };
  } catch {
    return { ok: true, texto: new TextDecoder("windows-1252").decode(bytes), codificacao: "windows-1252" };
  }
}

/**
 * O separador mais frequente fora de aspas na primeira linha com conteudo (linhas em
 * branco e comentarios iniciados por # nao contam); empate = ponto e virgula.
 */
export function detectarSeparador(texto: string): Separador {
  let pontoVirgula = 0;
  let virgula = 0;
  let emAspas = false;
  let inicioDeLinha = true;
  let comentario = false;
  for (const c of texto) {
    if (comentario) {
      if (c === "\n" || c === "\r") {
        comentario = false;
        inicioDeLinha = true;
      }
      continue;
    }
    if (inicioDeLinha && c === "#") {
      comentario = true;
      continue;
    }
    if (c === '"') emAspas = !emAspas;
    else if (!emAspas) {
      if (c === "\n" || c === "\r") {
        if (pontoVirgula + virgula > 0) break;
        inicioDeLinha = true;
        continue;
      }
      if (c === ";") pontoVirgula++;
      else if (c === ",") virgula++;
    }
    if (c !== " " && c !== "\t") inicioDeLinha = false;
  }
  return virgula > pontoVirgula ? "," : ";";
}

export interface Registro {
  /** Numero (1-based) da linha do arquivo em que o registro comeca. */
  linha: number;
  celulas: string[];
}

export type ResultadoParse = { ok: true; registros: Registro[] } | { ok: false; motivo: "aspas-abertas"; linha: number };

/** RFC 4180: aspas duplas, "" como aspas literal, quebras de linha dentro de aspas, CRLF/LF/CR. */
export function parsearCsv(texto: string, separador: Separador): ResultadoParse {
  const registros: Registro[] = [];
  let celulas: string[] = [];
  let atual = "";
  let emAspas = false;
  let linha = 1;
  let inicio = 1;
  let abertaEm = 1;
  let temConteudo = false;

  const fecharCelula = () => {
    celulas.push(atual);
    atual = "";
  };
  const fecharRegistro = () => {
    fecharCelula();
    registros.push({ linha: inicio, celulas });
    celulas = [];
    temConteudo = false;
  };

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i] as string;
    if (emAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          atual += '"';
          i++;
        } else emAspas = false;
      } else {
        if (c === "\n") linha++;
        atual += c;
      }
      continue;
    }
    if (c === '"' && atual === "") {
      emAspas = true;
      abertaEm = linha;
      temConteudo = true;
    } else if (c === separador) {
      fecharCelula();
      temConteudo = true;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      if (temConteudo || atual !== "") fecharRegistro();
      else registros.push({ linha: inicio, celulas: [""] }); // linha em branco
      linha++;
      inicio = linha;
    } else {
      atual += c;
      temConteudo = true;
    }
  }
  if (emAspas) return { ok: false, motivo: "aspas-abertas", linha: abertaEm };
  if (temConteudo || atual !== "") fecharRegistro();
  return { ok: true, registros };
}
