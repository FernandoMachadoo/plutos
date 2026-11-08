import { describe, expect, it } from "vitest";
import { cnpjValido, somenteDigitos } from "@/domain/carteira/cnpj";
import { datasDaCurva } from "@/domain/carteira/curva";
import { compararDecimais, ehZero, normalizarDecimal, proporcaoPct, sinalDecimal } from "@/domain/carteira/decimal";
import {
  formatarData,
  formatarDiaMes,
  formatarMoeda,
  formatarMoedaComSinal,
  formatarParticipacao,
  formatarPercentual,
  formatarQuantidade,
} from "@/domain/carteira/formato";

const csv = { pontoAmbiguo: "decimal" } as const;
const form = { pontoAmbiguo: "erro" } as const;
const sem = (s: string) => s.replace(/[  ]/g, " ");

describe("normalizarDecimal", () => {
  it.each([
    ["1.234,56", "1234.56"],
    ["R$ 1.234,56", "1234.56"],
    ["12,50", "12.5"],
    ["10.5", "10.5"],
    ["110 %", "110"],
    ["0,10", "0.1"],
    [",5", "0.5"],
    ["007", "7"],
    ["100", "100"],
    ["35,2000000000", "35.2"],
  ])("aceita %s -> %s", (entrada, esperado) => {
    expect(normalizarDecimal(entrada, csv)).toEqual({ ok: true, valor: esperado });
  });

  it.each([
    ["", "vazio"],
    ["-5", "negativo"],
    ["−5", "negativo"],
    ["1e5", "formato"],
    ["NaN", "formato"],
    ["Infinity", "formato"],
    ["+5", "formato"],
    ["1,2,3", "formato"],
    ["12abc", "formato"],
    ["1.2.3", "formato"],
    ["1,12345678901", "casas"],
    ["1234567890123456", "grande"],
    ["12.34,5", "formato"],
  ])("recusa %j (%s)", (entrada, motivo) => {
    expect(normalizarDecimal(entrada, csv)).toEqual({ ok: false, motivo });
  });

  it("no formulario, ponto + tres digitos e ambiguo; varios pontos sao milhar", () => {
    expect(normalizarDecimal("1.234", form)).toEqual({ ok: false, motivo: "ambiguo" });
    expect(normalizarDecimal("1.234.567", form)).toEqual({ ok: true, valor: "1234567" });
    expect(normalizarDecimal("1.5", form)).toEqual({ ok: true, valor: "1.5" });
    expect(normalizarDecimal("1.234", csv)).toEqual({ ok: true, valor: "1.234" });
  });
});

describe("decimais em texto (sem ponto flutuante)", () => {
  it("proporcaoPct usa BigInt: 0,1 de 0,3 e 33,3 %", () => {
    expect(proporcaoPct("0.1", "0.3", 1)).toBe("33.3");
    expect(proporcaoPct("48000.00", "100000.00", 1)).toBe("48.0");
    expect(proporcaoPct("2", "3", 2)).toBe("66.67");
    expect(proporcaoPct("-5", "100", 2)).toBe("-5.00");
    expect(proporcaoPct("1", "0", 1)).toBeNull();
    expect(proporcaoPct("abc", "1", 1)).toBeNull();
  });

  it("sinal, zero e comparacao", () => {
    expect(sinalDecimal("-0.01")).toBe(-1);
    expect(sinalDecimal("0.00")).toBe(0);
    expect(sinalDecimal("12.5")).toBe(1);
    expect(sinalDecimal("1e5")).toBeNull();
    expect(ehZero("0.000")).toBe(true);
    expect(ehZero("0.001")).toBe(false);
    expect(compararDecimais("0.30", "0.3")).toBe(0);
    expect(compararDecimais("-1", "0.5")).toBe(-1);
    expect(compararDecimais("100.01", "100")).toBe(1);
  });
});

describe("formatacao pt-BR", () => {
  it("formata o texto exato do servidor, sem somar: 0,30 fica 0,30 (H-05.7)", () => {
    expect(sem(formatarMoeda("0.3"))).toBe("R$ 0,30");
    expect(sem(formatarMoeda("1234.5"))).toBe("R$ 1.234,50");
    expect(sem(formatarMoeda("-10"))).toBe("−R$ 10,00");
    expect(sem(formatarMoedaComSinal("330.15"))).toBe("+R$ 330,15");
    expect(sem(formatarMoedaComSinal("-355.8"))).toBe("−R$ 355,80");
    expect(sem(formatarMoedaComSinal("0"))).toBe("R$ 0,00");
    expect(formatarMoeda(null)).toBe("—");
    expect(formatarMoeda("abc")).toBe("—");
  });

  it("quantidade, percentuais e datas", () => {
    expect(formatarQuantidade("150.5")).toBe("150,5");
    expect(formatarQuantidade("0.1234567891")).toBe("0,1234567891");
    expect(sem(formatarPercentual("12.3456"))).toBe("+12,35%");
    expect(sem(formatarPercentual("-1.2"))).toBe("−1,20%");
    expect(sem(formatarParticipacao("48.3"))).toBe("48,3%");
    expect(formatarData("2026-03-09")).toBe("09/03/2026");
    expect(formatarData("2026-03-09T10:00:00Z")).toBe("09/03/2026");
    expect(formatarDiaMes("2026-03-09")).toBe("09/03");
    expect(formatarData(null)).toBe("—");
  });
});

describe("CNPJ", () => {
  it("valida digitos verificadores", () => {
    expect(cnpjValido("11222333000181")).toBe(true);
    expect(cnpjValido("11222333000182")).toBe(false);
    expect(cnpjValido("00000000000000")).toBe(false);
    expect(cnpjValido("1122233300018")).toBe(false);
    expect(somenteDigitos("11.222.333/0001-81")).toBe("11222333000181");
  });
});

describe("datasDaCurva", () => {
  it("inclui a primeira aplicacao, meses anteriores e o fim, em ordem", () => {
    expect(datasDaCurva("2026-01-10", "2026-05-31")).toEqual(["2026-01-10", "2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30", "2026-05-31"]);
    expect(datasDaCurva("2026-03-02", "2026-03-09")).toEqual(["2026-03-02", "2026-03-09"]);
    expect(datasDaCurva("2026-03-02", "2026-03-02")).toEqual(["2026-03-02"]);
  });
});
