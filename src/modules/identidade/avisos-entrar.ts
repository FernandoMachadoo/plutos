import { MSG } from "./mensagens";

/** Textos que /entrar?aviso=<chave> pode exibir. Map: chaves herdadas ("__proto__") nao existem. */
const AVISOS: ReadonlyMap<string, string> = new Map([
  ["conta-excluida", MSG.contaExcluida],
  ["convite", MSG.conviteIndisponivel],
  ["convite-invalido", MSG.conviteInvalido],
  ["sessao", MSG.sessaoExpirada],
  [
    "sair-falhou",
    "Você saiu deste aparelho, mas o servidor não confirmou. Se estiver em um computador compartilhado, feche o navegador.",
  ],
]);

/** Somente chaves conhecidas viram texto; qualquer outra coisa devolve undefined. */
export function textoDoAviso(chave: string | undefined): string | undefined {
  return chave === undefined ? undefined : AVISOS.get(chave);
}
