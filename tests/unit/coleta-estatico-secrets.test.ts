// Verificacoes ESTATICAS sobre o codigo dos coletores (SEG-21, 26, 46, 48, 56, 59, 64; CR-4) e o scanner de segredos
// estendido (SEG-45) com segredos SINTETICOS. Nenhuma chamada de rede, nenhum banco, nenhum arquivo de segredo real.
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error modulo .mjs sem tipos
import { scanText, scanProject, scanPorValor, carregarValoresLocais } from "../../scripts/check-secrets.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const SCRIPT = join(RAIZ, "scripts", "check-secrets.mjs");

function listar(dir: string, ext: RegExp, acc: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === ".next") continue;
      listar(p, ext, acc);
    } else if (ext.test(e.name)) acc.push(p);
  }
  return acc;
}
const arquivosJobs = listar(join(RAIZ, "jobs"), /\.mjs$/);
const rel = (p: string) => relative(RAIZ, p).split(sep).join("/");
const semComentarios = (txt: string) =>
  txt
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\/\/.*$/, "").replace(/\s\/\/\s.*$/, ""))
    .join("\n");

describe("codigo dos coletores - regras estaticas", () => {
  it("ha codigo para varrer", () => {
    expect(arquivosJobs.length).toBeGreaterThanOrEqual(20);
  });
  it("SEG-26: nunca SQL montado com template/concatenacao em query(); sempre parametros $n", () => {
    const problemas: string[] = [];
    for (const f of arquivosJobs) {
      const txt = readFileSync(f, "utf8");
      for (const m of txt.matchAll(/\.query\(\s*`([^`]*)`/g)) if (/\$\{/.test(m[1]!)) problemas.push(`${rel(f)}: template com interpolacao em query()`);
      for (const m of txt.matchAll(/\.query\(\s*(["'])(?:(?!\1).)*\1\s*\+/g)) problemas.push(`${rel(f)}: concatenacao em query() ${m[0].slice(0, 30)}`);
      for (const m of txt.matchAll(/\.query\(\s*([a-zA-Z_]\w*)\s*[,)]/g)) if (!["texto"].includes(m[1]!)) problemas.push(`${rel(f)}: query() com variavel ${m[1]}`);
    }
    expect(problemas).toEqual([]);
  });
  it("SEG-56: nada de npx, npm install/ci, eval, new Function nem child_process no caminho de execucao", () => {
    const proibido = /\bnpx\b|\bnpm\s+(install|ci|i)\b|(?<![.\w])eval\s*\(|new\s+Function\b|child_process|(?<![.\w])spawn(Sync)?\s*\(|(?<![.\w])exec(Sync|File)?\s*\(/;
    const achados = arquivosJobs.filter((f) => proibido.test(semComentarios(readFileSync(f, "utf8")))).map(rel);
    expect(achados).toEqual([]);
  });
  it("CR-4: sem docker, sem PowerShell, sem caminho literal do Windows no codigo", () => {
    const achados: string[] = [];
    for (const f of arquivosJobs) {
      const codigo = semComentarios(readFileSync(f, "utf8"));
      if (/docker|powershell|pwsh|schtasks/i.test(codigo)) achados.push(`${rel(f)}: docker/powershell`);
      if (/["'`][A-Za-z]:[\\/]/.test(codigo) || /%LOCALAPPDATA%|\\\\Users\\\\/i.test(codigo)) achados.push(`${rel(f)}: caminho do Windows`);
    }
    expect(achados).toEqual([]);
  });
  it("SEG-21: nenhum host da B3 em jobs/ (o COTAHIST nunca e baixado)", () => {
    const achados = arquivosJobs.filter((f) => /b3\.com\.br/i.test(readFileSync(f, "utf8"))).map(rel);
    expect(achados).toEqual([]);
  });
  it("SEG-59: o coletor nunca toca carteira, membro ou consentimento; nenhuma consulta cita membro_id", () => {
    const achados: string[] = [];
    for (const f of arquivosJobs) {
      const txt = readFileSync(f, "utf8");
      if (/membro_id/.test(txt)) achados.push(`${rel(f)}: membro_id`);
      if (/public\.(operacao|instrumento|importacao|preco_manual|mapeamento_csv|membro|consentimento|lista_acompanhamento|evento_seguranca)\b/.test(txt)) achados.push(`${rel(f)}: tabela da carteira`);
    }
    expect(achados).toEqual([]);
  });
  it("SEG-09: nenhum e-mail literal no codigo (contato so por PLUTOS_CONTATO)", () => {
    const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g;
    const achados: string[] = [];
    for (const f of arquivosJobs) for (const m of readFileSync(f, "utf8").matchAll(re)) achados.push(`${rel(f)}: ${m[0].replace(/^.*@/, "***@")}`);
    expect(achados).toEqual([]);
  });
  it("SEG-46: o app web nao importa jobs/ e jobs/ nao importa src/", () => {
    const src = listar(join(RAIZ, "src"), /\.(ts|tsx)$/);
    const doApp = src.filter((f) => /from\s+["'][^"']*\bjobs\//.test(readFileSync(f, "utf8")) || /BRAPI|DATABASE_URL_JOB/.test(readFileSync(f, "utf8"))).map(rel);
    expect(doApp).toEqual([]);
    const dosJobs = arquivosJobs.filter((f) => /from\s+["'](\.\.\/)+src\/|from\s+["']@\//.test(readFileSync(f, "utf8"))).map(rel);
    expect(dosJobs).toEqual([]);
  });
  it("SEG-01/SEG-21: cada fonte tem allowlist exata de hosts (sem curinga, sem IP, sem B3)", async () => {
    const { fontes } = await import("./coleta-api");
    for (const [id, def] of Object.entries(fontes.FONTES) as Array<[string, { hosts: string[]; base: string; maxBytes: number }]>) {
      expect(def.hosts.length, id).toBeGreaterThan(0);
      for (const h of def.hosts) expect(h, id).toMatch(/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/);
      for (const h of def.hosts) expect(h).not.toMatch(/\*|b3\.com\.br|^\d+\.\d+/);
      expect(new URL(def.base).protocol).toBe("https:");
      expect(def.maxBytes).toBeGreaterThan(0);
    }
  });
  it("comandos npm existem e apontam para jobs/", () => {
    const pkg = JSON.parse(readFileSync(join(RAIZ, "package.json"), "utf8"));
    for (const n of ["tick", "brapi", "series", "tesouro", "fundos", "noticias", "cotahist"]) {
      expect(pkg.scripts[`coleta:${n}`], n).toMatch(/^node jobs\/(tick|cli)\.mjs/);
    }
    expect(pkg.dependencies.pg).toMatch(/^\d+\.\d+\.\d+$/); // versao exata
  });
});

describe("SEG-48 - .gitignore cobre segredos, entrada, logs e backups", () => {
  const padroes = ["*.token", "*.cred", "segredos/", "entrada/", "[Cc][Oo][Tt][Aa][Hh][Ii][Ss][Tt]_*", "[Cc][Oo][Tt][Aa][Hh][Ii][Ss][Tt]*.[Tt][Xx][Tt]", "*.zip", "logs/", "backup/", ".env"];
  const gi = readFileSync(join(RAIZ, ".gitignore"), "utf8").split(/\r?\n/).map((l) => l.trim());
  it.each(padroes)("lista %s", (p) => {
    expect(gi).toContain(p);
  });
  it("git check-ignore confirma os caminhos tipicos (quando o git esta disponivel)", () => {
    const git = spawnSync("git", ["--version"], { encoding: "utf8" });
    if (git.status !== 0) return;
    const caminhos = ["segredos/brapi.token", "x/brapi.token", "entrada/COTAHIST_A2025.ZIP", "COTAHIST_A2025.TXT", "logs/coleta.log", "backup/dump.sql", "a/job_coleta.cred", "dados.zip"];
    for (const c of caminhos) {
      const r = spawnSync("git", ["check-ignore", "-q", "--no-index", c], { cwd: RAIZ });
      expect(r.status, c).toBe(0);
    }
    for (const c of ["cotahist_a2025.txt", "COTAHIST.A2025.TXT"]) {
      expect(spawnSync("git", ["check-ignore", "-q", "--no-index", c], { cwd: RAIZ }).status, c).toBe(0);
    }
    // SEC-P-02: o padrao dos dados nao pode esconder o codigo do importador
    for (const c of ["jobs/coletores/cotahist.mjs", "tests/unit/coleta-cotahist.test.ts"]) {
      expect(spawnSync("git", ["check-ignore", "-q", "--no-index", c], { cwd: RAIZ }).status, c).toBe(1);
    }
    const ls = spawnSync("git", ["ls-files"], { cwd: RAIZ, encoding: "utf8" });
    expect(ls.stdout.split("\n").filter((f) => /\.token$|\.cred$|COTAHIST|\.zip$|(^|\/)(segredos|entrada|logs|backup)\//.test(f))).toEqual([]);
  });
});

describe("SEG-64 - fixtures so com dados sinteticos", () => {
  it("testes de coletor nao contem prefixo de resposta real nem tickers/veiculos reais", () => {
    const testes = listar(join(RAIZ, "tests"), /\.(ts|json|csv|txt)$/).filter((f) => /coleta-/.test(f) || f.includes(`${sep}fixtures${sep}`));
    const proibido = /\{"results":\[\{"symbol"|\b(PETR[34]|VALE3|MGLU3|ITUB4|BBDC4|BBAS3|WEGE3|ABEV3)\b|InfoMoney|Money Times|Valor Econ[oô]mico|Folha de S|Estad[aã]o|Exame\b/;
    const achados = testes.filter((f) => !f.endsWith("coleta-estatico-secrets.test.ts") && proibido.test(readFileSync(f, "utf8"))).map(rel);
    expect(achados).toEqual([]);
  });
});

// ---------------------------------------------------------------- SEG-45
// valores montados em pedaco: o proprio repositorio e varrido por check:secrets e gitleaks
const TOKEN = ["tk", "SINTETICO", "9f8e7d6c5b4a"].join("-");
const nome = (...p: string[]) => p.join("_");
const temps: string[] = [];
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "plutos-seg45-"));
  temps.push(d);
  return d;
};

describe("SEG-45 - scanText reconhece tokens de fontes externas", () => {
  const acha = (t: string, opts = {}) => scanText(t, { names: false, ...opts }) as string[];
  it("NOME=valor literal de *_TOKEN, *_API_KEY, BRAPI_*, HGBRASIL_*", () => {
    for (const n of [nome("BRAPI", "TOKEN"), nome("MINHA", "FONTE", "TOKEN"), nome("OUTRA", "API", "KEY"), nome("BRAPI", "KEY"), nome("HGBRASIL", "CHAVE")]) {
      expect(acha(`${n}=${TOKEN}`), n).toContain("variavel sensivel com valor (NOME=valor)");
    }
    expect(acha(`${nome("DATABASE", "URL", "JOB")}=${TOKEN}`)).toContain("variavel sensivel com valor (NOME=valor)");
    expect(acha(`${nome("MINHA", "API", "KEY")}: ${TOKEN}`, { colon: true })).toContain("variavel sensivel com valor (NOME=valor)");
  });
  it("Authorization: Bearer <literal> (cabecalho, objeto JS e curl)", () => {
    const b = "Bear" + "er";
    expect(acha(`Authorization: ${b} ${TOKEN}`)).toContain("Authorization: Bearer com valor literal");
    expect(acha(`headers: { Authorization: "${b} ${TOKEN}" }`)).toContain("Authorization: Bearer com valor literal");
    expect(acha(`curl -H 'authorization: ${b} ${TOKEN}'`)).toContain("Authorization: Bearer com valor literal");
  });
  it("token/chave na query de URL", () => {
    for (const q of ["token", "apikey", "api_key", "key"]) {
      expect(acha(`https://api.exemplo.test/x?${q}=${TOKEN}`), q).toContain("token ou chave na query de URL");
      expect(acha(`https://api.exemplo.test/x?a=1&${q}=${TOKEN}`), q).toContain("token ou chave na query de URL");
    }
  });
  it("referencias, placeholders e variaveis nao contam como valor", () => {
    const b = "Bear" + "er";
    const limpos = [
      `${nome("BRAPI", "TOKEN")}=`,
      `${nome("BRAPI", "TOKEN")}=\${${nome("BRAPI", "TOKEN")}}`,
      `${nome("BRAPI", "TOKEN")}=$${nome("BRAPI", "TOKEN")}`,
      `${nome("BRAPI", "TOKEN")}=<seu-token>`,
      `const t = process.env.${nome("BRAPI", "TOKEN")};`,
      `Authorization: ${b} \${token}`,
      `Authorization: ${b} <token>`,
      `headers.Authorization = \`${b} \${segredo.revelar()}\``,
      "https://api.exemplo.test/x?token=${t}",
      "https://api.exemplo.test/x?token=<t>",
      "?key=curta",
      "Use um cabecalho Authorization com Bearer e o token da fonte.",
    ];
    for (const t of limpos) expect(acha(t), t).toEqual([]);
  });
  it("nome BRAPI_TOKEN no codigo do app web (src/) e proibido; em jobs/docs e permitido", () => {
    const projeto = tmp();
    mkdirSync(join(projeto, "src"));
    mkdirSync(join(projeto, "jobs"));
    mkdirSync(join(projeto, "docs"));
    writeFileSync(join(projeto, "src", "a.ts"), `const x = process.env.${nome("BRAPI", "TOKEN")};`);
    writeFileSync(join(projeto, "jobs", "a.mjs"), `const x = process.env.${nome("BRAPI", "TOKEN")};`);
    writeFileSync(join(projeto, "docs", "a.md"), `Defina ${nome("BRAPI", "TOKEN")} no ambiente.`);
    const f = scanProject(projeto) as Array<{ file: string; pattern: string }>;
    expect(f.map((x) => x.file)).toEqual(["src/a.ts"]);
  });
});

describe("SEG-45(d) - busca por VALOR (o valor nunca e impresso)", () => {
  const rodar = (raiz: string, env: Record<string, string>, args: string[] = []) =>
    spawnSync(process.execPath, [SCRIPT, raiz, ...args], { encoding: "utf8", env: { NODE_ENV: "test", PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "", ...env } });
  function cenario() {
    const dados = tmp();
    mkdirSync(join(dados, "segredos"));
    writeFileSync(join(dados, "segredos", "brapi.token"), `${TOKEN}\n`);
    const projeto = tmp();
    mkdirSync(join(projeto, "docs"));
    return { dados, projeto };
  }
  it("token sintetico plantado num arquivo faz o check falhar (sem imprimir o valor); removido, passa", () => {
    const { dados, projeto } = cenario();
    const arq = join(projeto, "docs", "nota.txt");
    writeFileSync(arq, `anotacao qualquer\nconst x = "${TOKEN}";\n`); // sem NOME=, sem Bearer: so a busca por valor acharia
    const r = rodar(projeto, { PLUTOS_DADOS_DIR: dados }, ["--local"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("docs/nota.txt");
    expect(r.stderr).toContain("valor de segredo local");
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
    rmSync(arq);
    const ok = rodar(projeto, { PLUTOS_DADOS_DIR: dados }, ["--local"]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain("OK");
  });
  it("tambem acha o valor da variavel de ambiente, em .next e em logs/", () => {
    const projeto = tmp();
    mkdirSync(join(projeto, ".next"));
    writeFileSync(join(projeto, ".next", "chunk.js"), `var a="${TOKEN}"`);
    const dados = tmp();
    const r = rodar(projeto, { PLUTOS_DADOS_DIR: dados, BRAPI_TOKEN: TOKEN }, ["--local"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(".next/chunk.js");
    expect(r.stdout + r.stderr).not.toContain(TOKEN);
    rmSync(join(projeto, ".next"), { recursive: true });
    mkdirSync(join(dados, "logs"));
    writeFileSync(join(dados, "logs", "coleta.log"), `{"msg":"${TOKEN}"}`);
    const r2 = rodar(projeto, { PLUTOS_DADOS_DIR: dados, BRAPI_TOKEN: TOKEN }, ["--local"]);
    expect(r2.status).toBe(1);
    expect(r2.stderr).toContain("logs/coleta.log");
    expect(r2.stdout + r2.stderr).not.toContain(TOKEN);
  });
  it("com raiz explicita e sem --local, o arquivo de segredo NAO e aberto (varredura de pastas de teste)", () => {
    const { dados, projeto } = cenario();
    writeFileSync(join(projeto, "docs", "nota.txt"), `const x = "${TOKEN}";`);
    expect(rodar(projeto, { PLUTOS_DADOS_DIR: dados }).status).toBe(0);
  });
  it("carregarValoresLocais le a senha da URL do banco e o token, ignorando valores curtos", () => {
    const dados = tmp();
    const senha = ["senha", "sintetica", "w3Z9q1"].join("-");
    const { valores } = carregarValoresLocais({ PLUTOS_DADOS_DIR: dados, BRAPI_TOKEN: TOKEN, DATABASE_URL_JOB: `postgres://job_coleta:${senha}@127.0.0.1:54322/postgres` });
    expect(valores).toEqual(expect.arrayContaining([TOKEN, senha]));
    expect(carregarValoresLocais({ PLUTOS_DADOS_DIR: dados }).valores).toEqual([]);
  });
  it("scanPorValor: diretorio ausente nao falha; arquivo ilegivel/grande e ignorado", () => {
    expect(scanPorValor(join(tmp(), "nao-existe"), [TOKEN], "x")).toEqual([]);
    expect(scanPorValor(tmp(), [], "x")).toEqual([]);
  });
});
