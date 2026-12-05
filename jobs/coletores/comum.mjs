// Utilidades dos coletores de arquivo (Tesouro, CVM): download condicional com cursor e hash.
import { createHash } from "node:crypto";
import { gravarCursor, lerCursor } from "../lib/execucao.mjs";

/**
 * Baixa `url` respeitando ETag/Last-Modified/hash guardados em coleta_cursor.
 * @returns {Promise<{corpo: Buffer|null, semMudanca: boolean, requisicoes: number, confirmar: () => Promise<void>}>}
 *   `confirmar()` grava o cursor (chame DEPOIS de processar com sucesso).
 */
export async function baixarComCursor(ctx, fonteId, url, recurso, { forcar = false, tipo = "text/csv" } = {}) {
  const cursor = await lerCursor(ctx.db, fonteId, recurso);
  let requisicoes = 0;
  const resp = await ctx.obter(
    fonteId,
    url,
    { headers: { Accept: tipo }, condicional: forcar ? undefined : { etag: cursor?.etag ?? undefined, lastModified: cursor?.last_modified ?? undefined } },
    { antes: async () => { requisicoes++; } },
  );
  if (resp.status === 304) return { corpo: null, semMudanca: true, requisicoes, confirmar: async () => {} };
  const hash = createHash("sha256").update(resp.corpo).digest("hex");
  const confirmar = () =>
    gravarCursor(ctx.db, fonteId, recurso, { etag: resp.headers.etag ?? null, last_modified: resp.headers["last-modified"] ?? null, tamanho: resp.corpo.length, hash });
  if (!forcar && cursor?.hash === hash) return { corpo: null, semMudanca: true, requisicoes, confirmar };
  return { corpo: resp.corpo, semMudanca: false, requisicoes, confirmar };
}

/** Mapeia codigo (classe+codigo) -> linha de ativo para um conjunto de classes. */
export async function mapaAtivos(db, classes) {
  const r = await db.query("select id, classe, codigo, cnpj, nome from public.ativo where classe = any ($1::text[]) and situacao <> 'inativo'", [classes]);
  return r.rows;
}
