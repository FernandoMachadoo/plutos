import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import { decidirRota, type RotaDestino, type SituacaoAcesso } from "@/modules/identidade/estado";
import { lerSituacaoAcesso } from "@/modules/identidade/servicos";
import { lerPapelDoMembro, type Papel } from "@/modules/mercado/servicos";
import { criarClienteServidor } from "./supabase";

/**
 * IP do cliente para limitar tentativas (a Vercel define x-forwarded-for; fora dela
 * o cabecalho pode ser forjado). Devolve null se ausente ou invalido: nunca um
 * valor fixo compartilhado.
 */
export async function obterIp(): Promise<string | null> {
  const cabecalhos = await headers();
  const encaminhado = cabecalhos.get("x-forwarded-for");
  const primeiro = encaminhado?.split(",")[0]?.trim();
  return primeiro && primeiro.length <= 64 ? primeiro : null;
}

export async function obterSituacao(): Promise<SituacaoAcesso> {
  const supabase = await criarClienteServidor();
  return lerSituacaoAcesso(supabase);
}

/**
 * Garante que a pagina e a correta para o estado do banco. Se nao for, redireciona
 * para a tela certa. Chame no topo de toda pagina de acesso.
 */
export async function exigirRota(esperada: RotaDestino): Promise<SituacaoAcesso> {
  const situacao = await obterSituacao();
  const destino = decidirRota(situacao);
  if (destino !== esperada) redirect(destino);
  return situacao;
}

/**
 * E-mail do usuario autenticado, SO para exibir na barra superior (nunca em URL, titulo nem log).
 * Valida a sessao no servidor do Auth; devolve apenas o texto, nunca tokens. Deduplicado por requisicao.
 */
export const obterEmailDaSessao = cache(async (): Promise<string | null> => {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user?.email) return null;
  return data.user.email;
});

/**
 * Papel do membro ("titular" | "familiar"), so para decidir o que MOSTRAR (item de menu, links do titular).
 * A decisao de acesso aos dados operacionais e do banco (RLS e funcoes restritas ao titular). Deduplicado por requisicao.
 */
export const obterPapel = cache(async (): Promise<Papel | null> => {
  const supabase = await criarClienteServidor();
  return lerPapelDoMembro(supabase);
});
