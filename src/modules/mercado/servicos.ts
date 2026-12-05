import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { ultimoPregaoConcluido } from "@/domain/mercado/calendario";
import { formatarHora, lerInstante } from "@/domain/mercado/formato";
import type { ContextoMercado } from "@/domain/mercado/frescor";
import type { PeriodoGrafico, PontoBanco } from "@/domain/mercado/grafico";
import {
  ativoSchema,
  cotacaoAtualSchema,
  COLUNAS_FONTE,
  estadoMercadoSchema,
  fonteSchema,
  linhaHistoricoSchema,
  linhaListaSchema,
  pontoSerieSchema,
  usoCotaSchema,
  usoListaSchema,
  type AtivoMercado,
  type CotacaoAtual,
  type Fonte,
  type LinhaHistorico,
  type LinhaLista,
  type PontoSerieBanco,
  type UsoCota,
  type UsoLista,
} from "./tipos";

/**
 * Leituras de mercado. Sem Next.js: recebem o cliente Supabase ja ligado a sessao do membro.
 * Qualquer falha ou forma inesperada da resposta vira `null` (a tela mostra a mensagem generica,
 * sem detalhe interno: SEG-61).
 */
export type Papel = "titular" | "familiar";

export async function lerPapelDoMembro(supabase: SupabaseClient): Promise<Papel | null> {
  const { data, error } = await supabase.rpc("meu_papel");
  if (error) return null;
  return data === "titular" || data === "familiar" ? data : null;
}

export interface ContextoLido {
  ctx: ContextoMercado;
  ultimaCotacaoEm: Date | null;
}

/** Calendario (feriados + dias fechados), estado do pregao e ultima coleta global, com o relogio injetado. */
export async function lerContextoMercado(supabase: SupabaseClient, agora: Date): Promise<ContextoLido | null> {
  const [e, feriados, extras] = await Promise.all([
    supabase.rpc("estado_mercado", { p_agora: agora.toISOString() }),
    supabase.from("feriado").select("data"),
    supabase.from("pregao_fechado_extra").select("data"),
  ]);
  if (e.error || feriados.error || extras.error) return null;
  const estado = z.array(estadoMercadoSchema).safeParse(e.data);
  const datas = z.array(z.object({ data: z.string() })).safeParse([...(feriados.data ?? []), ...(extras.data ?? [])]);
  const linha = estado.success ? estado.data[0] : undefined;
  if (!linha || !datas.success) return null;
  const fechados = new Set(datas.data.map((d) => d.data.slice(0, 10)));
  const fechamento = linha.fechamento ? linha.fechamento.slice(0, 5) : null;
  const ctx: ContextoMercado = {
    agora,
    dataLocal: linha.data_local,
    pregaoAbertoAgora: linha.pregao_aberto_agora,
    fechados,
    ultimoPregaoConcluido: ultimoPregaoConcluido(
      {
        dataLocal: linha.data_local,
        diaDePregao: linha.dia_de_pregao,
        pregaoAbertoAgora: linha.pregao_aberto_agora,
        horaLocal: formatarHora(agora),
        fechamento,
      },
      fechados,
    ),
  };
  return { ctx, ultimaCotacaoEm: lerInstante(linha.ultima_cotacao_em) };
}

export async function lerFontes(supabase: SupabaseClient): Promise<Fonte[] | null> {
  const { data, error } = await supabase.from("fonte").select(COLUNAS_FONTE).order("prioridade", { ascending: false }).order("id");
  if (error) return null;
  const r = z.array(fonteSchema).safeParse(data);
  return r.success ? r.data : null;
}

export async function lerLista(supabase: SupabaseClient): Promise<LinhaLista[] | null> {
  const { data, error } = await supabase.rpc("minha_lista_acompanhamento");
  if (error) return null;
  const r = z.array(linhaListaSchema).safeParse(data);
  return r.success ? r.data : null;
}

export async function lerUsoLista(supabase: SupabaseClient): Promise<UsoLista | null> {
  const { data, error } = await supabase.rpc("uso_lista_acompanhamento");
  if (error) return null;
  const r = z.array(usoListaSchema).safeParse(data);
  return r.success ? (r.data[0] ?? null) : null;
}

export type ResultadoAtivo = { ok: true; ativo: AtivoMercado } | { ok: false; motivo: "nao-encontrado" | "erro" };

/** Ativo do catalogo pelo codigo (ja em maiusculas e validado pelo chamador). Mais de uma classe: a primeira. */
export async function lerAtivoPorCodigo(supabase: SupabaseClient, codigo: string): Promise<ResultadoAtivo> {
  const { data, error } = await supabase
    .from("ativo")
    .select("id,classe,codigo,nome,situacao")
    .eq("codigo", codigo)
    .order("classe")
    .limit(1);
  if (error) return { ok: false, motivo: "erro" };
  if (!data || data.length === 0) return { ok: false, motivo: "nao-encontrado" };
  const r = ativoSchema.safeParse(data[0]);
  return r.success ? { ok: true, ativo: r.data } : { ok: false, motivo: "erro" };
}

export async function lerCotacaoAtual(supabase: SupabaseClient, ativoId: string): Promise<{ ok: true; cotacao: CotacaoAtual | null } | { ok: false }> {
  const { data, error } = await supabase
    .from("cotacao_atual")
    .select("ativo_id,preco,variacao_pct,referencia_em,coletado_em,fonte_id")
    .eq("ativo_id", ativoId)
    .maybeSingle();
  if (error) return { ok: false };
  if (!data) return { ok: true, cotacao: null };
  const r = cotacaoAtualSchema.safeParse(data);
  return r.success ? { ok: true, cotacao: r.data } : { ok: false };
}

export interface SerieBanco {
  pontos: PontoBanco[];
  fonteId: string;
  historicoDesde: string;
  totalPeriodo: number;
  truncada: boolean;
}

const MAX_PONTOS = 90;

/** Pontos ja normalizados pelo banco (serie_grafico). Lista vazia = sem historico. */
export async function lerSerie(supabase: SupabaseClient, ativoId: string, periodo: PeriodoGrafico): Promise<SerieBanco | null | "vazio"> {
  const { data, error } = await supabase.rpc("serie_grafico", { p_ativo_id: ativoId, p_periodo: periodo, p_max_pontos: MAX_PONTOS });
  if (error) return null;
  const r = z.array(pontoSerieSchema).safeParse(data);
  if (!r.success) return null;
  const primeiro: PontoSerieBanco | undefined = r.data[0];
  if (!primeiro) return "vazio";
  return {
    pontos: r.data.map((p) => ({ data: p.data, fechamento: p.fechamento, x: p.x, y: p.y, lacunaAntes: p.lacuna_antes, ajustado: p.ajustado })),
    fonteId: primeiro.fonte_id,
    historicoDesde: primeiro.historico_desde,
    totalPeriodo: primeiro.total_periodo,
    truncada: primeiro.truncada,
  };
}

/** Maxima, minima, volume e origem dos pregoes de uma fonte, a partir de uma data (para a tabela alternativa). */
export async function lerLinhasHistorico(
  supabase: SupabaseClient,
  ativoId: string,
  fonteId: string,
  aPartirDe: string,
): Promise<Map<string, LinhaHistorico> | null> {
  const { data, error } = await supabase
    .from("cotacao_historico")
    .select("data,maxima,minima,volume,origem")
    .eq("ativo_id", ativoId)
    .eq("fonte_id", fonteId)
    .gte("data", aPartirDe)
    .order("data", { ascending: false })
    .limit(500);
  if (error) return null;
  const r = z.array(linhaHistoricoSchema).safeParse(data);
  return r.success ? new Map(r.data.map((l) => [l.data, l])) : null;
}

/** Uso da cota por fonte (funcao restrita ao titular: para os demais o banco recusa e devolve null aqui). */
export async function lerUsoCota(supabase: SupabaseClient, agora: Date): Promise<UsoCota[] | null> {
  const { data, error } = await supabase.rpc("uso_cota_fontes", { p_agora: agora.toISOString() });
  if (error) return null;
  const r = z.array(usoCotaSchema).safeParse(data);
  return r.success ? r.data : null;
}
