// Registro dos jobs: liga o nome do job ao coletor, a fonte e as opcoes. Um unico ponto de execucao para o tick e
// para os comandos manuais (coleta:brapi etc.), sempre pelo mesmo `executarJob` (trava, portao da fonte, registro).
import { coletarBcb } from "./coletores/bcb.mjs";
import { coletarBrapi } from "./coletores/brapi.mjs";
import { exigirImportadorLigado, importarCotahist } from "./coletores/cotahist.mjs";
import { coletarInforme } from "./coletores/cvm-informe.mjs";
import { coletarGdelt } from "./coletores/gdelt.mjs";
import { coletarIpe } from "./coletores/noticias-ipe.mjs";
import { coletarTesouro } from "./coletores/tesouro.mjs";
import { JOB_FONTE, executarJob, sincronizarCatalogo } from "./lib/execucao.mjs";

const EXECUTORES = {
  catalogo: async (ctx) => ({ itens: (await sincronizarCatalogo(ctx.db, await ctx.universo())).criados }),
  cotacoes: (ctx, p) => coletarBrapi(ctx, { ...p, tipo: "cotacoes" }),
  canario: (ctx, p) => coletarBrapi(ctx, { ...p, tipo: "canario" }),
  historico: (ctx, p) => coletarBrapi(ctx, { ...p, tipo: "historico" }),
  indicadores: coletarBcb,
  tesouro: coletarTesouro,
  fundos: coletarInforme,
  "noticias-ipe": coletarIpe,
  "noticias-gdelt": coletarGdelt,
  cotahist: (ctx, p) => importarCotahist(ctx, p),
};
export const JOBS = Object.freeze(Object.keys(EXECUTORES));

/**
 * @param {{ctx: any, job: string, gatilho?: 'agendador'|'manual', modo?: 'gravar'|'validar'|'plano', forcar?: boolean, opcoes?: object}} p
 */
export function rodarJob({ ctx, job, gatilho = "agendador", modo = "gravar", forcar = false, opcoes = {} }) {
  if (!EXECUTORES[job]) throw new Error(`job desconhecido: ${job}`);
  return executarJob({
    db: ctx.db,
    job,
    fonteId: JOB_FONTE[job],
    gatilho,
    logger: ctx.logger,
    config: ctx.config,
    versao: ctx.versao,
    modo,
    forcar,
    agora: ctx.agora,
    pre: job === "cotahist" ? async () => exigirImportadorLigado(ctx.config) : undefined,
    fn: ({ fonte, modo: m }) => EXECUTORES[job](ctx, { fonte, modo: m, forcar, ...opcoes }),
  });
}
