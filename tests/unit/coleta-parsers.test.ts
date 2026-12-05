// Parsers e sanitizacao: ZIP (SEG-16), CSV (SEG-15), JSON (SEG-14), titulo e URL (SEG-30/31), vinculo (SEG-37).
import { describe, expect, it } from "vitest";
import zlib from "node:zlib";
import { Readable } from "node:stream";
import { construirZip, erros, texto, vinculo, zip } from "./coleta-api";

const NOME = /^dados_\d{6}\.csv$/;
const lerTudo = async (fluxo: Readable) => {
  const partes: Buffer[] = [];
  for await (const c of fluxo) partes.push(c as Buffer);
  return Buffer.concat(partes);
};

describe("SEG-16 - ZIP seguro", () => {
  it("le uma entrada valida (deflate e stored) conferindo tamanho e CRC", async () => {
    const buf = construirZip([
      { nome: "dados_202611.csv", dados: "a;b\n1;2\n" },
      { nome: "dados_202610.csv", dados: "x;y\n", metodo: 0 },
    ]);
    const entradas = zip.listarZip(buf, NOME);
    expect(entradas.map((e: { nome: string }) => e.nome)).toEqual(["dados_202611.csv", "dados_202610.csv"]);
    expect((await lerTudo(zip.abrirEntradaZip(buf, entradas[0]))).toString()).toBe("a;b\n1;2\n");
    expect((await lerTudo(zip.abrirEntradaZip(buf, entradas[1]))).toString()).toBe("x;y\n");
  });
  it.each([
    ["traversal ..", "../../x.csv"],
    ["barra", "dir/dados_202611.csv"],
    ["barra invertida", "dir\\dados_202611.csv"],
    ["unidade", "C:\\x\\dados_202611.csv"],
    ["fluxo alternativo", "dados_202611.csv:ads"],
    ["nome reservado", "CON.csv"],
    ["nome fora da allowlist", "malicioso.exe"],
    ["absoluto", "/etc/passwd"],
    ["vazio", ""],
  ])("recusa nome %s", (_t, nome) => {
    expect(() => zip.listarZip(construirZip([{ nome, dados: "x" }]), NOME)).toThrowError(erros.ErroColeta);
  });
  it("recusa entradas duplicadas (inclusive por caixa)", () => {
    const buf = construirZip([{ nome: "dados_202611.csv", dados: "1" }, { nome: "DADOS_202611.CSV", dados: "2" }]);
    expect(() => zip.listarZip(buf, /^dados_\d{6}\.csv$/i)).toThrow();
  });
  it("recusa criptografada, metodo desconhecido, link simbolico", () => {
    expect(() => zip.listarZip(construirZip([{ nome: "dados_202611.csv", dados: "x", flags: 1 }]), NOME)).toThrow();
    expect(() => zip.listarZip(construirZip([{ nome: "dados_202611.csv", dados: "x", metodo: 0, feitoPor: (3 << 8) | 20, attrExterno: (0o120777 << 16) >>> 0 }]), NOME)).toThrow();
    const buf = construirZip([{ nome: "dados_202611.csv", dados: "x" }]);
    const cd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt16LE(99, cd + 10); // metodo 99
    expect(() => zip.listarZip(buf, NOME)).toThrow();
  });
  it("recusa mais entradas que o teto", () => {
    const muitas = Array.from({ length: 25 }, (_, i) => ({ nome: `dados_2026${String(i).padStart(2, "0")}.csv`, dados: "x" }));
    expect(() => zip.listarZip(construirZip(muitas), NOME)).toThrow();
    expect(() => zip.listarZip(construirZip(muitas.slice(0, 20)), NOME)).not.toThrow();
  });
  it("recusa Zip64, multi-disco, lixo e arquivo vazio", () => {
    const buf = construirZip([{ nome: "dados_202611.csv", dados: "x" }]);
    const z64 = Buffer.from(buf);
    z64.writeUInt32LE(0xffffffff, z64.length - 22 + 16);
    expect(() => zip.listarZip(z64, NOME)).toThrow();
    const md = Buffer.from(buf);
    md.writeUInt16LE(1, md.length - 22 + 4);
    expect(() => zip.listarZip(md, NOME)).toThrow();
    expect(() => zip.listarZip(Buffer.from("isto nao e um zip, e so texto qualquer aqui"), NOME)).toThrow();
    expect(() => zip.listarZip(Buffer.alloc(0), NOME)).toThrow();
  });
  it("bomba de compressao (1 MB -> 1 GB declarado): razao > 100:1 e recusada na listagem", () => {
    const comp = zlib.deflateRawSync(Buffer.alloc(8 * 1024 * 1024, 0), { level: 9 });
    const buf = construirZip([{ nome: "dados_202611.csv", dados: Buffer.alloc(1), comprimido: comp, declarado: 8 * 1024 * 1024 }]);
    expect(comp.length).toBeLessThan(20 * 1024);
    expect(() => zip.listarZip(buf, NOME)).toThrow();
  });
  it("soma descomprimida acima do teto e recusada", () => {
    const buf = construirZip([{ nome: "dados_202611.csv", dados: Buffer.alloc(300, 0x41) }]);
    expect(() => zip.listarZip(buf, NOME, { maxTotal: 100 })).toThrow();
  });
  it("tamanho DECLARADO menor que o real aborta o fluxo ao exceder; maior tambem e erro", async () => {
    const real = Buffer.from("x".repeat(5000));
    const menor = construirZip([{ nome: "dados_202611.csv", dados: real, declarado: 10 }]);
    const e1 = zip.listarZip(menor, NOME)[0];
    await expect(lerTudo(zip.abrirEntradaZip(menor, e1))).rejects.toMatchObject({ codigo: "zip_invalido" });
    const maior = construirZip([{ nome: "dados_202611.csv", dados: "curto", declarado: 9999 }]);
    const e2 = zip.listarZip(maior, NOME)[0];
    await expect(lerTudo(zip.abrirEntradaZip(maior, e2))).rejects.toMatchObject({ codigo: "zip_invalido" });
  });
  it("entrada que declara 1 KB e entrega 40 MB aborta cedo (memoria limitada)", async () => {
    const comp = zlib.deflateRawSync(Buffer.alloc(40 * 1024 * 1024, 0x20));
    const buf = construirZip([{ nome: "dados_202611.csv", dados: Buffer.alloc(1), comprimido: comp, declarado: 1024 }]);
    const e = zip.listarZip(buf, NOME)[0];
    const antes = process.memoryUsage().rss;
    await expect(lerTudo(zip.abrirEntradaZip(buf, e))).rejects.toMatchObject({ codigo: "zip_invalido" });
    expect(process.memoryUsage().rss - antes).toBeLessThan(200 * 1024 * 1024);
  });
  it("CRC adulterado e detectado", async () => {
    const buf = construirZip([{ nome: "dados_202611.csv", dados: "conteudo" }]);
    const cd = buf.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    buf.writeUInt32LE(0xdeadbeef, cd + 16);
    await expect(lerTudo(zip.abrirEntradaZip(buf, zip.listarZip(buf, NOME)[0]))).rejects.toMatchObject({ codigo: "zip_invalido" });
  });
  it("nunca grava em disco: o modulo nao importa fs", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(new URL("../../jobs/lib/zip.mjs", import.meta.url), "utf8")).not.toMatch(/node:fs|writeFile|createWriteStream/);
  });
});

describe("SEG-15 - CSV, linhas e numeros", () => {
  const linhas = async (buf: Buffer, enc = "utf-8") => {
    const out: string[] = [];
    for await (const l of texto.linhasDe(buf, { encoding: enc })) out.push(l);
    return out;
  };
  it("preserva acentos de ISO-8859-1 decodificado explicitamente", async () => {
    const latin = Buffer.from("Sao;S\xe3o Paulo;a\xe7\xe3o\r\n", "latin1");
    expect(await linhas(latin, "windows-1252")).toEqual(["Sao;S\u00e3o Paulo;a\u00e7\u00e3o"]);
  });
  it("linhas: CRLF/LF, vazias ignoradas, ultima sem quebra", async () => {
    expect(await linhas(Buffer.from("a\r\n\r\nb\nc"))).toEqual(["a", "b", "c"]);
  });
  it("linha acima de 64 KB e rejeitada (com ou sem quebra)", async () => {
    await expect(linhas(Buffer.from("x".repeat(70 * 1024) + "\n"))).rejects.toMatchObject({ codigo: "parse" });
    await expect(linhas(Buffer.from("x".repeat(70 * 1024)))).rejects.toMatchObject({ codigo: "parse" });
  });
  it("dividirCsv: aspas, aspas duplas, delimitador dentro de aspas, aspas nao fechadas, colunas demais", () => {
    expect(texto.dividirCsv('a;"b;c";"d""e";', ";")).toEqual(["a", "b;c", 'd"e', ""]);
    expect(() => texto.dividirCsv('a;"nao fecha', ";")).toThrow();
    expect(() => texto.dividirCsv(Array(150).fill("x").join(";"), ";")).toThrow();
  });
  it("decimais estritos: virgula, milhar com ponto; rejeita notacao cientifica e lixo", () => {
    expect(texto.decimalBr("1.234,56")).toBe("1234.56");
    expect(texto.decimalBr("-12,5")).toBe("-12.5");
    expect(texto.decimalBr("7")).toBe("7");
    for (const ruim of ["1,23e5", "--5", "1,2,3", "1.23.456,7", "NaN", "Infinity", "1e999", "", " ", "1,", ",5", "0x10"]) {
      expect(texto.decimalBr(ruim)).toBeNull();
    }
    expect(texto.decimalPonto("12.345678")).toBe("12.345678");
    for (const ruim of ["1e5", "1,5", "--1", "NaN", ".5"]) expect(texto.decimalPonto(ruim)).toBeNull();
  });
  it("datas estritas (inclusive 31/02) e digitos", () => {
    expect(texto.dataBr("05/11/2026")).toBe("2026-11-05");
    expect(texto.dataBr("31/02/2026")).toBeNull();
    expect(texto.dataIso("2026-02-29")).toBeNull();
    expect(texto.dataIso("2024-02-29")).toBe("2024-02-29");
    expect(texto.soDigitos("12.345.678/0001-95")).toBe("12345678000195");
  });
});

describe("SEG-14 - JSON e prototype pollution", () => {
  it("JSON profundo demais e tratado como parse (sem derrubar o processo)", async () => {
    const { brapi } = await import("./coleta-api");
    const fundo = "[".repeat(30) + "]".repeat(30);
    expect(() => brapi.interpretarResposta(Buffer.from(`{"results":${fundo}}`), "TSTA3", new Date())).toThrowError(erros.ErroColeta);
    const gigante = "[".repeat(10000) + "]".repeat(10000);
    expect(() => brapi.interpretarResposta(Buffer.from(gigante), "TSTA3", new Date())).toThrowError(erros.ErroColeta);
  });
  it("__proto__ na resposta nao polui Object.prototype", async () => {
    const { brapi } = await import("./coleta-api");
    const corpo = '{"__proto__":{"polu":1},"results":[{"symbol":"TSTA3","regularMarketPrice":10,"constructor":{"prototype":{"polu2":1}}}]}';
    brapi.interpretarResposta(Buffer.from(corpo), "TSTA3", new Date());
    expect(({} as Record<string, unknown>).polu).toBeUndefined();
    expect(({} as Record<string, unknown>).polu2).toBeUndefined();
  });
});

describe("SEG-30 - titulo de noticia", () => {
  it("HTML vira texto, nunca elemento", () => {
    const t = texto.sanitizarTitulo("<img src=x onerror=alert(1)>Lucro &amp; dividendos");
    expect(t).toBe("<img src=x onerror=alert(1)>Lucro & dividendos"); // texto literal; o React escapa na saida
  });
  it("remove bidirecionais, zero-width, controles e marcas de tag; NFC; espacos colapsados", () => {
    const sujo = "A\u202eB\u200bC\u0007D\u2066E\ufeffF\u{e0041}G   H\n\tI";
    expect(texto.sanitizarTitulo(sujo)).toBe("A B C D E FG H I");
    expect(texto.sanitizarTitulo("e\u0301")).toBe("\u00e9");
  });
  it("entidades sao decodificadas UMA vez (nao recursivamente)", () => {
    expect(texto.sanitizarTitulo("&amp;lt;b&amp;gt;")).toBe("&lt;b&gt;");
    expect(texto.decodificarEntidades("&#106;avascript:")).toBe("javascript:");
  });
  it("limite de 300 pontos de codigo e titulo vazio vira null", () => {
    expect([...texto.sanitizarTitulo("\u{1F600}".repeat(400))!].length).toBe(300);
    expect(texto.sanitizarTitulo("   \u200b  ")).toBeNull();
    expect(texto.sanitizarTitulo(42 as never)).toBeNull();
  });
});

describe("SEG-31 - URL de noticia", () => {
  const ruins = [
    "javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\tscript:alert(1)", " javascript:alert(1)", "data:text/html,<script>", "vbscript:x",
    "file:///etc/passwd", "blob:https://x.test/uuid", "//evil.test/x", "http://user:pw@host.test/x", "https://127.0.0.1/x", "https://[::1]/x",
    "https://2130706433/", "https://host/x\u0000", "https://localhost/x", "&#106;avascript:alert(1)", "ftp://x.test/y", "http://sem-https.test/x", "",
  ];
  it.each(ruins)("recusa %j", (u) => {
    expect(texto.canonizarUrl(u)).toBeNull();
  });
  it("aceita https, remove rastreamento e fragmento, normaliza host", () => {
    expect(texto.canonizarUrl("https://Exemplo.TEST/materia?id=7&utm_source=x&fbclid=y&gclid=z&mc_cid=1#topo")).toBe("https://exemplo.test/materia?id=7");
  });
  it("http so com permissao explicita; limite de 2048", () => {
    expect(texto.canonizarUrl("http://exemplo.test/x", { permitirHttp: true })).toBe("http://exemplo.test/x");
    expect(texto.canonizarUrl("https://exemplo.test/" + "a".repeat(2100))).toBeNull();
  });
  it("lista de hosts permitidos (links oficiais)", () => {
    expect(texto.canonizarUrl("https://www.rad.cvm.gov.br/x", { hostsPermitidos: ["www.rad.cvm.gov.br"] })).not.toBeNull();
    expect(texto.canonizarUrl("https://evil.test/x", { hostsPermitidos: ["www.rad.cvm.gov.br"] })).toBeNull();
  });
  it("veiculo vem do HOST (SEG-39), nunca de texto livre; IDN em punycode", () => {
    expect(texto.veiculoDoHost("https://www.exemplo.test/x")).toBe("exemplo.test");
    expect(texto.veiculoDoHost(texto.canonizarUrl("https://b\u00fccher.test/x")!)).toBe("xn--bcher-kva.test");
  });
});

describe("vinculo por razao social no formato da fonte de cotacoes (CA3)", () => {
  const indice = vinculo.criarIndiceAlias([
    { ativoId: "P", termo: "Empresa Sintetica Gama SA Pfd", tipo: "razao_social" },
    { ativoId: "V", termo: "Delta S.A.", tipo: "razao_social" },
  ]);
  const ids = (t: string) => vinculo.vincular(indice, t).map((x: { ativoId: string }) => x.ativoId);
  it("ignora classe da acao e sufixo societario quando sobram 2+ palavras", () => {
    expect(ids("EMPRESA SINTETICA GAMA S.A. - EMGA")).toEqual(["P"]);
    expect(ids("Empresa Sintetica Gama anuncia resultado")).toEqual(["P"]);
  });
  it("nome de uma palavra continua exigindo o sufixo (S.A. ou SA), para nao casar palavra comum", () => {
    expect(ids("DELTA S.A.")).toEqual(["V"]);
    expect(ids("DELTA SA")).toEqual(["V"]);
    expect(ids("o delta do rio")).toEqual([]);
  });
});

describe("SEG-37 - vinculo por tokens, sem regex com termo externo", () => {
  const indice = vinculo.criarIndiceAlias([
    { ativoId: "A", termo: "TSTA3", tipo: "ticker" },
    { ativoId: "A", termo: "Empresa Alfa", tipo: "razao_social" },
    { ativoId: "B", termo: "TSTB4", tipo: "ticker" },
    { ativoId: "B", termo: "Beta", tipo: "apelido" },
    { ativoId: "C", termo: ".*(", tipo: "apelido" },
    { ativoId: "C", termo: "ab", tipo: "ticker" },
  ]);
  it("acha ticker (alta), razao social (media) e apelido (baixa) ignorando acento e caixa", () => {
    const r = vinculo.vincular(indice, "Empresa ALFA (tsta3) sobe; analistas veem beta com cautela");
    const por = Object.fromEntries(r.map((x: { ativoId: string }) => [x.ativoId, x]));
    expect(por.A).toMatchObject({ motivo: "ticker_no_titulo", confianca: "alta" });
    expect(por.B).toMatchObject({ motivo: "sugerido", confianca: "baixa" });
  });
  it("nao confunde prefixo/sufixo de palavra e ignora aliases curtos demais", () => {
    expect(vinculo.vincular(indice, "TSTA33 e xtsta3 e Empresa").length).toBe(0);
    expect(vinculo.vincular(indice, "ab ab ab")).toEqual([]);
  });
  it("alias com caracteres de regex nao quebra nem casa tudo", () => {
    expect(vinculo.vincular(indice, "qualquer texto .*( aqui")).toEqual([]);
  });
  it("titulo adversarial de 300 caracteres e processado em < 50 ms", () => {
    const t0 = performance.now();
    vinculo.vincular(indice, "a".repeat(299) + "!");
    vinculo.vincular(indice, Array(150).fill("TSTA3").join(" "));
    expect(performance.now() - t0).toBeLessThan(50);
  });
  it("no maximo 10 vinculos por noticia", () => {
    const muitos = vinculo.criarIndiceAlias(Array.from({ length: 30 }, (_, i) => ({ ativoId: `X${i}`, termo: `TICK${String(i).padStart(2, "0")}`, tipo: "ticker" })));
    const titulo = Array.from({ length: 30 }, (_, i) => `TICK${String(i).padStart(2, "0")}`).join(" ");
    expect(vinculo.vincular(muitos, titulo).length).toBe(10);
  });
});
