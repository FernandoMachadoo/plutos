// Acesso a arquivos por UMA funcao (SEG-17): resolve, confere prefixo, recusa link simbolico, juncao e
// reparse point, fluxos alternativos do NTFS ("nome:stream") e caminho absoluto. Nada de caminho do Windows no
// codigo: a raiz vem de PLUTOS_DADOS_DIR (ou do padrao por plataforma, em config.mjs).
import { lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { ErroColeta, ErroConfig } from "./erros.mjs";

const NOMES_RESERVADOS_WIN = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Raiz padrao dos dados de execucao, FORA do repositorio e do OneDrive (plano 3.9). */
export function raizDadosPadrao(env = process.env, plataforma = process.platform) {
  if (env.PLUTOS_DADOS_DIR && env.PLUTOS_DADOS_DIR.trim() !== "") return env.PLUTOS_DADOS_DIR.trim();
  if (plataforma === "win32") {
    const local = env.LOCALAPPDATA;
    if (local) return join(local, "PLUTOS");
    return join(homedir(), "AppData", "Local", "PLUTOS");
  }
  return join(env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "plutos");
}

function componentesSeguros(relativo) {
  if (typeof relativo !== "string" || relativo === "" || relativo.includes("\0")) return null;
  if (isAbsolute(relativo) || /^[A-Za-z]:/.test(relativo) || relativo.startsWith("\\") || relativo.startsWith("/")) return null;
  const partes = relativo.split(/[\\/]+/).filter(Boolean);
  if (partes.length === 0) return null;
  for (const p of partes) {
    if (p === ".." || p === "." || p.includes(":") || NOMES_RESERVADOS_WIN.test(p) || /[<>"|?*]/.test(p) || /[. ]$/.test(p)) return null;
  }
  return partes;
}

/**
 * Resolve `relativo` dentro de `raiz`. Lanca ErroColeta('arquivo_invalido') se escapar da raiz ou passar por link.
 * Ainda nao exige que o arquivo exista. `fs` injetavel para testes.
 */
export function resolverDentro(raiz, relativo, { fs = { lstatSync, realpathSync } } = {}) {
  const partes = componentesSeguros(relativo);
  if (!partes) throw new ErroColeta("arquivo_invalido");
  const base = resolve(raiz);
  let atual = base;
  for (const p of partes) {
    atual = join(atual, p);
    let st;
    try {
      st = fs.lstatSync(atual);
    } catch {
      break; // nao existe daqui para frente: nada a inspecionar
    }
    if (st.isSymbolicLink()) throw new ErroColeta("arquivo_invalido"); // symlink, juncao e reparse point do Windows
  }
  const alvo = resolve(base, ...partes);
  if (!alvo.startsWith(base + sep)) throw new ErroColeta("arquivo_invalido");
  try {
    const real = fs.realpathSync(alvo);
    const raizReal = fs.realpathSync(base);
    if (!real.startsWith(raizReal + sep)) throw new ErroColeta("arquivo_invalido");
  } catch (e) {
    if (e instanceof ErroColeta) throw e;
    // alvo (ou raiz) ainda nao existe: tudo bem, o prefixo lexico ja foi conferido
  }
  return alvo;
}

function dentroDe(pai, filho) {
  const a = resolve(pai).toLowerCase();
  const b = resolve(filho).toLowerCase();
  return b === a || b.startsWith(a + sep);
}

/**
 * A raiz dos dados nao pode estar no repositorio nem em pasta sincronizada pelo OneDrive (AC-13). Se existir,
 * nao pode ser link/juncao. Se nao existir, tudo bem (CR-3: o job funciona com disco vazio).
 */
export function validarRaizDados(raiz, { repoRaiz, env = process.env, fs = { lstatSync, realpathSync } } = {}) {
  if (typeof raiz !== "string" || raiz.trim() === "" || !isAbsolute(raiz)) {
    throw new ErroConfig("PLUTOS_DADOS_DIR deve ser um caminho absoluto");
  }
  const candidatos = [resolve(raiz)];
  try {
    candidatos.push(fs.realpathSync(raiz));
  } catch {
    // ausente
  }
  const proibidos = [repoRaiz, env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].filter(Boolean);
  for (const c of candidatos) {
    for (const p of proibidos) {
      if (dentroDe(p, c)) throw new ErroConfig("PLUTOS_DADOS_DIR nao pode ficar no repositorio nem em pasta do OneDrive");
    }
  }
  try {
    if (fs.lstatSync(raiz).isSymbolicLink()) throw new ErroConfig("PLUTOS_DADOS_DIR nao pode ser link ou juncao");
  } catch (e) {
    if (e instanceof ErroConfig) throw e;
  }
  return resolve(raiz);
}
