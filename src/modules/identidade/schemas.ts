import { z } from "zod";
import { MSG } from "./mensagens";

/** Minimo do app (12) e mais estrito que o do banco local (10); CO-16 sugere 12. */
export const SENHA_MIN = 12;
/** O Supabase Auth (bcrypt) rejeita senhas acima de 72 bytes. */
export const SENHA_MAX = 72;

const email = z
  .string({ error: MSG.campoObrigatorio })
  .trim()
  .toLowerCase()
  .min(1, MSG.campoObrigatorio)
  .max(254, MSG.emailInvalido)
  .pipe(z.email(MSG.emailInvalido));

export const loginSchema = z.object({
  email,
  // No login nao se aplica a regra de forca: so exige preenchimento.
  senha: z.string({ error: MSG.campoObrigatorio }).min(1, MSG.campoObrigatorio).max(256, MSG.loginIncorreto),
});

export const definirSenhaSchema = z
  .object({
    senha: z
      .string({ error: MSG.campoObrigatorio })
      .min(1, MSG.campoObrigatorio)
      .min(SENHA_MIN, MSG.senhaCurta)
      .refine((s) => new TextEncoder().encode(s).length <= SENHA_MAX, MSG.senhaLonga),
    confirmacao: z.string({ error: MSG.campoObrigatorio }).min(1, MSG.campoObrigatorio),
  })
  .refine((v) => v.senha === v.confirmacao, { path: ["confirmacao"], message: MSG.senhasDiferentes });

/** Caixa de selecao HTML: "on" quando marcada, ausente quando nao. */
const caixaObrigatoria = z.literal("on", { error: MSG.marcarCaixa });

export const consentimentoSchema = z.object({
  tratamento: caixaObrigatoria,
  transferencia: caixaObrigatoria,
});

export const exclusaoSchema = z.object({
  senha: z.string({ error: MSG.campoObrigatorio }).min(1, MSG.campoObrigatorio).max(256, MSG.senhaIncorreta),
  confirmo: z.literal("on", { error: MSG.confirmarExclusao }),
});

/** Parametros de /auth/confirm: apenas tipos de OTP que o app aceita. */
export const confirmacaoSchema = z.object({
  token_hash: z.string().min(8).max(512),
  type: z.enum(["invite", "recovery"]),
});

export type CampoErros = Partial<Record<string, string>>;

/** Converte erros do Zod no primeiro erro por campo. */
export function errosPorCampo(erro: z.ZodError): CampoErros {
  const saida: CampoErros = {};
  for (const issue of erro.issues) {
    const campo = String(issue.path[0] ?? "form");
    if (saida[campo] === undefined) saida[campo] = issue.message;
  }
  return saida;
}
