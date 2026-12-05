import { afterEach, describe, expect, it } from "vitest";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { fileURLToPath } from "node:url";
import { randomInt } from "node:crypto";
import { spawnSync } from "node:child_process";
// @ts-expect-error modulo .mjs sem tipos
import { localizarGitleaks, montarArgumentos, modoDosArgumentos } from "../../scripts/check-gitleaks.mjs";

const SCRIPT = fileURLToPath(new URL("../../scripts/check-gitleaks.mjs", import.meta.url));
const CONFIG = fileURLToPath(new URL("../../.gitleaks.toml", import.meta.url));
const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const binario: string | null = localizarGitleaks();

describe("check:gitleaks - localizar e montar argumentos", () => {
  it("acha o executavel no PATH", () => {
    const esperado = join("/opt/bin", process.platform === "win32" ? "gitleaks.exe" : "gitleaks");
    const achado = localizarGitleaks({ PATH: ["/x", "/opt/bin"].join(delimiter) }, (p: string) => p === esperado, () => []);
    expect(achado).toBe(esperado);
  });

  it("acha o pacote do winget em LOCALAPPDATA quando o PATH ainda nao atualizou", () => {
    const base = join("C:/Users/x/AppData/Local", "Microsoft", "WinGet", "Packages");
    const exe = join(base, "Gitleaks.Gitleaks_Microsoft.Winget.Source_8wekyb3d8bbwe", "gitleaks.exe");
    const achado = localizarGitleaks(
      { PATH: "", LOCALAPPDATA: "C:/Users/x/AppData/Local" },
      (p: string) => p === exe,
      () => ["Outro.Pacote", "Gitleaks.Gitleaks_Microsoft.Winget.Source_8wekyb3d8bbwe"],
    );
    expect(achado).toBe(exe);
  });

  it("devolve null quando nao existe (pasta ausente nao lanca)", () => {
    const achado = localizarGitleaks(
      { PATH: "/nada", LOCALAPPDATA: "C:/nada" },
      () => false,
      () => {
        throw new Error("ENOENT");
      },
    );
    expect(achado).toBeNull();
  });

  it("sempre monta --redact, --no-banner e a config do projeto", () => {
    for (const modo of ["historico", "staged"]) {
      const args: string[] = montarArgumentos(modo, "/repo");
      expect(args).toContain("--redact");
      expect(args).toContain("--no-banner");
      expect(args[args.indexOf("--config") + 1]).toMatch(/\.gitleaks\.toml$/);
    }
    expect(montarArgumentos("historico", "/repo")[0]).toBe("detect");
    expect(montarArgumentos("staged", "/repo")).toEqual(expect.arrayContaining(["git", "--pre-commit", "--staged"]));
    expect(() => montarArgumentos("outro", "/repo")).toThrow();
  });

  it("interpreta --staged e o padrao historico", () => {
    expect(modoDosArgumentos(["--staged"])).toBe("staged");
    expect(modoDosArgumentos([])).toBe("historico");
  });

  it("falha fechada (exit 1) quando o gitleaks nao esta instalado", () => {
    const r = spawnSync(process.execPath, [SCRIPT], {
      encoding: "utf8",
      env: { PATH: "", Path: "", LOCALAPPDATA: "", SystemRoot: process.env.SystemRoot ?? "" } as unknown as NodeJS.ProcessEnv,
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("gitleaks nao encontrado");
  });
});

// Integracao com o binario real e um repositorio git temporario. Sem o binario o bloco e
// pulado de forma visivel (skipped no relatorio do Vitest); o CI instala o gitleaks.
// git + binario externo: sob carga passa de 5 s. So o prazo e maior; as asseveracoes sao as mesmas.
describe.skipIf(!binario)("check:gitleaks - binario real", { timeout: 30_000 }, () => {
  const alfabeto = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  const aleatorio = (n: number) => Array.from({ length: n }, () => alfabeto[randomInt(alfabeto.length)]).join("");
  // Token no formato de PAT do GitHub, montado em runtime (nao existe no repositorio).
  const tokenFalso = () => ["gh", "p_", aleatorio(36)].join("");

  function repoTemporario(arquivos: Record<string, string>): string {
    const raiz = mkdtempSync(join(tmpdir(), "plutos-gitleaks-"));
    dirs.push(raiz);
    copyFileSync(CONFIG, join(raiz, ".gitleaks.toml"));
    const git = (...args: string[]) =>
      spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@teste.local", "-c", "commit.gpgsign=false", ...args], {
        cwd: raiz,
        encoding: "utf8",
      });
    git("init", "-q");
    for (const [nome, conteudo] of Object.entries(arquivos)) writeFileSync(join(raiz, nome), conteudo);
    git("add", "-A");
    expect(git("commit", "-q", "-m", "teste").status).toBe(0);
    return raiz;
  }

  const rodar = (raiz: string, modo: string) =>
    spawnSync(binario as string, montarArgumentos(modo, raiz), { encoding: "utf8", cwd: raiz });

  it("detecta segredo no historico e nao imprime o valor (--redact)", () => {
    const token = tokenFalso();
    const raiz = repoTemporario({ "config.txt": `token = ${token}\n` });
    const r = rodar(raiz, "historico");
    expect(r.status).toBe(1); // 1 = vazamento encontrado (erro de execucao seria outro codigo)
    expect(r.stdout + r.stderr).not.toContain(token);
  });

  it("passa em historico limpo", () => {
    const raiz = repoTemporario({ "leia.txt": "nada sensivel\n" });
    expect(rodar(raiz, "historico").status).toBe(0);
  });
});
