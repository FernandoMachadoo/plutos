// Governador de cota (AC-10, por simulacao, SEM consumir cota real), ritmo, calendario com relogio injetado (AC-9)
// e a agenda "por pendencia". Funcoes puras: sem rede e sem banco.
import { describe, expect, it } from "vitest";
import { agenda, calendario, cota } from "./coleta-api";

describe("AC-10 - governador de cota", () => {
  it("niveis: normal < 70% <= alerta < 90% <= degradado < limite-reserva <= parada", () => {
    const n = (usado: number) => cota.avaliarCota({ usado, limite: 15000 }).nivel;
    expect(n(0)).toBe("normal");
    expect(n(10499)).toBe("normal");
    expect(n(10500)).toBe("alerta");
    expect(n(13499)).toBe("alerta");
    expect(n(13500)).toBe("degradado");
    expect(n(14799)).toBe("degradado");
    expect(n(14800)).toBe("parada"); // 15000 - reserva de 200
    expect(n(15000)).toBe("parada");
    expect(cota.avaliarCota({ usado: 14800, limite: 15000 }).restante).toBe(0);
    expect(cota.avaliarCota({ usado: 100, limite: 0 }).nivel).toBe("normal"); // fonte sem cota
  });
  const agora = new Date("2026-11-06T17:00:00Z");
  const minAtras = (m: number) => new Date(agora.getTime() - m * 60000);
  const universo = [
    { codigo: "CART3", origem: "carteira" },
    { codigo: "CART4", origem: "carteira" },
    { codigo: "LIST3", origem: "lista" },
    { codigo: "LIST4", origem: "lista" },
  ];
  const ultima = (m: number) => new Map(universo.map((u) => [u.codigo, minAtras(m)]));
  const sel = (nivel: string, minutos: number, fator = 1) =>
    cota.selecionarParaColetar({ universo, ultima: ultima(minutos), agora, nivel, fatorRitmo: fator }).map((u: { codigo: string }) => u.codigo);

  it("normal: carteira e lista a cada 30 min", () => {
    expect(sel("normal", 29)).toEqual([]);
    expect(sel("normal", 30)).toHaveLength(4);
  });
  it("alerta (>=70%): carteira a cada 30 min, lista a cada 60 min", () => {
    expect(sel("alerta", 45)).toEqual(["CART3", "CART4"]);
    expect(sel("alerta", 60)).toHaveLength(4);
  });
  it("degradado (>=90%): lista passa a 1 coleta por dia; a carteira mantem a frequencia", () => {
    expect(sel("degradado", 30)).toEqual(["CART3", "CART4"]);
    expect(sel("degradado", 24 * 60 - 1)).toEqual(["CART3", "CART4"]);
    expect(sel("degradado", 24 * 60)).toHaveLength(4);
  });
  it("parada: nada e coletado", () => {
    expect(sel("parada", 9999)).toEqual([]);
  });
  it("ritmo dobrado depois de um 429 (fator 2): intervalos dobram", () => {
    expect(sel("normal", 45, 2)).toEqual([]);
    expect(sel("normal", 60, 2)).toHaveLength(4);
  });
  it("ativo nunca coletado vai primeiro dentro do grupo; carteira antes da lista", () => {
    const u = new Map([["CART3", minAtras(31)]]);
    const r = cota.selecionarParaColetar({ universo, ultima: u, agora, nivel: "normal" }).map((x: { codigo: string }) => x.codigo);
    expect(r.slice(0, 2)).toEqual(["CART4", "CART3"]); // CART4 nunca coletado = idade infinita
    expect(r.slice(2)).toEqual(["LIST3", "LIST4"]);
  });
  it("simulacao de um mes: 28 ativos a cada 30 min no pregao nao estoura o teto e degrada antes de parar", () => {
    // 16 passadas/dia x 21 dias x 28 ativos + canario ~48/dia: reproduz a tabela 2.3 do plano
    let usado = 0;
    let parou = false;
    let alertas = 0;
    const niveis = new Set<string>();
    for (let dia = 0; dia < 31 && !parou; dia++) {
      if (dia % 7 >= 5) continue; // fim de semana
      for (let passada = 0; passada < 16 && !parou; passada++) {
        const { nivel } = cota.avaliarCota({ usado, limite: 15000 });
        niveis.add(nivel);
        if (nivel === "alerta") alertas++;
        if (nivel === "parada") { parou = true; break; }
        const cartaoDeAtivos = nivel === "degradado" ? 14 : 28; // metade da lista em modo degradado
        usado += cartaoDeAtivos + 3;
      }
    }
    expect(usado).toBeLessThanOrEqual(15000);
    expect(niveis.has("alerta")).toBe(true);
    expect(alertas).toBeGreaterThan(0);
  });
  it("periodoInicio: dia ou 1o dia do mes em America/Sao_Paulo (virada de mes as 21h BRT)", () => {
    expect(cota.periodoInicio(new Date("2026-11-06T20:00:00Z"), "mes")).toBe("2026-11-01");
    expect(cota.periodoInicio(new Date("2026-11-06T20:00:00Z"), "dia")).toBe("2026-11-06");
    expect(cota.periodoInicio(new Date("2026-12-01T01:00:00Z"), "mes")).toBe("2026-11-01"); // 30/11 22:00 em Brasilia
    expect(cota.periodoInicio(new Date("2026-12-01T03:30:00Z"), "mes")).toBe("2026-12-01");
  });
});

describe("ritmo (GDELT 10 s, modo de testes 3,5 s)", () => {
  it("espera o intervalo minimo entre chamadas e nao espera na primeira", async () => {
    const esperas: number[] = [];
    let t = 1000;
    const r = cota.criarRitmo({ intervaloMs: 10000, agora: () => t, sleep: async (ms: number) => { esperas.push(ms); t += ms; } });
    await r.aguardar();
    t += 3000;
    await r.aguardar();
    await r.aguardar();
    expect(esperas).toEqual([7000, 10000]);
  });
});

describe("calendario e horario do pregao", () => {
  it("data e hora em America/Sao_Paulo a partir de UTC", () => {
    expect(calendario.dataSaoPaulo(new Date("2026-11-07T02:30:00Z"))).toBe("2026-11-06");
    expect(calendario.minutosDoDia(new Date("2026-11-06T20:00:00Z"))).toBe(17 * 60);
    expect(calendario.diaDaSemana("2026-11-08")).toBe(0);
  });
  it("horario de verao dos EUA: fecha 16:55 de marco a outubro, 17:55 no resto (igual a private.horario_pregao)", () => {
    expect(calendario.horarioPregao("2026-03-07").fechamento).toBe(17 * 60 + 55); // sabado antes do 2o domingo (08/03)
    expect(calendario.horarioPregao("2026-03-08").fechamento).toBe(16 * 60 + 55); // 2o domingo de marco ja e horario de verao
    expect(calendario.horarioPregao("2026-03-09").abertura).toBe(10 * 60);
    expect(calendario.horarioPregao("2026-07-15").fechamento).toBe(16 * 60 + 55);
    expect(calendario.horarioPregao("2026-10-30").fechamento).toBe(16 * 60 + 55);
    expect(calendario.horarioPregao("2026-11-01").fechamento).toBe(17 * 60 + 55); // 1o domingo de novembro
    expect(calendario.horarioPregao("2026-11-06").fechamento).toBe(17 * 60 + 55);
    expect(calendario.horarioPregao("2027-01-15").fechamento).toBe(17 * 60 + 55);
  });
  it("janela de cotacao: da abertura ate 35 min depois do fechamento, so em dia de pregao (AC-9)", () => {
    const j = (iso: string, pregao = true) => calendario.dentroDaJanelaDeCotacao(new Date(iso), pregao);
    expect(j("2026-11-06T12:59:00Z")).toBe(false); // 09:59 BRT
    expect(j("2026-11-06T13:00:00Z")).toBe(true); // 10:00
    expect(j("2026-11-06T21:30:00Z")).toBe(true); // 18:30
    expect(j("2026-11-06T21:31:00Z")).toBe(false); // 18:31
    expect(j("2026-11-06T17:00:00Z", false)).toBe(false); // feriado ou fim de semana
  });
});

describe("AC-9 - agenda por pendencia (relogio injetado)", () => {
  const SEXTA_17H = new Date("2026-11-06T20:00:00Z");
  const habilitadas = (ids: string[]) => new Map(ids.map((id) => [id, { habilitada: true, termos_revisados: true }]));
  const base = (extra: Record<string, unknown> = {}) => ({
    agora: SEXTA_17H, pregaoHoje: true, semCatalogo: 0, rvCobertos: 4, lacunasHistorico: 0, ultimoCdi: "2026-11-05",
    ultimoPregaoAnterior: "2026-11-05", fundos: 0, ativosNoticias: 0, execs: new Map(), marcas: {},
    fontes: habilitadas(["brapi", "bcb-sgs", "tesouro", "cvm-informe", "cvm-ipe", "gdelt"]), ...extra,
  });
  const jobs = (e: unknown) => agenda.calcularPendencias(e).map((p: { job: string }) => p.job);
  const minAtras = (m: number) => new Date(SEXTA_17H.getTime() - m * 60000);

  it("pregao aberto e nunca coletado: cotacoes devida (e tesouro: nunca verificado)", () => {
    const j = jobs(base());
    expect(j).toContain("cotacoes");
    expect(j).toContain("tesouro");
  });
  it("passada recente (< 30 min): cotacoes nao e devida; entre 10 e 30 min o canario verifica o horario da fonte", () => {
    const e = base({ execs: new Map([["cotacoes", { ok: minAtras(12), tentativa: minAtras(12), puladaDesab: null }]]) });
    const j = jobs(e);
    expect(j).not.toContain("cotacoes");
    expect(j).toContain("canario");
    expect(jobs(base({ execs: new Map([["cotacoes", { ok: minAtras(5), tentativa: minAtras(5), puladaDesab: null }]]) }))).not.toContain("canario");
  });
  it("fonte sem horario no canario: o canario nao e mais pedido no dia (passada fixa de 30 min vale)", () => {
    const e = base({ execs: new Map([["cotacoes", { ok: minAtras(12), tentativa: minAtras(12), puladaDesab: null }]]), marcas: { brapi: { canarioSemHorario: true } } });
    expect(jobs(e)).not.toContain("canario");
  });
  it("fim de semana, feriado e vespera sem sessao (pregaoHoje=false): nenhuma coleta de pregao", () => {
    const j = jobs(base({ pregaoHoje: false }));
    expect(j).not.toContain("cotacoes");
    expect(j).not.toContain("canario");
  });
  it("antes das 10:00 e depois das 18:30 nao ha cotacao; durante o pregao, sim", () => {
    for (const [iso, esperado] of [["2026-11-06T12:00:00Z", false], ["2026-11-06T14:00:00Z", true], ["2026-11-06T21:29:00Z", true], ["2026-11-06T21:40:00Z", false]] as const) {
      expect(jobs(base({ agora: new Date(iso) })).includes("cotacoes")).toBe(esperado);
    }
  });
  it("lacuna de dias uteis anteriores e recuperada no tick seguinte (historico), no maximo a cada 3 h", () => {
    expect(jobs(base({ lacunasHistorico: 2 }))).toContain("historico");
    const recente = base({ lacunasHistorico: 2, execs: new Map([["historico", { ok: null, tentativa: minAtras(60), puladaDesab: null }]]) });
    expect(jobs(recente)).not.toContain("historico");
    expect(jobs(base({ lacunasHistorico: 0 }))).not.toContain("historico");
  });
  it("sem ativo coberto no universo nao ha coleta da brapi", () => {
    const j = jobs(base({ rvCobertos: 0, lacunasHistorico: 3 }));
    expect(j.some((x: string) => ["cotacoes", "canario", "historico"].includes(x))).toBe(false);
  });
  it("indicadores: devidos quando o CDI nao tem o ultimo pregao esperado; 19:30 em diante espera o dia", () => {
    expect(jobs(base({ ultimoCdi: "2026-11-04" }))).toContain("indicadores");
    expect(jobs(base({ ultimoCdi: "2026-11-05" }))).not.toContain("indicadores");
    expect(jobs(base({ ultimoCdi: "2026-11-05", agora: new Date("2026-11-06T22:40:00Z") }))).toContain("indicadores"); // 19:40
    expect(jobs(base({ ultimoCdi: null }))).toContain("indicadores");
  });
  it("tesouro a cada 6 h; fundos so com fundo no universo, depois das 08:30, nunca aos domingos", () => {
    expect(jobs(base({ execs: new Map([["tesouro", { ok: minAtras(300), tentativa: minAtras(300), puladaDesab: null }]]) }))).not.toContain("tesouro");
    expect(jobs(base({ execs: new Map([["tesouro", { ok: minAtras(400), tentativa: minAtras(400), puladaDesab: null }]]) }))).toContain("tesouro");
    expect(jobs(base({ fundos: 0 }))).not.toContain("fundos");
    expect(jobs(base({ fundos: 2 }))).toContain("fundos");
    expect(jobs(base({ fundos: 2, agora: new Date("2026-11-06T11:00:00Z") }))).not.toContain("fundos"); // 08:00
    expect(jobs(base({ fundos: 2, agora: new Date("2026-11-08T15:00:00Z"), pregaoHoje: false }))).not.toContain("fundos"); // domingo
  });
  it("noticias: IPE a cada 12 h, GDELT a cada 4 h (dobra com 429 no dia)", () => {
    const n = (execs: Array<[string, number]>, marcas = {}) =>
      jobs(base({ ativosNoticias: 3, marcas, execs: new Map(execs.map(([k, m]) => [k, { ok: minAtras(m), tentativa: minAtras(m), puladaDesab: null }])) }));
    expect(n([])).toEqual(expect.arrayContaining(["noticias-ipe", "noticias-gdelt"]));
    expect(n([["noticias-gdelt", 200]])).not.toContain("noticias-gdelt");
    expect(n([["noticias-gdelt", 250]])).toContain("noticias-gdelt");
    expect(n([["noticias-gdelt", 250]], { gdelt: { ritmo2x: true } })).not.toContain("noticias-gdelt");
    expect(n([["noticias-ipe", 500]])).not.toContain("noticias-ipe");
  });
  it("fonte desligada nao entra na fila a cada tick: a recusa e registrada no maximo a cada 6 h", () => {
    const desligada = new Map([["brapi", { habilitada: false, termos_revisados: false }]]);
    expect(jobs(base({ fontes: desligada }))).toContain("cotacoes"); // primeira vez: runner registra a recusa
    const recente = base({ fontes: desligada, execs: new Map([["cotacoes", { ok: null, tentativa: null, puladaDesab: minAtras(30) }]]) });
    expect(jobs(recente)).not.toContain("cotacoes");
    const velha = base({ fontes: desligada, execs: new Map([["cotacoes", { ok: null, tentativa: null, puladaDesab: minAtras(400) }]]) });
    expect(jobs(velha)).toContain("cotacoes");
  });
  it("backoff (429) e disjuntor (401/403) vigentes suprimem a fonte; vencidos liberam", () => {
    const epoch = Math.floor(SEXTA_17H.getTime() / 1000);
    expect(jobs(base({ marcas: { brapi: { backoffAte: epoch + 600 } } }))).not.toContain("cotacoes");
    expect(jobs(base({ marcas: { brapi: { disjuntorAte: epoch + 3600 } } }))).not.toContain("cotacoes");
    expect(jobs(base({ marcas: { brapi: { backoffAte: epoch - 1, disjuntorAte: epoch - 1 } } }))).toContain("cotacoes");
  });
  it("catalogo pendente e o primeiro da fila", () => {
    expect(jobs(base({ semCatalogo: 2 }))[0]).toBe("catalogo");
  });
});
