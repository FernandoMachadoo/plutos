import { compararDecimais, proporcaoPct, sinalDecimal } from "@/domain/carteira/decimal";
import { formatarMoeda, formatarPercentual } from "@/domain/carteira/formato";
import { pregoesEntre, somarDias, type DiasFechados } from "./calendario";
import { dataIsoParaBr, dataIsoParaDiaMes } from "./formato";

/**
 * Serie do grafico de fechamento (m2-telas-mercado.md, secao 6). Os pontos (x 0..1000, y 60..940) chegam
 * NORMALIZADOS do banco (public.serie_grafico); este modulo so monta o caminho do SVG, as legendas e os
 * textos. O componente de tela nao soma, nao multiplica e nao divide dinheiro.
 *
 * Unica conta com valores: a variacao percentual da legenda (ultimo contra primeiro), feita em BigInt
 * exato por `variacaoPct`, no mesmo padrao de `proporcaoPct`. Nenhum Number() sobre dinheiro.
 */
export type PeriodoGrafico = "1m" | "3m" | "desde-inicio";

export const PERIODOS: readonly { valor: PeriodoGrafico; rotulo: string; extenso: string }[] = [
  { valor: "1m", rotulo: "1 mês", extenso: "1 mês" },
  { valor: "3m", rotulo: "3 meses", extenso: "3 meses" },
  { valor: "desde-inicio", rotulo: "Desde o início", extenso: "todo o histórico" },
];

export interface PontoBanco {
  data: string;
  fechamento: string;
  x: number;
  y: number;
  lacunaAntes: boolean;
  ajustado: boolean;
}

export interface PontoGrafico {
  data: string;
  x: number;
  y: number;
  /** "06/11/2026: R$ 37,80" (aria-valuetext e tabela). */
  texto: string;
  fechamento: string;
  lacunaAntes: boolean;
  /** Pregoes sem dado entre este ponto e o anterior (null se nao ha ou se o calendario nao confirma). */
  lacuna: LacunaGrafico | null;
}

export interface LacunaGrafico {
  de: string;
  ate: string;
  /** Pregoes sem dado entre os dois pontos. */
  n: number;
}

export interface SerieGrafico {
  periodo: PeriodoGrafico;
  rotuloSerie: string;
  pontos: PontoGrafico[];
  /** Caminho da linha: "M" novo a cada lacuna. */
  linha: string;
  /** Caminho da area sob a linha (um sub-caminho fechado por trecho). */
  area: string;
  maximo: string;
  minimo: string;
  primeiraData: string;
  ultimaData: string;
  ajustado: boolean;
  titulo: string;
  descricao: string;
  lacunas: LacunaGrafico[];
  /** Total de pontos do periodo no banco e se a serie foi cortada pelo limite. */
  totalPeriodo: number;
  truncada: boolean;
}

/* ---------- decimal exato (so para a legenda) ---------- */

function partir(valor: string): { negativo: boolean; inteiro: string; fracao: string } | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(valor.trim());
  return m ? { negativo: m[1] === "-", inteiro: m[2] ?? "0", fracao: m[3] ?? "" } : null;
}

function emEscala(valor: string, escala: number): bigint | null {
  const p = partir(valor);
  if (!p) return null;
  const n = BigInt(p.inteiro + p.fracao.padEnd(escala, "0"));
  return p.negativo ? -n : n;
}

/** (ultimo - primeiro) / primeiro, em %, com 2 casas, em decimal exato. null se algum valor for invalido ou primeiro <= 0. */
export function variacaoPct(primeiro: string, ultimo: string): string | null {
  const a = partir(primeiro);
  const b = partir(ultimo);
  if (!a || !b) return null;
  const escala = Math.max(a.fracao.length, b.fracao.length);
  const x = emEscala(primeiro, escala);
  const y = emEscala(ultimo, escala);
  if (x === null || y === null || x <= 0n) return null;
  const diff = y - x;
  const texto = `${diff < 0n ? "-" : ""}${(diff < 0n ? -diff : diff).toString().padStart(escala + 1, "0")}`;
  const inteiro = escala === 0 ? texto : `${texto.slice(0, -escala)}.${texto.slice(-escala)}`;
  return proporcaoPct(inteiro, primeiro, 2);
}

/* ---------- montagem ---------- */

function caminhos(pontos: readonly PontoGrafico[]): { linha: string; area: string } {
  const trechos: PontoGrafico[][] = [];
  for (const p of pontos) {
    const atual = trechos[trechos.length - 1];
    if (!atual || p.lacunaAntes) trechos.push([p]);
    else atual.push(p);
  }
  const linha = trechos.map((t) => t.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ")).join(" ");
  const area = trechos
    .filter((t) => t.length > 1)
    .map((t) => {
      const primeiro = t[0]!;
      const ultimo = t[t.length - 1]!;
      return `M${primeiro.x} 1000 ${t.map((p) => `L${p.x} ${p.y}`).join(" ")} L${ultimo.x} 1000 Z`;
    })
    .join(" ");
  return { linha, area };
}

/** Pregoes sem dado entre cada par de pontos consecutivos marcado com lacuna. */
function acharLacunas(pontos: readonly PontoGrafico[], fechados: DiasFechados): { indice: number; lacuna: LacunaGrafico }[] {
  const saida: { indice: number; lacuna: LacunaGrafico }[] = [];
  for (let i = 1; i < pontos.length; i++) {
    const atual = pontos[i]!;
    if (!atual.lacunaAntes) continue;
    const anterior = pontos[i - 1]!;
    const faltando = pregoesEntre(anterior.data, somarDias(atual.data, -1), fechados);
    if (faltando.length > 0) saida.push({ indice: i, lacuna: { de: faltando[0]!, ate: faltando[faltando.length - 1]!, n: faltando.length } });
  }
  return saida;
}

function maxMin(pontos: readonly PontoGrafico[]): { maximo: string; minimo: string } {
  let maximo = pontos[0]!.fechamento;
  let minimo = maximo;
  for (const p of pontos) {
    if ((compararDecimais(p.fechamento, maximo) ?? 0) > 0) maximo = p.fechamento;
    if ((compararDecimais(p.fechamento, minimo) ?? 0) < 0) minimo = p.fechamento;
  }
  return { maximo, minimo };
}

export interface OpcoesSerie {
  codigo: string;
  periodo: PeriodoGrafico;
  rotuloSerie: string;
  totalPeriodo: number;
  truncada: boolean;
  fechados: DiasFechados;
}

/** Monta a serie do periodo a partir dos pontos do banco. Devolve null se nao ha pontos. */
export function montarSerie(brutos: readonly PontoBanco[], o: OpcoesSerie): SerieGrafico | null {
  if (brutos.length === 0) return null;
  const pontos: PontoGrafico[] = brutos.map((b) => ({
    data: b.data,
    x: b.x,
    y: b.y,
    fechamento: b.fechamento,
    texto: `${dataIsoParaBr(b.data)}: ${formatarMoeda(b.fechamento)}`,
    lacunaAntes: b.lacunaAntes,
    lacuna: null,
  }));
  const lacunas = acharLacunas(pontos, o.fechados);
  for (const { indice, lacuna } of lacunas) pontos[indice]!.lacuna = lacuna;
  const primeiro = pontos[0]!;
  const ultimo = pontos[pontos.length - 1]!;
  const { maximo, minimo } = maxMin(pontos);
  const periodoExtenso = PERIODOS.find((p) => p.valor === o.periodo)?.extenso ?? "";
  const anosDiferentes = primeiro.data.slice(0, 4) !== ultimo.data.slice(0, 4);
  const rotuloData = (iso: string) => (anosDiferentes ? dataIsoParaBr(iso) : dataIsoParaDiaMes(iso));
  const titulo = `${o.rotuloSerie} de ${o.codigo} em ${periodoExtenso}`;
  const variacao = pontos.length > 1 ? variacaoPct(primeiro.fechamento, ultimo.fechamento) : null;
  const partes = [
    pontos.length > 1
      ? `${titulo}: de ${formatarMoeda(primeiro.fechamento)} (${rotuloData(primeiro.data)}) a ${formatarMoeda(ultimo.fechamento)} (${rotuloData(ultimo.data)})${
          variacao !== null ? `, variação de ${formatarPercentual(variacao)}` : ""
        }.`
      : `${titulo}: ${formatarMoeda(ultimo.fechamento)} em ${dataIsoParaBr(ultimo.data)}.`,
  ];
  if (pontos.length > 1 && sinalDecimal(maximo) !== null) {
    partes.push(`Mínimo de ${formatarMoeda(minimo)} e máximo de ${formatarMoeda(maximo)} no período.`);
  }
  const { linha, area } = caminhos(pontos);
  return {
    periodo: o.periodo,
    rotuloSerie: o.rotuloSerie,
    pontos,
    linha,
    area,
    maximo: formatarMoeda(maximo),
    minimo: formatarMoeda(minimo),
    primeiraData: rotuloData(primeiro.data),
    ultimaData: rotuloData(ultimo.data),
    ajustado: brutos.every((b) => b.ajustado),
    titulo,
    descricao: partes.join(" "),
    lacunas: lacunas.map((l) => l.lacuna),
    totalPeriodo: o.totalPeriodo,
    truncada: o.truncada,
  };
}

/** Padrao do periodo: 3 meses, ou o historico inteiro quando ha menos de 22 pregoes. */
export function periodoPadrao(totalDesdeInicio: number): PeriodoGrafico {
  return totalDesdeInicio < 22 ? "desde-inicio" : "3m";
}
