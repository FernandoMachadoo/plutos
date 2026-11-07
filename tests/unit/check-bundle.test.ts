import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// @ts-expect-error modulo .mjs sem tipos
import { scanBundle } from "../../scripts/check-bundle.mjs";

const SCRIPT = fileURLToPath(new URL("../../scripts/check-bundle.mjs", import.meta.url));
const dirs: string[] = [];

/** Cria um diretorio .next sintetico (em tmp) com static/ e server/ e os arquivos dados. */
function tempNext(files: Record<string, string>, opts: { semStatic?: boolean; semServer?: boolean } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "plutos-bundle-"));
  dirs.push(root);
  if (!opts.semStatic) mkdirSync(join(root, "static"), { recursive: true });
  if (!opts.semServer) mkdirSync(join(root, "server"), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function runCli(nextDir: string) {
  return spawnSync(process.execPath, [SCRIPT, nextDir], { encoding: "utf8" });
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

// Literais sensiveis montados em tempo de execucao: o repositorio passa no check:secrets.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (role: string) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase-demo", role })}.assinatura-falsa`;
const SB_SECRET = ["sb_secret_", "abcdefghijklmnopqrstuv"].join("");
const NOME_PAPEL = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");
const PAPEL = ["service", "role"].join("_");
const dbUrl = (pass: string) => ["postgres", "://", "app", ":", pass, "@", "db.exemplo.com", ":5432/postgres"].join("");

describe("check:bundle", () => {
  it("passa em build limpo (exit 0) e informa a contagem varrida", () => {
    const next = tempNext({
      "static/chunks/app.js": 'console.log("ola");',
      "server/app/page.js": "export default function P(){return null}",
    });
    const r = runCli(next);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("2 arquivos");
  });

  it("aceita a chave anon (JWT role=anon) e a chave publicavel inlinadas", () => {
    const next = tempNext({
      "static/chunks/a.js": `const k="${fakeJwt("anon")}";const p="sb_publishable_abcdefghijklmnopqrstuv";`,
      "server/chunks/b.js": "x",
    });
    expect(runCli(next).status).toBe(0);
  });

  it("falha com JWT role=service_role no bundle do navegador, sem imprimir o valor", () => {
    const jwt = fakeJwt(PAPEL);
    const next = tempNext({ "static/chunks/a.js": `const k="${jwt}";`, "server/x.js": "x" });
    const r = runCli(next);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("static/chunks/a.js");
    expect(r.stderr).toContain("JWT com role=service_role");
    expect(r.stderr).not.toContain(jwt);
    expect(r.stdout).not.toContain(jwt);
  });

  it("falha com chave sb_secret_ no codigo do servidor, sem imprimir o valor", () => {
    const next = tempNext({ "static/a.js": "x", "server/chunks/ssr/b.js": `const k="${SB_SECRET}";` });
    const r = runCli(next);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("server/chunks/ssr/b.js");
    expect(r.stderr).toContain("sb_secret_");
    expect(r.stderr).not.toContain(SB_SECRET);
  });

  it("falha com string de conexao do banco com senha, sem imprimir a senha", () => {
    const url = dbUrl("senhaMuitoSecreta123");
    const next = tempNext({ "static/a.js": "x", "server/app/c.js": `const u="${url}";` });
    const r = runCli(next);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("string de conexao do banco");
    expect(r.stderr).not.toContain("senhaMuitoSecreta123");
  });

  it("aceita string de conexao com host local de desenvolvimento", () => {
    const local = ["postgres", "://", "postgres", ":", "postgres", "@", "127.0.0.1", ":54322/postgres"].join("");
    const next = tempNext({ "static/a.js": "x", "server/c.js": `const u="${local}";` });
    expect(runCli(next).status).toBe(0);
  });

  it("falha com o nome service_role ou SUPABASE_SERVICE_ROLE_KEY no bundle", () => {
    const a = runCli(tempNext({ "static/a.js": `process.env.${NOME_PAPEL}`, "server/x.js": "x" }));
    expect(a.status).toBe(1);
    expect(a.stderr).toContain("SUPABASE_SERVICE_ROLE");
    const b = runCli(tempNext({ "static/a.js": "x", "server/x.js": `const r="${PAPEL}";` }));
    expect(b.status).toBe(1);
    expect(b.stderr).toContain("service_role");
  });

  it("encontra segredo em subdiretorio profundo e em arquivo nao .js (html, json)", () => {
    const next = tempNext({
      "static/a.js": "x",
      "server/app/a/b/c/d/pagina.html": `<script>var k="${SB_SECRET}"</script>`,
      "server/manifest.json": `{"k":"${SB_SECRET}"}`,
    });
    const r = runCli(next);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("pagina.html");
    expect(r.stderr).toContain("manifest.json");
  });

  it("varre source map em static/ mas ignora source map em server/ (cita docs de bibliotecas)", () => {
    const semMapaPublico = tempNext({
      "static/a.js": "x",
      "server/chunks/b.js.map": `{"sourcesContent":["// use ${PAPEL} no servidor"]}`,
    });
    expect(runCli(semMapaPublico).status).toBe(0);
    const comMapaPublico = tempNext({
      "static/chunks/a.js.map": `{"sourcesContent":["const k='${SB_SECRET}'"]}`,
      "server/x.js": "x",
    });
    expect(runCli(comMapaPublico).status).toBe(1);
  });

  it("falha fechada quando static/ ou server/ nao existem (build nao executado)", () => {
    const semStatic = runCli(tempNext({ "server/a.js": "x" }, { semStatic: true }));
    expect(semStatic.status).toBe(1);
    expect(semStatic.stderr).toContain("static/");
    const semServer = runCli(tempNext({ "static/a.js": "x" }, { semServer: true }));
    expect(semServer.status).toBe(1);
    expect(semServer.stderr).toContain("server/");
    const inexistente = runCli(join(tmpdir(), "plutos-bundle-que-nao-existe"));
    expect(inexistente.status).toBe(1);
  });

  it("falha fechada quando os diretorios existem mas estao vazios", () => {
    const r = runCli(tempNext({}));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("nenhum arquivo varrido");
  });

  it("scanBundle devolve contagem e achados estruturados", () => {
    const next = tempNext({ "static/a.js": "x", "server/b.js": `k="${SB_SECRET}"` });
    const { findings, scanned } = scanBundle(next);
    expect(scanned).toBe(2);
    expect(findings).toHaveLength(1);
    expect(findings[0].file).toBe("server/b.js");
  });
});
