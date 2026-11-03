import { describe, expect, it, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// @ts-expect-error modulo .mjs sem tipos
import { scanText, scanProject } from "../../scripts/check-secrets.mjs";

const SCRIPT = fileURLToPath(new URL("../../scripts/check-secrets.mjs", import.meta.url));
const dirs: string[] = [];

function tempProject(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "plutos-secrets-"));
  dirs.push(root);
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

function runCli(root: string) {
  return spawnSync(process.execPath, [SCRIPT, root], { encoding: "utf8" });
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const fakeJwt = (role: string) => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase-demo", role })}.assinatura-falsa`;
};

describe("check:secrets", () => {
  it("passa em projeto limpo (exit 0)", () => {
    const root = tempProject({ "src/app/page.tsx": "export default function P(){return null}" });
    const r = runCli(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("OK");
  });

  it("falha quando SUPABASE_SERVICE_ROLE aparece no codigo (exit 1)", () => {
    const root = tempProject({ "src/server/x.ts": "const k = process.env.SUPABASE_SERVICE_ROLE_KEY;" });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src");
    expect(r.stderr).toContain("SUPABASE_SERVICE_ROLE");
  });

  it("falha quando um JWT com role=service_role esta no codigo, sem imprimir o valor", () => {
    const jwt = fakeJwt("service_role");
    const root = tempProject({ "src/lib/c.ts": `const k = "${jwt}";` });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain(jwt);
  });

  it("falha quando o padrao esta na configuracao da web (next.config.ts)", () => {
    const root = tempProject({ "next.config.ts": "export default { env: { a: 'service_role' } };" });
    expect(runCli(root).status).toBe(1);
  });

  it("falha em chave sb_secret_ no formato novo", () => {
    const root = tempProject({ "src/a.ts": `const k = "${"sb_secret_"}${"abcdefghijklmnopqrstuv"}";` });
    expect(runCli(root).status).toBe(1);
  });

  it("nao acusa JWT com role=anon (chave publica)", () => {
    expect(scanText(`const k = "${fakeJwt("anon")}";`)).toEqual([]);
  });

  it("ignora jobs/ e supabase/ (fora do app web)", () => {
    const root = tempProject({
      "jobs/lib/client.ts": "process.env.SUPABASE_SERVICE_ROLE_KEY",
      "supabase/migrations/x.sql": "revoke all from service_role;",
      "src/ok.ts": "export const a = 1;",
    });
    expect(scanProject(root)).toEqual([]);
  });
});
