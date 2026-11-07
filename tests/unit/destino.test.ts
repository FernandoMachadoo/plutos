import { describe, expect, it } from "vitest";
import { ROTAS_DESTINO, origemDaRequisicao, urlDestino } from "@/lib/destino";

const cab = (obj: Record<string, string>) => ({
  get: (nome: string) => obj[nome.toLowerCase()] ?? null,
});
const FALLBACK = "http://localhost:3000";

describe("origemDaRequisicao", () => {
  it("preserva 127.0.0.1 quando o Host e 127.0.0.1 (o origin do next dev diria localhost)", () => {
    expect(origemDaRequisicao(cab({ host: "127.0.0.1:3000" }), FALLBACK)).toBe("http://127.0.0.1:3000");
  });

  it("preserva localhost", () => {
    expect(origemDaRequisicao(cab({ host: "localhost:3000" }), FALLBACK)).toBe("http://localhost:3000");
  });

  it("x-forwarded-host e x-forwarded-proto tem precedencia sobre Host", () => {
    const o = origemDaRequisicao(
      cab({ host: "interno:3000", "x-forwarded-host": "plutos.exemplo.com", "x-forwarded-proto": "https" }),
      FALLBACK,
    );
    expect(o).toBe("https://plutos.exemplo.com");
  });

  it("usa so o primeiro valor de listas separadas por virgula", () => {
    expect(
      origemDaRequisicao(cab({ "x-forwarded-host": "a.exemplo.com, b.exemplo.com", "x-forwarded-proto": "https, http" }), FALLBACK),
    ).toBe("https://a.exemplo.com");
  });

  it("ignora x-forwarded-proto que nao seja http ou https", () => {
    expect(origemDaRequisicao(cab({ host: "a.com", "x-forwarded-proto": "javascript" }), FALLBACK)).toBe("http://a.com");
  });

  it.each([
    "evil.com/path",
    "evil.com@bom.com",
    "user:pass@evil.com",
    "evil.com\\@bom.com",
    "//evil.com",
    "evil .com",
    "evil.com:abc",
    "",
  ])("host malformado %j cai para o fallback", (host) => {
    expect(origemDaRequisicao(cab({ "x-forwarded-host": host }), FALLBACK)).toBe(FALLBACK);
    expect(origemDaRequisicao(cab({ host }), FALLBACK)).toBe(FALLBACK);
  });

  it("sem cabecalhos usa o fallback", () => {
    expect(origemDaRequisicao(cab({}), FALLBACK)).toBe(FALLBACK);
  });
});

describe("urlDestino (open redirect)", () => {
  it("o caminho vem sempre da lista fixa e mantem o host da requisicao", () => {
    for (const rota of ROTAS_DESTINO) {
      const u = urlDestino(rota, cab({ host: "127.0.0.1:3000" }), FALLBACK);
      expect(u.origin).toBe("http://127.0.0.1:3000");
      expect(u.pathname + u.search).toBe(rota);
    }
  });

  it("tentativa de host externo via cabecalho malformado nao sai do fallback", () => {
    const u = urlDestino("/definir-senha", cab({ "x-forwarded-host": "https://evil.com" }), FALLBACK);
    expect(u.origin).toBe(FALLBACK);
  });

  it("rotas de destino sao todas internas (comecam com uma unica barra)", () => {
    for (const rota of ROTAS_DESTINO) expect(rota).toMatch(/^\/(?!\/)/);
  });
});
