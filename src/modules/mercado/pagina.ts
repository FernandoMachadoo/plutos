import type { SupabaseClient } from "@supabase/supabase-js";
import { linhaAtualizacaoMercado, type LinhaAtualizacao } from "@/domain/mercado/frescor";
import { lerContextoMercado, lerFontes, type ContextoLido } from "./servicos";
import type { Fonte } from "./tipos";
import { mapaDeFontes } from "./visao";

export interface MercadoDaPagina {
  /** null = nao foi possivel ler o estado do mercado (a tela omite a linha e os selos de cotacao). */
  contexto: ContextoLido | null;
  fontes: Fonte[];
  fontesPorId: ReadonlyMap<string, Fonte>;
  linha: LinhaAtualizacao | null;
}

/** Estado do mercado + catalogo de fontes, em paralelo, com o relogio da requisicao. */
export async function carregarMercado(supabase: SupabaseClient, agora: Date): Promise<MercadoDaPagina> {
  const [contexto, fontes] = await Promise.all([lerContextoMercado(supabase, agora), lerFontes(supabase)]);
  const lista = fontes ?? [];
  return {
    contexto,
    fontes: lista,
    fontesPorId: mapaDeFontes(lista),
    linha: contexto ? linhaAtualizacaoMercado({ ultimaCotacaoEm: contexto.ultimaCotacaoEm }, contexto.ctx) : null,
  };
}
