// Persistencia e tetos de noticias (SEG-36, SEG-38, H-16.1): so METADADOS (titulo, URL canonica, veiculo, data,
// idioma) e vinculos. Nunca texto integral nem resumo do veiculo.
import { criarIndiceAlias } from "../lib/vinculo.mjs";

export const TETO_POR_EXECUCAO = 500;
export const TETO_POR_DIA = 2000;
export const VERSAO_DICIONARIO = "m2-alias-1";

export async function carregarIndiceAlias(db) {
  const r = await db.query("select ativo_id, termo, tipo from public.ativo_alias order by termo limit 20000");
  return { indice: criarIndiceAlias(r.rows.map((x) => ({ ativoId: x.ativo_id, termo: x.termo, tipo: x.tipo }))), aliases: r.rows };
}

export async function totalDoDia(db) {
  const r = await db.query(
    "select count(*)::int as n from public.noticia where coletado_em >= (date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')",
  );
  return r.rows[0].n;
}

/**
 * Grava uma noticia e seus vinculos numa transacao. Idempotente: URL canonica unica, vinculos `do nothing`.
 * `item.fonteId`, `tipoConteudo` e `sinalTipo` vem do CODIGO do coletor, nunca da resposta (SEG-29, SEG-38).
 * @returns {Promise<boolean>} true se a noticia era nova.
 */
export async function gravarNoticia(db, item) {
  return db.transacao(async (tx) => {
    const ins = await tx.query(
      `insert into public.noticia (url_canonica, titulo, veiculo, idioma, publicado_em, fonte_id, tipo_conteudo, sinal_tipo)
       values ($1::text, $2::text, $3::text, $4::text, $5::timestamptz, $6::text, $7::text, $8::text)
       on conflict (url_canonica) do nothing returning id`,
      [item.url, item.titulo, item.veiculo, item.idioma, item.publicadoEm, item.fonteId, item.tipoConteudo, item.sinalTipo],
    );
    const nova = ins.rowCount === 1;
    const id = nova ? ins.rows[0].id : (await tx.query("select id from public.noticia where url_canonica = $1::text", [item.url])).rows[0].id;
    await tx.query(
      "insert into public.noticia_fonte (noticia_id, fonte_id, url_original) values ($1::uuid, $2::text, $3::text) on conflict (noticia_id, fonte_id) do nothing",
      [id, item.fonteId, item.url],
    );
    for (const v of item.vinculos) {
      await tx.query(
        `insert into public.vinculo_noticia_ativo (noticia_id, ativo_id, motivo, termo, confianca, versao_dicionario)
         values ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text) on conflict (noticia_id, ativo_id) do nothing`,
        [id, v.ativoId, v.motivo, v.termo, v.confianca, VERSAO_DICIONARIO],
      );
    }
    return nova;
  });
}
