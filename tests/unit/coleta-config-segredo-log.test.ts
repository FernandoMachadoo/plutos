// Configuracao por variaveis (CR-1), guardas de ambiente (SEG-05, SEG-54), segredo plugavel (CR-2), acesso a
// arquivos (SEG-17), logger com redacao (SEG-43) e resumos de erro (SEG-44). Segredos SINTETICOS; o arquivo real
// de segredo nunca e lido: todo teste usa diretorios temporarios.
import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { arquivos, config, erros, logger as loggerMod, segredo } from "./coleta-api";

const temps: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "plutos-cfg-"));
  temps.push(d);
  return d;
};
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});
// valores sinteticos montados em pedaco (o repositorio e varrido por gitleaks)
const TOKEN = ["brapi", "sintetico", "A1b2C3d4E5"].join("-");
const SENHA = ["senha", "sintetica", "Z9y8X7w6"].join("-");
const urlBanco = (usuario = "job_coleta", host = "127.0.0.1", extra = "") => ["postgres", "://", usuario, ":", SENHA, "@", host, ":54322/postgres", extra].join("");

describe("SEG-05 - ambiente inseguro e recusado antes de qualquer coisa", () => {
  const casos: Array<[string, Record<string, string>]> = [
    ["TLS desligado", { NODE_TLS_REJECT_UNAUTHORIZED: "0" }],
    ["parser HTTP inseguro", { NODE_OPTIONS: "--max-old-space-size=100 --insecure-http-parser" }],
    ["HTTPS_PROXY", { HTTPS_PROXY: "http://127.0.0.1:8888" }],
    ["http_proxy minusculo", { http_proxy: "http://127.0.0.1:8888" }],
    ["ALL_PROXY", { ALL_PROXY: "socks5://127.0.0.1:1080" }],
    ["usuario do banco por ambiente (SEG-54)", { PLUTOS_DB_USER: "postgres" }],
    ["PGUSER", { PGUSER: "postgres" }],
    ["PGHOST", { PGHOST: "10.0.0.5" }],
    ["PGPASSWORD", { PGPASSWORD: "x" }],
  ];
  it.each(casos)("%s", (_nome, env) => {
    expect(() => config.verificarAmbienteSeguro(env)).toThrowError(erros.ErroConfig);
    expect(() => config.carregarConfig({ DATABASE_URL_JOB: urlBanco(), ...env }, { exigirBanco: true })).toThrowError(erros.ErroConfig);
  });
  it("ambiente limpo passa", () => {
    expect(() => config.verificarAmbienteSeguro({})).not.toThrow();
  });
});

describe("configuracao (CR-1) e URL do banco (SEG-54)", () => {
  it("so aceita o papel job_coleta", () => {
    expect(() => config.parseUrlBanco(urlBanco("postgres"), "local")).toThrow(/job_coleta/);
    expect(() => config.parseUrlBanco(urlBanco("service_role"), "local")).toThrow();
    expect(config.parseUrlBanco(urlBanco(), "local")).toMatchObject({ user: "job_coleta", host: "127.0.0.1", port: 54322, ssl: false });
  });
  it("usuario do pooler (papel.<referencia>) so vale no modo nuvem e so para job_coleta", () => {
    const ref = "abcdefghij".repeat(2);
    const url = (u: string) => urlBanco(u, "pooler.exemplo.test", "?sslmode=require");
    expect(config.parseUrlBanco(url(`job_coleta.${ref}`), "nuvem").user).toBe(`job_coleta.${ref}`);
    expect(() => config.parseUrlBanco(urlBanco(`job_coleta.${ref}`), "local")).toThrow(/job_coleta/);
    for (const u of [`postgres.${ref}`, `service_role.${ref}`, "job_coleta.curto", `job_coleta.${ref}.x`]) {
      expect(() => config.parseUrlBanco(url(u), "nuvem"), u).toThrow(/job_coleta/);
    }
  });
  it("exige senha e esquema postgres", () => {
    expect(() => config.parseUrlBanco("postgres://job_coleta@127.0.0.1/postgres", "local")).toThrow();
    expect(() => config.parseUrlBanco("mysql://job_coleta:abcdefgh@127.0.0.1/x", "local")).toThrow();
    expect(() => config.parseUrlBanco("nao e url", "local")).toThrow();
  });
  it("modo local recusa host remoto; modo nuvem exige TLS verificado", () => {
    expect(() => config.parseUrlBanco(urlBanco("job_coleta", "db.exemplo.test"), "local")).toThrow(/127\.0\.0\.1/);
    const nuvem = config.parseUrlBanco(urlBanco("job_coleta", "pooler.exemplo.test", "?sslmode=require"), "nuvem");
    expect(nuvem.ssl).toMatchObject({ rejectUnauthorized: true });
    expect(() => config.parseUrlBanco(urlBanco("job_coleta", "pooler.exemplo.test", "?sslmode=disable"), "nuvem")).toThrow(/TLS/);
  });
  it("PLUTOS_MODO, PLUTOS_FUSO e nivel de log validados", () => {
    const base = { DATABASE_URL_JOB: urlBanco(), PLUTOS_DADOS_DIR: tmp() };
    expect(() => config.carregarConfig({ ...base, PLUTOS_MODO: "producao" })).toThrow();
    expect(() => config.carregarConfig({ ...base, PLUTOS_FUSO: "UTC" })).toThrow();
    expect(() => config.carregarConfig({ ...base, PLUTOS_LOG_NIVEL: "tudo" })).toThrow();
    expect(() => config.carregarConfig({ ...base, PLUTOS_CONTATO: "nao-e-email" })).toThrow();
    const ok = config.carregarConfig({ ...base, PLUTOS_CONTATO: "alias@exemplo.test" });
    expect(ok).toMatchObject({ modo: "local", fuso: "America/Sao_Paulo", contato: "alias@exemplo.test", cotahistAtivo: false });
  });
  it("sem DATABASE_URL_JOB a configuracao falha (so --dry-run de ambiente poderia dispensar)", () => {
    expect(() => config.carregarConfig({ PLUTOS_DADOS_DIR: tmp() }, { exigirBanco: true })).toThrow(/DATABASE_URL_JOB/);
    expect(config.carregarConfig({ PLUTOS_DADOS_DIR: tmp() }, { exigirBanco: false }).banco).toBeNull();
  });
  it("o importador do COTAHIST so liga com PLUTOS_COTAHIST_ATIVO=1", () => {
    const base = { DATABASE_URL_JOB: urlBanco(), PLUTOS_DADOS_DIR: tmp() };
    expect(config.carregarConfig({ ...base, PLUTOS_COTAHIST_ATIVO: "true" }).cotahistAtivo).toBe(false);
    expect(config.carregarConfig({ ...base, PLUTOS_COTAHIST_ATIVO: "1" }).cotahistAtivo).toBe(true);
  });
});

describe("AC-13 / SEG-17 - diretorio de dados", () => {
  it("padrao: %LOCALAPPDATA%\\PLUTOS no Windows e XDG no resto, sem caminho literal no codigo", () => {
    expect(arquivos.raizDadosPadrao({ LOCALAPPDATA: "C:\\Users\\x\\AppData\\Local" }, "win32")).toMatch(/PLUTOS$/);
    expect(arquivos.raizDadosPadrao({ XDG_DATA_HOME: "/data" }, "linux").replace(/\\/g, "/")).toBe("/data/plutos");
    expect(arquivos.raizDadosPadrao({ PLUTOS_DADOS_DIR: "/x/y" }, "win32")).toBe("/x/y");
  });
  it("recusa raiz dentro do repositorio ou do OneDrive; aceita inexistente (CR-3)", () => {
    const repo = tmp();
    const dentro = join(repo, "dados");
    expect(() => arquivos.validarRaizDados(dentro, { repoRaiz: repo, env: {} })).toThrow(/repositorio/);
    const one = tmp();
    expect(() => arquivos.validarRaizDados(join(one, "PLUTOS"), { repoRaiz: tmp(), env: { OneDrive: one } })).toThrow(/OneDrive/);
    const fora = join(tmp(), "inexistente");
    expect(arquivos.validarRaizDados(fora, { repoRaiz: repo, env: {} })).toBe(fora);
    expect(() => arquivos.validarRaizDados("relativo/dir", { repoRaiz: repo, env: {} })).toThrow();
  });
  it("resolverDentro recusa .., absoluto, ADS, nomes reservados e juncao/symlink", () => {
    const raiz = tmp();
    mkdirSync(join(raiz, "entrada"));
    for (const ruim of ["../x", "entrada/../../x", "C:\\Windows\\x", "/etc/passwd", "entrada/a.csv:ads", "entrada/CON.csv", "entrada/NUL", "entrada/a?b", "", "entrada/x. "]) {
      expect(() => arquivos.resolverDentro(raiz, ruim)).toThrowError(erros.ErroColeta);
    }
    expect(arquivos.resolverDentro(raiz, "entrada/ok.txt")).toBe(join(raiz, "entrada", "ok.txt"));
    const alvo = tmp(); // fora da raiz
    try {
      symlinkSync(alvo, join(raiz, "ligacao"), "junction");
    } catch {
      return; // sem permissao para criar link neste ambiente: nao ha o que testar
    }
    expect(() => arquivos.resolverDentro(raiz, "ligacao/qualquer")).toThrowError(erros.ErroColeta);
    expect(() => arquivos.validarRaizDados(join(raiz, "ligacao"), { repoRaiz: tmp(), env: {} })).toThrow();
  });
});

describe("CR-2 - segredo plugavel (variavel OU arquivo)", () => {
  it("variavel tem prioridade; arquivo e o plano B; nada configurado = null", () => {
    const dir = tmp();
    mkdirSync(join(dir, "segredos"));
    writeFileSync(join(dir, "segredos", "brapi.token"), `${TOKEN}-arquivo\n`);
    expect(segredo.lerSegredo("brapi", { env: {}, dadosDir: dir }).revelar()).toBe(`${TOKEN}-arquivo`);
    expect(segredo.lerSegredo("brapi", { env: { BRAPI_TOKEN: TOKEN }, dadosDir: dir }).revelar()).toBe(TOKEN);
    expect(segredo.lerSegredo("brapi", { env: {}, dadosDir: tmp() })).toBeNull();
    expect(segredo.lerSegredo("brapi", { env: {} })).toBeNull();
  });
  it("funciona com o diretorio de dados inexistente (CR-3)", () => {
    expect(segredo.lerSegredo("brapi", { env: { BRAPI_TOKEN: TOKEN }, dadosDir: join(tmp(), "nao-existe") }).revelar()).toBe(TOKEN);
  });
  it("arquivo invalido falha fechado sem ecoar o conteudo", () => {
    const dir = tmp();
    mkdirSync(join(dir, "segredos"));
    writeFileSync(join(dir, "segredos", "brapi.token"), `${TOKEN}\nsegunda-linha`);
    let msg = "";
    try {
      segredo.lerSegredo("brapi", { env: {}, dadosDir: dir });
    } catch (e) {
      msg = String((e as Error).message);
    }
    expect(msg).toMatch(/invalido/);
    expect(msg).not.toContain(TOKEN);
    writeFileSync(join(dir, "segredos", "brapi.token"), "curto");
    expect(() => segredo.lerSegredo("brapi", { env: {}, dadosDir: dir })).toThrow();
    expect(() => segredo.lerSegredo("brapi", { env: { BRAPI_TOKEN: "curto" } })).toThrow();
  });
  it("symlink no lugar do arquivo e recusado", () => {
    const dir = tmp();
    const fora = tmp();
    mkdirSync(join(dir, "segredos"));
    writeFileSync(join(fora, "x.token"), TOKEN);
    try {
      symlinkSync(join(fora, "x.token"), join(dir, "segredos", "brapi.token"), "file");
    } catch {
      return;
    }
    expect(() => segredo.lerSegredo("brapi", { env: {}, dadosDir: dir })).toThrow();
  });
  it("o objeto Segredo nunca se revela em toString, JSON, template ou inspect", async () => {
    const s = new segredo.Segredo(TOKEN);
    const util = await import("node:util");
    for (const t of [String(s), JSON.stringify({ s }), `${s}`, util.inspect(s), util.inspect({ a: { s } }), JSON.stringify(s)]) {
      expect(t).not.toContain(TOKEN);
    }
    expect(s.revelar()).toBe(TOKEN);
  });
  it("a config carrega o token e a URL do banco como Segredo, sem expor no objeto serializado", () => {
    const cfg = config.carregarConfig({ BRAPI_TOKEN: TOKEN, DATABASE_URL_JOB: urlBanco(), PLUTOS_DADOS_DIR: tmp() });
    expect(JSON.stringify({ ...cfg, banco: undefined })).not.toContain(TOKEN);
    expect(JSON.stringify({ ...cfg, banco: undefined })).not.toContain(SENHA);
    expect(cfg.segredos.brapi.revelar()).toBe(TOKEN);
  });
});

describe("SEG-43/44 - logger com redacao e resumos seguros", () => {
  const captura = (extra: Record<string, unknown> = {}) => {
    const linhas: string[] = [];
    const l = loggerMod.criarLogger({ nivel: "debug", saida: (_n: string, x: string) => linhas.push(x), ...extra });
    return { l, linhas };
  };
  it("redige por VALOR o token e a senha registrados, em qualquer campo permitido", () => {
    const { l, linhas } = captura();
    l.registrarSegredo(new segredo.Segredo(TOKEN));
    l.registrarSegredo(SENHA);
    l.erro("falha", { msg: `erro com ${TOKEN} e ${SENHA} no meio`, erro_codigo: `x${TOKEN}` });
    const saida = linhas.join("\n");
    expect(saida).not.toContain(TOKEN);
    expect(saida).not.toContain(SENHA);
    expect(saida).toContain("***");
  });
  it("redige por PADRAO: Bearer, URL de banco com senha, query com token", () => {
    const { l, linhas } = captura();
    const bearer = ["Bearer", " ", "abcDEF123456"].join("");
    const chaveQuery = ["tok", "en"].join(""); // montada em runtime para nao parecer segredo (check:secrets)
    l.info("x", { msg: `${bearer} e ${urlBanco()} e https://h.test/p?${chaveQuery}=abcdefgh123&b=2` });
    const s = linhas.join("");
    expect(s).not.toContain("abcDEF123456");
    expect(s).not.toContain(SENHA);
    expect(s).not.toContain("abcdefgh123");
  });
  it("campos fora da lista de permissao (tickers, URL, corpo) sao descartados", () => {
    const { l, linhas } = captura();
    l.info("execucao", { job: "cotacoes", itens: 3, ticker: "TSTA3", url: "https://x.test/?a=1", corpo: "<html>", membro_id: "uuid", tickers: ["TSTA3"] } as never);
    const reg = JSON.parse(linhas[0]!);
    expect(reg).toMatchObject({ job: "cotacoes", itens: 3 });
    expect(Object.keys(reg).sort()).toEqual(["evento", "itens", "job", "nivel", "ts"]);
    expect(linhas[0]).not.toMatch(/TSTA3|x\.test|html|uuid/);
  });
  it("neutraliza CR/LF e caracteres de controle (injecao de log)", () => {
    const { l, linhas } = captura();
    l.info("x", { msg: 'a\r\n{"nivel":"erro","evento":"falso"}\u2028fim\u0007' });
    expect(linhas).toHaveLength(1);
    expect(linhas[0]).not.toMatch(/[\r\n\u2028\u0007]/);
    expect(() => JSON.parse(linhas[0]!)).not.toThrow();
  });
  it("respeita o nivel", () => {
    const { l, linhas } = captura({ nivel: "erro" });
    l.info("x");
    l.aviso("y");
    l.erro("z");
    expect(linhas).toHaveLength(1);
  });
  it("RESUMOS: todo codigo cabe nas restricoes da tabela e nao contem URL, chave ou caminho", () => {
    for (const [codigo, texto] of Object.entries(erros.RESUMOS) as Array<[string, string]>) {
      expect(codigo).toMatch(/^[A-Za-z0-9_.:-]{1,40}$/);
      expect(texto.length).toBeLessThanOrEqual(200);
      expect(texto).not.toMatch(/https?:|bearer|token=|[A-Z]:\\|\.ts:|postgres:/i);
    }
  });
  it("descreverErro devolve modelo fixo: mensagem de excecao arbitraria nunca vaza", () => {
    const hostil = new Error(`falha em https://x.test/?token=${TOKEN} com Bearer ${TOKEN} <script>alert(1)</script>`);
    const d = erros.descreverErro(hostil);
    expect(d).toEqual({ codigo: "erro_interno", resumo: erros.RESUMOS.erro_interno });
    expect(JSON.stringify(erros.descreverErro(new erros.ErroColeta("http_429")))).not.toContain("x.test");
  });
  it("arquivo de log: rotacao ao passar de 10 MB, no maximo 5 arquivos, dentro de PLUTOS_DADOS_DIR/logs", () => {
    const dir = tmp();
    const l = loggerMod.criarLogger({ nivel: "info", dadosDir: dir, saida: () => {}, agora: () => new Date("2026-11-06T20:00:00Z") });
    const grande = "x".repeat(900);
    for (let i = 0; i < 12_000; i++) l.info("encheu", { msg: grande });
    const nomes = readdirSync(join(dir, "logs")).sort();
    expect(nomes).toContain("coleta.log");
    expect(nomes.some((n) => n.startsWith("coleta.log."))).toBe(true);
    expect(nomes.length).toBeLessThanOrEqual(5);
    expect(existsSync(join(dir, "logs", "coleta.log"))).toBe(true);
    expect(readFileSync(join(dir, "logs", "coleta.log"), "utf8").length).toBeLessThan(11 * 1024 * 1024);
  }, 30000);
});
