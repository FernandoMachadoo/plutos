export const CLASSES = ["acao", "fii", "etf", "bdr", "tesouro", "cdb", "lci", "lca", "fundo", "outro"] as const;
export type Classe = (typeof CLASSES)[number];

export const ROTULO_CLASSE: Record<Classe, string> = {
  acao: "Ações",
  fii: "FIIs",
  etf: "ETFs",
  bdr: "BDRs",
  tesouro: "Tesouro Direto",
  cdb: "CDB",
  lci: "LCI",
  lca: "LCA",
  fundo: "Fundos",
  outro: "Outros",
};

export const ROTULO_CLASSE_SINGULAR: Record<Classe, string> = {
  acao: "Ação",
  fii: "FII",
  etf: "ETF",
  bdr: "BDR",
  tesouro: "Tesouro Direto",
  cdb: "CDB",
  lci: "LCI",
  lca: "LCA",
  fundo: "Fundo de investimento",
  outro: "Outro (valor informado por você)",
};

export type Tipo = "compra" | "venda" | "aplicacao" | "resgate";
export const TIPOS: readonly Tipo[] = ["compra", "venda", "aplicacao", "resgate"];
export const INDEXADORES = ["pre", "cdi", "selic", "ipca"] as const;
export type Indexador = (typeof INDEXADORES)[number];

export const ROTULO_INDEXADOR: Record<Indexador, string> = {
  pre: "Prefixado",
  cdi: "Percentual do CDI",
  selic: "Percentual da Selic",
  ipca: "IPCA mais taxa",
};

export const ehRendaVariavel = (c: Classe) => c === "acao" || c === "fii" || c === "etf" || c === "bdr";
export const ehRendaFixa = (c: Classe) => c === "tesouro" || c === "cdb" || c === "lci" || c === "lca";

export function ehClasse(valor: unknown): valor is Classe {
  return typeof valor === "string" && (CLASSES as readonly string[]).includes(valor);
}
