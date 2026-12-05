import { describe, expect, it } from "vitest";
import { ehPregao, pregoesEntre, ultimoPregaoConcluido } from "@/domain/mercado/calendario";
import { estadoDaFonte, limiteForaDoArMin, type EntradaFonte } from "@/domain/mercado/estado-fonte";
import {
  dataIsoParaBr,
  dataLocalIso,
  formatarDataHora,
  formatarHora,
  formatarIdade,
  minutosEntre,
} from "@/domain/mercado/formato";
import {
  estadoDaCotacao,
  estadoSemCotacao,
  linhaAtualizacaoMercado,
  type ContextoMercado,
  type CotacaoParaSelo,
} from "@/domain/mercado/frescor";
import { montarSerie, periodoPadrao, variacaoPct, type PontoBanco } from "@/domain/mercado/grafico";

const FECHADOS = new Set(["2026-11-02", "2026-11-20", "2026-12-24", "2026-12-31"]);
const em = (iso: string) => new Date(iso);
/** O Intl pt-BR separa o R$ do numero com espaco nao separavel. */
const nb = (t: string) => t.replaceAll("R$ ", "R$ ");

/** Contexto de mercado para um instante: 2026-11-06 e uma sexta com pregao 10:00-17:55 (Brasilia). */
function contexto(agoraIso: string, abertoAgora: boolean, ultimoConcluido: string | null): ContextoMercado {
  const agora = em(agoraIso);
  return { agora, dataLocal: dataLocalIso(agora), pregaoAbertoAgora: abertoAgora, ultimoPregaoConcluido: ultimoConcluido, fechados: FECHADOS };
}

const cotacao = (coletadoEm: string, referenciaEm: string | null = null): CotacaoParaSelo => ({
  coletadoEm: em(coletadoEm),
  referenciaEm: referenciaEm ? em(referenciaEm) : null,
  fonteNome: "FonteTeste",
  atrasoNominalMin: 30,
});

describe("formato de hora e idade (fuso de Brasilia)", () => {
  it("converte UTC para Brasilia", () => {
    expect(formatarHora(em("2026-11-06T17:35:00Z"))).toBe("14:35");
    expect(formatarDataHora(em("2026-11-06T17:30:00Z"))).toBe("06/11/2026 às 14:30");
    expect(dataLocalIso(em("2026-11-07T01:30:00Z"))).toBe("2026-11-06");
    expect(dataIsoParaBr("2026-11-06")).toBe("06/11/2026");
  });
  it.each([
    [0, "há menos de 1 min"],
    [12, "há 12 min"],
    [59, "há 59 min"],
    [60, "há 1 h"],
    [200, "há 3 h 20 min"],
    [1440, "há 1 dia"],
    [2 * 1440 + 30, "há 2 dias"],
  ])("idade de %s min -> %s", (min, texto) => {
    expect(formatarIdade(min)).toBe(texto);
  });
  it("minutosEntre nunca e negativo", () => {
    expect(minutosEntre(em("2026-11-06T18:00:00Z"), em("2026-11-06T17:00:00Z"))).toBe(0);
    expect(minutosEntre(em("2026-11-06T17:00:00Z"), em("2026-11-06T17:35:59Z"))).toBe(35);
  });
});

describe("calendario de pregao", () => {
  it("fim de semana e feriado nao sao pregao", () => {
    expect(ehPregao("2026-11-06", FECHADOS)).toBe(true);
    expect(ehPregao("2026-11-07", FECHADOS)).toBe(false);
    expect(ehPregao("2026-11-02", FECHADOS)).toBe(false);
  });
  it("conta pregoes depois de uma data, ate outra, inclusive", () => {
    expect(pregoesEntre("2026-11-04", "2026-11-09", FECHADOS)).toEqual(["2026-11-05", "2026-11-06", "2026-11-09"]);
    expect(pregoesEntre("2026-11-06", "2026-11-06", FECHADOS)).toEqual([]);
  });
  it("ultimo pregao concluido: antes da abertura vale o dia util anterior", () => {
    const base = { diaDePregao: true, pregaoAbertoAgora: false, fechamento: "17:55" };
    expect(ultimoPregaoConcluido({ ...base, dataLocal: "2026-11-09", horaLocal: "09:00" }, FECHADOS)).toBe("2026-11-06");
    expect(ultimoPregaoConcluido({ ...base, dataLocal: "2026-11-09", horaLocal: "18:30" }, FECHADOS)).toBe("2026-11-09");
    expect(ultimoPregaoConcluido({ ...base, pregaoAbertoAgora: true, dataLocal: "2026-11-09", horaLocal: "12:00" }, FECHADOS)).toBe("2026-11-06");
    expect(ultimoPregaoConcluido({ dataLocal: "2026-11-08", diaDePregao: false, pregaoAbertoAgora: false, horaLocal: "12:00", fechamento: null }, FECHADOS)).toBe("2026-11-06");
  });
});

describe("selo de frescor: os 7 estados com relogio injetado", () => {
  const aberto = contexto("2026-11-06T17:35:00Z", true, "2026-11-05");

  it("atualizado", () => {
    const r = estadoDaCotacao(cotacao("2026-11-06T17:35:00Z", "2026-11-06T17:30:00Z"), aberto);
    expect(r).toMatchObject({ estado: "atualizado", tom: "neutro", forte: false, texto: "FonteTeste · 14:30 · atraso até 30 min" });
  });
  it("atualizado sem horario da fonte usa o horario da coleta", () => {
    const r = estadoDaCotacao(cotacao("2026-11-06T17:35:00Z"), aberto);
    expect(r.texto).toBe("FonteTeste · coletado às 14:35 · atraso até 30 min");
  });
  it("atualizado no limite de 60 min; 61 min ja e atrasado", () => {
    expect(estadoDaCotacao(cotacao("2026-11-06T16:35:00Z"), aberto).estado).toBe("atualizado");
    expect(estadoDaCotacao(cotacao("2026-11-06T16:34:00Z"), aberto).estado).toBe("atrasado");
  });
  it("atrasado", () => {
    const r = estadoDaCotacao(cotacao("2026-11-06T14:00:00Z"), aberto);
    expect(r).toMatchObject({ estado: "atrasado", tom: "alerta", forte: false });
    expect(r.texto).toBe("Atrasado: última atualização às 11:00 (há 3 h 35 min) · FonteTeste");
  });
  it("fechado: fora do pregao com dado do ultimo pregao", () => {
    const fechado = contexto("2026-11-08T15:00:00Z", false, "2026-11-06");
    const r = estadoDaCotacao(cotacao("2026-11-06T21:00:00Z", "2026-11-06T20:55:00Z"), fechado);
    expect(r).toMatchObject({ estado: "fechado", tom: "neutro", forte: false, texto: "FonteTeste · Fechamento de 06/11" });
  });
  it("desatualizado: dois pregoes concluidos sem coleta", () => {
    const quarta = contexto("2026-11-11T15:00:00Z", true, "2026-11-10");
    const r = estadoDaCotacao(cotacao("2026-11-06T20:50:00Z"), quarta);
    expect(r).toMatchObject({ estado: "desatualizado", tom: "alerta", forte: true, textoExtra: "O valor mostrado é o último coletado." });
    expect(r.texto).toBe("Desatualizado desde 06/11 às 17:50 · FonteTeste");
  });
  it("um unico pregao sem coleta e atrasado, nao desatualizado", () => {
    const terca = contexto("2026-11-10T15:00:00Z", true, "2026-11-09");
    const r = estadoDaCotacao(cotacao("2026-11-06T20:50:00Z"), terca);
    expect(r.estado).toBe("atrasado");
    expect(r.texto).toBe("Atrasado: última atualização em 06/11 às 17:50 (há 3 dias) · FonteTeste");
  });
  it("sem_cotacao, sem_cobertura e aguardando", () => {
    expect(estadoSemCotacao({ coberto: true, situacao: "sem_dado", fonteNome: "FonteTeste" })).toMatchObject({
      estado: "sem_cotacao",
      tom: "alerta",
      texto: "Sem cotação na fonte · FonteTeste não tem dado deste ativo",
    });
    expect(estadoSemCotacao({ coberto: false, situacao: "pendente", fonteNome: null })).toMatchObject({
      estado: "sem_cobertura",
      tom: "info",
      texto: "Sem cotação automática nesta etapa",
    });
    expect(estadoSemCotacao({ coberto: true, situacao: "pendente", fonteNome: null })).toMatchObject({
      estado: "aguardando",
      tom: "info",
      texto: "Aguardando a primeira coleta",
    });
  });
  it("o texto nunca diz tempo real nem ao vivo", () => {
    const todos = [
      estadoDaCotacao(cotacao("2026-11-06T17:35:00Z"), aberto).texto,
      estadoDaCotacao(cotacao("2026-11-06T14:00:00Z"), aberto).texto,
      estadoSemCotacao({ coberto: true, situacao: null, fonteNome: null }).texto,
    ].join(" ");
    expect(todos).not.toMatch(/tempo real|ao vivo/i);
  });
});

describe("linha de atualizacao do mercado", () => {
  it("pregao aberto e em dia", () => {
    const ctx = contexto("2026-11-06T17:40:00Z", true, "2026-11-05");
    expect(linhaAtualizacaoMercado({ ultimaCotacaoEm: em("2026-11-06T17:35:00Z") }, ctx)).toEqual({
      texto: "Dados de mercado atualizados às 14:35.",
      tom: "neutro",
    });
  });
  it("pregao fechado", () => {
    const ctx = contexto("2026-11-08T15:00:00Z", false, "2026-11-06");
    expect(linhaAtualizacaoMercado({ ultimaCotacaoEm: em("2026-11-06T21:00:00Z") }, ctx)).toEqual({
      texto: "Mercado fechado. Último fechamento: 06/11/2026.",
      tom: "neutro",
    });
  });
  it("pregao aberto e coleta atrasada", () => {
    const ctx = contexto("2026-11-06T17:35:00Z", true, "2026-11-05");
    expect(linhaAtualizacaoMercado({ ultimaCotacaoEm: em("2026-11-06T14:15:00Z") }, ctx)).toEqual({
      texto: "Dados de mercado atrasados: última coleta às 11:15 (há 3 h 20 min).",
      tom: "alerta",
    });
  });
  it("nenhuma coleta ainda", () => {
    const ctx = contexto("2026-11-06T17:35:00Z", true, "2026-11-05");
    expect(linhaAtualizacaoMercado({ ultimaCotacaoEm: null }, ctx)).toEqual({
      texto: "Ainda não há dados de mercado coletados neste computador.",
      tom: "info",
    });
  });
});

describe("estado da fonte", () => {
  const ctx = contexto("2026-11-06T17:35:00Z", true, "2026-11-05");
  const base: EntradaFonte = {
    id: "gdelt",
    habilitada: true,
    termosRevisados: true,
    requerChave: false,
    cobertura: "ampla",
    ultimaOk: em("2026-11-06T16:00:00Z"),
    ultima: { status: "ok", inicio: em("2026-11-06T15:59:00Z"), fim: em("2026-11-06T16:00:00Z") },
    nCobertos: null,
  };
  it("em dia", () => {
    expect(estadoDaFonte(base, ctx)).toMatchObject({ estado: "em_dia", rotulo: "Em dia", tom: "neutro", forte: false });
  });
  it("atrasada sem falha: o coletor nao rodou", () => {
    const r = estadoDaFonte({ ...base, ultimaOk: em("2026-11-06T04:00:00Z"), ultima: { status: "ok", inicio: em("2026-11-06T03:59:00Z"), fim: em("2026-11-06T04:00:00Z") } }, ctx);
    expect(r).toMatchObject({ estado: "atrasada", rotulo: "Atrasada", tom: "alerta", forte: false });
    expect(r.observacao).toContain("Sem falha registrada: o coletor não rodou");
  });
  it("falhou tem precedencia sobre atrasada", () => {
    const r = estadoDaFonte({ ...base, ultimaOk: em("2026-11-05T04:00:00Z"), ultima: { status: "falha", inicio: em("2026-11-06T17:00:00Z"), fim: em("2026-11-06T17:01:00Z") } }, ctx);
    expect(r).toMatchObject({ estado: "falhou", rotulo: "Falhou", forte: true });
  });
  it("uma falha antiga seguida de sucesso nao conta", () => {
    const r = estadoDaFonte({ ...base, ultima: { status: "falha", inicio: em("2026-11-06T10:00:00Z"), fim: em("2026-11-06T10:01:00Z") } }, ctx);
    expect(r.estado).toBe("em_dia");
  });
  it("desligada, por termos nao revisados ou por configuracao", () => {
    expect(estadoDaFonte({ ...base, habilitada: false, termosRevisados: false }, ctx).observacao).toBe(
      "Desligada: os termos de uso ainda não foram revisados.",
    );
    expect(estadoDaFonte({ ...base, habilitada: false }, ctx)).toMatchObject({ estado: "desligada", rotulo: "Desligada", observacao: "Desligada pela configuração." });
  });
  it("modo de testes (sem chave)", () => {
    const r = estadoDaFonte({ ...base, id: "brapi", requerChave: true, cobertura: "restrita", nCobertos: 4 }, ctx);
    expect(r).toMatchObject({ estado: "sem_chave", rotulo: "Modo de testes (sem chave)", tom: "info" });
    expect(r.observacao).toContain("cobre 4 ativos");
  });
  it("nenhuma coleta registrada de fonte ligada e atrasada", () => {
    expect(estadoDaFonte({ ...base, ultimaOk: null, ultima: null }, ctx).estado).toBe("atrasada");
  });
});

describe("limiar de fonte de noticias fora do ar", () => {
  it("segue a cadencia da fonte: GDELT 6 h; CVM IPE (semanal) 10 dias; desconhecida 6 h", () => {
    expect(limiteForaDoArMin("gdelt")).toBe(6 * 60);
    expect(limiteForaDoArMin("cvm-ipe")).toBe(10 * 1440);
    expect(limiteForaDoArMin("outra")).toBe(6 * 60);
  });
});

describe("variacao percentual da legenda (decimal exato)", () => {
  it.each([
    ["36.1", "37.8", "4.71"],
    ["37.8", "36.1", "-4.50"],
    ["10", "10", "0.00"],
    ["0.5", "1", "100.00"],
    ["100.005", "100.01", "0.00"],
  ])("de %s a %s", (a, b, esperado) => {
    expect(variacaoPct(a, b)).toBe(esperado);
  });
  it("valor invalido ou base zero devolve null", () => {
    expect(variacaoPct("0", "5")).toBeNull();
    expect(variacaoPct("abc", "5")).toBeNull();
  });
});

describe("serie do grafico", () => {
  const ponto = (data: string, fechamento: string, x: number, y: number, lacunaAntes = false): PontoBanco => ({
    data,
    fechamento,
    x,
    y,
    lacunaAntes,
    ajustado: false,
  });
  const opcoes = { codigo: "FEAA3", periodo: "3m" as const, rotuloSerie: "Fechamento", totalPeriodo: 3, truncada: false, fechados: FECHADOS };

  it("sem pontos nao ha serie", () => {
    expect(montarSerie([], opcoes)).toBeNull();
  });

  it("monta caminho, extremos, descricao e legenda a partir de pontos ja normalizados", () => {
    const s = montarSerie(
      [ponto("2026-08-10", "36.10", 0, 940), ponto("2026-10-01", "38.40", 600, 60), ponto("2026-11-06", "37.80", 1000, 200)],
      opcoes,
    )!;
    expect(s.linha).toBe("M0 940 L600 60 L1000 200");
    expect(s.maximo).toBe(nb("R$ 38,40"));
    expect(s.minimo).toBe(nb("R$ 36,10"));
    expect(s.primeiraData).toBe("10/08");
    expect(s.ultimaData).toBe("06/11");
    expect(s.titulo).toBe("Fechamento de FEAA3 em 3 meses");
    expect(s.descricao).toContain(nb("de R$ 36,10 (10/08) a R$ 37,80 (06/11), variação de +4,71%."));
    expect(s.descricao).toContain(nb("Mínimo de R$ 36,10 e máximo de R$ 38,40"));
    expect(s.pontos[2]!.texto).toBe(nb("06/11/2026: R$ 37,80"));
  });

  it("lacuna: o caminho ganha um M extra e a lacuna lista os pregoes sem dado", () => {
    const s = montarSerie(
      [ponto("2026-10-20", "30.00", 0, 500), ponto("2026-10-21", "30.10", 100, 480), ponto("2026-10-26", "30.20", 600, 470, true), ponto("2026-10-27", "30.30", 700, 450)],
      { ...opcoes, totalPeriodo: 4 },
    )!;
    expect(s.linha.match(/M/g)).toHaveLength(2);
    expect(s.linha).toBe("M0 500 L100 480 M600 470 L700 450");
    expect(s.lacunas).toEqual([{ de: "2026-10-22", ate: "2026-10-23", n: 2 }]);
  });

  it("um ponto so: linha com um M e sem area", () => {
    const s = montarSerie([ponto("2026-11-06", "37.80", 500, 500)], { ...opcoes, totalPeriodo: 1 })!;
    expect(s.linha).toBe("M500 500");
    expect(s.area).toBe("");
    expect(s.descricao).toBe(nb("Fechamento de FEAA3 em 3 meses: R$ 37,80 em 06/11/2026."));
  });

  it("cruzando o ano as datas ganham o ano", () => {
    const s = montarSerie([ponto("2025-12-30", "10", 0, 500), ponto("2026-01-05", "11", 1000, 100)], { ...opcoes, totalPeriodo: 2 })!;
    expect(s.primeiraData).toBe("30/12/2025");
    expect(s.ultimaData).toBe("05/01/2026");
  });

  it("periodo padrao: 3 meses, ou o historico inteiro com menos de 22 pregoes", () => {
    expect(periodoPadrao(63)).toBe("3m");
    expect(periodoPadrao(21)).toBe("desde-inicio");
  });
});
