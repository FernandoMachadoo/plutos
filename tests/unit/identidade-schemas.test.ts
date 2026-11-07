import { describe, expect, it } from "vitest";
import {
  confirmacaoSchema,
  consentimentoSchema,
  definirSenhaSchema,
  errosPorCampo,
  exclusaoSchema,
  loginSchema,
} from "@/modules/identidade/schemas";

describe("loginSchema", () => {
  it("normaliza o e-mail (trim e minusculas)", () => {
    const r = loginSchema.parse({ email: "  Ana@Exemplo.COM ", senha: "x" });
    expect(r.email).toBe("ana@exemplo.com");
  });

  it("recusa campos vazios e e-mail malformado com mensagem", () => {
    const r = loginSchema.safeParse({ email: "", senha: "" });
    expect(r.success).toBe(false);
    if (!r.success) {
      const erros = errosPorCampo(r.error);
      expect(erros.email).toBe("Preencha este campo.");
      expect(erros.senha).toBe("Preencha este campo.");
    }
    expect(loginSchema.safeParse({ email: "nao-e-email", senha: "x" }).success).toBe(false);
  });

  it("recusa tipos inesperados (FormData ausente)", () => {
    expect(loginSchema.safeParse({ email: undefined, senha: undefined }).success).toBe(false);
    expect(loginSchema.safeParse({ email: { a: 1 }, senha: 1 }).success).toBe(false);
  });
});

describe("definirSenhaSchema", () => {
  const ok = "uma senha bem longa 123";

  it("aceita senha com 12 ou mais caracteres e confirmacao igual", () => {
    expect(definirSenhaSchema.safeParse({ senha: ok, confirmacao: ok }).success).toBe(true);
    expect(definirSenhaSchema.safeParse({ senha: "123456789012", confirmacao: "123456789012" }).success).toBe(true);
  });

  it("recusa senha curta", () => {
    const r = definirSenhaSchema.safeParse({ senha: "curta123", confirmacao: "curta123" });
    expect(r.success).toBe(false);
    if (!r.success) expect(errosPorCampo(r.error).senha).toBe("Use pelo menos 12 caracteres.");
  });

  it("recusa confirmacao diferente, apontando o campo confirmacao", () => {
    const r = definirSenhaSchema.safeParse({ senha: ok, confirmacao: ok + "x" });
    expect(r.success).toBe(false);
    if (!r.success) expect(errosPorCampo(r.error).confirmacao).toBe("As senhas não são iguais.");
  });

  it("recusa senha acima de 72 bytes (limite do bcrypt do Auth)", () => {
    const longa = "a".repeat(73);
    expect(definirSenhaSchema.safeParse({ senha: longa, confirmacao: longa }).success).toBe(false);
    const limite = "a".repeat(72);
    expect(definirSenhaSchema.safeParse({ senha: limite, confirmacao: limite }).success).toBe(true);
    // 40 caracteres de 2 bytes = 80 bytes
    const acentos = "ç".repeat(40);
    expect(definirSenhaSchema.safeParse({ senha: acentos, confirmacao: acentos }).success).toBe(false);
  });
});

describe("consentimentoSchema", () => {
  it("exige as duas caixas marcadas", () => {
    expect(consentimentoSchema.safeParse({ tratamento: "on", transferencia: "on" }).success).toBe(true);
    const r = consentimentoSchema.safeParse({ tratamento: "on", transferencia: undefined });
    expect(r.success).toBe(false);
    if (!r.success) {
      const erros = errosPorCampo(r.error);
      expect(erros.transferencia).toMatch(/^Marque esta caixa para continuar/);
      expect(erros.tratamento).toBeUndefined();
    }
  });

  it("nao aceita valores diferentes de 'on'", () => {
    expect(consentimentoSchema.safeParse({ tratamento: "true", transferencia: "on" }).success).toBe(false);
  });
});

describe("exclusaoSchema", () => {
  it("exige senha e confirmacao", () => {
    expect(exclusaoSchema.safeParse({ senha: "x", confirmo: "on" }).success).toBe(true);
    expect(exclusaoSchema.safeParse({ senha: "", confirmo: "on" }).success).toBe(false);
    expect(exclusaoSchema.safeParse({ senha: "x", confirmo: undefined }).success).toBe(false);
  });
});

describe("confirmacaoSchema (/auth/confirm)", () => {
  // Montado em runtime: valor de teste, nao credencial; evita falso positivo de scanners de segredo.
  const token_hash = ["valor", "de", "teste"].join("-") + "-" + "x".repeat(8);

  it("aceita somente os tipos invite e recovery", () => {
    expect(confirmacaoSchema.safeParse({ token_hash, type: "invite" }).success).toBe(true);
    expect(confirmacaoSchema.safeParse({ token_hash, type: "recovery" }).success).toBe(true);
    expect(confirmacaoSchema.safeParse({ token_hash, type: "signup" }).success).toBe(false);
    expect(confirmacaoSchema.safeParse({ token_hash, type: "email_change" }).success).toBe(false);
  });

  it("recusa token ausente, curto ou gigante", () => {
    expect(confirmacaoSchema.safeParse({ token_hash: null, type: "invite" }).success).toBe(false);
    expect(confirmacaoSchema.safeParse({ token_hash: "abc", type: "invite" }).success).toBe(false);
    expect(confirmacaoSchema.safeParse({ token_hash: "a".repeat(513), type: "invite" }).success).toBe(false);
  });
});
