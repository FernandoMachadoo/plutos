// @ts-expect-error modulo .mjs sem tipos
import { montarSqlMercado, montarSqlLimpezaMercado } from "../../../scripts/demo-mercado.mjs";
// @ts-expect-error modulo .mjs sem tipos
import { DEMO_EMAIL, DEMO_SENHA, montarSqlConferencia } from "../../../scripts/seed-demo.mjs";
import { sql } from "./ambiente";

/** Apoio aos E2E que usam a demonstracao semeada (npm run seed:demo:completo). */
export const EMAIL_DEMO = DEMO_EMAIL as string;
export const SENHA_DEMO = DEMO_SENHA as string;

export interface PosicaoDemo {
  codigo: string;
  custo: string;
  valor: string;
  estimativa: boolean;
}

export interface PainelDemo {
  posicoes: Map<string, PosicaoDemo>;
  total: { n: number; custo: string; valor: string; resultado: string };
}

/**
 * Painel do usuario demo lido AGORA pelas RPCs reais. A renda fixa na curva muda a cada dia util, entao o valor
 * esperado da tela e derivado do banco; o que nao depende da data e conferido por constantes nos testes.
 */
export function lerPainelDemo(): PainelDemo {
  const linhas = sql(montarSqlConferencia() as string).split(/\r?\n/);
  const posicoes = new Map<string, PosicaoDemo>();
  let total: PainelDemo["total"] | null = null;
  for (const l of linhas) {
    const c = l.split("|");
    if (c[0] === "P") posicoes.set(c[2] ?? "", { codigo: c[2] ?? "", custo: c[4] ?? "", valor: c[5] ?? "", estimativa: c[7] === "estimativa" });
    if (c[0] === "R" && c[1] === "TOTAL") total = { n: Number(c[2]), custo: c[3] ?? "", valor: c[4] ?? "", resultado: c[5] ?? "" };
  }
  if (!total) throw new Error("usuario demo sem carteira: rode npm run seed:demo:completo antes dos E2E");
  return { posicoes, total };
}

/** Centavos exatos de um numeric do banco com ate 2 casas ("49619.77" -> 4961977n). */
export function centavos(valor: string): bigint {
  const m = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(valor);
  if (!m) throw new Error(`valor com mais de 2 casas ou invalido: ${valor}`);
  const n = BigInt(`${m[2]}${(m[3] ?? "").padEnd(2, "0")}`);
  return m[1] ? -n : n;
}

/** "49619.77" -> "49.619,77" (formatacao independente da usada pelo app). */
export function emReaisTexto(valor: string): string {
  const c = centavos(valor);
  const abs = c < 0n ? -c : c;
  const inteiro = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${inteiro},${(abs % 100n).toString().padStart(2, "0")}`;
}

export function haMercadoDemo(): boolean {
  return sql("select count(*) from public.fonte where id like 'demo-%'") !== "0";
}

/** Tira o mercado ficticio (para specs que controlam o proprio mercado). */
export function retirarMercadoDemo(): void {
  sql(`begin; ${montarSqlLimpezaMercado() as string} commit;`);
}

export function restaurarMercadoDemo(): void {
  sql(montarSqlMercado(EMAIL_DEMO) as string);
}
