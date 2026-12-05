import { MSG } from "@/modules/identidade/mensagens";
import type { ErroRpc } from "@/modules/carteira/mensagens";

/** Textos da lista de acompanhamento (m2-telas-mercado.md, 4.4). Mensagens de falha nunca trazem detalhe interno (SEG-61). */
export const MSG_LISTA = {
  jaAcompanha: (codigo: string) => `Você já acompanha ${codigo}.`,
  naCarteira: (codigo: string) => `${codigo} já está na lista porque está na sua carteira.`,
  adicionadoComCobertura: (codigo: string) => `${codigo} foi adicionado. O histórico de até 3 meses é carregado na próxima coleta.`,
  adicionadoSemCobertura: (codigo: string) =>
    `${codigo} foi adicionado, mas não tem cotação automática nesta etapa e não está na sua carteira, então ficará sem preço. As notícias dele continuam aparecendo.`,
  naoEncontrado: (codigo: string) => `O PLUTOS não encontrou "${codigo}" no cadastro. Confira o código.`,
  codigoInvalido: "Código inválido. Use letras e números, por exemplo PETR4.",
  codigoVazio: "Digite o código do ativo.",
  classeAmbigua: "Este código existe em mais de uma classe de ativo. Não foi possível escolher sozinho.",
  limite: (limite: number) =>
    `Você chegou ao limite de ${limite} ativos adicionados. Pare de acompanhar um deles para abrir uma vaga. Os ativos da sua carteira não entram na conta.`,
  limiteGeral: "Você chegou ao limite de ativos adicionados. Pare de acompanhar um deles para abrir uma vaga. Os ativos da sua carteira não entram na conta.",
  cadastroOcupado: "O cadastro de ativos está com muitos itens aguardando confirmação. Tente de novo mais tarde.",
  removido: (codigo: string) => `${codigo} saiu da sua lista.`,
  voltou: (codigo: string) => `${codigo} voltou para a sua lista.`,
  erroCarga: "Não foi possível carregar a lista. Tente de novo. Se o problema continuar, avise o titular.",
} as const;

export type ResultadoAcompanhar =
  | { tipo: "adicionado" | "ja_acompanha" | "na_carteira"; codigo: string; cobertura: boolean }
  | { tipo: "nao_encontrado"; codigo: string }
  | { tipo: "erro"; erro: string; campo?: string };

/** Decide pelo SQLSTATE (code) e pelo detail do banco, nunca pelo texto da mensagem. */
export function falhaDeAcompanhar(erro: ErroRpc, limite: number | null): ResultadoAcompanhar {
  if (erro.code === "28000") return { tipo: "erro", erro: MSG.sessaoExpirada };
  if (erro.code === "42501") return { tipo: "erro", erro: "Seu acesso aos dados não está liberado agora. Recarregue a página para ver o motivo." };
  if (erro.code === "RB005") {
    // O teto de pendentes no cadastro e outro limite: o texto do banco so escolhe entre as duas frases.
    return /aguardando/i.test(erro.message ?? "")
      ? { tipo: "erro", erro: MSG_LISTA.cadastroOcupado }
      : { tipo: "erro", erro: limite ? MSG_LISTA.limite(limite) : MSG_LISTA.limiteGeral };
  }
  if (erro.code === "RB002") {
    const detalhe = erro.details ?? "";
    if (detalhe.startsWith("classe_ambigua")) return { tipo: "erro", erro: MSG_LISTA.classeAmbigua, campo: "codigo" };
    return { tipo: "erro", erro: MSG_LISTA.codigoInvalido, campo: "codigo" };
  }
  return { tipo: "erro", erro: MSG.erroServidor };
}
