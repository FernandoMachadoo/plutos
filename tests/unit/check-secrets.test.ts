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

// Os literais sensiveis sao montados em tempo de execucao para que o proprio
// repositorio passe no check:secrets.
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const fakeJwt = (role: string) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase-demo", role })}.assinatura-falsa`;
const NOME_CHAVE_SECRETA = ["SUPABASE", "SECRET", "KEY"].join("_");
const NOME_CHAVE_PAPEL = ["SUPABASE", "SERVICE", "ROLE", "KEY"].join("_");
const SB_SECRET = ["sb_secret_", "abcdefghijklmnopqrstuv"].join("");
const dbUrl = (pass: string, host = "db.exemplo.com") =>
  ["postgres", "://", "usuario", ":", pass, "@", host, ":5432/postgres"].join("");

describe("check:secrets - app web (comportamento original)", () => {
  it("passa em projeto limpo (exit 0)", () => {
    const root = tempProject({ "src/app/page.tsx": "export default function P(){return null}" });
    const r = runCli(root);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("OK");
  });

  it("falha quando SUPABASE_SERVICE_ROLE aparece no codigo (exit 1)", () => {
    const root = tempProject({ "src/server/x.ts": `const k = process.env.${NOME_CHAVE_PAPEL};` });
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

  it("falha em chave sb_secret_ no formato novo, sem imprimir o valor", () => {
    const root = tempProject({ "src/a.ts": `const k = "${SB_SECRET}";` });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).not.toContain(SB_SECRET);
  });

  it("nao acusa JWT com role=anon (falso positivo da chave publica)", () => {
    expect(scanText(`const k = "${fakeJwt("anon")}";`)).toEqual([]);
  });
});

describe("check:secrets - R-02: arquivos .env* (filtro pelo nome, nao pela extensao)", () => {
  it(".env.example com valor de variavel sensivel falha (antes passava em silencio)", () => {
    const root = tempProject({ ".env.example": `${NOME_CHAVE_PAPEL}=valor-qualquer-123\n` });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(".env.example");
    expect(r.stderr).not.toContain("valor-qualquer-123");
  });

  it(".env.example com a variavel SUPABASE_SECRET_KEY preenchida falha", () => {
    const root = tempProject({ ".env.example": `${NOME_CHAVE_SECRETA}=algum-valor\n` });
    expect(runCli(root).status).toBe(1);
  });

  it.each([".env.local", ".env.production", ".env.development.local", ".env"])(
    "%s com chave sb_secret_ falha",
    (nome) => {
      const root = tempProject({ [nome]: `X=${SB_SECRET}\n` });
      const r = runCli(root);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(nome);
    },
  );

  it(".env.example com JWT service_role falha", () => {
    const root = tempProject({ ".env.example": `K=${fakeJwt("service_role")}\n` });
    expect(runCli(root).status).toBe(1);
  });

  it("falso positivo: .env.example com a chave anon (JWT role=anon) passa", () => {
    const root = tempProject({
      ".env.example": `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321\nNEXT_PUBLIC_SUPABASE_ANON_KEY=${fakeJwt("anon")}\n`,
    });
    expect(runCli(root).status).toBe(0);
  });

  it("falso positivo: .env.example com so NOMES de variaveis sensiveis, sem valor, passa", () => {
    const root = tempProject({
      ".env.example": [
        "# a chave service_role NAO vai para o app web",
        `${NOME_CHAVE_SECRETA}=`,
        `${NOME_CHAVE_PAPEL}=`,
        "NEXT_PUBLIC_SUPABASE_URL=",
        "",
      ].join("\n"),
    });
    const r = runCli(root);
    expect(r.status).toBe(0);
  });

  it("NOME= vazio nao captura a linha seguinte como valor", () => {
    expect(scanText(`${NOME_CHAVE_SECRETA}=\nNEXT_PUBLIC_SUPABASE_URL=abc\n`, { names: false })).toEqual([]);
  });
});

describe("check:secrets - R-02: nomes novos no app web", () => {
  it("falha com SUPABASE_SECRET_KEY no codigo do app", () => {
    const root = tempProject({ "src/server/x.ts": `const k = process.env.${NOME_CHAVE_SECRETA};` });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("SUPABASE_SECRET_KEY");
  });

  it("falha com nome *_SERVICE_KEY e com DATABASE_URL no codigo do app", () => {
    expect(scanText("const a = process.env.SUPABASE_SERVICE_KEY;")).toContain("SERVICE_KEY");
    expect(scanText("const a = process.env.DATABASE_URL;")).toContain("SUPABASE_DB_PASSWORD / DATABASE_URL");
  });

  it("extensao nao importa: .mts, .cts e .toml no app tambem sao varridos", () => {
    for (const nome of ["src/a.mts", "src/b.cts", "src/c.toml", "src/d.xyz"]) {
      const root = tempProject({ [nome]: `x = "${SB_SECRET}"` });
      expect(runCli(root).status, nome).toBe(1);
    }
  });
});

describe("check:secrets - R-02: string de conexao do banco", () => {
  it("falha com usuario:senha@host em src, README, jobs, .github e docs", () => {
    for (const nome of ["src/db.ts", "README.md", "jobs/run.ts", ".github/workflows/ci.yml", "docs/ops.md"]) {
      const url = dbUrl("S3nhaReal");
      const root = tempProject({ [nome]: `url: ${url}\n` });
      const r = runCli(root);
      expect(r.status, nome).toBe(1);
      expect(r.stderr).not.toContain("S3nhaReal");
    }
  });

  it("falha com DATABASE_URL preenchida mesmo sem credencial reconhecivel na URL", () => {
    const root = tempProject({ "jobs/.env": `${["DATABASE", "URL"].join("_")}=algum-valor\n` });
    expect(runCli(root).status).toBe(1);
  });

  it("falso positivo: referencias e host local de desenvolvimento passam", () => {
    const root = tempProject({
      "README.md": [
        `Use ${dbUrl("$SENHA")}`,
        `ou ${dbUrl("${SENHA}")}`,
        `ou ${dbUrl("<senha>")}`,
        `local: ${dbUrl("postgres", "127.0.0.1")}`,
      ].join("\n"),
    });
    expect(runCli(root).status).toBe(0);
  });
});

describe("check:secrets - F-05: placeholders reais e diretorios ignorados", () => {
  it("falha com senha literal URL-encoded (comeca com %)", () => {
    for (const senha of ["%23abc", "%40Segredo1", "%s3nha"]) {
      const url = dbUrl(senha, "host.exemplo");
      expect(scanText(`url: ${url}`, { names: false }), senha).toContain(
        "string de conexao do banco com senha embutida",
      );
      const root = tempProject({ "docs/ops.md": `url: ${url}\n` });
      const r = runCli(root);
      expect(r.status, senha).toBe(1);
      expect(r.stderr).not.toContain(senha);
    }
  });

  it("falha com senha que apenas comeca como placeholder ({abc, <abc, $1x, $)", () => {
    for (const senha of ["{abc123", "<abc123", "$1x2y", "$"]) {
      expect(scanText(dbUrl(senha, "host.exemplo"), { names: false }), senha).not.toEqual([]);
    }
  });

  it("regressao: placeholders legitimos continuam passando", () => {
    const refs = ["$SENHA", "${SENHA}", "${SENHA:-x}", "<senha>", "${{ secrets.DB_PASS }}"];
    for (const ref of refs) {
      expect(scanText(dbUrl(ref, "host.exemplo"), { names: false }), ref).toEqual([]);
    }
  });

  it("falha com segredo em coverage/ e out/ aninhados (nao na raiz)", () => {
    for (const nome of ["jobs/out/config.ts", "src/coverage/x.ts", "supabase/out/seed.sql", "docs/node_modules/a.md"]) {
      const root = tempProject({ [nome]: `k = "${SB_SECRET}"` });
      expect(runCli(root).status, nome).toBe(1);
    }
  });

  it("regressao: coverage/ e out/ na raiz continuam ignorados", () => {
    const root = tempProject({
      "coverage/lcov.info": `k = "${SB_SECRET}"`,
      "out/index.js": `k = "${SB_SECRET}"`,
    });
    expect(scanProject(root)).toEqual([]);
  });
});

describe("check:secrets - R-02: valores em jobs/, .github/ e docs; nomes permitidos fora do app", () => {
  it("falha com valor real de chave em jobs/, .github/ e docs/", () => {
    for (const nome of ["jobs/lib/client.ts", ".github/workflows/x.yml", "docs/guia.md", "tests/x.ts", "scripts/y.mjs"]) {
      const root = tempProject({ [nome]: `k = "${SB_SECRET}"` });
      expect(runCli(root).status, nome).toBe(1);
    }
  });

  it("falha com JWT service_role em README", () => {
    const root = tempProject({ "README.md": `chave: ${fakeJwt("service_role")}` });
    expect(runCli(root).status).toBe(1);
  });

  it("passa: jobs/ e supabase/ citam so NOMES (referencia a segredo do GitHub, grants)", () => {
    const root = tempProject({
      "jobs/lib/client.ts": `process.env.${NOME_CHAVE_SECRETA}`,
      "supabase/migrations/x.sql": "revoke all from service_role;",
      ".github/workflows/job.yml": `env:\n  ${NOME_CHAVE_SECRETA}: \${{ secrets.${NOME_CHAVE_SECRETA} }}\n`,
      "src/ok.ts": "export const a = 1;",
    });
    expect(scanProject(root)).toEqual([]);
  });

  it("passa: README e docs com o NOME da variavel, sem valor", () => {
    const root = tempProject({
      "README.md": `Defina ${NOME_CHAVE_SECRETA} apenas nos segredos do GitHub.\n${NOME_CHAVE_PAPEL}=\n`,
      "docs/ops.md": `O papel service_role e usado so pelos jobs (${NOME_CHAVE_SECRETA}).`,
    });
    expect(scanProject(root)).toEqual([]);
  });

  it("ignora node_modules, .git e .next", () => {
    const root = tempProject({
      "node_modules/pkg/index.js": `k = "${SB_SECRET}"`,
      ".git/config": `k = "${SB_SECRET}"`,
      ".next/static/a.js": `k = "${SB_SECRET}"`,
    });
    expect(scanProject(root)).toEqual([]);
  });
});

describe("check:secrets - R-02: falha fechada", () => {
  it("arquivo acima de 2 MB e reportado como NAO varrido e causa exit 1 com aviso", () => {
    const root = tempProject({ "src/grande.ts": "a".repeat(2 * 1024 * 1024 + 1) });
    const r = runCli(root);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src/grande.ts");
    expect(r.stderr).toContain("NAO varrido");
    expect(r.stderr).toContain("AVISO");
  });

  it("arquivo de exatamente 2 MB ainda e varrido", () => {
    const root = tempProject({ "src/limite.ts": "a".repeat(2 * 1024 * 1024) });
    expect(runCli(root).status).toBe(0);
  });

  it("segredo em arquivo de 1 MB logo apos o limite de texto e encontrado", () => {
    const root = tempProject({ "src/meio.ts": `${"a".repeat(1024 * 1024)}\n"${SB_SECRET}"` });
    expect(runCli(root).status).toBe(1);
  });
});
