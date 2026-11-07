import { sinalDecimal } from "./decimal";

/**
 * Formatacao para exibicao (pt-BR). Os valores chegam como TEXTO decimal exato e vao
 * direto ao Intl.NumberFormat, que formata a string sem passar por double. Nada aqui
 * soma ou multiplica.
 */
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const quantidade = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 10 });
const precoUnitario = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const percentual = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});

const SEM_VALOR = "—";

function paraNumerico(valor: string): `${number}` {
  return valor as `${number}`;
}

function formatar(f: Intl.NumberFormat, valor: string | null | undefined): string {
  if (valor === null || valor === undefined || sinalDecimal(valor) === null) return SEM_VALOR;
  return f.format(paraNumerico(valor));
}

export const formatarMoeda = (v: string | null | undefined) => formatar(moeda, v);
export const formatarQuantidade = (v: string | null | undefined) => formatar(quantidade, v);
export const formatarPrecoUnitario = (v: string | null | undefined) => formatar(precoUnitario, v);

/** "12.3456" -> "+12,35 %". Zero fica sem sinal. */
export function formatarPercentual(v: string | null | undefined): string {
  const texto = formatar(percentual, v);
  return texto === SEM_VALOR ? texto : `${texto} %`;
}

/** Percentual simples sem sinal ("48.3" -> "48,3 %") para participacao na carteira. */
export function formatarParticipacao(v: string | null | undefined): string {
  if (v === null || v === undefined || sinalDecimal(v) === null) return SEM_VALOR;
  return `${new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(paraNumerico(v))} %`;
}

/** "2026-03-09" -> "09/03/2026" (sem Date, sem fuso). */
export function formatarData(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : SEM_VALOR;
}

/** "2026-03-09" -> "09/03". */
export function formatarDiaMes(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  return m ? `${m[3]}/${m[2]}` : SEM_VALOR;
}
