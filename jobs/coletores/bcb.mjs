// Coletor das series do BCB (CDI, Selic, IPCA) sobre o nucleo seguro. Reaproveita a validacao ja testada do
// carregador original (scripts/carregar-series-bcb.mjs: faixas, lacunas inexplicadas, tolerancia de defasagem), troca
// o transporte (cliente HTTP seguro, sem `docker exec`) e grava por `pg` com o papel job_coleta.
// Incremental: relê os ultimos ~45 dias de cada serie (ou desde 2024-01-01 na primeira carga).
import { SERIES, INICIO_PADRAO, janelasConsulta, urlSerie, validarSerie } from "../../scripts/carregar-series-bcb.mjs";
import { ErroColeta } from "../lib/erros.mjs";
import { dataSaoPaulo, somaDiasIso } from "../lib/calendario.mjs";
import { exigirSemBloqueio } from "../lib/execucao.mjs";

export const FONTE = "bcb-sgs";
const ORIGEM_PADRAO = "https://api.bcb.gov.br";

export async function coletarBcb(ctx, { modo, forcar = false }) {
  const { db } = ctx;
  await exigirSemBloqueio(db, FONTE, ctx.agora(), forcar);
  const hoje = dataSaoPaulo(ctx.agora());
  const feriados = new Set((await db.query("select data::text as d from public.feriado")).rows.map((r) => r.d));
  if (feriados.size === 0) throw new ErroColeta("validacao");

  let requisicoes = 0;
  let itens = 0;
  let falhas = 0;
  const plano = [];
  for (const def of SERIES) {
    const ult = (await db.query("select max(data_ref)::text as m from public.serie_indice where serie = $1::text", [def.serie])).rows[0]?.m;
    const inicio = ult ? somaDiasIso(ult, -45) : INICIO_PADRAO;
    const deste = def.periodicidade === "mensal" ? `${inicio.slice(0, 7)}-01` : inicio;
    plano.push({ serie: def.serie, inicio });
    if (modo === "plano") continue;

    const registros = [];
    for (const janela of janelasConsulta(deste, hoje)) {
      const url = urlSerie(def.codigo, janela.inicio, janela.fim).replace(ORIGEM_PADRAO, ctx.base(FONTE));
      const resp = await ctx.obter(FONTE, url, { headers: { Accept: "application/json" } }, { antes: async () => { requisicoes++; } });
      let corpo;
      try {
        corpo = JSON.parse(resp.corpo.toString("utf8"));
      } catch {
        throw Object.assign(new ErroColeta("parse"), { requisicoes, itens });
      }
      if (!Array.isArray(corpo) || corpo.length > 20000) throw Object.assign(new ErroColeta("parse"), { requisicoes, itens });
      registros.push(...corpo);
    }
    const v = validarSerie({ serie: def.serie, registros, feriados, inicio, fim: hoje });
    if (v.erros.length > 0) {
      falhas++; // serie inteira rejeitada: nada parcial desta serie
      ctx.logger.aviso("serie_rejeitada", { fonte: FONTE, erro_codigo: "validacao", rejeitados: v.erros.length });
      continue;
    }
    if (modo === "validar" || v.linhas.length === 0) continue;
    const r = await db.transacao((tx) =>
      tx.query(
        `with r as (
           insert into public.serie_indice (serie, data_ref, valor, fonte)
           select x.serie, x.data_ref, x.valor, $4::text from unnest($1::text[], $2::date[], $3::numeric[]) as x(serie, data_ref, valor)
           on conflict (serie, data_ref) do update set valor = excluded.valor, fonte = excluded.fonte, coletado_em = now()
             where public.serie_indice.valor is distinct from excluded.valor
           returning 1)
         select count(*)::int as n from r`,
        [v.linhas.map(() => def.serie), v.linhas.map((l) => l.data_ref), v.linhas.map((l) => l.valor), FONTE],
      ),
    );
    itens += r.rows[0].n;
  }
  if (modo === "plano") return { itens: 0, requisicoes: 0, extra: { plano } };
  return { itens, requisicoes, parcial: falhas > 0, codigoParcial: falhas > 0 ? "validacao" : null };
}
