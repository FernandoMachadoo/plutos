// Importador MANUAL do COTAHIST: desligado por padrao, so le arquivo local em entrada/, valida layout, protege contra
// zip slip/bomba/traversal e nunca baixa nada. Arquivos 100% sinteticos (tickers TST*, precos inventados, layout de
// 245 posicoes montado aqui): nenhum dado real da B3.
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import zlib from "node:zlib";
import {
  abrirBancoIsolado, bancoLocalDisponivel, comoSuperusuario, construirZip, contexto, cotahist, erros, execucao, jobs, loggerCaptura, type BancoIsolado,
} from "./coleta-api";

const temps: string[] = [];
const dirDados = () => {
  const d = mkdtempSync(join(tmpdir(), "plutos-cotahist-"));
  temps.push(d);
  mkdirSync(join(d, "entrada"));
  return d;
};
afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

// ---------------------------------------------------------------- construtor de registros de 245 posicoes
const num = (v: number | string, n: number) => String(v).padStart(n, "0").slice(-n);
const cent = (preco: string) => num(Math.round(Number(preco) * 100), 13);
function reg01(o: { data: string; codigo: string; ab?: string; max?: string; min?: string; ult?: string; qtd?: number; mercado?: string }): string {
  const l = Array(245).fill(" ");
  const poe = (ini: number, txt: string) => txt.split("").forEach((c, i) => (l[ini - 1 + i] = c));
  poe(1, "01");
  poe(3, o.data.replace(/-/g, ""));
  poe(11, "02");
  poe(13, o.codigo.padEnd(12));
  poe(25, o.mercado ?? "010");
  poe(57, cent(o.ab ?? "10.00"));
  poe(70, cent(o.max ?? "10.50"));
  poe(83, cent(o.min ?? "9.80"));
  poe(109, cent(o.ult ?? "10.20"));
  poe(153, num(o.qtd ?? 1000, 18));
  return l.join("");
}
const cab = (ano = "2025") => `00COTAHIST.${ano}BOVESPA 20251231`.padEnd(245, " ");
const rod = (total: number) => `99COTAHIST.2025BOVESPA 20251231${num(total, 11)}`.padEnd(245, " ");
function arquivo(linhas: string[], opcoes: { total?: number } = {}) {
  const todas = [cab(), ...linhas];
  todas.push(rod(opcoes.total ?? todas.length + 1));
  return todas.join("\r\n") + "\r\n";
}
const DIAS = ["2025-06-02", "2025-06-03", "2025-06-04", "2025-06-05", "2025-06-06"]; // segunda a sexta, sem feriado nacional

describe("aritmetica inteira e registros", () => {
  it("centavosParaTexto nunca usa ponto flutuante", () => {
    expect(cotahist.centavosParaTexto("0000000012345")).toBe("123.45");
    expect(cotahist.centavosParaTexto("0000000000005")).toBe("0.05");
    expect(cotahist.centavosParaTexto("9999999999999")).toBe("99999999999.99");
    expect(cotahist.centavosParaTexto("12a45")).toBeNull();
    expect(cotahist.centavosParaTexto("")).toBeNull();
  });
  it("interpreta um registro 01 e recusa linha de outro tamanho", () => {
    const r = cotahist.interpretarRegistro(reg01({ data: "2025-06-02", codigo: "TSTA3", ult: "10.20", qtd: 1234 }));
    expect(r).toMatchObject({ tipo: "01", data: "2025-06-02", codigo: "TSTA3", mercado: "010", abertura: "10.00", maxima: "10.50", minima: "9.80", fechamento: "10.20", volume: "1234" });
    expect(cotahist.interpretarRegistro("01curta")).toEqual({ tipo: "curta" });
    expect(cotahist.interpretarRegistro(reg01({ data: "2025-06-02", codigo: "TSTA3" }) + " ")).toEqual({ tipo: "curta" });
  });
  it("preco zero vira nulo e data impossivel vira nula", () => {
    const r = cotahist.interpretarRegistro(reg01({ data: "2025-06-02", codigo: "TSTA3", ab: "0.00" }));
    expect(r.abertura).toBeNull();
    const l = reg01({ data: "2025-06-02", codigo: "TSTA3" }).replace("20250602", "20250231");
    expect(cotahist.interpretarRegistro(l).data).toBeNull();
  });
});

describe("lerCotahist (validacao do arquivo)", () => {
  const ler = (txt: string, codigos = ["TSTA3"]) => cotahist.lerCotahist(Buffer.from(txt, "latin1"), new Set(codigos), "2026-11-08");
  it("le so mercado a vista dos codigos do catalogo; preco implausivel e rejeitado", async () => {
    const r = await ler(arquivo([
      reg01({ data: DIAS[0]!, codigo: "TSTA3" }),
      reg01({ data: DIAS[1]!, codigo: "TSTA3" }),
      reg01({ data: DIAS[1]!, codigo: "TSTB4" }), // fora do catalogo
      reg01({ data: DIAS[1]!, codigo: "TSTA3", mercado: "020" }), // fracionario
      reg01({ data: DIAS[2]!, codigo: "TSTA3", ult: "0.00" }), // fechamento zero
      reg01({ data: DIAS[3]!, codigo: "TSTA3", max: "5.00", min: "9.00" }), // minima > maxima
      reg01({ data: "2099-01-01", codigo: "TSTA3" }), // futuro
    ]));
    expect(r.linhas.map((x: { data: string }) => x.data)).toEqual([DIAS[0], DIAS[1]]);
    expect(r.rejeitadas).toBe(3);
  });
  it("SEG-19: contagem do rodape diferente da real rejeita o ARQUIVO", async () => {
    await expect(ler(arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" })], { total: 99 }))).rejects.toMatchObject({ codigo: "arquivo_invalido" });
  });
  it("sem cabecalho ou sem rodape: rejeitado", async () => {
    const sem = [reg01({ data: DIAS[0]!, codigo: "TSTA3" })].join("\r\n");
    await expect(ler(sem)).rejects.toMatchObject({ codigo: "arquivo_invalido" });
    await expect(ler([cab(), reg01({ data: DIAS[0]!, codigo: "TSTA3" })].join("\r\n"))).rejects.toMatchObject({ codigo: "arquivo_invalido" });
  });
  it("linha curta isolada em arquivo grande e tolerada (<= 0,1%); em arquivo pequeno rejeita", async () => {
    const muitas = Array.from({ length: 2000 }, (_, i) => reg01({ data: DIAS[i % 5]!, codigo: "TSTA3" }));
    const arq = arquivo([...muitas, "01linha-curta"]);
    // a linha curta e contada na paridade do rodape; 1 em 2002 = 0,05%
    const r = await ler(arq);
    expect(r.ruins).toBe(1);
    await expect(ler(arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" }), "01linha-curta"]))).rejects.toMatchObject({ codigo: "arquivo_invalido" });
  });
  it("linha gigante (1 GB sem quebra) e rejeitada sem estourar memoria", async () => {
    await expect(ler("0".repeat(5000))).rejects.toMatchObject({ codigo: "parse" });
  });
});

describe("abrirArquivo (SEG-17/18)", () => {
  it.each([
    "../x.txt", "..\\x.txt", "entrada/../x.txt", "COTAHIST_A2025.txt:ads", "COTAHIST.TXT", "COTAHIST_X2025.TXT", "COTAHIST_A2025.EXE",
    "cotahist_a2025.txt\0.exe", "C:\\Windows\\COTAHIST_A2025.TXT", "/etc/COTAHIST_A2025.TXT", "", "COTAHIST_A2025.TXT ",
  ])("recusa o nome %j", (nome) => {
    expect(() => cotahist.abrirArquivo(dirDados(), nome)).toThrowError(erros.ErroColeta);
  });
  it("arquivo ausente e erro distinto; arquivo valido abre", () => {
    const d = dirDados();
    expect(() => cotahist.abrirArquivo(d, "COTAHIST_A2025.TXT")).toThrowError(/nao encontrado/);
    writeFileSync(join(d, "entrada", "COTAHIST_A2025.TXT"), "x");
    expect(cotahist.abrirArquivo(d, "COTAHIST_A2025.TXT").caminho).toBe(join(d, "entrada", "COTAHIST_A2025.TXT"));
    expect(cotahist.abrirArquivo(d, "cotahist_a2025.txt")).toBeTruthy(); // allowlist e sem distincao de caixa
  });
  it("pasta entrada/ trocada por juncao/symlink e recusada", () => {
    const d = mkdtempSync(join(tmpdir(), "plutos-cotahist-"));
    const fora = mkdtempSync(join(tmpdir(), "plutos-fora-"));
    temps.push(d, fora);
    writeFileSync(join(fora, "COTAHIST_A2025.TXT"), "x");
    try {
      symlinkSync(fora, join(d, "entrada"), "junction");
    } catch {
      return;
    }
    expect(() => cotahist.abrirArquivo(d, "COTAHIST_A2025.TXT")).toThrowError(erros.ErroColeta);
  });
  it("ZIP: exatamente uma entrada COTAHIST_*.TXT; traversal, duas entradas e bomba sao recusados", async () => {
    const d = dirDados();
    const txt = arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" })]);
    const grava = (nome: string, buf: Buffer) => writeFileSync(join(d, "entrada", nome), buf);
    grava("COTAHIST_A2025.ZIP", construirZip([{ nome: "COTAHIST_A2025.TXT", dados: Buffer.from(txt, "latin1") }]));
    const ok = cotahist.abrirArquivo(d, "COTAHIST_A2025.ZIP");
    const r = await cotahist.lerCotahist(ok.fluxo(), new Set(["TSTA3"]), "2026-11-08");
    expect(r.linhas).toHaveLength(1);
    grava("COTAHIST_A2026.ZIP", construirZip([{ nome: "../../COTAHIST_A2026.TXT", dados: "x" }]));
    expect(() => cotahist.abrirArquivo(d, "COTAHIST_A2026.ZIP")).toThrowError(erros.ErroColeta);
    grava("COTAHIST_M062025.ZIP", construirZip([{ nome: "COTAHIST_M062025.TXT", dados: "x" }, { nome: "COTAHIST_M052025.TXT", dados: "y" }]));
    expect(() => cotahist.abrirArquivo(d, "COTAHIST_M062025.ZIP")).toThrowError(erros.ErroColeta);
    const comp = zlib.deflateRawSync(Buffer.alloc(8 * 1024 * 1024, 0x20), { level: 9 });
    grava("COTAHIST_D01062025.ZIP", construirZip([{ nome: "COTAHIST_D01062025.TXT", dados: Buffer.alloc(1), comprimido: comp, declarado: 8 * 1024 * 1024 }]));
    expect(() => cotahist.abrirArquivo(d, "COTAHIST_D01062025.ZIP")).toThrowError(erros.ErroColeta);
  });
  it("SEG-21: nenhum host da B3 e nenhuma chamada de rede existe no importador", () => {
    const fonte = readFileSync(new URL("../../jobs/coletores/cotahist.mjs", import.meta.url), "utf8");
    expect(fonte).not.toMatch(/b3\.com\.br|https?:\/\/|fetch\(|node:https?|\.obter\(|criarClienteHttp/);
    expect(readFileSync(new URL("../../jobs/coletores/fontes.mjs", import.meta.url), "utf8")).not.toMatch(/b3\.com\.br/);
  });
});

const temBanco = await bancoLocalDisponivel();
describe.skipIf(!temBanco)("importacao no banco (Supabase local, rollback)", () => {
  let bd: BancoIsolado;
  afterEach(async () => bd?.encerrar());
  async function ctxCom(dadosDir: string, ligado = true) {
    bd = await abrirBancoIsolado();
    await execucao.sincronizarCatalogo(bd.db, [{ classe: "acao", codigo: "TSTA3", origem: "carteira" }]);
    const { logger, linhas } = loggerCaptura();
    const ctx = contexto.criarContexto({ db: bd.db, logger, versao: "t", universo: async () => [], config: { cotahistAtivo: ligado, dadosDir, segredos: {} } });
    return { ctx, linhas };
  }
  const sql = async (t: string, p: unknown[] = []) => (await bd.db.query(t, p)).rows;
  const historico = () => sql("select h.data::text d, h.fechamento::text f, h.abertura::text a, h.volume::text v, h.fonte_id, h.origem, h.ajustado from public.cotacao_historico h join public.ativo a on a.id = h.ativo_id where a.codigo = 'TSTA3' order by 1");

  it("importa, descarta dia sem pregao e codigo fora do catalogo; idempotente por hash; arquivo preservado", async () => {
    const d = dirDados();
    const txt = arquivo([
      ...DIAS.slice(0, 3).map((x, i) => reg01({ data: x, codigo: "TSTA3", ult: `10.${i}0`, qtd: 1000 + i })),
      reg01({ data: "2025-06-07", codigo: "TSTA3" }), // sabado
      reg01({ data: DIAS[0]!, codigo: "TSTB4" }),
    ]);
    writeFileSync(join(d, "entrada", "COTAHIST_A2025.TXT"), Buffer.from(txt, "latin1"));
    const { ctx, linhas } = await ctxCom(d);
    const r = await cotahist.importarCotahist(ctx, { modo: "gravar", arquivo: "COTAHIST_A2025.TXT" });
    expect(r).toMatchObject({ itens: 3, parcial: true });
    expect(await historico()).toEqual([
      { d: "2025-06-02", f: "10.0000000000", a: "10.0000000000", v: "1000.0000", fonte_id: "b3-cotahist-arquivo", origem: "importacao_arquivo", ajustado: false },
      { d: "2025-06-03", f: "10.1000000000", a: "10.0000000000", v: "1001.0000", fonte_id: "b3-cotahist-arquivo", origem: "importacao_arquivo", ajustado: false },
      { d: "2025-06-04", f: "10.2000000000", a: "10.0000000000", v: "1002.0000", fonte_id: "b3-cotahist-arquivo", origem: "importacao_arquivo", ajustado: false },
    ]);
    expect(linhas.join("\n")).toContain("aviso_termos_b3"); // aviso dos termos registrado
    await expect(cotahist.importarCotahist(ctx, { modo: "gravar", arquivo: "COTAHIST_A2025.TXT" })).rejects.toMatchObject({ codigo: "ja_importado" });
    expect(readFileSync(join(d, "entrada", "COTAHIST_A2025.TXT")).length).toBeGreaterThan(0); // SEG-22: nao apaga
    const forcado = await cotahist.importarCotahist(ctx, { modo: "gravar", arquivo: "COTAHIST_A2025.TXT", forcar: true });
    expect((await historico()).length).toBe(3);
    expect(forcado.parcial).toBeDefined();
  });

  it("modo --sem-gravar valida e nao grava; --dry-run (plano) tambem nao grava", async () => {
    const d = dirDados();
    writeFileSync(join(d, "entrada", "COTAHIST_A2025.TXT"), Buffer.from(arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" })]), "latin1"));
    const { ctx } = await ctxCom(d);
    const r = await cotahist.importarCotahist(ctx, { modo: "validar", arquivo: "COTAHIST_A2025.TXT" });
    expect(r.extra).toMatchObject({ linhas: 1, total: 3 });
    expect(await historico()).toEqual([]);
  });

  it("chave desligada: nao abre arquivo nenhum (nem o inexistente) e devolve `importador_desligado`", async () => {
    const { ctx } = await ctxCom(dirDados(), false);
    await expect(cotahist.importarCotahist(ctx, { modo: "gravar", arquivo: "COTAHIST_A2025.TXT" })).rejects.toMatchObject({ codigo: "importador_desligado" });
    expect(() => cotahist.exigirImportadorLigado({ cotahistAtivo: false })).toThrow();
    expect(() => cotahist.exigirImportadorLigado({ cotahistAtivo: true })).not.toThrow();
  });

  it("duas travas: ligado por variavel E fonte habilitada com termos revisados no banco (A-8)", async () => {
    const d = dirDados();
    writeFileSync(join(d, "entrada", "COTAHIST_A2025.TXT"), Buffer.from(arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" })]), "latin1"));
    const { ctx } = await ctxCom(d);
    await comoSuperusuario(bd.db, () => bd.db.query("update public.fonte set habilitada = false, termos_revisados = false, termos_revisados_em = null where id = 'b3-cotahist-arquivo'"));
    const r1 = await jobs.rodarJob({ ctx, job: "cotahist", gatilho: "manual", opcoes: { arquivo: "COTAHIST_A2025.TXT" } });
    expect(r1).toMatchObject({ status: "pulada", erro_codigo: "fonte_desabilitada" });
    expect(await historico()).toEqual([]);
    await comoSuperusuario(bd.db, () => bd.db.query("update public.fonte set termos_revisados = true, termos_revisados_em = now(), habilitada = true where id = 'b3-cotahist-arquivo'"));
    const r2 = await jobs.rodarJob({ ctx, job: "cotahist", gatilho: "manual", opcoes: { arquivo: "COTAHIST_A2025.TXT" } });
    expect(r2).toMatchObject({ status: "ok", itens: 1 });
    expect((await sql("select gatilho from public.execucao_coleta where job = 'cotahist' order by id desc limit 1"))[0].gatilho).toBe("manual");
  });

  it("arquivo adulterado (rodape errado) nao grava nada", async () => {
    const d = dirDados();
    writeFileSync(join(d, "entrada", "COTAHIST_A2025.TXT"), Buffer.from(arquivo([reg01({ data: DIAS[0]!, codigo: "TSTA3" })], { total: 7 }), "latin1"));
    const { ctx } = await ctxCom(d);
    await expect(cotahist.importarCotahist(ctx, { modo: "gravar", arquivo: "COTAHIST_A2025.TXT" })).rejects.toMatchObject({ codigo: "arquivo_invalido" });
    expect(await historico()).toEqual([]);
  });
});
