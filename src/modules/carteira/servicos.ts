import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { normalizarDecimal } from "@/domain/carteira/decimal";
import { MSG } from "@/modules/identidade/mensagens";
import { MSG_CARTEIRA, falhaDeRegistro, mensagemApagar, mensagemDesfazer, type ErroRpc, type Falha } from "./mensagens";
import {
  importacaoSchema,
  instrumentoSchema,
  linhaResumoSchema,
  operacaoSchema,
  posicaoSchema,
  precoManualSchema,
  valorRendaFixaSchema,
  type ImportacaoLote,
  type Instrumento,
  type LinhaResumo,
  type Operacao,
  type Posicao,
  type PrecoManual,
  type ValorRendaFixa,
} from "./tipos";
import { MSG_CAMPO, criarSchemaLinha, errosDaLinha, normalizarData } from "./validacao";

/** Regras e leituras da carteira. Sem Next.js: recebem o cliente Supabase ja ligado a sessao. */

export type ResultadoForm =
  | { ok: true }
  | { ok: false; erro?: string; campos?: Record<string, string>; valores?: Record<string, string> };

const falhaForm = (f: Falha, valores?: Record<string, string>): ResultadoForm => ({
  ok: false,
  ...(f.erro ? { erro: f.erro } : {}),
  ...(f.campos ? { campos: f.campos } : {}),
  ...(valores ? { valores } : {}),
});

const uuid = z.uuid();
export const ehUuid = (v: unknown): v is string => uuid.safeParse(v).success;

// ---------- Leituras ----------

export interface Painel {
  resumo: LinhaResumo[];
  posicoes: Posicao[];
}

export type ResultadoPainel = { ok: true; painel: Painel } | { ok: false };

/** resumo_carteira + posicoes_carteira em paralelo. Qualquer falha ou forma inesperada = erro. */
export async function lerPainel(supabase: SupabaseClient): Promise<ResultadoPainel> {
  const [r, p] = await Promise.all([supabase.rpc("resumo_carteira"), supabase.rpc("posicoes_carteira")]);
  if (r.error || p.error) return { ok: false };
  const resumo = z.array(linhaResumoSchema).safeParse(r.data);
  const posicoes = z.array(posicaoSchema).safeParse(p.data);
  if (!resumo.success || !posicoes.success) return { ok: false };
  return { ok: true, painel: { resumo: resumo.data, posicoes: posicoes.data } };
}

export interface Detalhe {
  instrumento: Instrumento;
  operacoes: Operacao[];
  /** Total no banco; maior que operacoes.length quando a lista foi cortada pelo limite de linhas do servidor. */
  totalOperacoes: number;
  precos: PrecoManual[];
  posicao: Posicao | null;
}

export type ResultadoDetalhe = { ok: true; detalhe: Detalhe } | { ok: false; motivo: "nao-encontrado" | "erro" };

export async function lerDetalhe(supabase: SupabaseClient, id: string): Promise<ResultadoDetalhe> {
  if (!ehUuid(id)) return { ok: false, motivo: "nao-encontrado" };
  const [i, o, pr, po] = await Promise.all([
    supabase
      .from("instrumento")
      .select("id,classe,codigo,nome,emissor,indexador,percentual_indexador_pct,taxa_aa_pct,vencimento")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("operacao")
      // count exato: o PostgREST corta em max_rows (1000) sem avisar; o total permite avisar o membro (SEC-008).
      .select("id,tipo,data_operacao,quantidade,preco_unitario,valor,taxas,corretora,origem,importacao_id", { count: "exact" })
      .eq("instrumento_id", id)
      .order("data_operacao", { ascending: true })
      .order("criado_em", { ascending: true }),
    supabase.from("preco_manual").select("id,data_preco,preco").eq("instrumento_id", id).order("data_preco", { ascending: false }).limit(20),
    supabase.rpc("posicoes_carteira"),
  ]);
  if (i.error || o.error || pr.error || po.error) return { ok: false, motivo: "erro" };
  if (!i.data) return { ok: false, motivo: "nao-encontrado" };
  const instrumento = instrumentoSchema.safeParse(i.data);
  const operacoes = z.array(operacaoSchema).safeParse(o.data);
  const precos = z.array(precoManualSchema).safeParse(pr.data);
  const posicoes = z.array(posicaoSchema).safeParse(po.data);
  if (!instrumento.success || !operacoes.success || !precos.success || !posicoes.success) return { ok: false, motivo: "erro" };
  return {
    ok: true,
    detalhe: {
      instrumento: instrumento.data,
      operacoes: operacoes.data,
      totalOperacoes: Math.max(o.count ?? 0, operacoes.data.length),
      precos: precos.data,
      posicao: posicoes.data.find((x) => x.instrumento_id === id) ?? null,
    },
  };
}

/** valor_renda_fixa em uma data (0 ou 1 linha). null = sem valor ou falha. */
export async function lerValorRendaFixa(supabase: SupabaseClient, id: string, data?: string): Promise<ValorRendaFixa | null> {
  const { data: bruto, error } = await supabase.rpc("valor_renda_fixa", data ? { p_instrumento_id: id, p_data: data } : { p_instrumento_id: id });
  if (error) return null;
  const linhas = z.array(valorRendaFixaSchema).safeParse(bruto);
  return linhas.success ? (linhas.data[0] ?? null) : null;
}

export async function listarImportacoes(supabase: SupabaseClient): Promise<ImportacaoLote[]> {
  const { data, error } = await supabase
    .from("importacao")
    .select("id,linhas_novas,linhas_existentes,status,criado_em")
    .eq("status", "confirmada")
    .order("criado_em", { ascending: false })
    .limit(5);
  if (error) return [];
  const lista = z.array(importacaoSchema).safeParse(data);
  return lista.success ? lista.data : [];
}

// ---------- Cadastro manual ----------

export const CAMPOS_LANCAMENTO = [
  "classe", "tipo", "codigo", "nome", "data", "quantidade", "preco_unitario", "valor", "taxas", "corretora",
  "emissor", "indexador", "percentual_indexador", "taxa", "vencimento",
] as const;

/**
 * Monta a entrada a partir do formulario. So campos conhecidos passam. Para o Tesouro a
 * tela pergunta "operacao" (aplicar/resgatar) e "modo" (valor/quantidade); aqui viram o tipo.
 */
export function entradaDoFormulario(ler: (nome: string) => string | undefined): Record<string, string> {
  const saida: Record<string, string> = {};
  for (const campo of CAMPOS_LANCAMENTO) {
    const v = ler(campo);
    if (v !== undefined) saida[campo] = v;
  }
  if (saida.classe === "tesouro") {
    const resgate = ler("operacao") === "resgatar";
    const porQuantidade = ler("modo") === "quantidade";
    saida.tipo = porQuantidade ? (resgate ? "venda" : "compra") : resgate ? "resgate" : "aplicacao";
    if (porQuantidade) delete saida.valor;
    else {
      delete saida.quantidade;
      delete saida.preco_unitario;
    }
  }
  return saida;
}

export async function registrarLancamento(
  supabase: SupabaseClient,
  entrada: Record<string, string>,
  hoje: string,
): Promise<ResultadoForm> {
  const analise = criarSchemaLinha("formulario", hoje).safeParse(entrada);
  if (!analise.success) {
    const campos: Record<string, string> = {};
    for (const e of errosDaLinha(analise.error)) campos[e.campo] = e.mensagem;
    return { ok: false, campos, valores: entrada };
  }
  const { error } = await supabase.rpc("registrar_operacao", { p_linha: analise.data });
  if (error) return falhaForm(falhaDeRegistro(error), entrada);
  return { ok: true };
}

// ---------- Preco manual (upsert) ----------

export async function salvarPrecoManual(
  supabase: SupabaseClient,
  entrada: { instrumento_id: unknown; data: unknown; preco: unknown },
  hoje: string,
): Promise<ResultadoForm> {
  const valores = { data: String(entrada.data ?? ""), preco: String(entrada.preco ?? "") };
  if (!ehUuid(entrada.instrumento_id)) return falhaForm({ erro: MSG.erroServidor }, valores);
  const campos: Record<string, string> = {};
  const data = typeof entrada.data === "string" && entrada.data.trim() ? normalizarData(entrada.data) : null;
  if (!entrada.data) campos.data = MSG_CAMPO.obrigatorio;
  else if (!data) campos.data = MSG_CAMPO.data;
  else if (data < "2000-01-01") campos.data = MSG_CAMPO.dataAntiga;
  else if (data > hoje) campos.data = MSG_CAMPO.dataFutura;
  const preco = typeof entrada.preco === "string" ? normalizarDecimal(entrada.preco, { pontoAmbiguo: "erro" }) : null;
  if (!preco || (!preco.ok && preco.motivo === "vazio")) campos.preco = MSG_CAMPO.obrigatorio;
  else if (!preco.ok) campos.preco = preco.motivo === "negativo" ? MSG_CAMPO.negativo : preco.motivo === "ambiguo" ? MSG_CAMPO.ambiguo : MSG_CAMPO.formatoNumero;
  if (Object.keys(campos).length > 0 || !data || !preco?.ok) return { ok: false, campos, valores };

  const { data: usuario, error: erroUsuario } = await supabase.auth.getUser();
  if (erroUsuario || !usuario.user) return falhaForm({ erro: MSG.sessaoExpirada }, valores);

  // Grants por coluna: o upsert do PostgREST tentaria atualizar membro_id. Fazemos em dois passos.
  const { data: existente, error: erroBusca } = await supabase
    .from("preco_manual")
    .select("id")
    .eq("instrumento_id", entrada.instrumento_id)
    .eq("data_preco", data)
    .maybeSingle();
  if (erroBusca) return falhaForm(falhaPreco(erroBusca), valores);

  const atualizar = () =>
    supabase.from("preco_manual").update({ preco: preco.valor }).eq("instrumento_id", entrada.instrumento_id as string).eq("data_preco", data);
  let erro: ErroRpc | null;
  if (existente) ({ error: erro } = await atualizar());
  else {
    ({ error: erro } = await supabase
      .from("preco_manual")
      .insert({ membro_id: usuario.user.id, instrumento_id: entrada.instrumento_id, data_preco: data, preco: preco.valor }));
    if (erro?.code === "23505") ({ error: erro } = await atualizar()); // corrida: outro envio criou a linha
  }
  return erro ? falhaForm(falhaPreco(erro), valores) : { ok: true };
}

function falhaPreco(erro: ErroRpc): Falha {
  if (erro.code === "RB002") return { campos: { preco: "Preço manual não vale para renda fixa: o valor vem da curva." } };
  return falhaDeRegistro(erro);
}

// ---------- Exclusoes ----------

export type ResultadoSimples = { ok: true } | { ok: false; erro: string };

async function apagar(supabase: SupabaseClient, tabela: "operacao" | "instrumento", id: unknown): Promise<ResultadoSimples> {
  if (!ehUuid(id)) return { ok: false, erro: MSG.erroServidor };
  const { data, error } = await supabase.from(tabela).delete().eq("id", id).select("id");
  if (error) return { ok: false, erro: mensagemApagar(error) };
  if (!data || data.length === 0) return { ok: false, erro: "Não encontramos este item. Ele pode já ter sido apagado." };
  return { ok: true };
}

export const apagarLancamento = (s: SupabaseClient, id: unknown) => apagar(s, "operacao", id);
export const apagarPosicao = (s: SupabaseClient, id: unknown) => apagar(s, "instrumento", id);

export type ResultadoDesfazer = { ok: true; apagadas: number } | { ok: false; erro: string };

export async function desfazerImportacao(supabase: SupabaseClient, id: unknown): Promise<ResultadoDesfazer> {
  if (!ehUuid(id)) return { ok: false, erro: MSG_CARTEIRA.loteNaoEncontrado };
  const { data, error } = await supabase.rpc("desfazer_importacao", { p_importacao_id: id });
  if (error) return { ok: false, erro: mensagemDesfazer(error) };
  return { ok: true, apagadas: typeof data === "number" ? data : 0 };
}
