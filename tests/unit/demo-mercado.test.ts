// Testes do mercado sintetico da demonstracao. SEM Docker e SEM banco: o executor e injetado.
import { describe, expect, it } from "vitest";
// @ts-expect-error modulo .mjs sem tipos
import * as d from "../../scripts/demo-mercado.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as s from "../../scripts/seed-demo.mjs";
import { EMAIL_DEMO, FONTE_NOTICIAS_DEMO, PREFIXO_FONTE_DEMO } from "@/lib/demonstracao";

const ATIVOS = d.ATIVOS_DEMO as { codigo: string; preco: string | null }[];
const NOTICIAS = d.NOTICIAS_DEMO as { slug: string; veiculo: string; titulo: string; ativos: string[] }[];

describe("dados ficticios", () => {
  it("toda noticia aponta para example.com e so cita ativos ficticios", () => {
    const ficticios = new Set(ATIVOS.map((a) => a.codigo));
    const reais = new Set((s.LANCAMENTOS as { codigo: string }[]).map((l) => l.codigo));
    for (const n of NOTICIAS) {
      expect(new URL(d.urlDaNoticia(n)).hostname).toMatch(/\.example\.com$/);
      for (const codigo of n.ativos) expect(ficticios.has(codigo), codigo).toBe(true);
    }
    // Nenhum preco inventado e atribuido a um ativo da carteira (empresas reais).
    for (const a of ATIVOS) expect(reais.has(a.codigo), a.codigo).toBe(false);
  });

  it("o app e os scripts concordam sobre os identificadores", () => {
    expect(s.DEMO_EMAIL).toBe(EMAIL_DEMO);
    expect(d.FONTE_DEMO).toBe(FONTE_NOTICIAS_DEMO);
    for (const id of [d.FONTE_DEMO, d.FONTE_DEMO_INSTAVEL] as string[]) expect(id.startsWith(PREFIXO_FONTE_DEMO)).toBe(true);
  });

  it("o SQL do mercado e uma transacao que so apaga o que e da demonstracao e nao usa fonte real", () => {
    const sql: string = d.montarSqlMercado(EMAIL_DEMO);
    expect(sql).toMatch(/^\s*begin;/);
    expect(sql).toMatch(/commit;\s*$/);
    expect(sql).not.toMatch(/\b(truncate|drop|alter)\b/i);
    expect(sql).not.toMatch(/'(brapi|b3-cotahist-arquivo|gdelt|cvm-ipe|sec-edgar|bcb-sgs)'/);
    for (const apagar of sql.match(/delete from [^;]+;/g) ?? []) expect(apagar).toMatch(/demo-|EXMP3/);
  });

  it("series sinteticas nunca sobrescrevem as existentes e se identificam como demonstracao", () => {
    const sql: string = d.montarSqlSeriesSinteticas();
    expect(sql.match(/on conflict \(serie, data_ref\) do nothing/g)).toHaveLength(2);
    expect(sql).not.toMatch(/do update|delete|truncate/i);
    expect(sql).toContain("demo-sintetica");
    expect(sql).not.toContain("bcb-sgs");
  });
});

describe("opcoes do seed", () => {
  it("sem opcao nada a mais; --completo liga tudo; opcao desconhecida e erro", () => {
    expect(s.lerOpcoes([])).toEqual({ series: false, mercado: false, titular: false });
    expect(s.lerOpcoes(["--completo"])).toEqual({ series: true, mercado: true, titular: true });
    expect(s.lerOpcoes(["--mercado"])).toEqual({ series: false, mercado: true, titular: false });
    expect(() => s.lerOpcoes(["--remoto"])).toThrow(/opcao desconhecida/);
  });

  const ok = { status: 0, stdout: "", stderr: "" };

  it("--completo contra URL hospedada e recusado antes de qualquer chamada", async () => {
    const chamadas: string[] = [];
    await expect(
      s.main({
        args: ["--completo"],
        env: { NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co" },
        executar: (cmd: string) => (chamadas.push(cmd), ok),
        log: () => {},
      }),
    ).rejects.toThrow(/SOMENTE contra o Supabase local/);
    expect(chamadas).toEqual([]);
  });

  it("--completo para na trava quando o banco tem outras contas, sem gravar nada", async () => {
    const sqls: string[] = [];
    const executar = (_cmd: string, args: string[], input?: string) => {
      if (args[0] === "context") return { ...ok, stdout: "npipe:////./pipe/docker_engine" };
      if (args[0] === "inspect") return { ...ok, stdout: "true|public.ecr.aws/supabase/postgres:17" };
      sqls.push(input ?? "");
      return { status: 3, stdout: "", stderr: "ERROR: recusado: este banco local tem outras contas" };
    };
    await expect(
      s.main({ args: ["--completo"], env: { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }, executar, log: () => {} }),
    ).rejects.toThrow(/outras contas/);
    expect(sqls).toEqual([s.SQL_GUARDA_BANCO_DESCARTAVEL]);
  });

  it("--completo grava series, carteira, titular e mercado, nessa ordem, sem rede", async () => {
    const sqls: string[] = [];
    const executar = (cmd: string, args: string[], input?: string) => {
      if (cmd === "docker" && args[0] === "context") return { ...ok, stdout: "npipe:////./pipe/docker_engine" };
      if (cmd === "docker" && args[0] === "inspect") return { ...ok, stdout: "true|public.ecr.aws/supabase/postgres:17" };
      expect(cmd).toBe("docker");
      sqls.push(input ?? "");
      return { ...ok, stdout: (input ?? "").includes("group by serie") ? "cdi|1\nselic|1\nipca|1\n" : "" };
    };
    await s.main({ args: ["--completo"], env: { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321" }, executar, log: () => {} });
    const ordem = [/banco descartavel/, /insert into public\.serie_indice/, /group by serie/, /registrar_operacao/, /set papel = 'titular'/, /insert into public\.noticia /, /posicoes_carteira/];
    expect(sqls).toHaveLength(ordem.length);
    ordem.forEach((re, i) => expect(sqls[i]).toMatch(re));
  });
});
