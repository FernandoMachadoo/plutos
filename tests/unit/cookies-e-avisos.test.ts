import { afterEach, describe, expect, it, vi } from "vitest";
import { opcoesCookieSessao } from "@/lib/cookies";
import { textoDoAviso } from "@/modules/identidade/avisos-entrar";
import { MSG } from "@/modules/identidade/mensagens";

describe("opcoesCookieSessao (F-01)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("forca httpOnly mesmo que a biblioteca mande httpOnly: false", () => {
    const o = opcoesCookieSessao({ path: "/", sameSite: "lax" as const, httpOnly: false, maxAge: 100 });
    expect(o.httpOnly).toBe(true);
    expect(o).toMatchObject({ path: "/", sameSite: "lax", maxAge: 100 });
  });

  it("secure apenas em producao", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(opcoesCookieSessao({ path: "/" }).secure).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    expect(opcoesCookieSessao({ path: "/" }).secure).toBe(false);
  });

  it("opcoes ausentes ainda saem com httpOnly", () => {
    expect(opcoesCookieSessao(undefined).httpOnly).toBe(true);
  });
});

describe("textoDoAviso (F-06)", () => {
  it("chaves conhecidas devolvem o texto fixo", () => {
    expect(textoDoAviso("convite")).toBe(MSG.conviteIndisponivel);
  });

  it.each(["__proto__", "constructor", "toString", "hasOwnProperty", "desconhecida", ""])(
    "chave %j nao produz aviso",
    (chave) => {
      expect(textoDoAviso(chave)).toBeUndefined();
    },
  );

  it("sem parametro nao produz aviso", () => {
    expect(textoDoAviso(undefined)).toBeUndefined();
  });
});
