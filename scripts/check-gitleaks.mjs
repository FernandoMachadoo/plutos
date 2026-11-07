// Executa o gitleaks sobre o repositorio (controle C-04/C-11), sempre com --redact
// (nunca imprime o valor encontrado) e usando .gitleaks.toml.
//   node scripts/check-gitleaks.mjs            historico git completo (gitleaks detect)
//   node scripts/check-gitleaks.mjs --staged   somente o que esta no indice (pre-commit)
// Falha fechada: gitleaks ausente, erro de execucao ou qualquer achado => exit != 0.
// O binario vem do PATH; no Windows (winget) o PATH so atualiza em sessoes novas, entao
// procura tambem em %LOCALAPPDATA%\Microsoft\WinGet\Packages\Gitleaks*.
import { existsSync, readdirSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Devolve o caminho do executavel do gitleaks ou null. `env` e `existe` sao injetaveis nos testes. */
export function localizarGitleaks(env = process.env, existe = existsSync, listar = readdirSync) {
  const nomes = process.platform === "win32" ? ["gitleaks.exe", "gitleaks.cmd", "gitleaks"] : ["gitleaks"];
  const pathVar = env.PATH ?? env.Path ?? "";
  for (const dir of pathVar.split(delimiter).filter(Boolean)) {
    for (const nome of nomes) {
      const candidato = join(dir, nome);
      if (existe(candidato)) return candidato;
    }
  }
  const local = env.LOCALAPPDATA;
  if (local) {
    const pacotes = join(local, "Microsoft", "WinGet", "Packages");
    try {
      for (const entrada of listar(pacotes)) {
        if (!/^Gitleaks/i.test(entrada)) continue;
        const exe = join(pacotes, entrada, "gitleaks.exe");
        if (existe(exe)) return exe;
      }
    } catch {
      // pasta inexistente: segue sem binario
    }
  }
  return null;
}

/** Monta os argumentos do gitleaks para cada modo. Sempre --redact e --no-banner. */
export function montarArgumentos(modo, raiz = RAIZ) {
  const comuns = ["--no-banner", "--redact", "--config", join(raiz, ".gitleaks.toml")];
  switch (modo) {
    case "staged":
      return ["git", "--pre-commit", "--staged", ...comuns, raiz];
    case "historico":
      return ["detect", ...comuns, "--source", raiz];
    default:
      throw new Error(`modo desconhecido: ${modo}`);
  }
}

export function modoDosArgumentos(argv) {
  if (argv.includes("--staged")) return "staged";
  return "historico";
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const binario = localizarGitleaks();
  if (!binario) {
    console.error(
      "check:gitleaks FALHOU: gitleaks nao encontrado (PATH ou winget). Instale-o (winget install Gitleaks.Gitleaks) e abra uma nova sessao do shell.",
    );
    process.exit(1);
  }
  const modo = modoDosArgumentos(process.argv.slice(2));
  const r = spawnSync(binario, montarArgumentos(modo), { stdio: "inherit", cwd: RAIZ });
  if (r.error || r.status === null) {
    console.error("check:gitleaks FALHOU: nao foi possivel executar o gitleaks.");
    process.exit(1);
  }
  if (r.status !== 0) {
    console.error(`check:gitleaks FALHOU (modo ${modo}): segredo possivel encontrado; valores ocultos por --redact.`);
    process.exit(r.status);
  }
  console.log(`check:gitleaks OK (modo ${modo}): nenhum segredo encontrado.`);
}
