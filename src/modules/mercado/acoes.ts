"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";
import { CLASSES_ATIVO } from "./tipos";
import { acompanhar, ehCodigoValido, mensagemDoResultado, normalizarCodigo, pararDeAcompanhar } from "./acompanhar";
import { lerUsoLista } from "./servicos";
import { MSG_LISTA } from "./mensagens";

/**
 * Server Actions da lista de acompanhamento. Sao endpoints publicos: cada uma confere a rota pelo
 * BANCO (exigirRota), valida a entrada e deixa a RLS e as funcoes do banco decidirem.
 */
export type EstadoAcompanhar = {
  /** Texto do resultado e se e erro. */
  mensagem?: string;
  erro?: string;
  /** Valor digitado, devolvido em erro para nao perder o que a pessoa escreveu (WCAG 3.3.7). */
  valor?: string;
} | null;

async function contexto() {
  await exigirRota("/");
  return criarClienteServidor();
}

export async function acompanharAcao(_anterior: EstadoAcompanhar, dados: FormData): Promise<EstadoAcompanhar> {
  const supabase = await contexto();
  const bruto = dados.get("codigo");
  const valor = typeof bruto === "string" ? bruto.slice(0, 60) : "";
  const uso = await lerUsoLista(supabase);
  const r = await acompanhar(supabase, bruto, null, uso?.limite ?? null);
  if (r.tipo === "erro") return { erro: r.erro, valor };
  if (r.tipo === "nao_encontrado") return { erro: MSG_LISTA.naoEncontrado(r.codigo), valor };
  revalidatePath("/acompanhar");
  return { mensagem: mensagemDoResultado(r) };
}

function texto(dados: FormData, nome: string): string {
  const v = dados.get(nome);
  return typeof v === "string" ? v : "";
}

function classeValida(c: string): string | null {
  return (CLASSES_ATIVO as readonly string[]).includes(c) ? c : null;
}

export async function pararDeAcompanharAcao(dados: FormData): Promise<void> {
  const supabase = await contexto();
  const codigo = normalizarCodigo(texto(dados, "codigo"));
  const classe = classeValida(texto(dados, "classe"));
  const r = await pararDeAcompanhar(supabase, texto(dados, "ativo_id"));
  revalidatePath("/acompanhar");
  if (r.ok && ehCodigoValido(codigo) && classe) {
    redirect(`/acompanhar?removido=${encodeURIComponent(codigo)}&classe=${classe}`);
  }
  redirect("/acompanhar");
}

export async function desfazerAcao(dados: FormData): Promise<void> {
  const supabase = await contexto();
  const codigo = normalizarCodigo(texto(dados, "codigo"));
  const classe = classeValida(texto(dados, "classe"));
  if (!ehCodigoValido(codigo) || !classe) redirect("/acompanhar");
  const uso = await lerUsoLista(supabase);
  const r = await acompanhar(supabase, codigo, classe, uso?.limite ?? null);
  revalidatePath("/acompanhar");
  if (r.tipo === "erro" || r.tipo === "nao_encontrado") redirect("/acompanhar?erro=desfazer");
  redirect(`/acompanhar?voltou=${encodeURIComponent(codigo)}`);
}

const ORIGENS = ["acompanhar", "carteira", "noticias"] as const;

function destinoDoAtivo(codigo: string, de: string, erro?: string): string {
  const params = new URLSearchParams();
  if ((ORIGENS as readonly string[]).includes(de)) params.set("de", de);
  if (erro) params.set("erro", erro);
  const busca = params.toString();
  return `/ativos/${encodeURIComponent(codigo)}${busca ? `?${busca}` : ""}`;
}

/** Botao "Acompanhar CODIGO" do detalhe do ativo: a classe vem do catalogo (hidden) e e validada. */
export async function acompanharDoDetalheAcao(dados: FormData): Promise<void> {
  const supabase = await contexto();
  const codigo = normalizarCodigo(texto(dados, "codigo"));
  const classe = classeValida(texto(dados, "classe"));
  const de = texto(dados, "de");
  if (!ehCodigoValido(codigo) || !classe) redirect("/acompanhar");
  const uso = await lerUsoLista(supabase);
  const r = await acompanhar(supabase, codigo, classe, uso?.limite ?? null);
  revalidatePath("/acompanhar");
  redirect(destinoDoAtivo(codigo, de, r.tipo === "erro" || r.tipo === "nao_encontrado" ? "acompanhar" : undefined));
}

export async function pararDoDetalheAcao(dados: FormData): Promise<void> {
  const supabase = await contexto();
  const codigo = normalizarCodigo(texto(dados, "codigo"));
  const de = texto(dados, "de");
  if (!ehCodigoValido(codigo)) redirect("/acompanhar");
  const r = await pararDeAcompanhar(supabase, texto(dados, "ativo_id"));
  revalidatePath("/acompanhar");
  redirect(destinoDoAtivo(codigo, de, r.ok ? undefined : "parar"));
}
