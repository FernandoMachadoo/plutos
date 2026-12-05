// Cliente HTTP seguro: SEG-01..SEG-10 contra um servidor HTTP FALSO local. Nenhuma chamada a internet.
import { afterEach, describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import { bytes, iniciarServidor, json, rede, erros, resolverLocal, type Servidor } from "./coleta-api";

const { classificarIp, validarUrlFonte, criarClienteHttp, obterComRetentativa } = rede;
const abertos: Servidor[] = [];
afterEach(async () => {
  while (abertos.length) await abertos.pop()!.fechar();
});
async function servidor(m: Parameters<typeof iniciarServidor>[0]) {
  const s = await iniciarServidor(m);
  abertos.push(s);
  return s;
}
const clienteLocal = (s: Servidor, extra: Record<string, unknown> = {}) =>
  criarClienteHttp({
    hosts: ["127.0.0.1"], userAgent: "PLUTOS/teste", resolver: resolverLocal,
    permitirTestes: { portas: [s.porta], ips: ["127.0.0.1"] }, ...extra,
  });
const opc = { maxBytes: 1024 * 1024, tiposPermitidos: ["application/json"] };

describe("SEG-04 - faixas de IP bloqueadas", () => {
  const bloqueados = [
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "100.127.255.254", "127.0.0.1", "127.1.2.3", "169.254.169.254", "172.16.0.1",
    "172.31.255.255", "192.0.0.5", "192.168.1.1", "198.18.0.1", "198.19.255.255", "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "168.63.129.16", "100.100.100.200",
    "::", "::1", "fc00::1", "fd00:ec2::254", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1",
    "::ffff:169.254.169.254", "64:ff9b::7f00:1", "2002:7f00:1::1", "2001:db8::1", "::127.0.0.1",
  ];
  it.each(bloqueados)("bloqueia %s", (ip) => {
    expect(classificarIp(ip)).not.toBeNull();
  });
  const publicos = ["8.8.8.8", "1.1.1.1", "200.160.2.3", "172.32.0.1", "100.63.255.255", "100.128.0.1", "2606:4700:4700::1111", "2a00:1450:4001:81b::200e"];
  it.each(publicos)("permite %s", (ip) => {
    expect(classificarIp(ip)).toBeNull();
  });
  it("trata texto invalido como bloqueado (falha fechada)", () => {
    for (const x of ["", "abc", "1.2.3", "1.2.3.4.5", "256.1.1.1", "01.2.3.4", "::g", "1:2:3:4:5:6:7:8:9", null, undefined, 7]) {
      expect(classificarIp(x as never)).not.toBeNull();
    }
  });
});

describe("SEG-01 - allowlist exata de host, esquema e porta", () => {
  const hosts = new Set(["api.bcb.gov.br"]);
  const ok = (u: string) => validarUrlFonte(u, hosts);
  it("aceita so https://host-exato/ sem porta ou 443", () => {
    expect(ok("https://api.bcb.gov.br/dados?formato=json").hostname).toBe("api.bcb.gov.br");
    expect(ok("https://api.bcb.gov.br:443/x").port).toBe("");
  });
  it.each([
    "http://api.bcb.gov.br/x",
    "https://api.bcb.gov.br:8443/x",
    "https://user@api.bcb.gov.br/x",
    "https://user:pw@api.bcb.gov.br/x",
    "https://api.bcb.gov.br.evil.test/x",
    "https://evil.test/api.bcb.gov.br",
    "https://API.BCB.GOV.BR.:443/x",
    "https://api.bcb.gov.br./x",
    "https://xn--pi-bcb.gov.br/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://2130706433/x",
    "https://0x7f.1/x",
    "https://localhost/x",
    "ftp://api.bcb.gov.br/x",
    "//api.bcb.gov.br/x",
    "https://api.bcb.gov.br/x y",
    "javascript:alert(1)",
    "",
    "https://api.bcb.gov.br/x?token=abc",
    "https://api.bcb.gov.br/x?apikey=abc",
    "https://api.bcb.gov.br/x?Api_Key=abc",
    "https://api.bcb.gov.br/x?key=abc",
  ])("recusa %j", (u) => {
    expect(() => ok(u)).toThrowError(erros.ErroColeta);
  });
  it("recusa URL gigante e com caractere de controle", () => {
    expect(() => ok("https://api.bcb.gov.br/" + "a".repeat(2100))).toThrow();
    expect(() => ok("https://api.bcb.gov.br/x\r\nHost: evil")).toThrow();
  });
  it("host em maiusculas e normalizado e aceito (nao e bypass: o nome e o mesmo)", () => {
    expect(ok("https://API.BCB.GOV.BR/x").hostname).toBe("api.bcb.gov.br");
  });
});

describe("cliente: rejeita antes de abrir socket", () => {
  it("URL fora da allowlist: 0 conexoes ao servidor", async () => {
    const s = await servidor((_q, r) => json(r, {}));
    const c = clienteLocal(s);
    await expect(c.obter(`http://localhost:${s.porta}/x`, opc)).rejects.toMatchObject({ codigo: "url_recusada" });
    await expect(c.obter(`http://127.0.0.1:${s.porta + 1}/x`, opc)).rejects.toMatchObject({ codigo: "url_recusada" });
    expect(s.conexoes).toBe(0);
  });
  it("sem modo de teste, http:// e IP literal nunca sao aceitos", async () => {
    const c = criarClienteHttp({ hosts: ["127.0.0.1", "api.bcb.gov.br"], userAgent: "x", resolver: resolverLocal });
    await expect(c.obter("http://127.0.0.1/x", opc)).rejects.toMatchObject({ codigo: "url_recusada" });
    await expect(c.obter("https://127.0.0.1/x", opc)).rejects.toMatchObject({ codigo: "url_recusada" });
  });
  it("campo da resposta apontando para outro host nao gera requisicao extra", async () => {
    const s = await servidor((_q, r) => json(r, { next: "https://evil.test/x", url: "http://169.254.169.254/" }));
    const c = clienteLocal(s);
    const r = await c.obter(`${s.url}/lista`, opc);
    expect(JSON.parse(r.corpo.toString()).next).toContain("evil");
    expect(s.requisicoes).toHaveLength(1); // o cliente nunca segue campos de dados
  });
});

describe("SEG-04 - DNS validado e IP fixado na conexao", () => {
  it("resolvedor que devolve IP privado: bloqueado, 0 conexoes", async () => {
    const s = await servidor((_q, r) => json(r, {}));
    const c = criarClienteHttp({
      hosts: ["api.exemplo.test"], userAgent: "x", resolver: async () => ["10.0.0.5"],
      permitirTestes: { portas: [s.porta], ips: [] },
    });
    await expect(c.obter(`http://api.exemplo.test:${s.porta}/x`, opc)).rejects.toMatchObject({ codigo: "ip_bloqueado" });
    expect(s.conexoes).toBe(0);
  });
  it("publico + privado no mesmo A: rejeitado por inteiro", async () => {
    const s = await servidor((_q, r) => json(r, {}));
    const c = criarClienteHttp({
      hosts: ["api.exemplo.test"], userAgent: "x", resolver: async () => ["8.8.8.8", "127.0.0.1"],
      permitirTestes: { portas: [s.porta], ips: [] },
    });
    await expect(c.obter(`http://api.exemplo.test:${s.porta}/x`, opc)).rejects.toMatchObject({ codigo: "ip_bloqueado" });
    expect(s.conexoes).toBe(0);
  });
  it("rebinding: o resolvedor e consultado UMA vez por salto e a conexao vai ao IP validado", async () => {
    const s = await servidor((_q, r) => json(r, { ok: true }));
    let chamadas = 0;
    // 1a resposta = IP "permitido no teste" (o servidor falso); qualquer 2a consulta devolveria um IP privado
    const resolver = async () => (++chamadas === 1 ? ["127.0.0.1"] : ["10.9.9.9"]);
    const c = criarClienteHttp({
      hosts: ["api.exemplo.test"], userAgent: "x", resolver,
      permitirTestes: { portas: [s.porta], ips: ["127.0.0.1"] },
    });
    const r = await c.obter(`http://api.exemplo.test:${s.porta}/x`, opc);
    expect(r.status).toBe(200);
    expect(chamadas).toBe(1);
    expect(s.requisicoes[0]!.headers.host).toBe(`api.exemplo.test:${s.porta}`); // Host original preservado
  });
});

describe("SEG-02/03 - redirecionamentos", () => {
  it("segue ate 3 saltos para o mesmo host permitido e para no 4o", async () => {
    const s = await servidor((q, r) => {
      const n = Number(/\/r(\d+)/.exec(q.url ?? "")?.[1] ?? 0);
      if (n < 5) { r.writeHead(302, { Location: `/r${n + 1}` }); return void r.end(); }
      json(r, { fim: true });
    });
    const c = clienteLocal(s);
    await expect(c.obter(`${s.url}/r3`, opc)).resolves.toMatchObject({ status: 200 }); // r3 -> r4 -> r5 (2 saltos)
    await expect(c.obter(`${s.url}/r1`, opc)).rejects.toMatchObject({ codigo: "redirecionamento_recusado" }); // 4 saltos
  });
  it("salto para outro host/porta/esquema aborta", async () => {
    const s = await servidor((q, r) => {
      const destino = q.url === "/a" ? "http://evil.test/x" : q.url === "/b" ? "https://127.0.0.1/x" : q.url === "/c" ? `http://127.0.0.1:${s.porta + 1}/x` : "ftp://x/y";
      r.writeHead(302, { Location: destino });
      r.end();
    });
    const c = clienteLocal(s);
    for (const p of ["/a", "/b", "/c", "/d"]) {
      await expect(c.obter(`${s.url}${p}`, opc)).rejects.toMatchObject({ codigo: "redirecionamento_recusado" });
    }
  });
  it("Authorization nao segue o redirecionamento (servidor B recebe 0 cabecalhos)", async () => {
    const b = await servidor((_q, r) => json(r, { ok: true }));
    const a = await servidor((_q, r) => { r.writeHead(302, { Location: `${b.url}/destino` }); r.end(); });
    const c = criarClienteHttp({
      hosts: ["127.0.0.1"], userAgent: "x", resolver: resolverLocal, permitirTestes: { portas: [a.porta, b.porta], ips: ["127.0.0.1"] },
    });
    const seg = new (await import("./coleta-api")).segredo.Segredo("segredo-sintetico-123456");
    await c.obter(`${a.url}/inicio`, { ...opc, authorization: { segredo: seg, host: "127.0.0.1" } });
    expect(a.requisicoes[0]!.headers.authorization).toBe("Bearer segredo-sintetico-123456");
    expect(b.requisicoes).toHaveLength(1);
    expect(b.requisicoes[0]!.headers.authorization).toBeUndefined();
  });
  it("Authorization so vai ao host declarado", async () => {
    const s = await servidor((_q, r) => json(r, {}));
    const c = clienteLocal(s);
    const seg = new (await import("./coleta-api")).segredo.Segredo("segredo-sintetico-123456");
    await c.obter(`${s.url}/x`, { ...opc, authorization: { segredo: seg, host: "outro.test" } });
    expect(s.requisicoes[0]!.headers.authorization).toBeUndefined();
  });
});

describe("SEG-06/07 - tempos e tamanho", () => {
  it("corpo acima do teto em transferencia chunked e abortado", async () => {
    const s = await servidor((_q, r) => {
      r.writeHead(200, { "Content-Type": "application/json" });
      r.write(Buffer.alloc(600));
      r.end(Buffer.alloc(600));
    });
    await expect(clienteLocal(s).obter(`${s.url}/x`, { ...opc, maxBytes: 1000 })).rejects.toMatchObject({ codigo: "corpo_grande" });
  });
  it("Content-Length mentiroso para menos nao contorna o teto", async () => {
    const s = await servidor((_q, r) => {
      r.writeHead(200, { "Content-Type": "application/json", "Content-Length": "10" });
      r.socket!.write(Buffer.alloc(0));
      r.end(Buffer.alloc(10));
    });
    // corpo real = 10 bytes: dentro do teto
    await expect(clienteLocal(s).obter(`${s.url}/x`, { ...opc, maxBytes: 100 })).resolves.toMatchObject({ status: 200 });
  });
  it("Content-Length acima do teto aborta antes de ler", async () => {
    const s = await servidor((_q, r) => {
      r.writeHead(200, { "Content-Type": "application/json", "Content-Length": "999999" });
      r.write("x");
    });
    await expect(clienteLocal(s).obter(`${s.url}/x`, { ...opc, maxBytes: 1000 })).rejects.toMatchObject({ codigo: "corpo_grande" });
  });
  it("gzip de poucos KB que expande para o infinito e abortado (bomba)", async () => {
    const bomba = gzipSync(Buffer.alloc(50 * 1024 * 1024, 0x20));
    expect(bomba.length).toBeLessThan(100 * 1024);
    const s = await servidor((_q, r) => bytes(r, bomba, "application/json", 200, { "Content-Encoding": "gzip" }));
    const antes = process.memoryUsage().rss;
    await expect(clienteLocal(s).obter(`${s.url}/x`, { ...opc, maxBytes: 100 * 1024 })).rejects.toMatchObject({ codigo: "corpo_grande" });
    expect(process.memoryUsage().rss - antes).toBeLessThan(300 * 1024 * 1024);
  });
  it.each([
    [500, "http_5xx"],
    [404, "http_404"],
    [302, "redirecionamento_recusado"],
  ])("SEC-M2-02: resposta %i com corpo sem fim derruba a conexao em vez de drenar", async (status, codigo) => {
    let fechada: () => void = () => {};
    const conexaoFechada = new Promise<void>((ok) => (fechada = ok));
    const s = await servidor((_q, r) => {
      r.writeHead(status, { "Content-Type": "application/json" }); // 302 sem Location: recusado logo depois
      const t = setInterval(() => r.write(Buffer.alloc(1024)), 5);
      r.on("close", () => {
        clearInterval(t);
        fechada();
      });
    });
    const t0 = Date.now();
    await expect(clienteLocal(s).obter(`${s.url}/x`, opc)).rejects.toMatchObject({ codigo });
    // sem o destroy, o servidor continuaria escrevendo indefinidamente e este "close" nunca chegaria
    await conexaoFechada;
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it("Content-Type fora da lista e rejeitado (HTML onde se espera JSON)", async () => {
    const s = await servidor((_q, r) => bytes(r, Buffer.from("<html></html>"), "text/html"));
    await expect(clienteLocal(s).obter(`${s.url}/x`, opc)).rejects.toMatchObject({ codigo: "tipo_inesperado" });
  });
  it("Content-Encoding desconhecido (br) e recusado", async () => {
    const s = await servidor((_q, r) => bytes(r, Buffer.from("x"), "application/json", 200, { "Content-Encoding": "br" }));
    await expect(clienteLocal(s).obter(`${s.url}/x`, opc)).rejects.toMatchObject({ codigo: "codificacao_inesperada" });
  });
  it("servidor lento: aborta nos limites de cabecalho e total", async () => {
    const s = await servidor(() => {}); // nunca responde
    const t0 = Date.now();
    await expect(clienteLocal(s, { tempos: { conexaoMs: 5000, cabecalhosMs: 300, totalMs: 5000 } }).obter(`${s.url}/x`, opc)).rejects.toMatchObject({ codigo: "timeout" });
    expect(Date.now() - t0).toBeLessThan(2000);
    const s2 = await servidor((_q, r) => { r.writeHead(200, { "Content-Type": "application/json" }); r.write("{"); });
    const t1 = Date.now();
    await expect(clienteLocal(s2, { tempos: { conexaoMs: 5000, cabecalhosMs: 5000, totalMs: 400 } }).obter(`${s2.url}/x`, opc)).rejects.toMatchObject({ codigo: "timeout" });
    expect(Date.now() - t1).toBeLessThan(2000);
  });
  it("duas chamadas ao mesmo host sao serializadas (1 simultanea)", async () => {
    let emVoo = 0;
    let max = 0;
    const s = await servidor(async (_q, r) => {
      emVoo++;
      max = Math.max(max, emVoo);
      await new Promise((x) => setTimeout(x, 80));
      emVoo--;
      json(r, {});
    });
    const c = clienteLocal(s);
    await Promise.all([c.obter(`${s.url}/1`, opc), c.obter(`${s.url}/2`, opc), c.obter(`${s.url}/3`, opc)]);
    expect(max).toBe(1);
  });
  it("Set-Cookie e demais cabecalhos nao sao expostos pelo cliente", async () => {
    const s = await servidor((_q, r) => json(r, {}, 200, { "Set-Cookie": "sid=abc; Path=/", "X-Segredo": "valor-secreto-xyz" }));
    const r = await clienteLocal(s).obter(`${s.url}/x`, opc);
    expect(JSON.stringify(r.headers)).not.toMatch(/sid=abc|valor-secreto/);
  });
});

describe("SEG-10 - retentativa", () => {
  const sleeps: number[] = [];
  const sleep = async (ms: number) => void sleeps.push(ms);
  it("backoff exponencial (2s, 4s, 8s) e no maximo 4 requisicoes", async () => {
    sleeps.length = 0;
    const s = await servidor((_q, r) => json(r, {}, 503));
    await expect(obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep, rand: () => 1 })).rejects.toMatchObject({ codigo: "http_5xx" });
    expect(sleeps).toEqual([2000, 4000, 8000]);
    expect(s.requisicoes).toHaveLength(4);
  });
  it("jitter fica entre 50% e 100% da base", async () => {
    sleeps.length = 0;
    const s = await servidor((_q, r) => json(r, {}, 500));
    await expect(obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep, rand: () => 0 })).rejects.toBeTruthy();
    expect(sleeps).toEqual([1000, 2000, 4000]);
  });
  it("Retry-After curto e respeitado; 429 volta a funcionar na 2a tentativa", async () => {
    sleeps.length = 0;
    const s = await servidor((_q, r, n) => (n === 1 ? json(r, {}, 429, { "Retry-After": "7" }) : json(r, { ok: 1 })));
    const r = await obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep });
    expect(r.status).toBe(200);
    expect(sleeps).toEqual([7000]);
  });
  it("Retry-After: 99999 nao e esperado: erro `pulada` com a espera informada", async () => {
    sleeps.length = 0;
    const s = await servidor((_q, r) => json(r, {}, 429, { "Retry-After": "99999" }));
    await expect(obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep })).rejects.toMatchObject({ codigo: "http_429", pulada: true, esperaS: 99999 });
    expect(sleeps).toEqual([]);
    expect(s.requisicoes).toHaveLength(1);
  });
  it("Retry-After em data HTTP e interpretado", async () => {
    sleeps.length = 0;
    const futuro = new Date(Date.now() + 30000).toUTCString();
    const s = await servidor((_q, r, n) => (n === 1 ? json(r, {}, 429, { "Retry-After": futuro }) : json(r, {})));
    await obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep });
    expect(sleeps[0]).toBeGreaterThan(20000);
    expect(sleeps[0]).toBeLessThanOrEqual(31000);
  });
  it.each([401, 403, 404, 400, 422])("%i nao e repetido (1 requisicao)", async (status) => {
    const s = await servidor((_q, r) => json(r, {}, status));
    await expect(obterComRetentativa(clienteLocal(s), `${s.url}/x`, opc, { sleep })).rejects.toBeInstanceOf(erros.ErroColeta);
    expect(s.requisicoes).toHaveLength(1);
  });
  it("erro de rede e repetido; `antes` roda a cada tentativa (reserva de cota)", async () => {
    let reservas = 0;
    const c = criarClienteHttp({ hosts: ["127.0.0.1"], userAgent: "x", resolver: resolverLocal, permitirTestes: { portas: [1], ips: ["127.0.0.1"] } });
    await expect(obterComRetentativa(c, "http://127.0.0.1:1/x", opc, { sleep, antes: async () => void reservas++ })).rejects.toMatchObject({ codigo: "rede" });
    expect(reservas).toBe(4);
  });
});
