// Testes do seed de demonstracao. SEM Docker e SEM banco: o executor e injetado.
import { describe, expect, it } from "vitest";
// @ts-expect-error modulo .mjs sem tipos
import * as m from "../../scripts/seed-demo.mjs";

describe("trava: somente Supabase local", () => {
  it("aceita localhost, 127.0.0.1 e ::1", () => {
    for (const url of ["http://127.0.0.1:54321", "http://localhost:54321", "http://[::1]:54321", "https://localhost"]) {
      expect(() => m.assegurarUrlLocal(url)).not.toThrow();
    }
  });

  it("recusa hospedado, host enganoso, esquema estranho, vazio e invalido", () => {
    const ruins = [
      "https://abcdefgh.supabase.co",
      "http://localhost.evil.com:54321",
      "http://127.0.0.1.evil.com",
      "http://127.0.0.1@evil.com",
      "http://10.0.0.5:54321",
      "ftp://localhost",
      "file:///etc/passwd",
      "isto nao e url",
      "",
      "   ",
      undefined,
      null,
    ];
    for (const url of ruins) expect(() => m.assegurarUrlLocal(url)).toThrow(/recusado/);
  });

  it("le a URL do ambiente e, na falta, apenas essa variavel de .env.local", () => {
    const arquivo = [
      "OUTRA=valor-que-nao-deve-ser-lido",
      'NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:54321"',
      "",
    ].join("\n");
    expect(m.lerUrlSupabase({ NEXT_PUBLIC_SUPABASE_URL: "http://localhost:1" }, "x", () => arquivo)).toBe("http://localhost:1");
    expect(m.lerUrlSupabase({}, "x", () => arquivo)).toBe("http://127.0.0.1:54321");
    expect(m.lerUrlSupabase({}, "x", () => "")).toBe("");
  });
});

describe("main", () => {
  const ok = { status: 0, stdout: "", stderr: "" };

  it("recusa URL hospedada ANTES de qualquer chamada ao Docker", async () => {
    const chamadas: string[] = [];
    const executar = (cmd: string) => {
      chamadas.push(cmd);
      return ok;
    };
    await expect(
      m.main({ env: { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co" }, executar, log: () => {} }),
    ).rejects.toThrow(/SOMENTE contra o Supabase local/);
    expect(chamadas).toEqual([]);
  });

  it("orienta a carregar as series quando faltam e nao grava nada", async () => {
    const sqls: string[] = [];
    const executar = (cmd: string, args: string[], input?: string) => {
      if (cmd === "docker" && args[0] === "context") return { ...ok, stdout: "npipe:////./pipe/docker_engine" };
      if (cmd === "docker" && args[0] === "inspect") return { ...ok, stdout: "true|public.ecr.aws/supabase/postgres:17" };
      sqls.push(input ?? "");
      return { ...ok, stdout: "cdi|10\nselic|10\n" }; // sem ipca
    };
    await expect(
      m.main({ env: { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }, executar, log: () => {} }),
    ).rejects.toThrow(/ipca.*carregar-series-bcb\.mjs/s);
    expect(sqls).toHaveLength(1);
    expect(sqls[0]).toMatch(/serie_indice/);
  });

  it("seriesFaltantes aponta as ausentes", () => {
    expect(m.seriesFaltantes("cdi|3\nselic|3\nipca|3")).toEqual([]);
    expect(m.seriesFaltantes("")).toEqual(["cdi", "selic", "ipca"]);
  });
});

describe("SQL do seed", () => {
  const sql: string = m.montarSql();

  it("usa as RPCs reais como authenticated e nao soma dinheiro em JS", () => {
    expect(sql).toMatch(/set local role authenticated/);
    expect(sql.match(/public\.registrar_operacao\(/g)).toHaveLength(m.LANCAMENTOS.length);
    expect(sql).toMatch(/insert into public\.preco_manual/);
  });

  it("limpa somente o usuario demo (idempotencia) e aceita o termo vigente", () => {
    expect(sql).toMatch(/delete from public\.instrumento where membro_id = v_id/);
    expect(sql).toMatch(/delete from public\.importacao where membro_id = v_id/);
    expect(sql).toMatch(/private\.versao_termo_vigente\(\)/);
    expect(sql).not.toMatch(/truncate|drop /i);
  });

  it("cobre acoes, Tesouro, CDB pos e pre, LCI e fundo, com valores como texto", () => {
    const classes = new Set(m.LANCAMENTOS.map((l: { classe: string }) => l.classe));
    expect([...classes].sort()).toEqual(["acao", "cdb", "fundo", "lci", "tesouro"]);
    const codigos = m.LANCAMENTOS.map((l: { codigo: string }) => l.codigo);
    expect(codigos).toEqual(expect.arrayContaining(["PETR4", "VALE3", "ITUB4"]));
    expect(m.LANCAMENTOS.some((l: { tipo: string }) => l.tipo === "venda")).toBe(true);
    for (const l of m.LANCAMENTOS) {
      for (const campo of ["quantidade", "preco_unitario", "valor", "taxas"]) {
        if (campo in l) expect(typeof l[campo]).toBe("string");
      }
    }
  });

  it("usa e-mail ficticio local e senha fixa descartavel", () => {
    expect(m.DEMO_EMAIL).toBe("demo@plutos.local");
    expect(m.DEMO_SENHA.length).toBeGreaterThanOrEqual(12);
  });
});
