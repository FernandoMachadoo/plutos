import type { ContextoMercado } from "@/domain/mercado/frescor";
import type { Posicao } from "@/modules/carteira/tipos";
import type { Fonte } from "./tipos";
import { seloDaCotacao, type SeloVista } from "./visao";

/**
 * Selos de cotacao automatica das posicoes da carteira (fonte_valor = cotacao), calculados no servidor
 * com o relogio da requisicao. Posicoes com preco informado, curva ou sem preco continuam com o selo do M1.
 */
export function selosDasPosicoes(
  posicoes: readonly Posicao[],
  fontes: ReadonlyMap<string, Fonte>,
  ctx: ContextoMercado,
): { selos: Record<string, SeloVista>; nAtrasadas: number } {
  const selos: Record<string, SeloVista> = {};
  let nAtrasadas = 0;
  for (const p of posicoes) {
    if (p.encerrada || p.fonte_valor !== "cotacao" || !p.cotacao_coletado_em || !p.cotacao_fonte_id) continue;
    const selo = seloDaCotacao(
      { coletadoEm: p.cotacao_coletado_em, referenciaEm: p.cotacao_referencia_em ?? null, fonteId: p.cotacao_fonte_id },
      fontes,
      ctx,
    );
    if (!selo) continue;
    selos[p.instrumento_id] = selo;
    // "Atrasada" na nota do resumo inclui o desatualizado: as duas pedem atencao e o horario esta na linha.
    if (selo.estado === "atrasado" || selo.estado === "desatualizado") nAtrasadas += 1;
  }
  return { selos, nAtrasadas };
}
