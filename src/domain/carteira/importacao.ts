import type { Classe, Indexador, Tipo } from "./classes";

/** Linha normalizada que o banco aceita (registrar_operacao e importar_operacoes). Valores em texto. */
export interface LinhaOperacao {
  classe: Classe;
  codigo: string;
  nome?: string;
  tipo: Tipo;
  data: string;
  quantidade?: string;
  preco_unitario?: string;
  valor?: string;
  taxas?: string;
  corretora?: string;
  emissor?: string;
  indexador?: Indexador;
  percentual_indexador?: string;
  taxa?: string;
  vencimento?: string;
}

/** Colunas do modelo PLUTOS, na ordem do arquivo modelo. */
export const COLUNAS_MODELO = [
  "data",
  "tipo",
  "classe",
  "codigo",
  "quantidade",
  "preco_unitario",
  "valor",
  "taxas",
  "corretora",
  "nome",
  "emissor",
  "indexador",
  "percentual_indexador",
  "taxa",
  "vencimento",
  "moeda",
] as const;
export type ColunaModelo = (typeof COLUNAS_MODELO)[number];

export const COLUNAS_OBRIGATORIAS: readonly ColunaModelo[] = ["data", "tipo", "classe", "codigo"];

export const DESCRICAO_COLUNA: Record<ColunaModelo, string> = {
  data: "Data da operação (dd/mm/aaaa ou aaaa-mm-dd). Não pode ser futura.",
  tipo: "compra, venda, aplicacao ou resgate.",
  classe: "acao, fii, etf, bdr, tesouro, cdb, lci, lca, fundo ou outro.",
  codigo: "Ticker (ações, FIIs, ETFs, BDRs), título do Tesouro, CNPJ do fundo ou um identificador seu.",
  quantidade: "Quantidade ou cotas (compra e venda).",
  preco_unitario: "Preço por unidade ou por cota, em reais (compra e venda).",
  valor: "Valor total em reais (aplicação e resgate; Tesouro pode ser por valor).",
  taxas: "Custos da operação em reais (opcional).",
  corretora: "Nome da corretora, em texto livre (opcional).",
  nome: "Nome do ativo (opcional).",
  emissor: "Emissor do título (renda fixa, opcional).",
  indexador: "pre, cdi, selic ou ipca (renda fixa).",
  percentual_indexador: "Percentual do CDI ou da Selic, por exemplo 110 (renda fixa).",
  taxa: "Taxa ao ano em %, por exemplo 12,5 (prefixado) ou o spread sobre o IPCA.",
  vencimento: "Data de vencimento (renda fixa).",
  moeda: "Opcional; só BRL é aceito.",
};

/** Tipos reconhecidos mas fora do M1: a linha e ignorada com motivo, nao e erro. */
export const TIPOS_NAO_SUPORTADOS: readonly string[] = [
  "provento",
  "dividendo",
  "dividendos",
  "jcp",
  "juros_sobre_capital_proprio",
  "rendimento",
  "rendimentos",
  "bonificacao",
  "desdobramento",
  "grupamento",
  "amortizacao",
  "subscricao",
  "split",
];

/** Minusculas, sem acento, espacos e hifens viram "_". */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/[\s\-./]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

const TERMOS_PRIVADOS = [
  "cpf",
  "cnpj_titular",
  "conta",
  "agencia",
  "senha",
  "nome_cliente",
  "titular",
  "rg",
  "email",
  "e_mail",
  "telefone",
];

/** Cabecalho com termo de dado pessoal (por palavra inteira: "margem" nao casa com "rg"). */
export function colunaPrivada(normalizado: string): boolean {
  const alvo = `_${normalizado}_`;
  return TERMOS_PRIVADOS.some((t) => alvo.includes(`_${t}_`));
}

export interface ColunaArquivo {
  indice: number;
  original: string;
  normalizado: string;
  privada: boolean;
}

export function lerColunas(celulas: readonly string[]): ColunaArquivo[] {
  return celulas.map((original, indice) => {
    const normalizado = normalizarTexto(original);
    return { indice, original: original.trim(), normalizado, privada: colunaPrivada(normalizado) };
  });
}

/** campo do modelo -> cabecalho NORMALIZADO do arquivo. */
export type Mapeamento = Partial<Record<ColunaModelo, string>>;

/** Reconhecimento automatico: cabecalho normalizado igual ao nome da coluna do modelo. */
export function mapeamentoAutomatico(colunas: readonly ColunaArquivo[]): Mapeamento {
  const saida: Mapeamento = {};
  for (const campo of COLUNAS_MODELO) {
    const achada = colunas.find((c) => !c.privada && c.normalizado === campo);
    if (achada) saida[campo] = achada.normalizado;
  }
  return saida;
}

/** Aceita so entradas cujo campo e coluna do modelo e cujo cabecalho existe e nao e privado. */
export function sanearMapeamento(bruto: unknown, colunas: readonly ColunaArquivo[]): Mapeamento {
  const saida: Mapeamento = {};
  if (typeof bruto !== "object" || bruto === null) return saida;
  const disponiveis = new Set(colunas.filter((c) => !c.privada).map((c) => c.normalizado));
  for (const campo of COLUNAS_MODELO) {
    const valor = (bruto as Record<string, unknown>)[campo];
    if (typeof valor === "string" && disponiveis.has(valor)) saida[campo] = valor;
  }
  return saida;
}

export function camposObrigatoriosSemColuna(mapeamento: Mapeamento): ColunaModelo[] {
  return COLUNAS_OBRIGATORIAS.filter((c) => !mapeamento[c]);
}

const SEP = "\u001f";

export async function sha256Hex(entrada: Uint8Array | string): Promise<string> {
  const bytes = typeof entrada === "string" ? new TextEncoder().encode(entrada) : entrada;
  const resumo = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return Array.from(new Uint8Array(resumo), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** sha256(cabecalho normalizado, colunas em ordem, unidas por \u001f). */
export function hashLayout(colunas: readonly ColunaArquivo[]): Promise<string> {
  return sha256Hex(colunas.map((c) => c.normalizado).join(SEP));
}

/** Codigo como o banco o normaliza: ticker em maiusculas, CNPJ so digitos, demais como estao. */
export function codigoNormalizado(classe: Classe, codigo: string): string {
  if (classe === "acao" || classe === "fii" || classe === "etf" || classe === "bdr") return codigo.toUpperCase();
  if (classe === "fundo") return codigo.replace(/\D/g, "");
  return codigo;
}

/**
 * Chave de idempotencia (H-06.4): sha256 de
 * classe | codigo normalizado | tipo | data | quantidade | preco_unitario | valor | taxas | #n
 * unidos por \u001f. `n` e a ocorrencia (1-based) da linha identica no arquivo. Numeros ja
 * chegam canonicos (sem zeros sobrando); taxas ausente conta como "0".
 */
export function chaveDeLinha(linha: LinhaOperacao): string {
  return [
    linha.classe,
    codigoNormalizado(linha.classe, linha.codigo),
    linha.tipo,
    linha.data,
    linha.quantidade ?? "",
    linha.preco_unitario ?? "",
    linha.valor ?? "",
    linha.taxas ?? "0",
  ].join(SEP);
}

export function hashLinha(chave: string, ocorrencia: number): Promise<string> {
  return sha256Hex(`${chave}${SEP}#${ocorrencia}`);
}

const NOTAS_MODELO: readonly string[] = [
  "# Modelo de importação do PLUTOS. Linhas que começam com # são comentários e são ignoradas.",
  "# Não inclua CPF, número de conta nem senha. O PLUTOS não se conecta à corretora.",
  "# Os exemplos abaixo são fictícios: apague-os antes de importar os seus lançamentos.",
  ...COLUNAS_MODELO.map((c) => `# ${c}: ${DESCRICAO_COLUNA[c]}`),
];

const EXEMPLOS_MODELO: readonly (readonly string[])[] = [
  ["2026-01-15", "compra", "acao", "PETR4", "100", "35,20", "", "4,90", "Corretora Exemplo", "Exemplo de ação", "", "", "", "", "", "BRL"],
  ["2026-02-10", "venda", "acao", "PETR4", "40", "38,10", "", "4,90", "Corretora Exemplo", "", "", "", "", "", "", "BRL"],
  ["2026-01-20", "compra", "fii", "HGLG11", "10", "160,00", "", "", "Corretora Exemplo", "Exemplo de FII", "", "", "", "", "", ""],
  ["2026-01-22", "compra", "etf", "BOVA11", "5", "120,50", "", "", "", "Exemplo de ETF", "", "", "", "", "", ""],
  ["2026-01-25", "compra", "bdr", "AAPL34", "20", "55,00", "", "", "", "Exemplo de BDR", "", "", "", "", "", ""],
  ["2026-02-01", "aplicacao", "tesouro", "Tesouro Selic 2029", "", "", "5000,00", "", "Corretora Exemplo", "", "", "selic", "100", "", "2029-03-01", ""],
  ["2026-02-05", "aplicacao", "cdb", "CDB-EXEMPLO-1", "", "", "10000,00", "", "", "CDB de exemplo", "Banco Exemplo", "cdi", "110", "", "2028-06-15", ""],
  ["2026-02-06", "aplicacao", "lci", "LCI-EXEMPLO-1", "", "", "8000,00", "", "", "LCI de exemplo", "Banco Exemplo", "pre", "", "10,5", "2027-12-01", ""],
  ["2026-02-07", "aplicacao", "lca", "LCA-EXEMPLO-1", "", "", "6000,00", "", "", "LCA de exemplo", "Banco Exemplo", "ipca", "", "6", "2030-05-15", ""],
  ["2026-02-12", "compra", "fundo", "11.222.333/0001-81", "150,5", "12,34", "", "", "", "Fundo de exemplo", "", "", "", "", "", ""],
  ["2026-02-15", "compra", "outro", "ATIVO-EXTERNO-1", "1", "2500,00", "", "", "", "Ativo sem fonte de preço", "", "", "", "", "", ""],
];

/** Texto do modelo para baixar (separador ;, decimais com virgula). */
export function modeloCsv(): string {
  const celula = (c: string) => (/[;"\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  const linhas = [
    ...NOTAS_MODELO,
    COLUNAS_MODELO.join(";"),
    ...EXEMPLOS_MODELO.map((l) => l.map(celula).join(";")),
  ];
  return `${linhas.join("\r\n")}\r\n`;
}
