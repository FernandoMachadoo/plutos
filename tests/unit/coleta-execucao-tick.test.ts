// Ciclo de vida da execucao (trava, portao da fonte, registro, backoff, disjuntor, orfas, interruptor) e o `tick`
// de ponta a ponta contra servidor falso + Supabase local (rollback). Nenhuma chamada externa.
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  abrirBancoIsolado, abrirSessaoExtra, bancoLocalDisponivel, climod, comoSuperusuario, config, contexto, erros, execucao, iniciarServidor, jobs,
  json, loggerCaptura, resolverLocal, semEspera, testesDe, tickmod, type BancoIsolado, type Servidor,
} from "./coleta-api";

const temBanco = await bancoLocalDisponivel();
const temps: string[] = [];
const dirTemp = () => {
  const d = mkdtempSync(join(tmpdir(), "plutos-exec-"));
  temps.push(d);
  return d;
};
const TOKEN = ["brapi", "tick", "sintetico", "K9j8H7g6"].join("-");

describe("codigoDeSaida e argumentos", () => {
  it("falha > parcial > ok", () => {
    expect(tickmod.codigoDeSaida([{ status: "ok" }, { status: "pulada" }])).toBe(erros.SAIDA.OK);
    expect(tickmod.codigoDeSaida([{ status: "ok" }, { status: "parcial" }])).toBe(erros.SAIDA.PARCIAL);
    expect(tickmod.codigoDeSaida([{ status: "parcial" }, { status: "falha" }])).toBe(erros.SAIDA.FALHA);
    expect(tickmod.codigoDeSaida([])).toBe(0);
  });
  it("tick: so --dry-run e --forcar; qualquer outra coisa e erro de configuracao", () => {
    expect(tickmod.lerOpcoes(["--dry-run"])).toEqual({ dryRun: true, forcar: false });
    expect(() => tickmod.lerOpcoes(["--url", "http://x"])).toThrowError(erros.ErroConfig);
  });
  it("cli: comandos e flags validados; sem opcoes de host/URL; --ticker so no padrao", () => {
    expect(climod.lerArgumentos(["brapi", "--canario", "--forcar"])).toMatchObject({ comando: "brapi", canario: true, forcar: true });
    expect(climod.lerArgumentos(["brapi", "--ticker", "TSTA3"]).ticker).toBe("TSTA3");
    expect(climod.lerArgumentos(["cotahist", "--arquivo", "COTAHIST_A2025.ZIP"]).arquivo).toBe("COTAHIST_A2025.ZIP");
    for (const ruim of [["nada"], [], ["brapi", "--ticker", "x'; drop"], ["brapi", "--url", "http://x"], ["series", "--host", "x"], ["cotahist"], ["brapi", "--canario", "--historico"], ["tesouro", "--arquivo", "x"]]) {
      expect(() => climod.lerArgumentos(ruim)).toThrowError(erros.ErroConfig);
    }
  });
  it("tick sai com 2 (configuracao) quando o ambiente e inseguro, sem abrir banco nem rede", async () => {
    const { logger, linhas } = loggerCaptura();
    let abriu = false;
    const r = await tickmod.tick({
      env: { NODE_TLS_REJECT_UNAUTHORIZED: "0", DATABASE_URL_JOB: "postgres://job_coleta:senha-sintetica-1@127.0.0.1:54322/postgres" },
      deps: { logger, abrirBanco: async () => { abriu = true; } },
    });
    expect(r.saida).toBe(erros.SAIDA.CONFIG);
    expect(abriu).toBe(false);
    expect(linhas.join("")).toContain("config_invalida");
  });
  it("tick sai com 2 quando o usuario do banco nao e job_coleta (SEG-54) e quando falta a URL", async () => {
    const { logger } = loggerCaptura();
    const base = { PLUTOS_DADOS_DIR: dirTemp() };
    expect((await tickmod.tick({ env: { ...base, DATABASE_URL_JOB: "postgres://postgres:senha-sintetica-1@127.0.0.1:54322/postgres" }, deps: { logger } })).saida).toBe(2);
    expect((await tickmod.tick({ env: { ...base, PLUTOS_DB_USER: "postgres", DATABASE_URL_JOB: "postgres://job_coleta:senha-sintetica-1@127.0.0.1:54322/postgres" }, deps: { logger } })).saida).toBe(2);
    expect((await tickmod.tick({ env: base, deps: { logger } })).saida).toBe(2);
  });
  it("tick sai com 3 quando o banco nao responde (sem vazar a senha)", async () => {
    const { logger, linhas } = loggerCaptura();
    const senha = ["senha", "que", "nao", "pode", "vazar"].join("-");
    const r = await tickmod.tick({
      env: { PLUTOS_DADOS_DIR: dirTemp(), DATABASE_URL_JOB: `postgres://job_coleta:${senha}@127.0.0.1:1/postgres` },
      deps: { logger },
    });
    expect(r.saida).toBe(erros.SAIDA.BANCO);
    expect(linhas.join("\n")).not.toContain(senha);
  });
  it("interruptor: com o arquivo PARAR o tick sai 0 sem abrir o banco (SEG-27)", async () => {
    const dir = dirTemp();
    writeFileSync(join(dir, "PARAR"), "");
    const { logger } = loggerCaptura();
    let abriu = false;
    const r = await tickmod.tick({
      env: { PLUTOS_DADOS_DIR: dir, DATABASE_URL_JOB: "postgres://job_coleta:senha-sintetica-1@127.0.0.1:54322/postgres" },
      deps: { logger, abrirBanco: async () => { abriu = true; } },
    });
    expect(r.saida).toBe(0);
    expect(abriu).toBe(false);
  });
});

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe.skipIf(!temBanco)("executarJob (Supabase local, rollback)", () => {
  let bd: BancoIsolado;
  const novo = async () => {
    bd = await abrirBancoIsolado();
    return bd.db;
  };
  afterEach(async () => bd?.encerrar());
  const cfg = (extra: Record<string, unknown> = {}) => ({ dadosDir: undefined, ...extra });
  const linhaExec = async (job: string) => (await bd.db.query("select * from public.execucao_coleta where job = $1 order by id desc limit 1", [job])).rows[0];
  const rodar = (db: unknown, job: string, fn: () => Promise<unknown>, extra: Record<string, unknown> = {}) => {
    const { logger } = loggerCaptura();
    return execucao.executarJob({ db, job, fonteId: "tesouro", gatilho: "manual", logger, config: cfg(), versao: "m2-teste", fn, ...extra });
  };
  const fonteOk = async () => ({ id: "tesouro", habilitada: true, termos_revisados: true });

  it("AC-8: fonte com termos_revisados=false NAO e consultada e o motivo fica em execucao_coleta", async () => {
    const db = await novo();
    let chamou = false;
    const r = await rodar(db, "tst-termos", async () => { chamou = true; return {}; }, { carregarFonte: async () => ({ id: "tesouro", habilitada: true, termos_revisados: false }) });
    expect(chamou).toBe(false);
    expect(r).toMatchObject({ status: "pulada", erro_codigo: "fonte_desabilitada" });
    expect(await linhaExec("tst-termos")).toMatchObject({ status: "pulada", erro_codigo: "fonte_desabilitada", gatilho: "manual", versao_coletor: "m2-teste" });
    expect((await linhaExec("tst-termos")).erro_resumo).toContain("termos nao revisados");
  });
  it("habilitada=false tambem recusa; fonte inexistente recusa", async () => {
    const db = await novo();
    for (const f of [{ id: "x", habilitada: false, termos_revisados: true }, null]) {
      let chamou = false;
      const r = await rodar(db, "tst-off", async () => { chamou = true; return {}; }, { carregarFonte: async () => f });
      expect(chamou).toBe(false);
      expect(r.erro_codigo).toBe("fonte_desabilitada");
    }
  });
  it("a fonte real `brapi` nasce desligada no banco (habilitada=false e termos nao revisados) quando ainda nao ligada pelo titular", async () => {
    const db = await novo();
    const f = await execucao.carregarFonte(db, "brapi");
    expect(f).not.toBeNull();
    // estado de fabrica; se o titular ja a ligou por SQL, o teste so confirma a coerencia da regra do portao
    expect(execucao.fonteLiberada(f)).toBe(f.habilitada === true && f.termos_revisados === true);
    expect(execucao.fonteLiberada({ habilitada: true, termos_revisados: false })).toBe(false);
  });
  it("sucesso: registra inicio/fim, itens, requisicoes e versao; trava liberada ao fim", async () => {
    const db = await novo();
    const r = await rodar(db, "tst-ok", async () => ({ itens: 7, requisicoes: 2 }), { carregarFonte: fonteOk });
    expect(r).toMatchObject({ status: "ok", itens: 7, requisicoes: 2 });
    expect(await linhaExec("tst-ok")).toMatchObject({ status: "ok", itens: 7, requisicoes: 2, erro_codigo: null });
    expect((await linhaExec("tst-ok")).fim).not.toBeNull();
    expect(await db.tentarTravar("tst-ok")).toBe(true);
  });
  it("parcial grava o codigo; erro_resumo vem de MODELO, nao da excecao (SEG-44)", async () => {
    const db = await novo();
    await rodar(db, "tst-parc", async () => ({ itens: 3, parcial: true, codigoParcial: "validacao" }), { carregarFonte: fonteOk });
    expect(await linhaExec("tst-parc")).toMatchObject({ status: "parcial", erro_codigo: "validacao", itens: 3 });
    const hostil = `<script>alert(1)</script> Authorization: Bearer ${TOKEN} https://x.test/?token=${TOKEN}`;
    await rodar(db, "tst-hostil", async () => { throw new Error(hostil); }, { carregarFonte: fonteOk });
    const l = await linhaExec("tst-hostil");
    expect(l).toMatchObject({ status: "falha", erro_codigo: "erro_interno", erro_resumo: erros.RESUMOS.erro_interno });
    expect(JSON.stringify(l)).not.toContain(TOKEN);
    expect(JSON.stringify(l)).not.toContain("script");
  });
  it("429: status pulada + backoff (<= 1 h) + ritmo dobrado no dia; o proximo uso e bloqueado ate vencer", async () => {
    const db = await novo();
    const agora = new Date();
    await rodar(db, "tst-429", async () => { throw new erros.ErroColeta("http_429", { esperaS: 99999, pulada: true }); }, { carregarFonte: fonteOk, agora: () => agora });
    expect((await linhaExec("tst-429")).status).toBe("pulada");
    const epoch = Math.floor(agora.getTime() / 1000);
    const ate = await execucao.lerMarca(db, "tesouro", "backoff");
    expect(ate).toBeGreaterThan(epoch);
    expect(ate).toBeLessThanOrEqual(epoch + 3600);
    expect(await execucao.fatorRitmo(db, "tesouro", agora)).toBe(2);
    expect(await execucao.fatorRitmo(db, "tesouro", new Date(agora.getTime() + 86400000 * 2))).toBe(1);
    await expect(execucao.exigirSemBloqueio(db, "tesouro", agora)).rejects.toMatchObject({ codigo: "backoff_ativo" });
    await expect(execucao.exigirSemBloqueio(db, "tesouro", agora, true)).resolves.toBeUndefined(); // --forcar
    await expect(execucao.exigirSemBloqueio(db, "tesouro", new Date(agora.getTime() + 7200_000))).resolves.toBeUndefined();
  });
  it("401/403: falha + disjuntor de 24 h", async () => {
    const db = await novo();
    const agora = new Date();
    await rodar(db, "tst-401", async () => { throw new erros.ErroColeta("http_401"); }, { carregarFonte: fonteOk, agora: () => agora });
    expect(await linhaExec("tst-401")).toMatchObject({ status: "falha", erro_codigo: "http_401" });
    const ate = await execucao.lerMarca(db, "tesouro", "disjuntor");
    expect(ate - Math.floor(agora.getTime() / 1000)).toBe(24 * 3600);
    await expect(execucao.exigirSemBloqueio(db, "tesouro", agora)).rejects.toMatchObject({ codigo: "disjuntor_aberto" });
    await expect(execucao.exigirSemBloqueio(db, "tesouro", new Date(agora.getTime() + 25 * 3600_000))).resolves.toBeUndefined();
  });
  it("SEG-27: segunda execucao do mesmo job com a trava ocupada vira `pulada`", async () => {
    const db = await novo();
    const outra = await abrirSessaoExtra();
    try {
      expect(await outra.tentarTravar("tst-lock")).toBe(true);
      let chamou = false;
      const r = await rodar(db, "tst-lock", async () => { chamou = true; return {}; }, { carregarFonte: fonteOk });
      expect(chamou).toBe(false);
      expect(r).toMatchObject({ status: "pulada", erro_codigo: "lock_ocupado" });
    } finally {
      await outra.destravar("tst-lock");
      await outra.fechar();
    }
  });
  it("execucoes presas ha mais de 30 min viram `falha/orfa`; as recentes ficam", async () => {
    const db = await novo();
    await db.query("insert into public.execucao_coleta (job, inicio, status) values ('tst-velha', now() - interval '45 minutes', 'em_andamento'), ('tst-nova', now() - interval '5 minutes', 'em_andamento')");
    expect(await execucao.fecharOrfas(db)).toBeGreaterThanOrEqual(1);
    expect(await linhaExec("tst-velha")).toMatchObject({ status: "falha", erro_codigo: "orfa" });
    expect((await linhaExec("tst-nova")).status).toBe("em_andamento");
  });
  it("SEG-27: arquivo PARAR em PLUTOS_DADOS_DIR impede qualquer chamada do coletor", async () => {
    const db = await novo();
    const dir = dirTemp();
    writeFileSync(join(dir, "PARAR"), "");
    let chamou = false;
    const r = await rodar(db, "tst-parar", async () => { chamou = true; return {}; }, { carregarFonte: fonteOk, config: cfg({ dadosDir: dir }) });
    expect(chamou).toBe(false);
    expect(r.erro_codigo).toBe("interruptor_parar");
  });
  it("modo plano (dry-run): chama o coletor para obter o plano, mas NAO grava execucao", async () => {
    const db = await novo();
    const antes = (await db.query("select count(*)::int n from public.execucao_coleta where job = 'tst-plano'")).rows[0].n;
    const r = await rodar(db, "tst-plano", async () => ({ itens: 0, extra: { plano: { x: 1 } } }), { carregarFonte: fonteOk, modo: "plano" });
    expect(r.extra).toEqual({ plano: { x: 1 } });
    expect((await db.query("select count(*)::int n from public.execucao_coleta where job = 'tst-plano'")).rows[0].n).toBe(antes);
  });
  it("catalogo: cria ativo pendente e alias de ticker, sem duplicar; ignora codigos fora do padrao; respeita o teto de pendentes", async () => {
    const db = await novo();
    const universo = [
      { classe: "acao", codigo: "TSTA3", origem: "carteira" },
      { classe: "fii", codigo: "TSTF11", origem: "carteira" },
      { classe: "acao", codigo: "x'; drop", origem: "carteira" },
      { classe: "fundo", codigo: "00000000000000", origem: "lista" }, // CNPJ invalido: nao entra
    ];
    expect((await execucao.sincronizarCatalogo(db, universo)).criados).toBe(2);
    expect((await execucao.sincronizarCatalogo(db, universo)).criados).toBe(0);
    const aliases = (await db.query("select count(*)::int n from public.ativo_alias x join public.ativo a on a.id = x.ativo_id where a.codigo in ('TSTA3', 'TSTF11') and x.tipo = 'ticker'")).rows[0].n;
    expect(aliases).toBe(2);
    expect((await execucao.sincronizarCatalogo(db, [{ classe: "acao", codigo: "TSTZ3", origem: "lista" }], { tetoPendentes: 0 })).truncado).toBe(true);
  });
  it("SEC-M2-05: com o teto de pendentes cheio, o ativo da carteira ainda e cadastrado; o da lista nao", async () => {
    const db = await novo();
    const r = await execucao.sincronizarCatalogo(db, [
      { classe: "acao", codigo: "TSTW3", origem: "carteira" },
      { classe: "acao", codigo: "TSTL3", origem: "lista" },
    ], { tetoPendentes: 0 });
    expect(r).toEqual({ criados: 1, truncado: true });
    const codigos = (await db.query("select codigo from public.ativo where codigo in ('TSTW3', 'TSTL3')")).rows.map((x: { codigo: string }) => x.codigo);
    expect(codigos).toEqual(["TSTW3"]);
  });
});

describe.skipIf(!temBanco)("tick de ponta a ponta (servidor falso + Supabase local, rollback)", () => {
  let bd: BancoIsolado;
  let srv: Servidor;
  afterEach(async () => {
    await bd?.encerrar();
    await srv?.fechar();
  });
  const SEXTA = new Date("2026-11-06T20:00:00Z"); // sexta 17:00 BRT, pregao aberto
  const universo = [{ classe: "acao", codigo: "TSTA3", origem: "carteira" }, { classe: "acao", codigo: "TSTB4", origem: "carteira" }];

  async function montar(opts: { horarioNovo?: boolean; status?: number } = {}) {
    bd = await abrirBancoIsolado();
    srv = await iniciarServidor((q, r) => {
      const ticker = (q.url ?? "").split("?")[0]!.split("/").pop() ?? "";
      const horario = new Date(SEXTA.getTime() - (opts.horarioNovo ? 30_000 : 3_600_000)); // relativo ao relogio injetado
      if (opts.status) return json(r, { erro: true }, opts.status);
      json(r, { results: [{ symbol: ticker, currency: "BRL", regularMarketPrice: 10.5, regularMarketTime: horario.toISOString(), longName: `Empresa ${ticker}` }] });
    });
    // so a brapi liga (dentro da transacao com rollback); as demais ficam desligadas para o teste nao depender do estado do banco
    await comoSuperusuario(bd.db, async () => {
      await bd.db.query("update public.fonte set habilitada = false where id <> 'brapi'");
      await bd.db.query("update public.fonte set termos_revisados = true, termos_revisados_em = now(), habilitada = true, cobertura = 'ampla', ativos_cobertos = null where id = 'brapi'");
      await bd.db.query("delete from public.execucao_coleta"); // estado de execucao zerado (dentro da transacao)
    });
    await execucao.sincronizarCatalogo(bd.db, universo);
  }
  const env = (dir: string) => ({ PLUTOS_DADOS_DIR: dir, BRAPI_TOKEN: TOKEN, DATABASE_URL_JOB: "postgres://job_coleta:senha-sintetica-1@127.0.0.1:54322/postgres" });
  const rodarTick = (argv: string[], dir: string, ctxExtra: Record<string, unknown> = {}) => {
    const { logger, linhas } = loggerCaptura();
    const cfg = config.carregarConfig(env(dir), { exigirBanco: true });
    return tickmod
      .tick({
        env: env(dir), argv,
        deps: {
          logger, config: cfg, abrirBanco: async () => bd.db, agora: () => SEXTA, sleep: semEspera,
          resolver: resolverLocal, testes: testesDe(srv), universo: async () => universo, ...ctxExtra,
        },
      })
      .then((r: { saida: number }) => ({ ...r, linhas }));
  };

  it("--dry-run lista o que esta devido e nao faz requisicao nem grava execucao", async () => {
    await montar();
    const dir = dirTemp();
    const antes = (await bd.db.query("select count(*)::int n from public.execucao_coleta")).rows[0].n;
    const r = await rodarTick(["--dry-run"], dir);
    expect(r.saida).toBe(0);
    expect(r.pendencias.map((p: { job: string }) => p.job)).toContain("cotacoes");
    expect(srv.requisicoes).toHaveLength(0);
    expect((await bd.db.query("select count(*)::int n from public.execucao_coleta")).rows[0].n).toBe(antes);
    expect((await bd.db.query("select count(*)::int n from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo like 'TST%'")).rows[0].n).toBe(0);
  });

  it("executa so o que esta devido (cotacoes), registra a execucao, e fontes desligadas ficam `pulada` uma unica vez", async () => {
    await montar();
    const dir = dirTemp();
    const r = await rodarTick([], dir);
    expect(r.saida).toBe(0);
    const por = Object.fromEntries(r.resultados.map((x: { job: string; status: string }) => [x.job, x.status]));
    expect(por.cotacoes).toBe("ok");
    expect(por.canario).toBeUndefined(); // passada completa acabou de ocorrer
    const grav = await bd.db.query("select count(*)::int n from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo in ('TSTA3', 'TSTB4')");
    expect(grav.rows[0].n).toBe(2);
    expect(srv.requisicoes.every((q) => q.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    // desligadas: 1 linha `pulada/fonte_desabilitada` por job e nao a cada tick
    const puladas = await bd.db.query("select job from public.execucao_coleta where status = 'pulada' and erro_codigo = 'fonte_desabilitada' order by job");
    expect(puladas.rows.length).toBeGreaterThan(0);
    const r2 = await rodarTick([], dir);
    const n2 = (await bd.db.query("select count(*)::int n from public.execucao_coleta where status = 'pulada' and erro_codigo = 'fonte_desabilitada'")).rows[0].n;
    expect(n2).toBe(puladas.rows.length);
    expect(r2.resultados.some((x: { job: string }) => x.job === "cotacoes")).toBe(false);
  });

  it("saida estruturada: nenhuma linha traz ticker, token, URL ou senha", async () => {
    await montar();
    const r = await rodarTick([], dirTemp());
    const texto = r.linhas.join("\n");
    expect(texto).not.toMatch(/TSTA3|TSTB4/);
    expect(texto).not.toContain(TOKEN);
    expect(texto).not.toContain("senha-sintetica");
    expect(texto).not.toMatch(/https?:\/\//);
    for (const l of r.linhas) expect(() => JSON.parse(l)).not.toThrow();
    expect(texto).toContain('"job":"cotacoes"');
  });

  it("canario: horario novo da fonte dispara a passada completa no mesmo tick", async () => {
    await montar({ horarioNovo: true });
    // ultima passada ok ha 12 min (relativa ao relogio injetado): o canario e devido, a passada fixa ainda nao
    await comoSuperusuario(bd.db, () =>
      bd.db.query("insert into public.execucao_coleta (job, fonte_id, inicio, fim, status, itens) values ('cotacoes', 'brapi', $1::timestamptz, $1::timestamptz, 'ok', 2)", [new Date(SEXTA.getTime() - 12 * 60000).toISOString()]),
    );
    const r = await rodarTick([], dirTemp());
    const jobsRodados = r.resultados.map((x: { job: string }) => x.job);
    expect(jobsRodados).toEqual(expect.arrayContaining(["canario", "cotacoes"]));
    expect(jobsRodados.indexOf("canario")).toBeLessThan(jobsRodados.indexOf("cotacoes"));
  });

  it("falha de um job (brapi com 500) nao impede os demais e o tick sai com 1", async () => {
    await montar({ status: 500 });
    const r = await rodarTick([], dirTemp());
    expect(r.saida).toBe(erros.SAIDA.FALHA);
    const por = Object.fromEntries(r.resultados.map((x: { job: string; status: string }) => [x.job, x.status]));
    expect(por.cotacoes).toBe("falha");
    expect(por.tesouro).toBe("pulada"); // os demais continuam sendo avaliados
    expect(r.resultados.length).toBeGreaterThan(2);
    const l = (await bd.db.query("select erro_codigo, erro_resumo from public.execucao_coleta where job = 'cotacoes'")).rows[0];
    expect(l).toMatchObject({ erro_codigo: "http_5xx" });
    expect(l.erro_resumo).not.toMatch(/https?:|true/);
  });
});

describe.skipIf(!temBanco)("jobs.rodarJob: importador do COTAHIST", () => {
  it("chave desligada: nao abre arquivo, registra `importador_desligado` (SEG-21)", async () => {
    const bd = await abrirBancoIsolado();
    try {
      const { logger } = loggerCaptura();
      const ctx = contexto.criarContexto({ db: bd.db, logger, versao: "t", config: { cotahistAtivo: false, dadosDir: undefined, segredos: {} }, universo: async () => [] });
      const r = await jobs.rodarJob({ ctx, job: "cotahist", gatilho: "manual", opcoes: { arquivo: "COTAHIST_A2025.TXT" } });
      expect(r).toMatchObject({ status: "pulada", erro_codigo: "importador_desligado" });
      const l = (await bd.db.query("select gatilho, erro_codigo from public.execucao_coleta where job = 'cotahist' order by id desc limit 1")).rows[0];
      expect(l).toMatchObject({ gatilho: "manual", erro_codigo: "importador_desligado" });
    } finally {
      await bd.encerrar();
    }
  });
});

