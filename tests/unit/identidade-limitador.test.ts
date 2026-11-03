import { describe, expect, it } from "vitest";
import { LimitadorTentativas } from "@/modules/identidade/limitador";

describe("LimitadorTentativas", () => {
  it("bloqueia ao atingir o maximo dentro da janela e libera depois", () => {
    let agora = 1_000;
    const l = new LimitadorTentativas({ maximo: 3, janelaMs: 1000, agora: () => agora });
    l.registrarFalha("a");
    l.registrarFalha("a");
    expect(l.bloqueado("a")).toBe(false);
    l.registrarFalha("a");
    expect(l.bloqueado("a")).toBe(true);
    expect(l.bloqueado("b")).toBe(false);
    agora += 1001;
    expect(l.bloqueado("a")).toBe(false);
  });

  it("limpar zera a chave", () => {
    const l = new LimitadorTentativas({ maximo: 1, janelaMs: 1000 });
    l.registrarFalha("a");
    expect(l.bloqueado("a")).toBe(true);
    l.limpar("a");
    expect(l.bloqueado("a")).toBe(false);
  });

  it("respeita a capacidade (descarta as chaves mais antigas)", () => {
    const l = new LimitadorTentativas({ maximo: 1, janelaMs: 10_000, capacidade: 2 });
    l.registrarFalha("a");
    l.registrarFalha("b");
    l.registrarFalha("c");
    expect(l.bloqueado("a")).toBe(false);
    expect(l.bloqueado("c")).toBe(true);
  });
});
