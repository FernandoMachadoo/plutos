import type { Classe } from "@/domain/carteira/classes";

/**
 * Cor fixa por classe de ativo (nunca por posicao no ranking). Classes completas, para o Tailwind
 * enxergar cada uma. A cor nunca e a unica pista: sempre vem acompanhada do nome da classe.
 */
export const FUNDO_CLASSE: Record<Classe, string> = {
  acao: "bg-c-acao",
  fii: "bg-c-fii",
  etf: "bg-c-etf",
  bdr: "bg-c-bdr",
  tesouro: "bg-c-tesouro",
  cdb: "bg-c-cdb",
  lci: "bg-c-lci",
  lca: "bg-c-lca",
  fundo: "bg-c-fundo",
  outro: "bg-c-outro",
};
