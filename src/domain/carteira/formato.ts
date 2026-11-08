import { sinalDecimal } from "./decimal";

/**
 * Formatacao para exibicao (pt-BR). Os valores chegam como TEXTO decimal exato e vao
 * direto ao Intl.NumberFormat, que formata a string sem passar por double. Nada aqui
 * soma ou multiplica.
 */
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const moedaComSinal = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", signDisplay: "exceptZero" });
const quantidade = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 10 });
const precoUnitario = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const percentual = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const participacao = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const SEM_VALOR = "—";

/** Sinal de menos tipografico (U+2212) no lugar do hifen: so apresentacao. */
const MENOS = "−";
const comMenos = (texto: string) => texto.replace(/^-/, MENOS);

function paraNumerico(valor: string): `${number}` {
  return valor as `${number}`;
}

function formatar(f: Intl.NumberFormat, valor: string | null | undefined): string {
  if (valor === null || valor === undefined || sinalDecimal(valor) === null) return SEM_VALOR;
  return f.format(paraNumerico(valor));
}

export const formatarMoeda = (v: string | null | undefined) => comMenos(formatar(moeda, v));

/** "330.15" -> "+R$ 330,15"; "-355.8" -> "−R$ 355,80"; zero sem sinal. */
export const formatarMoedaComSinal = (v: string | null | undefined) => comMenos(formatar(moedaComSinal, v));

export const formatarQuantidade = (v: string | null | undefined) => formatar(quantidade, v);
export const formatarPrecoUnitario = (v: string | null | undefined) => formatar(precoUnitario, v);

/** Partes de um valor em reais, para destacar o "R$" e os centavos (so apresentacao; nada e calculado). */
export interface PartesMoeda {
  sinal: string;
  moeda: string;
  inteiro: string;
  centavos: string;
}

export function partesMoeda(valor: string | null | undefined): PartesMoeda | null {
  if (valor === null || valor === undefined || sinalDecimal(valor) === null) return null;
  const partes = moeda.formatToParts(paraNumerico(valor));
  const juntar = (...tipos: string[]) =>
    partes
      .filter((p) => tipos.includes(p.type))
      .map((p) => p.value)
      .join("");
  return {
    sinal: juntar("minusSign") ? MENOS : "",
    moeda: juntar("currency"),
    inteiro: juntar("integer", "group"),
    centavos: juntar("decimal", "fraction"),
  };
}

/** "12.3456" -> "+12,35%"; negativo com U+2212. Zero fica sem sinal. */
export function formatarPercentual(v: string | null | undefined): string {
  const texto = formatar(percentual, v);
  return texto === SEM_VALOR ? texto : `${comMenos(texto)}%`;
}

/** Percentual simples sem sinal ("48.3" -> "48,3%") para participacao na carteira. */
export function formatarParticipacao(v: string | null | undefined): string {
  const texto = formatar(participacao, v);
  return texto === SEM_VALOR ? texto : `${texto}%`;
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
