// Segredo plugavel (CR-2). Duas fontes, na ordem: variavel de ambiente, depois arquivo em
// <PLUTOS_DADOS_DIR>/segredos/<arquivo>. O restante do codigo nunca sabe de onde o valor veio e nunca o imprime:
// o valor vive dentro de `Segredo`, que se mascara em toString/JSON/inspect e so entrega o texto em `revelar()`.
// Um adaptador futuro (DPAPI, GitHub Environment) entra implementando `lerSegredo` com a mesma assinatura.
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inspect } from "node:util";
import { ErroConfig } from "./erros.mjs";
import { resolverDentro } from "./arquivos.mjs";

const MAX_BYTES_SEGREDO = 4096;

export class Segredo {
  #valor;
  constructor(valor) {
    this.#valor = valor;
  }
  revelar() {
    return this.#valor;
  }
  toString() {
    return "[segredo]";
  }
  toJSON() {
    return "[segredo]";
  }
  [inspect.custom]() {
    return "[segredo]";
  }
}

/** Catalogo dos segredos conhecidos: nome logico -> variavel de ambiente e arquivo. */
export const SEGREDOS = Object.freeze({
  brapi: Object.freeze({ env: "BRAPI_TOKEN", arquivo: "brapi.token" }),
  banco: Object.freeze({ env: "DATABASE_URL_JOB", arquivo: "job_coleta.url" }),
});

function textoValido(texto) {
  const t = texto.replace(/^\uFEFF/, "").trim();
  if (t.length < 8 || t.length > MAX_BYTES_SEGREDO || /[\r\n\0]/.test(t)) return null;
  return t;
}

/**
 * Le um segredo. Devolve `Segredo` ou null se nao configurado. Lanca ErroConfig se o arquivo existe mas e invalido
 * (link simbolico, grande demais, varias linhas) - falha fechada, sem ecoar o conteudo.
 * `fs` e injetavel: os testes usam diretorios temporarios e valores SINTETICOS (nunca o arquivo real).
 */
export function lerSegredo(nome, { env = process.env, dadosDir, fs = { lstatSync, readFileSync } } = {}) {
  const def = SEGREDOS[nome];
  if (!def) throw new ErroConfig(`segredo desconhecido: ${nome}`);
  const daEnv = env[def.env];
  if (typeof daEnv === "string" && daEnv.trim() !== "") {
    const t = textoValido(daEnv);
    if (t === null) throw new ErroConfig(`variavel ${def.env} invalida`);
    return new Segredo(t);
  }
  if (!dadosDir) return null;
  let caminho;
  try {
    caminho = resolverDentro(dadosDir, join("segredos", def.arquivo), { fs });
  } catch {
    // resolverDentro so falha com link simbolico/juncao ou caminho fora da raiz: falha fechada, nunca "nao configurado"
    throw new ErroConfig(`arquivo de segredo ${def.arquivo} invalido`);
  }
  let st;
  try {
    st = fs.lstatSync(caminho);
  } catch {
    return null; // arquivo ausente: segredo nao configurado
  }
  if (!st.isFile() || st.size > MAX_BYTES_SEGREDO) throw new ErroConfig(`arquivo de segredo ${def.arquivo} invalido`);
  const t = textoValido(fs.readFileSync(caminho, "utf8"));
  if (t === null) throw new ErroConfig(`arquivo de segredo ${def.arquivo} invalido`);
  return new Segredo(t);
}
