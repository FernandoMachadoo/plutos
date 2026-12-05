import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { FONTE_NOTICIAS_DEMO } from "@/lib/demonstracao";
import { analiseSchema, COLUNAS_NOTICIA, noticiaSchema, vinculoSchema, type AnaliseNoticia, type NoticiaBanco, type VinculoNoticia } from "./tipos";

/** Leituras de noticias (H-17). So metadados: o banco nao tem coluna de texto de materia (H-16.1). */
export interface NoticiaVista {
  noticia: NoticiaBanco;
  vinculos: VinculoNoticia[];
  tom: AnaliseNoticia["tom"] | null;
}

export interface FiltroNoticias {
  /** null = todas as noticias; lista = so as ligadas a algum destes ativos. */
  ativoIds: readonly string[] | null;
  desde: Date;
  ate: Date;
  fontes: readonly string[] | null;
  /** Cursor: publicado_em da ultima noticia da pagina anterior. */
  antes: string | null;
  limite: number;
}

export interface PaginaNoticias {
  itens: NoticiaVista[];
  temMais: boolean;
}

/**
 * Identificadores das fontes de noticias e documentos (H-16, H-17). A ultima so existe no catalogo depois do seed de
 * demonstracao (noticias inventadas); ela nunca e fonte de "Fato oficial" (SEG-38).
 */
export const FONTES_NOTICIAS: readonly string[] = ["cvm-ipe", "gdelt", "sec-edgar", FONTE_NOTICIAS_DEMO];

export async function lerNoticias(supabase: SupabaseClient, f: FiltroNoticias): Promise<PaginaNoticias | null> {
  const filtradas = f.ativoIds !== null;
  let q = supabase
    .from("noticia")
    .select(filtradas ? `${COLUNAS_NOTICIA},vinculo_noticia_ativo!inner(ativo_id)` : COLUNAS_NOTICIA)
    .gte("publicado_em", f.desde.toISOString())
    .lte("publicado_em", f.ate.toISOString())
    .order("publicado_em", { ascending: false })
    .order("id", { ascending: false })
    .limit(f.limite + 1);
  if (f.ativoIds !== null) q = q.in("vinculo_noticia_ativo.ativo_id", [...f.ativoIds]);
  if (f.fontes !== null) q = q.in("fonte_id", [...f.fontes]);
  if (f.antes) q = q.lt("publicado_em", f.antes);

  const { data, error } = await q;
  if (error) return null;
  const lista = z.array(noticiaSchema).safeParse(data);
  if (!lista.success) return null;
  const temMais = lista.data.length > f.limite;
  const noticias = lista.data.slice(0, f.limite);
  if (noticias.length === 0) return { itens: [], temMais: false };

  const ids = noticias.map((n) => n.id);
  const [v, a] = await Promise.all([
    supabase
      .from("vinculo_noticia_ativo")
      .select("noticia_id,ativo_id,motivo,confianca,ativo:ativo(codigo,classe)")
      .in("noticia_id", ids),
    supabase.from("noticia_analise").select("noticia_id,tom").in("noticia_id", ids),
  ]);
  if (v.error || a.error) return null;
  const vinculos = z.array(vinculoSchema).safeParse(v.data);
  const analises = z.array(analiseSchema).safeParse(a.data);
  if (!vinculos.success || !analises.success) return null;

  const porNoticia = new Map<string, VinculoNoticia[]>();
  for (const x of vinculos.data) porNoticia.set(x.noticia_id, [...(porNoticia.get(x.noticia_id) ?? []), x]);
  const tom = new Map<string, AnaliseNoticia["tom"]>();
  for (const x of analises.data) if (!tom.has(x.noticia_id)) tom.set(x.noticia_id, x.tom);

  return {
    itens: noticias.map((n) => ({
      noticia: n,
      vinculos: (porNoticia.get(n.id) ?? []).sort((x, y) => (x.ativo?.codigo ?? "").localeCompare(y.ativo?.codigo ?? "")),
      tom: tom.get(n.id) ?? null,
    })),
    temMais,
  };
}

/** Coleta mais recente (coletado_em) de cada fonte de noticias que tem alguma noticia. Familiar-safe: nao usa execucao_coleta. */
export async function lerUltimaColetaDeNoticias(supabase: SupabaseClient): Promise<Map<string, string> | null> {
  const consultas = await Promise.all(
    FONTES_NOTICIAS.map((id) =>
      supabase.from("noticia").select("fonte_id,coletado_em").eq("fonte_id", id).order("coletado_em", { ascending: false }).limit(1),
    ),
  );
  const mapa = new Map<string, string>();
  for (const c of consultas) {
    if (c.error) return null;
    const r = z.array(z.object({ fonte_id: z.string(), coletado_em: z.string() })).safeParse(c.data);
    if (!r.success) return null;
    const x = r.data[0];
    if (x) mapa.set(x.fonte_id, x.coletado_em);
  }
  return mapa;
}

/** Ids dos ativos do membro (carteira + lista), do RPC minha_lista_acompanhamento ja lido. */
export function idsDeAtivos(lista: readonly { ativo_id: string | null }[]): string[] {
  const ids = new Set<string>();
  for (const l of lista) if (l.ativo_id) ids.add(l.ativo_id);
  return [...ids];
}
