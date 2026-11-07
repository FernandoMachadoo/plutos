import { describe, expect, it } from "vitest";
import {
  MSG,
  mensagemExclusaoConta,
  mensagemFalhaDefinirSenha,
  mensagemFalhaLogin,
} from "@/modules/identidade/mensagens";

describe("mensagemFalhaLogin", () => {
  it("usa a mesma mensagem para credencial errada, usuario inexistente e e-mail nao confirmado", () => {
    const erros = [
      { status: 400, code: "invalid_credentials" },
      { status: 400, code: "user_not_found" },
      { status: 400, code: "email_not_confirmed" },
      { status: 400, code: "user_banned" },
      { status: 422 },
      {},
    ];
    const mensagens = new Set(erros.map(mensagemFalhaLogin));
    expect([...mensagens]).toEqual([MSG.loginIncorreto]);
    expect(MSG.loginIncorreto).toBe("E-mail ou senha incorretos.");
  });

  it("traduz limite de taxa, rede e falha de servico sem citar o e-mail", () => {
    expect(mensagemFalhaLogin({ status: 429, code: "over_request_rate_limit" })).toBe(MSG.muitasTentativas);
    expect(mensagemFalhaLogin({ name: "AuthRetryableFetchError", status: 0 })).toBe(MSG.semConexao);
    expect(mensagemFalhaLogin({ status: 503 })).toBe(MSG.erroServidor);
  });
});

describe("mensagemFalhaDefinirSenha", () => {
  it("diferencia senha fraca, sessao expirada e falha generica", () => {
    expect(mensagemFalhaDefinirSenha({ code: "weak_password" })).toBe(MSG.senhaFraca);
    expect(mensagemFalhaDefinirSenha({ status: 401 })).toBe(MSG.sessaoExpirada);
    expect(mensagemFalhaDefinirSenha({ status: 500 })).toBe(MSG.erroServidor);
  });
});

describe("mensagemExclusaoConta", () => {
  it("explica o caso do unico titular pelo codigo 55000", () => {
    expect(mensagemExclusaoConta({ message: "x", code: "55000" })).toMatch(/único titular/);
  });

  it("nao classifica por texto: a palavra titular sem codigo cai na mensagem generica (B-04)", () => {
    const texto = mensagemExclusaoConta({ message: "Nao e possivel excluir: unico titular do grupo" });
    expect(texto).not.toMatch(/único titular/);
    expect(texto).toMatch(/Nada foi apagado/);
  });

  it("RA001 pede para confirmar a senha novamente e repetir a exclusao", () => {
    const texto = mensagemExclusaoConta({ message: "reautenticacao necessaria", code: "RA001" });
    expect(texto).toMatch(/confirme a sua senha/);
    expect(texto).toMatch(/repita a exclusão/);
    expect(texto).not.toMatch(/RA001|reautenticacao/);
  });

  it("erro nulo ou sem codigo usa a mensagem generica", () => {
    expect(mensagemExclusaoConta(null)).toMatch(/Nada foi apagado/);
    expect(mensagemExclusaoConta({})).toMatch(/Nada foi apagado/);
  });

  it("nao vaza o texto tecnico do erro", () => {
    const texto = mensagemExclusaoConta({ message: "permission denied for table auth.users", code: "42501" });
    expect(texto).not.toMatch(/permission|auth\.users|42501/);
    expect(texto).toMatch(/Nada foi apagado/);
  });
});
