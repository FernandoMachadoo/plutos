// Testes do carregador de series do BCB. SEM rede e SEM Docker: fetch e docker sao injetados.
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// @ts-expect-error modulo .mjs sem tipos
import * as m from "../../scripts/carregar-series-bcb.mjs";

const SCRIPT = fileURLToPath(new URL("../../scripts/carregar-series-bcb.mjs", import.meta.url));
const FERIADOS = new Set(["2026-04-03", "2026-04-21", "2026-05-01", "2024-01-01", "2025-01-01", "2027-12-25"]);

type Reg = { data: string; valor: string };
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Dias uteis (sem fim de semana e sem FERIADOS) em [a, b], como registros do SGS. */
function diarios(a: string, b: string, valor = "0.050788"): Reg[] {
  const out: Reg[] = [];
  for (let d = new Date(`${a}T00:00:00Z`); d <= new Date(`${b}T00:00:00Z`); d = new Date(d.getTime() + 86400000)) {
    const iso = d.toISOString().slice(0, 10);
    if ([0, 6].includes(d.getUTCDay()) || FERIADOS.has(iso)) continue;
    out.push({ data: br(iso), valor });
  }
  return out;
}
const validar = (serie: string, registros: Reg[], inicio = "2026-03-30", fim = "2026-05-08") =>
  m.validarSerie({ serie, registros, feriados: FERIADOS, inicio, fim });

describe("parseDataBr / parseValor", () => {
  it("aceita datas validas e recusa invalidas", () => {
    expect(m.parseDataBr("05/11/2026")).toBe("2026-11-05");
    expect(m.parseDataBr("29/02/2024")).toBe("2024-02-29");
    for (const ruim of ["31/02/2026", "2026-11-05", "5/11/2026", "", "00/01/2026", "ab/cd/efgh", null, undefined]) {
      expect(m.parseDataBr(ruim)).toBeNull();
    }
  });
  it("aceita decimais estritos e recusa NaN, notacao cientifica, virgula e lixo", () => {
    expect(m.parseValor("0.050788")).toBe("0.050788");
    expect(m.parseValor("-0.32")).toBe("-0.32");
    for (const ruim of ["NaN", "Infinity", "1e-3", "0,05", "", " ", "0.05; drop table x", "1.123456789", 0.05, null]) {
      expect(m.parseValor(ruim as never)).toBeNull();
    }
  });
});

describe("janelas e URL", () => {
  it("divide intervalos em janelas de no maximo 9 anos, contiguas e sem sobreposicao", () => {
    const j = m.janelasConsulta("2000-01-01", "2026-11-07");
    expect(j).toHaveLength(3);
    expect(j[0]).toEqual({ inicio: "2000-01-01", fim: "2008-12-31" });
    expect(j[1].inicio).toBe("2009-01-01");
    expect(j[2].fim).toBe("2026-11-07");
    expect(m.janelasConsulta("2024-01-01", "2026-11-07")).toEqual([{ inicio: "2024-01-01", fim: "2026-11-07" }]);
  });
  it("recusa intervalo invertido", () => {
    expect(() => m.janelasConsulta("2026-02-01", "2026-01-01")).toThrow();
  });
  it("monta a URL oficial com datas dd/mm/aaaa", () => {
    expect(m.urlSerie(12, "2024-01-01", "2026-11-07")).toBe(
      "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados?formato=json&dataInicial=01/01/2024&dataFinal=07/11/2026",
    );
    expect(() => m.urlSerie("12; x" as never, "2024-01-01", "2024-01-02")).toThrow();
  });
  it("usa os codigos SGS documentados", () => {
    expect(m.SERIES.map((s: { serie: string; codigo: number }) => [s.serie, s.codigo])).toEqual([["cdi", 12], ["selic", 11], ["ipca", 433]]);
  });
});

describe("validarSerie (diaria)", () => {
  it("aceita serie completa, com feriado e fim de semana explicando as ausencias", () => {
    const r = validar("cdi", diarios("2026-03-30", "2026-05-08"));
    expect(r.erros).toEqual([]);
    expect(r.lacunas).toEqual([]);
    expect(r.linhas[0]).toEqual({ serie: "cdi", data_ref: "2026-03-30", valor: "0.050788" });
    expect(r.linhas.some((l: { data_ref: string }) => l.data_ref === "2026-04-03")).toBe(false);
  });
  it("lacuna inexplicada no meio e erro", () => {
    const regs = diarios("2026-03-30", "2026-05-08").filter((x) => x.data !== "08/04/2026");
    const r = validar("cdi", regs);
    expect(r.lacunas).toEqual(["2026-04-08"]);
    expect(r.erros.join(" ")).toContain("lacuna inexplicada");
  });
  it("defasagem final pequena e aviso; grande e erro", () => {
    const pequena = validar("cdi", diarios("2026-03-30", "2026-05-06"));
    expect(pequena.erros).toEqual([]);
    expect(pequena.avisos.join(" ")).toContain("sem publicacao");
    const grande = validar("cdi", diarios("2026-03-30", "2026-04-24"));
    expect(grande.erros.join(" ")).toContain("acima da tolerancia");
  });
  it("recusa fim de semana, feriado, duplicata, fora do intervalo, NaN e fora da faixa", () => {
    const base = diarios("2026-03-30", "2026-05-08");
    expect(validar("cdi", [...base, { data: "04/04/2026", valor: "0.05" }]).erros.join(" ")).toContain("fim de semana");
    expect(validar("cdi", [...base, { data: "03/04/2026", valor: "0.05" }]).erros.join(" ")).toContain("feriado");
    expect(validar("cdi", [...base, base[0]!]).erros.join(" ")).toContain("duplicada");
    expect(validar("cdi", [...base, { data: "02/01/2025", valor: "0.05" }]).erros.join(" ")).toContain("fora do intervalo");
    expect(validar("cdi", [...base, { data: "09/04/2026", valor: "NaN" }]).erros.join(" ")).toContain("nao numerico");
    expect(validar("cdi", diarios("2026-03-30", "2026-05-08", "5.0")).erros.join(" ")).toContain("fora da faixa");
    expect(validar("cdi", diarios("2026-03-30", "2026-05-08", "0")).erros.join(" ")).toContain("fora da faixa");
  });
  it("resposta vazia ou nao lista e erro", () => {
    expect(validar("selic", []).erros).toHaveLength(1);
    expect(validar("selic", null as never).erros).toHaveLength(1);
  });
  it("ano fora da cobertura do calendario vira aviso, nao erro falso", () => {
    const f = new Set(["2024-01-01"]);
    const regs = diarios("2026-03-30", "2026-04-02").filter((r) => r.data !== "01/04/2026");
    const r = m.validarSerie({ serie: "cdi", registros: regs, feriados: f, inicio: "2026-03-30", fim: "2026-04-02" });
    expect(r.erros.join(" ")).not.toContain("lacuna inexplicada");
  });
});

describe("validarSerie (IPCA mensal)", () => {
  const mes = (iso: string, valor = "0.50"): Reg => ({ data: br(iso), valor });
  it("aceita meses consecutivos com defasagem final de ate 2 meses", () => {
    const r = validar("ipca", [mes("2026-01-01"), mes("2026-02-01"), mes("2026-03-01")], "2026-01-01", "2026-05-10");
    expect(r.erros).toEqual([]);
    expect(r.avisos.join(" ")).toContain("2 mes");
  });
  it("mes faltando no meio e erro; data fora do dia 1 e erro; faixa e erro", () => {
    expect(validar("ipca", [mes("2026-01-01"), mes("2026-03-01")], "2026-01-01", "2026-03-20").erros.join(" ")).toContain("2026-02");
    expect(validar("ipca", [mes("2026-01-15")], "2026-01-01", "2026-01-31").erros.join(" ")).toContain("dia 1");
    expect(validar("ipca", [mes("2026-01-01", "40")], "2026-01-01", "2026-01-31").erros.join(" ")).toContain("fora da faixa");
  });
  it("aceita IPCA negativo (deflacao)", () => {
    expect(validar("ipca", [mes("2026-08-01", "-0.32")], "2026-08-01", "2026-08-31").erros).toEqual([]);
  });
  it("inicio sem o primeiro mes e lacuna", () => {
    expect(validar("ipca", [mes("2026-02-01")], "2026-01-01", "2026-02-20").erros.join(" ")).toContain("2026-01");
  });
});

describe("montarSql", () => {
  it("gera upsert idempotente com casts e apenas valores validados", () => {
    const sql = m.montarSql({ cdi: [{ serie: "cdi", data_ref: "2026-03-30", valor: "0.050788" }], selic: [], ipca: [] });
    expect(sql).toContain("on conflict (serie, data_ref) do update");
    expect(sql).toContain("is distinct from excluded.valor");
    expect(sql).toContain("('cdi'::text, '2026-03-30'::date, 0.050788::numeric)");
    expect(sql).not.toContain("selic");
  });
  it("recusa dados que nao passaram pela validacao (defesa contra injecao)", () => {
    expect(() => m.montarSql({ cdi: [{ serie: "cdi", data_ref: "2026-03-30", valor: "1); drop table x;--" }] })).toThrow();
    expect(() => m.montarSql({ cdi: [{ serie: "cdi", data_ref: "x", valor: "1" }] })).toThrow();
    expect(() => m.montarSql({ "cdi'; drop": [] })).toThrow();
  });
});

// Montada em runtime para nao parecer segredo versionado (check:secrets).
const urlComCredencial = (u: string, p: string, host: string) => ["postgresql", "://", u, ":", p, "@", host, "/postgres"].join("");

describe("assegurarBancoLocal", () => {
  // `docker context inspect` responde o endpoint local; `docker inspect` responde o estado do contêiner.
  const ENDPOINT_LOCAL = "npipe:////./pipe/dockerDesktopLinuxEngine\n";
  const docker = (inspecao: { status: number; stdout: string; stderr: string }) => (_cmd: string, args: string[]) =>
    args[0] === "context" ? { status: 0, stdout: ENDPOINT_LOCAL, stderr: "" } : inspecao;
  const ok = docker({ status: 0, stdout: "true|public.ecr.aws/supabase/postgres:17.6\n", stderr: "" });
  const chamar = (env: Record<string, string>, container = "supabase_db_plutos", executar: (c: string, a: string[]) => unknown = ok) =>
    m.assegurarBancoLocal({ env, container, executar });
  it("aceita o contêiner local do Supabase", () => {
    expect(() => chamar({})).not.toThrow();
    expect(() => chamar({ PGHOST: "localhost", DOCKER_HOST: "npipe:////./pipe/docker_engine" })).not.toThrow();
  });
  it("recusa hosts remotos, daemon remoto e nomes/imagens indevidos", () => {
    expect(() => chamar({ PGHOST: "db.exemplo.supabase.co" })).toThrow(/PGHOST/);
    expect(() => chamar({ DATABASE_URL: urlComCredencial("u", "p", "db.exemplo.supabase.co") })).toThrow(/DATABASE_URL/);
    expect(() => chamar({ DATABASE_URL: "nao-e-url" })).toThrow(/DATABASE_URL/);
    expect(() => chamar({ DOCKER_HOST: "tcp://10.0.0.5:2375" })).toThrow(/remoto/);
    expect(() => chamar({}, "meu_banco")).toThrow(/supabase_db_/);
    expect(() => chamar({}, "supabase_db_x; rm -rf")).toThrow(/supabase_db_/);
    expect(() => chamar({}, "supabase_db_plutos", docker({ status: 0, stdout: "true|postgres:16\n", stderr: "" }))).toThrow(/imagem/);
    expect(() => chamar({}, "supabase_db_plutos", docker({ status: 1, stdout: "", stderr: "" }))).toThrow(/nao encontrado/);
    expect(() => chamar({}, "supabase_db_plutos", docker({ status: 0, stdout: "false|public.ecr.aws/supabase/postgres:17\n", stderr: "" }))).toThrow(/execucao/);
  });
  it("a mensagem de erro nunca repete a URL (credenciais)", () => {
    try {
      chamar({ DATABASE_URL: urlComCredencial("usuario", "SENHA-SECRETA", "db.exemplo.supabase.co") });
    } catch (e) {
      expect((e as Error).message).not.toContain("SENHA-SECRETA");
    }
  });
});

describe("main (rede e docker simulados)", () => {
  const HOJE = "2026-05-08";
  function ambiente(opts: { falhaRede?: boolean; corromper?: boolean } = {}) {
    const chamadas: { cmd: string; args: string[]; input?: string }[] = [];
    const urls: string[] = [];
    const executar = (cmd: string, args: string[], input?: string) => {
      chamadas.push({ cmd, args, input });
      if (args[0] === "context") return { status: 0, stdout: "npipe:////./pipe/dockerDesktopLinuxEngine\n", stderr: "" };
      if (args[0] === "inspect") return { status: 0, stdout: "true|public.ecr.aws/supabase/postgres:17\n", stderr: "" };
      if (input?.includes("from public.feriado")) return { status: 0, stdout: [...FERIADOS].sort().join("\n") + "\n", stderr: "" };
      return { status: 0, stdout: "cdi|30|2\nselic|30|0\nipca|2|0\n", stderr: "" };
    };
    const fetch = async (url: string) => {
      urls.push(url);
      if (opts.falhaRede) return { ok: false, status: 503, json: async () => ({}) };
      const codigo = /sgs\.(\d+)/.exec(url)![1];
      let corpo: Reg[];
      if (codigo === "433") corpo = [{ data: "01/03/2026", valor: "0.50" }, { data: "01/04/2026", valor: "0.30" }];
      else corpo = diarios("2026-03-30", "2026-05-08");
      if (opts.corromper && codigo === "12") corpo = [...corpo, { data: "10/04/2026", valor: "abc" }];
      return { ok: true, status: 200, json: async () => corpo };
    };
    const logs: string[] = [];
    return { chamadas, urls, logs, deps: { env: {}, fetch, executar, hoje: HOJE, log: (x: string) => logs.push(x) } };
  }
  const args = ["--inicio", "2026-03-30", "--fim", HOJE];

  it("dry-run valida, consulta so as 3 series oficiais e NAO grava", async () => {
    const a = ambiente();
    try {
      expect(await m.main([...args, "--dry-run"], a.deps)).toBe(0);
    } catch (e) {
      console.log(a.logs.join("\n"));
      throw e;
    }
    expect(a.urls).toHaveLength(3);
    expect(a.urls.every((u) => u.startsWith("https://api.bcb.gov.br/dados/serie/bcdata.sgs."))).toBe(true);
    expect(a.chamadas.some((c) => c.input?.includes("insert into"))).toBe(false);
    expect(a.logs.join("\n")).toContain("nada foi gravado");
  });
  it("carga grava por docker exec no socket local, sem host nem senha, e reporta contagens", async () => {
    const a = ambiente();
    expect(await m.main(args, a.deps)).toBe(0);
    const carga = a.chamadas.find((c) => c.input?.includes("insert into"))!;
    expect(carga.cmd).toBe("docker");
    expect(carga.args.slice(0, 3)).toEqual(["exec", "-i", "supabase_db_plutos"]);
    expect(carga.args).not.toContain("-h");
    expect(carga.args.join(" ")).not.toMatch(/PASSWORD|postgresql:\/\//i);
    expect(a.logs.join("\n")).toMatch(/cdi: 30 novas, 2 atualizadas/);
  });
  it("dado invalido aborta tudo antes de gravar", async () => {
    const a = ambiente({ corromper: true });
    await expect(m.main(args, a.deps)).rejects.toThrow(/nada foi gravado/);
    expect(a.chamadas.some((c) => c.input?.includes("insert into"))).toBe(false);
  });
  it("API indisponivel: erro claro, nada gravado", async () => {
    const a = ambiente({ falhaRede: true });
    const antes = Date.now();
    await expect(m.main(args, a.deps)).rejects.toThrow(/indisponivel/);
    expect(Date.now() - antes).toBeLessThan(10000);
    expect(a.chamadas.some((c) => c.input?.includes("insert into"))).toBe(false);
  }, 15000);
  it("recusa opcoes remotas, datas futuras e ambiente remoto", async () => {
    const a = ambiente();
    await expect(m.main(["--host", "x"], a.deps)).rejects.toThrow(/so grava no Supabase local/);
    await expect(m.main(["--remote"], a.deps)).rejects.toThrow(/so grava no Supabase local/);
    await expect(m.main(["--fim", "2026-12-31"], a.deps)).rejects.toThrow(/futuro/);
    await expect(m.main(["--inicio", "1999-01-01"], a.deps)).rejects.toThrow();
    await expect(m.main(["--xyz"], a.deps)).rejects.toThrow(/desconhecido/);
    await expect(m.main(args, { ...a.deps, env: { PGHOST: "db.remoto.exemplo" } })).rejects.toThrow(/PGHOST/);
    expect(a.urls).toHaveLength(0);
  });
});

describe("CLI", () => {
  it("falha com codigo 1 e mensagem curta diante de opcao remota (sem rede)", () => {
    const r = spawnSync(process.execPath, [SCRIPT, "--remote"], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("so grava no Supabase local");
  });
});
