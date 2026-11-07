import { describe, expect, it } from "vitest";
import { LimitadorTentativas } from "@/modules/identidade/limitador";
import { MSG } from "@/modules/identidade/mensagens";
import {
  lerSituacaoAcesso,
  processarConsentimento,
  processarDefinirSenha,
  processarExclusaoConta,
  processarLogin,
  type Limitadores,
} from "@/modules/identidade/servicos";
import { VERSAO_TERMO } from "@/modules/identidade/termo";
import { criarSupabaseFalso } from "./helpers/supabase-falso";

const novosLimites = (): Limitadores => ({
  porEmail: new LimitadorTentativas({ maximo: 5, janelaMs: 300_000 }),
  porIp: new LimitadorTentativas({ maximo: 20, janelaMs: 300_000 }),
});

describe("lerSituacaoAcesso", () => {
  it("sem usuario validado no Auth: sem-sessao e nao consulta o banco", async () => {
    const f = criarSupabaseFalso({ erroGetUser: { status: 401, message: "jwt expired" } });
    expect(await lerSituacaoAcesso(f.cliente)).toEqual({ tipo: "sem-sessao" });
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("usa a RPC meu_estado (nao o JWT) para decidir", async () => {
    const f = criarSupabaseFalso({ rpc: { meu_estado: { data: [{ ativo: false, consentiu: true, termo_vigente: "1" }] } } });
    expect(await lerSituacaoAcesso(f.cliente)).toEqual({
      tipo: "membro",
      estado: { ativo: false, consentiu: true, termo_vigente: "1" },
    });
    expect(f.rpc).toHaveBeenCalledWith("meu_estado");
  });

  it("erro da RPC vira erro (falha fechada)", async () => {
    const f = criarSupabaseFalso({ rpc: { meu_estado: { error: { message: "boom" } } } });
    expect(await lerSituacaoAcesso(f.cliente)).toEqual({ tipo: "erro" });
  });

  it("autenticado sem linha de membro (ex.: suspenso por remocao): sem-membro", async () => {
    const f = criarSupabaseFalso({ rpc: { meu_estado: { data: [] } } });
    expect(await lerSituacaoAcesso(f.cliente)).toEqual({ tipo: "sem-membro" });
  });
});

describe("processarLogin", () => {
  it("entrada invalida nao chama o Auth", async () => {
    const f = criarSupabaseFalso();
    const r = await processarLogin(f.cliente, { email: "x", senha: "" }, "1.1.1.1", novosLimites());
    expect(r.ok).toBe(false);
    expect(f.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("sucesso normaliza o e-mail antes de chamar o Auth", async () => {
    const f = criarSupabaseFalso();
    const r = await processarLogin(f.cliente, { email: " ANA@exemplo.com", senha: "s" }, "1.1.1.1", novosLimites());
    expect(r).toEqual({ ok: true });
    expect(f.auth.signInWithPassword).toHaveBeenCalledWith({ email: "ana@exemplo.com", password: "s" });
  });

  it("e-mail inexistente e senha errada produzem resposta identica", async () => {
    const a = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    const b = criarSupabaseFalso({ erroSignIn: { status: 400, code: "user_not_found" } });
    const ra = await processarLogin(a.cliente, { email: "existe@x.com", senha: "errada" }, "1.1.1.1", novosLimites());
    const rb = await processarLogin(b.cliente, { email: "nao-existe@x.com", senha: "errada" }, "1.1.1.1", novosLimites());
    expect(ra).toMatchObject({ ok: false, erro: MSG.loginIncorreto });
    expect(rb).toMatchObject({ ok: false, erro: MSG.loginIncorreto });
  });

  it("bloqueia apos 5 falhas do mesmo e-mail e IP, sem chamar o Auth, e a mensagem nao depende do e-mail", async () => {
    const limites = novosLimites();
    const f = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 5; i++) {
      await processarLogin(f.cliente, { email: "ana@x.com", senha: "errada" }, "10.0.0.1", limites);
    }
    expect(f.auth.signInWithPassword).toHaveBeenCalledTimes(5);
    const bloqueada = await processarLogin(f.cliente, { email: "ana@x.com", senha: "certa" }, "10.0.0.1", limites);
    expect(bloqueada).toMatchObject({ ok: false, erro: MSG.muitasTentativas });
    expect(f.auth.signInWithPassword).toHaveBeenCalledTimes(5);
  });

  it("F-02: falhas vindas de outro IP nao travam o login legitimo do mesmo e-mail", async () => {
    const limites = novosLimites();
    const ruim = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 5; i++) {
      await processarLogin(ruim.cliente, { email: "ana@x.com", senha: "errada" }, "6.6.6.6", limites);
    }
    const bom = criarSupabaseFalso();
    const r = await processarLogin(bom.cliente, { email: "ana@x.com", senha: "certa" }, "2.2.2.2", limites);
    expect(r).toEqual({ ok: true });
  });

  it("F-02: sem IP nao ha balde compartilhado; limita so por e-mail e nao bloqueia outros e-mails", async () => {
    const limites = novosLimites();
    const f = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 25; i++) {
      await processarLogin(f.cliente, { email: `u${i}@x.com`, senha: "errada" }, null, limites);
    }
    expect(limites.porIp.bloqueado("i:null")).toBe(false);
    const outro = await processarLogin(f.cliente, { email: "novo@x.com", senha: "errada" }, null, limites);
    expect(outro).toMatchObject({ ok: false, erro: MSG.loginIncorreto });

    for (let i = 0; i < 5; i++) {
      await processarLogin(f.cliente, { email: "ana@x.com", senha: "errada" }, null, limites);
    }
    const bloqueada = await processarLogin(f.cliente, { email: "ana@x.com", senha: "x" }, null, limites);
    expect(bloqueada).toMatchObject({ ok: false, erro: MSG.muitasTentativas });
  });

  it("bloqueia por IP mesmo trocando de e-mail", async () => {
    const limites: Limitadores = {
      porEmail: new LimitadorTentativas({ maximo: 5, janelaMs: 300_000 }),
      porIp: new LimitadorTentativas({ maximo: 3, janelaMs: 300_000 }),
    };
    const f = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 3; i++) {
      await processarLogin(f.cliente, { email: `p${i}@x.com`, senha: "errada" }, "9.9.9.9", limites);
    }
    const r = await processarLogin(f.cliente, { email: "outro@x.com", senha: "errada" }, "9.9.9.9", limites);
    expect(r).toMatchObject({ ok: false, erro: MSG.muitasTentativas });
  });

  it("falha de rede ou 429 do Auth nao consome tentativas", async () => {
    const limites = novosLimites();
    const f = criarSupabaseFalso({ erroSignIn: { name: "AuthRetryableFetchError", status: 0 } });
    for (let i = 0; i < 8; i++) {
      await processarLogin(f.cliente, { email: "ana@x.com", senha: "s" }, "1.1.1.1", limites);
    }
    expect(limites.porEmail.bloqueado("e:ana@x.com|1.1.1.1")).toBe(false);
  });

  it("login bem-sucedido zera o contador do e-mail", async () => {
    const limites = novosLimites();
    const ruim = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 4; i++) await processarLogin(ruim.cliente, { email: "ana@x.com", senha: "e" }, "1.1.1.1", limites);
    const bom = criarSupabaseFalso();
    await processarLogin(bom.cliente, { email: "ana@x.com", senha: "certa" }, "1.1.1.1", limites);
    expect(limites.porEmail.bloqueado("e:ana@x.com|1.1.1.1")).toBe(false);
    await processarLogin(ruim.cliente, { email: "ana@x.com", senha: "e" }, "1.1.1.1", limites);
    expect(limites.porEmail.bloqueado("e:ana@x.com|1.1.1.1")).toBe(false);
  });
});

describe("processarDefinirSenha", () => {
  it("senha fraca no formulario nao chama o Auth", async () => {
    const f = criarSupabaseFalso();
    const r = await processarDefinirSenha(f.cliente, { senha: "curta", confirmacao: "curta" });
    expect(r.ok).toBe(false);
    expect(f.auth.updateUser).not.toHaveBeenCalled();
  });

  it("sem sessao (link expirado) devolve mensagem de sessao", async () => {
    const f = criarSupabaseFalso({ erroGetUser: { status: 401 } });
    const r = await processarDefinirSenha(f.cliente, { senha: "senha-bem-longa-1", confirmacao: "senha-bem-longa-1" });
    expect(r).toEqual({ ok: false, erro: MSG.sessaoExpirada });
  });

  it("atualiza a senha do usuario da sessao", async () => {
    const f = criarSupabaseFalso();
    const r = await processarDefinirSenha(f.cliente, { senha: "senha-bem-longa-1", confirmacao: "senha-bem-longa-1" });
    expect(r).toEqual({ ok: true });
    expect(f.auth.updateUser).toHaveBeenCalledWith({ password: "senha-bem-longa-1" });
  });

  it("traduz weak_password do Auth", async () => {
    const f = criarSupabaseFalso({ erroUpdateUser: { status: 422, code: "weak_password" } });
    const r = await processarDefinirSenha(f.cliente, { senha: "senha-bem-longa-1", confirmacao: "senha-bem-longa-1" });
    expect(r).toEqual({ ok: false, erro: MSG.senhaFraca });
  });
});

describe("processarConsentimento", () => {
  it("sem as caixas marcadas nao grava nada", async () => {
    const f = criarSupabaseFalso();
    const r = await processarConsentimento(f.cliente, { tratamento: undefined, transferencia: "on" });
    expect(r.ok).toBe(false);
    expect(f.insert).not.toHaveBeenCalled();
  });

  it("insere SOMENTE membro_id e versao_termo, com o id do usuario autenticado", async () => {
    const f = criarSupabaseFalso({ usuario: { id: "uuid-do-membro" } });
    const r = await processarConsentimento(f.cliente, { tratamento: "on", transferencia: "on" });
    expect(r).toEqual({ ok: true });
    expect(f.from).toHaveBeenCalledWith("consentimento");
    expect(f.insert).toHaveBeenCalledTimes(1);
    const linha = f.insert.mock.calls[0]?.[0];
    expect(linha).toEqual({ membro_id: "uuid-do-membro", versao_termo: VERSAO_TERMO });
    expect(Object.keys(linha ?? {}).sort()).toEqual(["membro_id", "versao_termo"]);
  });

  it("duplo envio (23505) e tratado como sucesso", async () => {
    const f = criarSupabaseFalso({ erroInsert: { code: "23505" } });
    expect(await processarConsentimento(f.cliente, { tratamento: "on", transferencia: "on" })).toEqual({ ok: true });
  });

  it("outro erro (ex.: RLS recusou) devolve mensagem generica sem detalhe tecnico", async () => {
    const f = criarSupabaseFalso({ erroInsert: { code: "42501", message: "new row violates row-level security policy" } });
    const r = await processarConsentimento(f.cliente, { tratamento: "on", transferencia: "on" });
    expect(r).toEqual({ ok: false, erro: MSG.erroServidor });
  });

  it("sem sessao nao grava", async () => {
    const f = criarSupabaseFalso({ erroGetUser: { status: 401 } });
    const r = await processarConsentimento(f.cliente, { tratamento: "on", transferencia: "on" });
    expect(r).toEqual({ ok: false, erro: MSG.sessaoExpirada });
    expect(f.insert).not.toHaveBeenCalled();
  });
});

describe("processarExclusaoConta", () => {
  const entrada = { senha: "minha-senha", confirmo: "on" };

  it("exige a caixa de confirmacao", async () => {
    const f = criarSupabaseFalso();
    const r = await processarExclusaoConta(f.cliente, { senha: "x", confirmo: undefined }, "1.1.1.1", novosLimites());
    expect(r.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("senha incorreta: erro no campo, RPC nao e chamada", async () => {
    const f = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    const r = await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", novosLimites());
    expect(r).toEqual({ ok: false, campos: { senha: MSG.senhaIncorreta } });
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("senha correta chama excluir_minha_conta e encerra a sessao local", async () => {
    const f = criarSupabaseFalso();
    const r = await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", novosLimites());
    expect(r).toEqual({ ok: true });
    expect(f.auth.signInWithPassword).toHaveBeenCalledWith({ email: "ana@exemplo.com", password: "minha-senha" });
    expect(f.rpc).toHaveBeenCalledWith("excluir_minha_conta");
    expect(f.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("unico titular: mostra mensagem clara e NAO encerra a sessao", async () => {
    const f = criarSupabaseFalso({
      rpc: { excluir_minha_conta: { error: { message: "o unico titular nao pode excluir a conta", code: "55000" } } },
    });
    const r = await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", novosLimites());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/único titular/);
    expect(f.auth.signOut).not.toHaveBeenCalled();
  });

  it("RA001 (reautenticacao necessaria): pede a senha de novo e NAO encerra a sessao", async () => {
    const f = criarSupabaseFalso({
      rpc: { excluir_minha_conta: { error: { message: "reautenticacao necessaria", code: "RA001" } } },
    });
    const r = await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", novosLimites());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/confirme a sua senha/);
    expect(f.auth.signOut).not.toHaveBeenCalled();
  });

  it("tentativas repetidas de senha sao limitadas", async () => {
    const limites = novosLimites();
    const f = criarSupabaseFalso({ erroSignIn: { status: 400, code: "invalid_credentials" } });
    for (let i = 0; i < 5; i++) await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", limites);
    const r = await processarExclusaoConta(f.cliente, entrada, "1.1.1.1", limites);
    expect(r).toEqual({ ok: false, erro: MSG.muitasTentativas });
    expect(f.auth.signInWithPassword).toHaveBeenCalledTimes(5);
  });
});
