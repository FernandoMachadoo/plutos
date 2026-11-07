import { describe, expect, it } from "vitest";
import { LIMITE_BYTES, LIMITE_LINHAS, decodificarArquivo, detectarSeparador, parsearCsv } from "@/domain/carteira/csv";
import {
  colunaPrivada,
  hashLayout,
  hashLinha,
  chaveDeLinha,
  lerColunas,
  mapeamentoAutomatico,
  modeloCsv,
  normalizarTexto,
  sanearMapeamento,
  sha256Hex,
} from "@/domain/carteira/importacao";

const bytes = (t: string) => new TextEncoder().encode(t);

describe("limites", () => {
  it("1 MB e 2.000 linhas (conciliacao)", () => {
    expect(LIMITE_BYTES).toBe(1024 * 1024);
    expect(LIMITE_LINHAS).toBe(2000);
  });
});

describe("decodificarArquivo", () => {
  it("le UTF-8 com BOM e remove o BOM", () => {
    const r = decodificarArquivo(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("data;ação\n")]));
    expect(r).toEqual({ ok: true, texto: "data;ação\n", codificacao: "utf-8" });
  });

  it("cai para Windows-1252 quando nao e UTF-8 valido", () => {
    // "aplicação" em Windows-1252: ç = 0xE7, ã = 0xE3
    const r = decodificarArquivo(new Uint8Array([0x61, 0x70, 0x6c, 0x69, 0x63, 0x61, 0xe7, 0xe3, 0x6f]));
    expect(r).toEqual({ ok: true, texto: "aplicação", codificacao: "windows-1252" });
  });

  it("recusa conteudo binario (byte nulo), como xlsx renomeado ou UTF-16", () => {
    expect(decodificarArquivo(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x01]))).toEqual({ ok: false, motivo: "binario" });
    expect(decodificarArquivo(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toEqual({ ok: false, motivo: "binario" });
  });
});

describe("detectarSeparador", () => {
  it("escolhe o mais frequente na primeira linha com conteudo", () => {
    expect(detectarSeparador("a;b;c\n1,5;2,5;3")).toBe(";");
    expect(detectarSeparador("a,b,c\n1;2;3")).toBe(",");
    expect(detectarSeparador("abc\n")).toBe(";");
  });

  it("ignora separadores dentro de aspas, comentarios # e linhas em branco iniciais", () => {
    expect(detectarSeparador('"a,b,c";d;e')).toBe(";");
    expect(detectarSeparador("# nota, com, virgulas, muitas\n\na,b,c")).toBe(",");
  });
});

describe("parsearCsv (RFC 4180)", () => {
  it("separa celulas e numera as linhas do arquivo", () => {
    const r = parsearCsv("a;b\n1;2\r\n3;4", ";");
    expect(r).toEqual({
      ok: true,
      registros: [
        { linha: 1, celulas: ["a", "b"] },
        { linha: 2, celulas: ["1", "2"] },
        { linha: 3, celulas: ["3", "4"] },
      ],
    });
  });

  it("trata aspas, aspas duplas escapadas, separador e quebra de linha dentro de aspas", () => {
    const r = parsearCsv('a,b\n"x, y","diz ""oi"""\n"linha1\nlinha2",z\nfim,1', ",");
    if (!r.ok) throw new Error("parse");
    expect(r.registros[1]?.celulas).toEqual(["x, y", 'diz "oi"']);
    expect(r.registros[2]).toEqual({ linha: 3, celulas: ["linha1\nlinha2", "z"] });
    expect(r.registros[3]?.linha).toBe(5); // a quebra dentro das aspas conta
  });

  it("mantem linhas em branco como registros vazios (para contar como ignoradas)", () => {
    const r = parsearCsv("a;b\n\n1;2\n", ";");
    if (!r.ok) throw new Error("parse");
    expect(r.registros.map((x) => x.celulas)).toEqual([["a", "b"], [""], ["1", "2"]]);
  });

  it("acusa aspas abertas com a linha", () => {
    expect(parsearCsv('a;b\n1;"2\n3;4', ";")).toEqual({ ok: false, motivo: "aspas-abertas", linha: 2 });
  });
});

describe("cabecalho, privacidade e mapeamento", () => {
  it("normaliza cabecalhos", () => {
    expect(normalizarTexto("  Preço Unitário ")).toBe("preco_unitario");
    expect(normalizarTexto("Aplicação")).toBe("aplicacao");
    expect(normalizarTexto("% do CDI")).toBe("%_do_cdi");
  });

  it("descarta colunas de dado pessoal por palavra inteira", () => {
    for (const nome of ["CPF", "CPF do titular", "Conta", "numero_da_conta", "Agência", "Senha", "Nome Cliente", "Titular", "RG", "E-mail", "Telefone", "cnpj_titular"]) {
      expect(colunaPrivada(normalizarTexto(nome)), nome).toBe(true);
    }
    for (const nome of ["margem", "corretora", "contabil", "origem", "data", "valor"]) {
      expect(colunaPrivada(normalizarTexto(nome)), nome).toBe(false);
    }
  });

  it("reconhece o modelo e nunca mapeia coluna privada", () => {
    const colunas = lerColunas(["Data", "Tipo", "Classe", "Codigo", "CPF", "Quantidade"]);
    const m = mapeamentoAutomatico(colunas);
    expect(m).toMatchObject({ data: "data", tipo: "tipo", classe: "classe", codigo: "codigo", quantidade: "quantidade" });
    expect(colunas.find((c) => c.normalizado === "cpf")?.privada).toBe(true);
    // Mapeamento salvo apontando para coluna privada ou inexistente e descartado.
    expect(sanearMapeamento({ data: "cpf", tipo: "tipo", valor: "nao_existe", lixo: "x" }, colunas)).toEqual({ tipo: "tipo" });
    expect(sanearMapeamento(null, colunas)).toEqual({});
  });
});

describe("hashes", () => {
  it("sha256 em hexadecimal minusculo", async () => {
    expect(await sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("layout depende da ordem das colunas", async () => {
    const a = await hashLayout(lerColunas(["a", "b"]));
    const b = await hashLayout(lerColunas(["b", "a"]));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it("hash da linha muda com a ocorrencia; taxas ausente conta como 0", async () => {
    const base = { classe: "acao", codigo: "petr4", tipo: "compra", data: "2026-01-02", quantidade: "10", preco_unitario: "5" } as const;
    const k1 = chaveDeLinha({ ...base });
    expect(k1).toBe(chaveDeLinha({ ...base, taxas: "0" }));
    expect(k1).toContain("PETR4");
    expect(await hashLinha(k1, 1)).not.toBe(await hashLinha(k1, 2));
    expect(await hashLinha(k1, 1)).toBe(await hashLinha(k1, 1));
  });
});

describe("modelo para baixar (H-07)", () => {
  it("traz orientacao de privacidade, cabecalho, descricao e um exemplo por tipo de ativo", () => {
    const texto = modeloCsv();
    expect(texto).toContain("Não inclua CPF, número de conta nem senha");
    expect(texto).toContain("O PLUTOS não se conecta à corretora");
    const r = parsearCsv(texto, detectarSeparador(texto));
    if (!r.ok) throw new Error("parse");
    const dados = r.registros.filter((x) => !(x.celulas[0] ?? "").startsWith("#") && x.celulas.some((c) => c));
    const classes = dados.slice(1).map((x) => x.celulas[2]);
    for (const c of ["acao", "fii", "etf", "bdr", "tesouro", "cdb", "lci", "lca", "fundo", "outro"]) expect(classes).toContain(c);
  });
});
