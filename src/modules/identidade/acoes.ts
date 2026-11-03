"use server";

import { redirect } from "next/navigation";
import { obterIp } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";
import {
  processarConsentimento,
  processarDefinirSenha,
  processarExclusaoConta,
  processarLogin,
  type ResultadoAcao,
} from "./servicos";

/** Estado devolvido ao formulario (useActionState). null = ainda nao enviado. */
export type EstadoForm = Extract<ResultadoAcao, { ok: false }> | null;

function texto(dados: FormData, nome: string): unknown {
  const valor = dados.get(nome);
  return typeof valor === "string" ? valor : undefined;
}

function comoEstado(resultado: ResultadoAcao): EstadoForm {
  return resultado.ok ? null : resultado;
}

/** Server Actions sao endpoints publicos: cada uma valida a entrada e a sessao. */
export async function entrar(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const supabase = await criarClienteServidor();
  const resultado = await processarLogin(
    supabase,
    { email: texto(dados, "email"), senha: texto(dados, "senha") },
    await obterIp(),
  );
  if (resultado.ok) redirect("/");
  return comoEstado(resultado);
}

export async function definirSenha(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const supabase = await criarClienteServidor();
  const resultado = await processarDefinirSenha(supabase, {
    senha: texto(dados, "senha"),
    confirmacao: texto(dados, "confirmacao"),
  });
  if (resultado.ok) redirect("/");
  return comoEstado(resultado);
}

export async function aceitarConsentimento(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const supabase = await criarClienteServidor();
  const resultado = await processarConsentimento(supabase, {
    tratamento: texto(dados, "tratamento"),
    transferencia: texto(dados, "transferencia"),
  });
  if (resultado.ok) redirect("/");
  return comoEstado(resultado);
}

export async function excluirConta(_anterior: EstadoForm, dados: FormData): Promise<EstadoForm> {
  const supabase = await criarClienteServidor();
  const resultado = await processarExclusaoConta(
    supabase,
    { senha: texto(dados, "senha"), confirmo: texto(dados, "confirmo") },
    await obterIp(),
  );
  if (resultado.ok) redirect("/entrar?aviso=conta-excluida");
  return comoEstado(resultado);
}

export async function sair(): Promise<void> {
  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.signOut({ scope: "local" });
  if (error) {
    // Mesmo com falha de rede o usuario vai para a entrada; o cookie expira.
    redirect("/entrar?aviso=sair-falhou");
  }
  redirect("/entrar");
}
