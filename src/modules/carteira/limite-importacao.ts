import { LimitadorTentativas } from "@/modules/identidade/limitador";
import { MSG_CARTEIRA } from "./mensagens";

/**
 * Limite basico de previas/confirmacoes de importacao por membro (SEC-007).
 * Cada previa roda a importacao inteira no banco (ate 2.000 linhas): 10 por minuto sobram para uso normal.
 * LIMITACAO: em memoria, por instancia (ver limitador.ts); a defesa autoritativa e a da camada de borda.
 */
export const MAX_IMPORTACOES_POR_MINUTO = 10;

export const limiteImportacao = new LimitadorTentativas({ maximo: MAX_IMPORTACOES_POR_MINUTO, janelaMs: 60_000 });

/** Conta uma execucao do membro. Devolve a mensagem de recusa, ou null se pode seguir. */
export function consumirImportacao(userId: string, limitador: LimitadorTentativas = limiteImportacao): string | null {
  if (limitador.bloqueado(userId)) return MSG_CARTEIRA.importacoesDemais;
  limitador.registrarFalha(userId);
  return null;
}
