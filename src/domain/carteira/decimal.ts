/**
 * Decimais em TEXTO. Valores monetarios e quantidades nunca viram `number` aqui:
 * o banco usa numeric e o JS so enxerga double. Este modulo normaliza a entrada do
 * usuario para o formato que o banco aceita ("1234.56") e faz as poucas contas de
 * exibicao (proporcao e sinal) com BigInt, sem ponto flutuante.
 */

export const MAX_INTEIROS = 15;
export const MAX_CASAS = 10;

export type MotivoDecimal = "vazio" | "negativo" | "formato" | "casas" | "grande" | "ambiguo";
export type ResultadoDecimal = { ok: true; valor: string } | { ok: false; motivo: MotivoDecimal };

export interface OpcoesDecimal {
  /**
   * "decimal": sem virgula, o ponto e decimal (regra do CSV). "erro": formulario; um
   * ponto seguido de exatamente tres digitos ("1.234") e ambiguo e e recusado.
   */
  pontoAmbiguo: "decimal" | "erro";
}

const MILHAR = /^\d{1,3}(\.\d{3})+$/;

/** Normaliza "R$ 1.234,56", "12,5 %", "10.5" para "1234.56", "12.5", "10.5" (canonico, sem zeros sobrando). */
export function normalizarDecimal(entrada: string, opcoes: OpcoesDecimal): ResultadoDecimal {
  const s = entrada.replace(/R\$|%/gi, "").replace(/[\s  ]/g, "");
  if (s === "") return { ok: false, motivo: "vazio" };
  if (/^[-−]/.test(s)) return { ok: false, motivo: "negativo" };
  if (/[eE]/.test(s) || /^\+/.test(s)) return { ok: false, motivo: "formato" };

  let inteiro: string;
  let fracao = "";
  const virgulas = s.split(",").length - 1;
  if (virgulas > 1) return { ok: false, motivo: "formato" };

  if (virgulas === 1) {
    const [esq = "", dir = ""] = s.split(",");
    if (esq.includes(".") && !MILHAR.test(esq)) return { ok: false, motivo: "formato" };
    inteiro = esq.replace(/\./g, "");
    fracao = dir;
  } else {
    const pontos = s.split(".").length - 1;
    if (pontos === 0) {
      inteiro = s;
    } else if (pontos === 1) {
      if (opcoes.pontoAmbiguo === "erro" && MILHAR.test(s)) return { ok: false, motivo: "ambiguo" };
      [inteiro = "", fracao = ""] = s.split(".");
    } else if (opcoes.pontoAmbiguo === "erro" && MILHAR.test(s)) {
      inteiro = s.replace(/\./g, "");
    } else {
      return { ok: false, motivo: "formato" };
    }
  }

  if (!/^\d*$/.test(inteiro) || !/^\d*$/.test(fracao)) return { ok: false, motivo: "formato" };
  if (inteiro === "" && fracao === "") return { ok: false, motivo: "formato" };
  inteiro = inteiro.replace(/^0+(?=\d)/, "") || "0";
  fracao = fracao.replace(/0+$/, "");
  if (inteiro.length > MAX_INTEIROS) return { ok: false, motivo: "grande" };
  if (fracao.length > MAX_CASAS) return { ok: false, motivo: "casas" };
  return { ok: true, valor: fracao === "" ? inteiro : `${inteiro}.${fracao}` };
}

/** Decimal canonico (so digitos e ponto) -> true se for exatamente zero. */
export function ehZero(valor: string): boolean {
  return /^0(\.0*)?$/.test(valor);
}

/** Texto numerico com sinal opcional, sem expoente. Devolve null se nao for. */
function separar(valor: string): { negativo: boolean; inteiro: string; fracao: string } | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(valor.trim());
  if (!m) return null;
  return { negativo: m[1] === "-", inteiro: m[2] ?? "0", fracao: m[3] ?? "" };
}

/** Sinal para exibicao e leitura: -1, 0 ou 1 (null se o texto nao for numero). */
export function sinalDecimal(valor: string): -1 | 0 | 1 | null {
  const p = separar(valor);
  if (!p) return null;
  if (/^0*$/.test(p.inteiro + p.fracao)) return 0;
  return p.negativo ? -1 : 1;
}

function emEscala(valor: string, casas: number): bigint | null {
  const p = separar(valor);
  if (!p) return null;
  const digitos = BigInt(p.inteiro + p.fracao.padEnd(casas, "0"));
  return p.negativo ? -digitos : digitos;
}

/**
 * Proporcao `parte / total` em %, com `casas` casas e arredondamento meio para cima,
 * por aritmetica inteira (BigInt). Uso: SO exibicao (largura de barra e percentuais);
 * os valores monetarios vem do servidor. Devolve null se o total nao for positivo.
 */
export function proporcaoPct(parte: string, total: string, casas = 1): string | null {
  const a = separar(parte);
  const b = separar(total);
  if (!a || !b) return null;
  const escala = Math.max(a.fracao.length, b.fracao.length);
  const p = emEscala(parte, escala);
  const t = emEscala(total, escala);
  if (p === null || t === null || t <= 0n) return null;
  const negativo = p < 0n;
  const abs = negativo ? -p : p;
  const fator = 10n ** BigInt(casas + 2);
  const q = (abs * fator * 2n + t) / (2n * t);
  const texto = q.toString().padStart(casas + 1, "0");
  const inteiro = casas === 0 ? texto : texto.slice(0, -casas);
  const frac = casas === 0 ? "" : texto.slice(-casas);
  const saida = frac ? `${inteiro}.${frac}` : inteiro;
  return negativo && q !== 0n ? `-${saida}` : saida;
}

/** Compara dois decimais em texto pelo valor (com sinal). null se algum nao for numero. */
export function compararDecimais(a: string, b: string): number | null {
  const pa = separar(a);
  const pb = separar(b);
  if (!pa || !pb) return null;
  const escala = Math.max(pa.fracao.length, pb.fracao.length);
  const x = emEscala(a, escala);
  const y = emEscala(b, escala);
  if (x === null || y === null) return null;
  return x === y ? 0 : x > y ? 1 : -1;
}
