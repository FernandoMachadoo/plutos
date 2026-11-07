// SEC-004: o carregador de series so grava quando o Docker aponta para um daemon LOCAL. Contexto remoto
// (DOCKER_CONTEXT ou contexto ativo do CLI) e recusado antes de qualquer rede ou SQL. SEM rede e SEM Docker.
import { describe, expect, it } from "vitest";
// @ts-expect-error modulo .mjs sem tipos
import * as m from "../../scripts/carregar-series-bcb.mjs";

type Resp = { status: number; stdout: string; stderr: string };
type Chamada = { cmd: string; args: string[] };

const CONTEINER_OK = "true|public.ecr.aws/supabase/postgres:17.6\n";

/** Executor falso: `docker context inspect` devolve `endpoint`; `docker inspect` devolve o estado do contêiner. */
function docker(endpoint: string, ctxStatus = 0) {
  const chamadas: Chamada[] = [];
  const executar = (cmd: string, args: string[]): Resp => {
    chamadas.push({ cmd, args });
    if (args[0] === "context") return { status: ctxStatus, stdout: endpoint, stderr: "" };
    return { status: 0, stdout: CONTEINER_OK, stderr: "" };
  };
  return { chamadas, executar };
}
const checar = (env: Record<string, string>, d: ReturnType<typeof docker>) =>
  m.assegurarBancoLocal({ env, container: "supabase_db_plutos", executar: d.executar });

describe("assegurarBancoLocal: contexto do Docker (SEC-004)", () => {
  it.each([
    ["ssh", "ssh://usuario@servidor.exemplo.com"],
    ["tcp remoto", "tcp://10.0.0.5:2376"],
    ["tcp em loopback (conservador: so pipe/socket local)", "tcp://127.0.0.1:2375"],
    ["npipe falso dentro de URL remota", "https://npipe://evil.example"],
    ["vazio", ""],
  ])("recusa DOCKER_CONTEXT cujo endpoint e %s", (_nome, endpoint) => {
    const d = docker(`${endpoint}\n`);
    expect(() => checar({ DOCKER_CONTEXT: "remoto" }, d)).toThrow(/contexto do Docker/);
    // recusou antes de consultar o contêiner
    expect(d.chamadas.every((c) => c.args[0] === "context")).toBe(true);
  });

  it("recusa o contexto ATIVO do CLI quando DOCKER_CONTEXT nao esta definido e o endpoint e remoto", () => {
    const d = docker("ssh://dev@vps.exemplo.com\n");
    expect(() => checar({}, d)).toThrow(/nao e local/);
    // sem DOCKER_CONTEXT: inspeciona o contexto ativo (nenhum nome entre "inspect" e "--format")
    expect(d.chamadas[0]!.args).toEqual(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]);
  });

  it("com DOCKER_CONTEXT definido, inspeciona exatamente esse contexto", () => {
    const d = docker("npipe:////./pipe/docker_engine\n");
    checar({ DOCKER_CONTEXT: "default" }, d);
    expect(d.chamadas[0]!.args).toEqual(["context", "inspect", "default", "--format", "{{.Endpoints.docker.Host}}"]);
  });

  it("recusa quando nao consegue verificar o contexto (falha fechada)", () => {
    expect(() => checar({}, docker("", 1))).toThrow(/nao foi possivel verificar/);
    expect(() => checar({ DOCKER_CONTEXT: "x" }, docker("npipe:////./pipe/docker_engine\n", 1))).toThrow(/nao foi possivel verificar/);
  });

  it.each(["--host=ssh://x", "-H", "a b", "x;rm -rf /", "$(id)", "", "a".repeat(80), "../x"])(
    "recusa nome de contexto invalido sem chamar o Docker: %j",
    (nome) => {
      // string vazia equivale a "nao definido": nao deve lancar por nome, so seguir para o endpoint local
      const d = docker("npipe:////./pipe/docker_engine\n");
      if (nome === "") {
        expect(() => checar({ DOCKER_CONTEXT: nome }, d)).not.toThrow();
        return;
      }
      expect(() => checar({ DOCKER_CONTEXT: nome }, d)).toThrow(/nome invalido/);
      expect(d.chamadas).toHaveLength(0);
    },
  );

  it.each([
    ["default (Windows)", "default", "npipe:////./pipe/docker_engine"],
    ["desktop-linux (Windows)", "desktop-linux", "npipe:////./pipe/dockerDesktopLinuxEngine"],
    ["socket Unix", "default", "unix:///var/run/docker.sock"],
  ])("aceita contexto local %s e devolve o endpoint", (_n, nome, endpoint) => {
    const d = docker(`${endpoint}\n`);
    expect(checar({ DOCKER_CONTEXT: nome }, d)).toEqual({ endpoint });
  });

  it("a mensagem de erro nao repete o endpoint remoto (usuario e host)", () => {
    try {
      checar({ DOCKER_CONTEXT: "remoto" }, docker("ssh://usuario-secreto@host-secreto.exemplo.com\n"));
      throw new Error("deveria ter recusado");
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).not.toContain("usuario-secreto");
      expect(msg).not.toContain("host-secreto");
    }
  });

  it("DOCKER_HOST remoto continua recusado e prevalece sobre um contexto local", () => {
    const d = docker("npipe:////./pipe/docker_engine\n");
    expect(() => checar({ DOCKER_HOST: "ssh://dev@vps.exemplo.com", DOCKER_CONTEXT: "default" }, d)).toThrow(/DOCKER_HOST/);
    expect(d.chamadas).toHaveLength(0);
  });
});

describe("main: contexto remoto nao chega a rede nem a gravacao (SEC-004)", () => {
  it("recusa antes de qualquer fetch ou SQL", async () => {
    const d = docker("ssh://dev@vps.exemplo.com\n");
    const urls: string[] = [];
    const fetch = async (url: string) => {
      urls.push(url);
      return { ok: true, status: 200, json: async () => [] };
    };
    await expect(
      m.main(["--inicio", "2026-03-30", "--fim", "2026-05-08"], {
        env: { DOCKER_CONTEXT: "remoto" },
        fetch,
        executar: d.executar,
        hoje: "2026-05-08",
        log: () => {},
      }),
    ).rejects.toThrow(/nao e local/);
    expect(urls).toHaveLength(0);
    expect(d.chamadas.some((c) => c.args[0] === "exec")).toBe(false);
  });

  it("com contexto local registra o endpoint no log", async () => {
    const d = docker("npipe:////./pipe/dockerDesktopLinuxEngine\n");
    const logs: string[] = [];
    const fetch = async () => ({ ok: false, status: 400, json: async () => ({}) }); // aborta cedo, sem gravar
    await expect(
      m.main(["--inicio", "2026-03-30", "--fim", "2026-05-08", "--dry-run"], {
        env: {},
        fetch,
        executar: (cmd: string, args: string[], input?: string) =>
          input?.includes("from public.feriado") ? { status: 0, stdout: "2026-04-03\n", stderr: "" } : d.executar(cmd, args),
        hoje: "2026-05-08",
        log: (x: string) => logs.push(x),
      }),
    ).rejects.toThrow();
    expect(logs.join("\n")).toContain("Docker: npipe:////./pipe/dockerDesktopLinuxEngine");
  });
});
