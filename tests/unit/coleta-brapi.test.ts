// Coletor da brapi: parser estrito (fixtures SINTETICAS, tickers TST*), e integracao com servidor falso + Supabase
// local (transacao com rollback, papel job_coleta via SET ROLE). NENHUMA chamada a brapi.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  abrirBancoIsolado, bancoLocalDisponivel, brapi, calendario, contexto, cota, erros, execucao, fonteBrapiTeste, iniciarServidor, json,
  loggerCaptura, resolverLocal, segredo, semEspera, testesDe, type BancoIsolado, type Servidor,
} from "./coleta-api";

const TOKEN = ["brapi", "token", "sintetico", "Q1w2E3r4"].join("-");

/** Corpo sintetico no formato assumido da resposta. */
function corpo(simbolo: string, extra: Record<string, unknown> = {}, historico?: Array<Record<string, unknown>>) {
  const ref = new Date(Date.now() - 60_000);
  return {
    results: [{
      symbol: simbolo, shortName: `Empresa ${simbolo}`, longName: `Empresa Sintetica ${simbolo} SA`, currency: "BRL",
      regularMarketPrice: 12.34, regularMarketChangePercent: 1.5, regularMarketVolume: 123456,
      regularMarketTime: ref.toISOString(), ...(historico ? { historicalDataPrice: historico } : {}), ...extra,
    }],
  };
}
const ponto = (iso: string, c: number, extra: Record<string, unknown> = {}) => ({
  date: Math.floor(Date.parse(`${iso}T12:00:00Z`) / 1000), open: c - 0.1, high: c + 0.5, low: c - 0.5, close: c, volume: 1000, adjustedClose: c - 0.01, ...extra,
});

describe("interpretarResposta (parser estrito)", () => {
  const ler = (o: unknown, t = "TSTA3", agora = new Date()) => brapi.interpretarResposta(Buffer.from(JSON.stringify(o)), t, agora);
  it("le cotacao atual e historico; preco como texto decimal (sem float longo)", () => {
    const r = ler(corpo("TSTA3", {}, [ponto("2026-11-05", 12.3), ponto("2026-11-04", 12.1)]));
    expect(r.atual).toMatchObject({ preco: "12.340000", variacao: "1.500000", volume: "123456" });
    expect(r.atual.referencia).toBeInstanceOf(Date);
    expect(r.historico.map((h: { data: string }) => h.data)).toEqual(["2026-11-04", "2026-11-05"]);
    expect(r.historico[1]).toMatchObject({ fechamento: "12.300000", ajustado: "12.290000", volume: "1000" });
    expect(r.nome).toBe("Empresa Sintetica TSTA3 SA");
  });
  it("SEG-25: simbolo diferente do pedido e descartado (nada vem da resposta)", () => {
    const r = ler(corpo("TSTB4"), "TSTA3");
    expect(r).toMatchObject({ atual: null, rejeitados: 1, motivo: "simbolo_divergente" });
    expect(r.historico).toEqual([]);
  });
  it("moeda diferente de BRL e descartada", () => {
    expect(ler(corpo("TSTA3", { currency: "USD" })).atual).toBeNull();
  });
  it("SEG-23: preco invalido nao vira cotacao (NaN, negativo, zero, enorme, string)", () => {
    for (const ruim of [0, -1, 1e12, "12.3", null, Number.POSITIVE_INFINITY]) {
      const r = ler(corpo("TSTA3", { regularMarketPrice: ruim }));
      expect(r.atual).toBeNull();
      expect(r.rejeitados).toBeGreaterThan(0);
    }
  });
  it("SEG-28: horario de mercado no futuro ou anterior a 1986 rejeita o item; ausente e aceito", () => {
    expect(ler(corpo("TSTA3", { regularMarketTime: "2099-01-01T00:00:00Z" })).atual).toBeNull();
    expect(ler(corpo("TSTA3", { regularMarketTime: "1970-01-01T00:00:00Z" })).atual).toBeNull();
    expect(ler(corpo("TSTA3", { regularMarketTime: "lixo" })).atual).toBeNull();
    const sem = ler(corpo("TSTA3", { regularMarketTime: undefined }));
    expect(sem.atual).toMatchObject({ preco: "12.340000", referencia: null });
  });
  it("converterHorario: epoch em segundos, em milissegundos e ISO", () => {
    const agora = new Date("2026-11-06T20:00:00Z");
    const t = Date.parse("2026-11-06T19:00:00Z");
    expect(brapi.converterHorario(t / 1000, agora).getTime()).toBe(t);
    expect(brapi.converterHorario(String(t), agora).getTime()).toBe(t);
    expect(brapi.converterHorario("2026-11-06T19:00:00Z", agora).getTime()).toBe(t);
    expect(brapi.converterHorario(undefined, agora)).toBeNull();
    expect(brapi.converterHorario({}, agora)).toBe("invalido");
  });
  it("linhas de historico inconsistentes sao descartadas (maxima < minima, fechamento fora da faixa, data futura, duplicada)", () => {
    const hist = [
      ponto("2026-11-03", 10), ponto("2026-11-03", 11), ponto("2026-11-04", 10, { high: 9, low: 10 }),
      ponto("2026-11-05", 10, { close: 99 }), ponto("2026-11-06", -1), ponto("2099-01-01", 10),
      ponto("2026-11-02", 10, { open: 0 }),
    ];
    const r = ler(corpo("TSTA3", {}, hist), "TSTA3", new Date("2026-11-08T12:00:00Z"));
    expect(r.historico.map((h: { data: string; fechamento: string }) => `${h.data}:${h.fechamento}`)).toEqual(["2026-11-03:10.000000"]);
    expect(r.rejeitados).toBeGreaterThanOrEqual(5);
  });
  it("resposta que nao e o formato esperado e erro de parse", () => {
    for (const ruim of ["", "nao e json", "[]", "{}", '{"results":[]}', '{"results":[1]}', "null"]) {
      expect(() => brapi.interpretarResposta(Buffer.from(ruim), "TSTA3", new Date())).toThrowError(erros.ErroColeta);
    }
  });
  it("SEG-29: o resultado nao traz fonte_id/origem; o campo `fonte` da resposta e ignorado", () => {
    const r = ler(corpo("TSTA3", { fonte: "manual", fonte_id: "manual", origem: "importacao_arquivo" }));
    expect(JSON.stringify(r)).not.toMatch(/manual|importacao/);
  });
  it("urlCotacao: ticker so no caminho, nunca chave na URL; ticker fora do padrao e recusado antes da rede", () => {
    expect(brapi.urlCotacao("https://brapi.dev", "TSTA3")).toBe("https://brapi.dev/api/quote/TSTA3");
    expect(brapi.urlCotacao("https://brapi.dev", "TSTA3", "3mo")).toBe("https://brapi.dev/api/quote/TSTA3?range=3mo&interval=1d");
    expect(brapi.urlCotacao("https://brapi.dev", "TSTA3", "max")).not.toContain("range");
    for (const ruim of ["x'; DROP TABLE--", "../etc", "TSTA3,TSTB4", "petr4", "A", "TSTA3?token=x"]) {
      expect(() => brapi.urlCotacao("https://brapi.dev", ruim)).toThrowError(erros.ErroColeta);
    }
  });
  it("rangeParaLacuna", () => {
    expect(brapi.rangeParaLacuna(null, "2026-11-06")).toBe("3mo");
    expect(brapi.rangeParaLacuna("2026-11-05", "2026-11-06")).toBe("5d");
    expect(brapi.rangeParaLacuna("2026-10-20", "2026-11-06")).toBe("1mo");
    expect(brapi.rangeParaLacuna("2026-08-01", "2026-11-06")).toBe("3mo");
  });
});

const temBanco = await bancoLocalDisponivel();
describe.skipIf(!temBanco)("brapi - integracao (servidor falso + Supabase local, rollback)", () => {
  let bd: BancoIsolado;
  let srv: Servidor;
  let consultas: string[];
  let modo: { resposta: (ticker: string, q: URL, n: number) => { status?: number; corpo?: unknown; headers?: Record<string, string> } };
  const universo = [
    { classe: "acao", codigo: "TSTA3", origem: "carteira" },
    { classe: "acao", codigo: "TSTB4", origem: "carteira" },
    { classe: "fii", codigo: "TSTF11", origem: "lista" },
  ];
  const fonte = fonteBrapiTeste();

  const novoCtx = (extra: Record<string, unknown> = {}, tokenSeg: string | null = TOKEN) => {
    const { logger } = loggerCaptura();
    return contexto.criarContexto({
      db: bd.db, logger, versao: "teste", agora: () => new Date(), sleep: (extra.sleep as never) ?? semEspera, resolver: resolverLocal,
      config: { segredos: { brapi: tokenSeg ? new segredo.Segredo(tokenSeg) : null }, canarioTicker: "TSTA3", contato: null, dadosDir: undefined },
      testes: testesDe(srv), universo: async () => extra.universo ?? universo,
    });
  };
  const sql = async (texto: string, p: unknown[] = []) => (await bd.db.query(texto, p)).rows;
  const comoSuper = async <T>(fn: () => Promise<T>) => {
    await bd.db.query("reset role");
    try {
      return await fn();
    } finally {
      await bd.db.query("set role job_coleta");
    }
  };

  beforeAll(async () => {
    srv = await iniciarServidor((q, r, n) => {
      const u = new URL(q.url ?? "/", "http://x");
      const ticker = u.pathname.split("/").pop() ?? "";
      consultas.push(`${ticker}${u.search}`);
      const resp = modo.resposta(ticker, u, n);
      json(r, resp.corpo ?? corpo(ticker), resp.status ?? 200, resp.headers);
    });
  });
  afterAll(async () => srv?.fechar());
  const preparar = async (u = universo) => {
    bd = await abrirBancoIsolado();
    consultas = [];
    srv.requisicoes.length = 0;
    modo = { resposta: () => ({}) };
    await execucao.sincronizarCatalogo(bd.db, u);
  };
  afterEach(async () => bd?.encerrar());

  it("coleta o universo coberto: grava cotacao_atual, cria alias, marca ativo, soma a cota e envia Bearer (nunca na URL)", async () => {
    await preparar();
    const ctx = novoCtx();
    const r = await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r).toMatchObject({ itens: 3, requisicoes: 3, parcial: false });
    const linhas = await sql("select a.codigo, c.preco::text, c.fonte_id, a.situacao, a.nome from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo like 'TST%' order by 1");
    expect(linhas.map((x: { codigo: string }) => x.codigo)).toEqual(["TSTA3", "TSTB4", "TSTF11"]);
    expect(linhas[0]).toMatchObject({ preco: "12.3400000000", fonte_id: "brapi", situacao: "ativo", nome: "Empresa Sintetica TSTA3 SA" });
    expect(srv.requisicoes.every((q) => q.headers.authorization === `Bearer ${TOKEN}`)).toBe(true);
    expect(srv.requisicoes.some((q) => q.url.includes(TOKEN) || /token|apikey|key=/i.test(q.url))).toBe(false);
    const alias = await sql("select termo, tipo from public.ativo_alias where termo like 'TSTA3' or termo like 'Empresa Sintetica TSTA3%' order by 2");
    expect(alias.map((x: { tipo: string }) => x.tipo).sort()).toEqual(["razao_social", "ticker"]);
    const uso = await sql("select requisicoes from public.fonte_consumo where fonte_id = 'brapi' and periodo_inicio = $1::date", [cota.periodoInicio(new Date(), "mes")]);
    expect(uso[0].requisicoes).toBeGreaterThanOrEqual(3);
  });

  it("AC-3: rodar duas vezes sobre o mesmo fixture nao duplica nem muda o estado", async () => {
    await preparar();
    const ctx = novoCtx();
    modo.resposta = (t) => ({ corpo: corpo(t, {}, [ponto("2026-11-03", 10), ponto("2026-11-04", 10.5), ponto("2026-11-05", 10.7)]) });
    const contar = async () => ({
      atual: (await sql("select count(*)::int n from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo like 'TST%'"))[0].n,
      hist: (await sql("select count(*)::int n from public.cotacao_historico h join public.ativo a on a.id = h.ativo_id where a.codigo like 'TST%'"))[0].n,
      soma: (await sql("select coalesce(sum(h.fechamento),0)::text s from public.cotacao_historico h join public.ativo a on a.id = h.ativo_id where a.codigo like 'TST%'"))[0].s,
    });
    await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "historico", forcar: true });
    const a = await contar();
    expect(a).toMatchObject({ atual: 3, hist: 9 });
    await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "historico", forcar: true });
    expect(await contar()).toEqual(a);
    const origem = await sql("select distinct origem from public.cotacao_historico h join public.ativo a on a.id = h.ativo_id where a.codigo like 'TST%'");
    expect(origem.map((x: { origem: string }) => x.origem)).toEqual(["carga_inicial"]);
  });

  it("historico descarta dia sem pregao (sabado) em vez de abortar o ativo", async () => {
    await preparar([universo[0]!]);
    modo.resposta = (t) => ({ corpo: corpo(t, {}, [ponto("2026-11-05", 10), ponto("2026-11-06", 10.2), ponto("2026-11-07", 10.4)]) }); // 07/11 e sabado
    const r = await brapi.coletarBrapi(novoCtx({ universo: [universo[0]] }), { fonte, modo: "gravar", tipo: "historico", forcar: true });
    expect(r.itens).toBe(1);
    expect(r.parcial).toBe(true);
    const datas = await sql("select h.data::text d from public.cotacao_historico h join public.ativo a on a.id = h.ativo_id where a.codigo = 'TSTA3' order by 1");
    expect(datas.map((x: { d: string }) => x.d)).toEqual(["2026-11-05", "2026-11-06"]);
  });

  it("SEG-24: salto implausivel vai para a quarentena e nao altera a cotacao anterior", async () => {
    await preparar([universo[0]!]);
    const ctx = novoCtx({ universo: [universo[0]] });
    await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    // coletado_em e now() da transacao: o 2o upsert seria no-op por tempo; envelhece o primeiro para testar o salto
    await comoSuper(() => bd.db.query("update public.cotacao_atual set coletado_em = coletado_em - interval '1 hour' where ativo_id in (select id from public.ativo where codigo = 'TSTA3')"));
    modo.resposta = (t) => ({ corpo: corpo(t, { regularMarketPrice: 1234 }) }); // 100x
    await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect((await sql("select preco::text p from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo = 'TSTA3'"))[0].p).toBe("12.3400000000");
    const q = await comoSuper(() => sql("select count(*)::int n, max(valor_proposto)::text v from public.coleta_rejeicao r join public.ativo a on a.id = r.ativo_id where a.codigo = 'TSTA3'"));
    expect(q[0]).toMatchObject({ n: 1, v: "1234.0000000000" });
  });

  it("ticker diferente do pedido nao grava nada (SEG-25) e conta como parcial", async () => {
    await preparar([universo[0]!]);
    modo.resposta = () => ({ corpo: corpo("TSTB4") });
    const r = await brapi.coletarBrapi(novoCtx({ universo: [universo[0]] }), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r.itens).toBe(0);
    expect((await sql("select count(*)::int n from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo like 'TST%'"))[0].n).toBe(0);
  });

  it("404 marca o ativo `sem_dado` (H-13.7) e segue com os demais", async () => {
    await preparar();
    modo.resposta = (t) => (t === "TSTB4" ? { status: 404, corpo: { error: true } } : {});
    const r = await brapi.coletarBrapi(novoCtx(), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r.itens).toBe(2);
    expect(r.parcial).toBe(true);
    expect((await sql("select situacao from public.ativo where codigo = 'TSTB4'"))[0].situacao).toBe("sem_dado");
  });

  it("429 com Retry-After longo: interrompe, nao espera e deixa a espera disponivel para o backoff", async () => {
    await preparar();
    modo.resposta = () => ({ status: 429, corpo: {}, headers: { "Retry-After": "99999" } });
    await expect(brapi.coletarBrapi(novoCtx(), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true })).rejects.toMatchObject({ codigo: "http_429", pulada: true, requisicoes: 1 });
    expect(consultas).toHaveLength(1);
  });

  it("401: aborta na primeira resposta, sem repetir (disjuntor)", async () => {
    await preparar();
    modo.resposta = () => ({ status: 401, corpo: {} });
    await expect(brapi.coletarBrapi(novoCtx(), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true })).rejects.toMatchObject({ codigo: "http_401", requisicoes: 1 });
    expect(consultas).toHaveLength(1);
  });

  it("governador: nunca passa do teto (limite - reserva de 200); fim do orcamento = parcial `cota_esgotada`", async () => {
    await preparar();
    const pequeno = fonteBrapiTeste({ cota_limite: 202, cota_periodo: "dia" }); // teto de 2 requisicoes
    const r = await brapi.coletarBrapi(novoCtx(), { fonte: pequeno, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r).toMatchObject({ itens: 2, requisicoes: 2, parcial: true, codigoParcial: "cota_esgotada" });
    expect(consultas).toHaveLength(2);
    expect((await sql("select requisicoes from public.fonte_consumo where fonte_id = 'brapi' and periodo_inicio = $1::date", [cota.periodoInicio(new Date(), "dia")]))[0].requisicoes).toBe(2);
    // nova execucao no mesmo periodo: nivel `parada`, 0 requisicoes
    await expect(brapi.coletarBrapi(novoCtx(), { fonte: pequeno, modo: "gravar", tipo: "cotacoes" })).rejects.toMatchObject({ codigo: "cota_esgotada" });
    expect(consultas).toHaveLength(2);
  });

  it("reservarCota e atomica: 10 reservas seguidas nunca passam do teto (um unico comando SQL decide)", async () => {
    await preparar();
    const f = fonteBrapiTeste({ cota_limite: 205, cota_periodo: "dia" }); // teto 5
    const resultados: PromiseSettledResult<unknown>[] = [];
    for (let i = 0; i < 10; i++) resultados.push(...(await Promise.allSettled([cota.reservarCota(bd.db, f, 1, new Date())])));
    expect(resultados.filter((x) => x.status === "fulfilled")).toHaveLength(5);
    expect(resultados.filter((x) => x.status === "rejected").every((x) => (x as PromiseRejectedResult).reason.codigo === "cota_esgotada")).toBe(true);
  });

  it("sem chave: so a cobertura restrita (modo de testes) e com 3,5 s de espaco entre pedidos; sem restricao exige chave", async () => {
    await preparar();
    const esperas: number[] = [];
    const sleep = async (ms: number) => void esperas.push(ms);
    const restrita = fonteBrapiTeste({ cobertura: "restrita", ativos_cobertos: ["TSTA3", "TSTB4"] });
    const r = await brapi.coletarBrapi(novoCtx({ sleep }, null), { fonte: restrita, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r.itens).toBe(2);
    expect(consultas.sort()).toEqual(["TSTA3", "TSTB4"]); // TSTF11 fora da cobertura: nunca consultado
    expect(esperas.some((e) => e > 3000 && e <= 3500)).toBe(true);
    expect(srv.requisicoes.every((q) => q.headers.authorization === undefined)).toBe(true);
    await expect(brapi.coletarBrapi(novoCtx({}, null), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true })).rejects.toMatchObject({ codigo: "fonte_sem_chave" });
  });

  it("--dry-run (plano): nenhuma requisicao, nenhuma gravacao, nenhuma cota", async () => {
    await preparar();
    const r = await brapi.coletarBrapi(novoCtx(), { fonte, modo: "plano", tipo: "cotacoes", forcar: true });
    expect(r.extra.plano).toMatchObject({ alvos: 3, universo: 3, com_chave: true });
    expect(consultas).toHaveLength(0);
    expect((await sql("select count(*)::int n from public.cotacao_atual c join public.ativo a on a.id = c.ativo_id where a.codigo like 'TST%'"))[0].n).toBe(0);
  });

  it("SEG-25: ticker malformado no universo nunca vira requisicao (injecao de SQL/URL)", async () => {
    await preparar([universo[0]!]);
    const sujo = [universo[0]!, { classe: "acao", codigo: "X'; DROP TABLE ativo;--", origem: "carteira" }, { classe: "acao", codigo: "../admin", origem: "lista" }];
    const r = await brapi.coletarBrapi(novoCtx({ universo: sujo }), { fonte, modo: "gravar", tipo: "cotacoes", forcar: true });
    expect(r.requisicoes).toBe(1);
    expect(consultas).toEqual(["TSTA3"]);
  });

  it("canario: detecta mudanca do horario da fonte; igual = sem mudanca; ausente = sem horario", async () => {
    await preparar([universo[0]!]);
    const ctx = novoCtx({ universo: [universo[0]] });
    const t1 = new Date(Date.now() - 600_000).toISOString();
    modo.resposta = (t) => ({ corpo: corpo(t, { regularMarketTime: t1 }) });
    const a = await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "canario", forcar: true });
    expect(a.extra).toMatchObject({ mudou: true, semHorario: false }); // primeira vez
    await comoSuper(() => bd.db.query("update public.cotacao_atual set coletado_em = coletado_em - interval '1 hour'"));
    const b = await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "canario", forcar: true });
    expect(b.extra.mudou).toBe(false); // mesmo horario de mercado
    const t2 = new Date(Date.now() - 60_000).toISOString();
    modo.resposta = (t) => ({ corpo: corpo(t, { regularMarketTime: t2 }) });
    await comoSuper(() => bd.db.query("update public.cotacao_atual set coletado_em = coletado_em - interval '1 hour'"));
    const c = await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "canario", forcar: true });
    expect(c.extra.mudou).toBe(true);
    modo.resposta = (t) => ({ corpo: corpo(t, { regularMarketTime: undefined }) });
    const d = await brapi.coletarBrapi(ctx, { fonte, modo: "gravar", tipo: "canario", forcar: true });
    expect(d.extra.semHorario).toBe(true);
    const marca = await sql("select tamanho::text t from public.coleta_cursor where fonte_id = 'brapi' and recurso = 'canario-sem-horario'");
    expect(marca[0].t).toBe(String(execucao.aaaammdd(new Date())));
  });
});

// o calendario real do banco e o do JS concordam sobre a janela do dia de teste
describe.skipIf(!temBanco)("horario do pregao: JS x banco", () => {
  it("private.horario_pregao devolve o mesmo fechamento que calendario.horarioPregao", async () => {
    const bd = await abrirBancoIsolado();
    try {
      await bd.db.query("reset role");
      for (const d of ["2026-01-15", "2026-03-07", "2026-03-08", "2026-07-01", "2026-10-30", "2026-11-01", "2026-12-10"]) {
        const r = (await bd.db.query("select to_char(fechamento, 'HH24:MI') as f from private.horario_pregao($1::date)", [d])).rows[0].f;
        const js = calendario.horarioPregao(d).fechamento;
        expect(r).toBe(`${String(Math.floor(js / 60)).padStart(2, "0")}:${String(js % 60).padStart(2, "0")}`);
      }
    } finally {
      await bd.encerrar();
    }
  });
});
