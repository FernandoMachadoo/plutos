import { z } from "zod";
import { VERSAO_TERMO } from "./termo";

/**
 * Resposta de public.meu_estado(): dois booleanos do proprio chamador e a versao
 * vigente do termo. `consentiu` vale para a versao vigente NO BANCO; se ela diferir
 * da versao embutida neste app (VERSAO_TERMO), o consentimento e tratado como pendente.
 */
export const estadoMembroSchema = z.object({
  ativo: z.boolean(),
  consentiu: z.boolean(),
  termo_vigente: z.string(),
});

export type EstadoMembro = z.infer<typeof estadoMembroSchema>;

/**
 * Situacao de acesso de quem faz a requisicao.
 * - sem-sessao: nao ha usuario autenticado (validado no servidor do Auth).
 * - sem-membro: autenticado, mas o banco nao devolve linha de membro.
 * - erro: o banco nao respondeu ou respondeu algo fora do contrato.
 */
export type SituacaoAcesso =
  | { tipo: "sem-sessao" }
  | { tipo: "sem-membro" }
  | { tipo: "erro" }
  | { tipo: "membro"; estado: EstadoMembro };

export type RotaDestino = "/entrar" | "/acesso-suspenso" | "/consentimento" | "/";

/**
 * Decide a tela correta a partir do estado vindo do BANCO (meu_estado).
 * Falha fechada: qualquer situacao sem prova de ativo e consentimento nao
 * chega a area do app.
 */
export function decidirRota(situacao: SituacaoAcesso): RotaDestino {
  switch (situacao.tipo) {
    case "sem-sessao":
    case "erro":
      return "/entrar";
    case "sem-membro":
      return "/acesso-suspenso";
    case "membro":
      if (!situacao.estado.ativo) return "/acesso-suspenso";
      // Falha fechada: sem aceite da versao vigente, ou versao do banco diferente da do app.
      if (!situacao.estado.consentiu || situacao.estado.termo_vigente !== VERSAO_TERMO) return "/consentimento";
      return "/";
  }
}

/**
 * Interpreta o retorno bruto da RPC meu_estado (tabela com 0 ou 1 linha).
 * Aceita array ou objeto unico; qualquer outra forma vira erro.
 */
export function interpretarRespostaEstado(dados: unknown): SituacaoAcesso {
  if (Array.isArray(dados)) {
    if (dados.length === 0) return { tipo: "sem-membro" };
    if (dados.length > 1) return { tipo: "erro" };
    return interpretarRespostaEstado(dados[0]);
  }
  const analise = estadoMembroSchema.safeParse(dados);
  if (!analise.success) return { tipo: "erro" };
  return { tipo: "membro", estado: analise.data };
}
