"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { LIMITE_BYTES } from "@/domain/carteira/csv";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";
import { MSG } from "@/modules/identidade/mensagens";
import { analisarArquivo, gerarPrevia, validarArquivo, type ResultadoAnalise, type ResultadoPrevia } from "./importacao";
import { consumirImportacao } from "./limite-importacao";
import { MSG_CARTEIRA } from "./mensagens";
import {
  apagarLancamento,
  apagarPosicao,
  desfazerImportacao,
  entradaDoFormulario,
  registrarLancamento,
  salvarPrecoManual,
  type ResultadoDesfazer,
} from "./servicos";
import { hojeSaoPaulo } from "./validacao";

/**
 * Server Actions da carteira. Sao endpoints publicos: cada uma confere a rota pelo
 * BANCO (exigirRota), valida a entrada e deixa a RLS decidir o acesso aos dados.
 */

export type EstadoCarteira = {
  ok: boolean;
  mensagem?: string;
  erro?: string;
  campos?: Record<string, string>;
  valores?: Record<string, string>;
} | null;

async function contexto() {
  await exigirRota("/");
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/entrar");
  return { supabase, userId: data.user.id };
}

function textos(dados: FormData): (nome: string) => string | undefined {
  return (nome) => {
    const v = dados.get(nome);
    return typeof v === "string" ? v : undefined;
  };
}

function comoEstado(r: Awaited<ReturnType<typeof registrarLancamento>>): EstadoCarteira {
  return r.ok ? { ok: true } : { ...r };
}

export async function registrarLancamentoAcao(_anterior: EstadoCarteira, dados: FormData): Promise<EstadoCarteira> {
  const { supabase } = await contexto();
  const ler = textos(dados);
  const resultado = await registrarLancamento(supabase, entradaDoFormulario(ler), hojeSaoPaulo());
  if (resultado.ok) {
    revalidatePath("/carteira", "layout");
    redirect(ler("depois") === "outro" ? "/carteira/novo?salvo=1" : "/carteira?salvo=1");
  }
  return comoEstado(resultado);
}

export async function salvarPrecoManualAcao(_anterior: EstadoCarteira, dados: FormData): Promise<EstadoCarteira> {
  const { supabase } = await contexto();
  const ler = textos(dados);
  const resultado = await salvarPrecoManual(
    supabase,
    { instrumento_id: ler("instrumento_id"), data: ler("data"), preco: ler("preco") },
    hojeSaoPaulo(),
  );
  if (!resultado.ok) return comoEstado(resultado);
  revalidatePath("/carteira", "layout");
  return { ok: true, mensagem: MSG_CARTEIRA.precoSalvo };
}

export async function apagarLancamentoAcao(_anterior: EstadoCarteira, dados: FormData): Promise<EstadoCarteira> {
  const { supabase } = await contexto();
  const resultado = await apagarLancamento(supabase, textos(dados)("id"));
  if (!resultado.ok) return { ok: false, erro: resultado.erro };
  revalidatePath("/carteira", "layout");
  return { ok: true, mensagem: MSG_CARTEIRA.apagado };
}

export async function apagarPosicaoAcao(_anterior: EstadoCarteira, dados: FormData): Promise<EstadoCarteira> {
  const { supabase } = await contexto();
  const resultado = await apagarPosicao(supabase, textos(dados)("id"));
  if (!resultado.ok) return { ok: false, erro: resultado.erro };
  revalidatePath("/carteira", "layout");
  redirect("/carteira?apagado=1");
}

// ---------- Importacao de CSV ----------

const mapeamentoJson = z.record(z.string(), z.string());
const excluidasJson = z.array(z.number().int().positive()).max(2000);

function json(valor: FormDataEntryValue | null): unknown {
  if (typeof valor !== "string" || valor.length > 8192) return undefined;
  try {
    return JSON.parse(valor);
  } catch {
    return undefined;
  }
}

/** Le o arquivo em memoria; recusa por tamanho e extensao ANTES de ler o conteudo. Nada e gravado em disco. */
async function lerArquivo(dados: FormData): Promise<{ ok: true; bytes: Uint8Array; nome: string } | { ok: false; erro: string }> {
  const arq = dados.get("arquivo");
  if (!(arq instanceof File)) return { ok: false, erro: MSG_CARTEIRA.arquivoIlegivel };
  const recusa = arq.size > LIMITE_BYTES ? MSG_CARTEIRA.arquivoGrande : validarArquivo(arq.name, arq.size);
  if (recusa) return { ok: false, erro: recusa };
  return { ok: true, bytes: new Uint8Array(await arq.arrayBuffer()), nome: arq.name };
}

export async function analisarArquivoAcao(dados: FormData): Promise<ResultadoAnalise> {
  const { supabase } = await contexto();
  const arq = await lerArquivo(dados);
  if (!arq.ok) return arq;
  return analisarArquivo(supabase, arq.bytes, arq.nome);
}

async function executarPrevia(dados: FormData, confirmar: boolean): Promise<ResultadoPrevia> {
  const { supabase, userId } = await contexto();
  const recusaLimite = consumirImportacao(userId);
  if (recusaLimite) return { ok: false, erro: recusaLimite };
  const arq = await lerArquivo(dados);
  if (!arq.ok) return arq;
  const mapeamento = mapeamentoJson.safeParse(json(dados.get("mapeamento")));
  if (!mapeamento.success) return { ok: false, erro: MSG.erroServidor };
  const excluidas = excluidasJson.safeParse(json(dados.get("excluidas")) ?? []);
  if (!excluidas.success) return { ok: false, erro: MSG.erroServidor };
  return gerarPrevia(supabase, arq.bytes, arq.nome, mapeamento.data, {
    confirmar,
    excluidas: excluidas.data,
    salvarMapeamento: dados.get("salvar_mapeamento") === "1",
    userId,
    hoje: hojeSaoPaulo(),
  });
}

/** Previa: o banco executa tudo e desfaz. Nada e salvo. */
export async function previaImportacaoAcao(dados: FormData): Promise<ResultadoPrevia> {
  return executarPrevia(dados, false);
}

export async function confirmarImportacaoAcao(dados: FormData): Promise<ResultadoPrevia> {
  const resultado = await executarPrevia(dados, true);
  if (resultado.ok) revalidatePath("/carteira", "layout");
  return resultado;
}

export async function desfazerImportacaoAcao(_anterior: EstadoCarteira, dados: FormData): Promise<EstadoCarteira> {
  const { supabase } = await contexto();
  const resultado: ResultadoDesfazer = await desfazerImportacao(supabase, textos(dados)("id"));
  if (!resultado.ok) return { ok: false, erro: resultado.erro };
  revalidatePath("/carteira", "layout");
  return { ok: true, mensagem: `Importação desfeita: ${resultado.apagadas} lançamentos removidos.` };
}
