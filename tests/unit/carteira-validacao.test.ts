import { describe, expect, it } from "vitest";
import { MSG_CAMPO, criarSchemaLinha, errosDaLinha, hojeSaoPaulo, normalizarData } from "@/modules/carteira/validacao";

const HOJE = "2026-11-07";
const csv = criarSchemaLinha("csv", HOJE);
const form = criarSchemaLinha("formulario", HOJE);

function erros(schema: typeof csv, entrada: Record<string, string | undefined>) {
  const r = schema.safeParse(entrada);
  if (r.success) return {};
  return Object.fromEntries(errosDaLinha(r.error).map((e) => [e.campo, e.mensagem]));
}

describe("normalizarData / hojeSaoPaulo", () => {
  it("aceita dd/mm/aaaa e aaaa-mm-dd; recusa dia inexistente", () => {
    expect(normalizarData("09/03/2026")).toBe("2026-03-09");
    expect(normalizarData("9/3/2026")).toBe("2026-03-09");
    expect(normalizarData("2026-03-09")).toBe("2026-03-09");
    expect(normalizarData("29/02/2026")).toBeNull();
    expect(normalizarData("29/02/2028")).toBe("2028-02-29");
    expect(normalizarData("31/04/2026")).toBeNull();
    expect(normalizarData("2026-13-01")).toBeNull();
    expect(normalizarData("ontem")).toBeNull();
  });

  it("usa o fuso de Sao Paulo (02:00 UTC ainda e o dia anterior)", () => {
    expect(hojeSaoPaulo(new Date("2026-11-07T02:00:00Z"))).toBe("2026-11-06");
    expect(hojeSaoPaulo(new Date("2026-11-07T15:00:00Z"))).toBe("2026-11-07");
  });
});

describe("linha de renda variavel", () => {
  const compra = { classe: "acao", tipo: "compra", codigo: "petr4", data: "02/01/2026", quantidade: "100", preco_unitario: "10,00" };

  it("normaliza ticker, data e decimais (H-05.1)", () => {
    const r = form.safeParse({ ...compra, taxas: "4,90", corretora: " Corretora X " });
    expect(r.success && r.data).toEqual({
      classe: "acao", codigo: "PETR4", tipo: "compra", data: "2026-01-02",
      quantidade: "100", preco_unitario: "10", taxas: "4.9", corretora: "Corretora X",
    });
  });

  it("aceita classe e tipo com acento e caixa diferente", () => {
    const r = csv.safeParse({ ...compra, classe: "FII", tipo: "Compra" });
    expect(r.success && r.data.classe).toBe("fii");
  });

  it("recusa data futura, quantidade zero, preco ausente e ticker invalido (H-05.8)", () => {
    expect(erros(form, { ...compra, data: "08/11/2026" }).data).toBe(MSG_CAMPO.dataFutura);
    expect(erros(form, { ...compra, quantidade: "0" }).quantidade).toBe(MSG_CAMPO.numero);
    expect(erros(form, { ...compra, preco_unitario: undefined }).preco_unitario).toBe(MSG_CAMPO.obrigatorio);
    expect(erros(form, { ...compra, codigo: "PE" }).codigo).toBe(MSG_CAMPO.codigoAcao);
    expect(erros(form, { ...compra, data: "2026-02-30" }).data).toBe(MSG_CAMPO.data);
    expect(erros(form, { ...compra, data: "01/01/1999" }).data).toBe(MSG_CAMPO.dataAntiga);
    expect(erros(form, { ...compra, quantidade: "-1" }).quantidade).toBe(MSG_CAMPO.negativo);
  });

  it("recusa venda com valor, termos de renda fixa e tipo de renda fixa", () => {
    expect(erros(csv, { ...compra, valor: "10" }).valor).toBe(MSG_CAMPO.naoSeAplica);
    expect(erros(csv, { ...compra, vencimento: "2030-01-01" }).vencimento).toBe(MSG_CAMPO.naoSeAplica);
    expect(erros(csv, { ...compra, indexador: "cdi" }).indexador).toBe(MSG_CAMPO.naoSeAplica);
    expect(erros(csv, { ...compra, tipo: "aplicacao" }).tipo).toBe(MSG_CAMPO.tipoClasse);
  });

  it("falha com campo desconhecido (strict)", () => {
    const r = csv.safeParse({ ...compra, cpf: "123" });
    expect(r.success).toBe(false);
    if (!r.success) expect(errosDaLinha(r.error)[0]?.campo).toBe("cpf");
  });

  it("no formulario, 1.234 e ambiguo; no CSV, e decimal", () => {
    expect(erros(form, { ...compra, quantidade: "1.234" }).quantidade).toBe(MSG_CAMPO.ambiguo);
    const r = csv.safeParse({ ...compra, quantidade: "1.234" });
    expect(r.success && r.data.quantidade).toBe("1.234");
  });
});

describe("renda fixa", () => {
  const cdb = {
    classe: "cdb", tipo: "aplicacao", codigo: "CDB Banco X", data: "2026-01-02", valor: "10000,00",
    indexador: "cdi", percentual_indexador: "110", vencimento: "01/01/2028", emissor: "Banco X",
  };

  it("CDB pos-fixado valido (H-05.3)", () => {
    const r = form.safeParse(cdb);
    expect(r.success && r.data).toMatchObject({ classe: "cdb", valor: "10000", indexador: "cdi", percentual_indexador: "110", vencimento: "2028-01-01", emissor: "Banco X" });
  });

  it("exige indexador, percentual (cdi/selic) ou taxa (pre/ipca) e vencimento", () => {
    expect(erros(form, { ...cdb, indexador: undefined }).indexador).toBe(MSG_CAMPO.obrigatorio);
    expect(erros(form, { ...cdb, percentual_indexador: undefined }).percentual_indexador).toBe(MSG_CAMPO.percentual);
    expect(erros(form, { ...cdb, indexador: "pre", percentual_indexador: undefined }).taxa).toBe(MSG_CAMPO.taxa);
    expect(erros(form, { ...cdb, vencimento: undefined }).vencimento).toBe(MSG_CAMPO.vencimento);
    expect(erros(form, { ...cdb, taxa: "5" }).taxa).toBe(MSG_CAMPO.naoSeAplica);
    expect(erros(form, { ...cdb, percentual_indexador: "1001" }).percentual_indexador).toContain("1000");
    expect(erros(form, { ...cdb, indexador: "xyz" }).indexador).toBe(MSG_CAMPO.indexador);
  });

  it("CDB nao aceita quantidade nem tipo de compra", () => {
    expect(erros(form, { ...cdb, quantidade: "1" }).quantidade).toBe(MSG_CAMPO.naoSeAplica);
    expect(erros(form, { ...cdb, tipo: "compra" }).tipo).toBe(MSG_CAMPO.tipoClasse);
  });

  it("valor aceita no maximo 2 casas (numeric(20,2))", () => {
    expect(erros(form, { ...cdb, valor: "10,555" }).valor).toContain("2 casas");
  });

  it("Tesouro por valor (aplicacao/resgate) ou por quantidade e PU (compra/venda) (H-05.4)", () => {
    const base = { classe: "tesouro", codigo: "Tesouro Selic 2029", data: "2026-02-01", indexador: "selic", percentual_indexador: "100", vencimento: "2029-03-01" };
    expect(form.safeParse({ ...base, tipo: "aplicacao", valor: "5000" }).success).toBe(true);
    expect(form.safeParse({ ...base, tipo: "compra", quantidade: "0,5", preco_unitario: "14000" }).success).toBe(true);
    expect(erros(form, { ...base, tipo: "compra", valor: "5000" }).tipo).toContain("aplicação ou resgate");
    expect(erros(form, { ...base, tipo: "aplicacao", quantidade: "1", preco_unitario: "10" }).tipo).toContain("compra ou venda");
    expect(erros(form, { ...base, tipo: "aplicacao", valor: "5000", quantidade: "1" }).valor).toBe(MSG_CAMPO.valorOuQuantidade);
    expect(erros(form, { ...base, tipo: "aplicacao" }).valor).toBe(MSG_CAMPO.valorOuQuantidade);
  });
});

describe("fundo e outro", () => {
  it("recusa CNPJ com digitos verificadores invalidos e envia so digitos (H-05.5)", () => {
    const fundo = { classe: "fundo", tipo: "compra", data: "2026-02-12", quantidade: "150,5", preco_unitario: "12,34" };
    const ok = form.safeParse({ ...fundo, codigo: "11.222.333/0001-81" });
    expect(ok.success && ok.data.codigo).toBe("11222333000181");
    expect(erros(form, { ...fundo, codigo: "11.222.333/0001-82" }).codigo).toBe(MSG_CAMPO.cnpj);
  });

  it("outro aceita identificador livre; recusa caractere de controle", () => {
    const outro = { classe: "outro", tipo: "compra", data: "2026-02-15", quantidade: "1", preco_unitario: "2500" };
    expect(form.safeParse({ ...outro, codigo: "Ativo externo 1" }).success).toBe(true);
    expect(erros(form, { ...outro, codigo: "a\u0007b" }).codigo).toBe(MSG_CAMPO.codigoLivre);
    expect(erros(form, { ...outro, codigo: "x".repeat(41) }).codigo).toBe(MSG_CAMPO.codigoLivre);
  });
});
