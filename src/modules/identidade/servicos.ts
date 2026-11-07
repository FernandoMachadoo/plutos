import type { SupabaseClient } from "@supabase/supabase-js";
import { interpretarRespostaEstado, type SituacaoAcesso } from "./estado";
import { LimitadorTentativas, limitePorEmail, limitePorIp } from "./limitador";
import { MSG, mensagemExclusaoConta, mensagemFalhaDefinirSenha, mensagemFalhaLogin } from "./mensagens";
import {
  consentimentoSchema,
  definirSenhaSchema,
  errosPorCampo,
  exclusaoSchema,
  loginSchema,
  type CampoErros,
} from "./schemas";
import { VERSAO_TERMO } from "./termo";

/**
 * Regras de negocio do acesso. Sem dependencia de Next.js: recebem o cliente
 * Supabase (ja ligado a sessao por cookie) e devolvem um resultado tipado.
 * As Server Actions em acoes.ts apenas leem o FormData, chamam estas funcoes e
 * redirecionam.
 */
export type ResultadoAcao =
  | { ok: true }
  | { ok: false; erro?: string; campos?: CampoErros; valores?: { email?: string } };

export interface Limitadores {
  porEmail: LimitadorTentativas;
  porIp: LimitadorTentativas;
}

export const LIMITADORES_PADRAO: Limitadores = { porEmail: limitePorEmail, porIp: limitePorIp };

const falha = (erro: string): ResultadoAcao => ({ ok: false, erro });

/** Le o estado do proprio chamador no BANCO (RPC meu_estado), nunca do JWT. */
export async function lerSituacaoAcesso(supabase: SupabaseClient): Promise<SituacaoAcesso> {
  // getUser consulta o servidor do Auth; getSession so leria o cookie.
  const { data: usuario, error: erroUsuario } = await supabase.auth.getUser();
  if (erroUsuario || !usuario.user) return { tipo: "sem-sessao" };

  const { data, error } = await supabase.rpc("meu_estado");
  if (error) return { tipo: "erro" };
  return interpretarRespostaEstado(data);
}

/**
 * Chaves do limitador. O bloqueio por e-mail inclui o IP (e:<email>|<ip>), para que
 * terceiros nao travem o login de um e-mail alheio a partir de outra origem. Sem IP
 * confiavel (cabecalho ausente) nao existe balde compartilhado: cai para o limite so
 * por e-mail e o limite por IP nao e aplicado.
 */
function chavesLimite(email: string, ip: string | null): { chaveEmail: string; chaveIp: string | null } {
  return ip === null
    ? { chaveEmail: `e:${email}`, chaveIp: null }
    : { chaveEmail: `e:${email}|${ip}`, chaveIp: `i:${ip}` };
}

export async function processarLogin(
  supabase: SupabaseClient,
  entrada: { email: unknown; senha: unknown },
  ip: string | null,
  limites: Limitadores = LIMITADORES_PADRAO,
): Promise<ResultadoAcao> {
  const analise = loginSchema.safeParse(entrada);
  const emailDigitado = typeof entrada.email === "string" ? entrada.email : "";
  if (!analise.success) {
    return { ok: false, campos: errosPorCampo(analise.error), valores: { email: emailDigitado } };
  }

  const { email, senha } = analise.data;
  const { chaveEmail, chaveIp } = chavesLimite(email, ip);
  const valores = { email };

  if (limites.porEmail.bloqueado(chaveEmail) || (chaveIp !== null && limites.porIp.bloqueado(chaveIp))) {
    return { ok: false, erro: MSG.muitasTentativas, valores };
  }

  const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
  if (error) {
    const mensagem = mensagemFalhaLogin(error);
    // So credencial recusada conta como tentativa; falha de rede ou servico nao.
    if (mensagem === MSG.loginIncorreto) {
      limites.porEmail.registrarFalha(chaveEmail);
      if (chaveIp !== null) limites.porIp.registrarFalha(chaveIp);
    }
    return { ok: false, erro: mensagem, valores };
  }

  limites.porEmail.limpar(chaveEmail);
  return { ok: true };
}

export async function processarDefinirSenha(
  supabase: SupabaseClient,
  entrada: { senha: unknown; confirmacao: unknown },
): Promise<ResultadoAcao> {
  const analise = definirSenhaSchema.safeParse(entrada);
  if (!analise.success) return { ok: false, campos: errosPorCampo(analise.error) };

  const { data: usuario, error: erroUsuario } = await supabase.auth.getUser();
  if (erroUsuario || !usuario.user) return falha(MSG.sessaoExpirada);

  const { error } = await supabase.auth.updateUser({ password: analise.data.senha });
  if (error) return falha(mensagemFalhaDefinirSenha(error));
  return { ok: true };
}

export async function processarConsentimento(
  supabase: SupabaseClient,
  entrada: { tratamento: unknown; transferencia: unknown },
): Promise<ResultadoAcao> {
  const analise = consentimentoSchema.safeParse(entrada);
  if (!analise.success) return { ok: false, campos: errosPorCampo(analise.error) };

  const { data: usuario, error: erroUsuario } = await supabase.auth.getUser();
  if (erroUsuario || !usuario.user) return falha(MSG.sessaoExpirada);

  const { error } = await supabase
    .from("consentimento")
    .insert({ membro_id: usuario.user.id, versao_termo: VERSAO_TERMO });

  // 23505 = ja existe aceite desta versao (duplo envio): idempotente.
  if (error && error.code !== "23505") {
    // O RLS recusa quando o membro esta suspenso; a tela de roteamento mostra o motivo.
    return falha(MSG.erroServidor);
  }
  return { ok: true };
}

export async function processarExclusaoConta(
  supabase: SupabaseClient,
  entrada: { senha: unknown; confirmo: unknown },
  ip: string | null,
  limites: Limitadores = LIMITADORES_PADRAO,
): Promise<ResultadoAcao> {
  const analise = exclusaoSchema.safeParse(entrada);
  if (!analise.success) return { ok: false, campos: errosPorCampo(analise.error) };

  const { data: usuario, error: erroUsuario } = await supabase.auth.getUser();
  const email = usuario.user?.email;
  if (erroUsuario || !usuario.user || !email) return falha(MSG.sessaoExpirada);

  const { chaveEmail, chaveIp } = chavesLimite(email.toLowerCase(), ip);
  if (limites.porEmail.bloqueado(chaveEmail) || (chaveIp !== null && limites.porIp.bloqueado(chaveIp))) {
    return falha(MSG.muitasTentativas);
  }

  // Reautenticacao: confirma que quem pede a exclusao conhece a senha (EX-08).
  const { error: erroSenha } = await supabase.auth.signInWithPassword({
    email,
    password: analise.data.senha,
  });
  if (erroSenha) {
    const mensagem = mensagemFalhaLogin(erroSenha);
    if (mensagem === MSG.loginIncorreto) {
      limites.porEmail.registrarFalha(chaveEmail);
      if (chaveIp !== null) limites.porIp.registrarFalha(chaveIp);
      return { ok: false, campos: { senha: MSG.senhaIncorreta } };
    }
    return falha(mensagem);
  }

  const { error } = await supabase.rpc("excluir_minha_conta");
  if (error) return falha(mensagemExclusaoConta(error));

  limites.porEmail.limpar(chaveEmail);
  // A conta ja nao existe; encerrar so limpa os cookies. Falha aqui e inofensiva.
  await supabase.auth.signOut({ scope: "local" });
  return { ok: true };
}
