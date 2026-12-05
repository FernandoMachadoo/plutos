import { compararDecimais } from "@/domain/carteira/decimal";
import { formatarData, formatarDiaMes } from "@/domain/carteira/formato";
import { somarDias } from "@/domain/mercado/calendario";
import { dataLocalIso, lerInstante } from "@/domain/mercado/formato";
import {
  estadoDaCotacao,
  estadoSemCotacao,
  type ContextoMercado,
  type ResultadoSelo,
} from "@/domain/mercado/frescor";
import type { Fonte, LinhaLista, UsoCota } from "./tipos";

/**
 * Montagem das linhas das telas de mercado a partir do que o banco devolve. Funcoes puras, com o
 * relogio no contexto. Nenhuma conta com dinheiro: so escolhas por data e ordenacao por comparacao.
 */
export interface SeloVista {
  estado: string;
  tom: ResultadoSelo["tom"];
  forte: boolean;
  texto: string;
  textoExtra?: string;
}

const PRECO_MANUAL_DIAS = 7;

/** Selo do preco informado pelo membro (mesmos textos do M1). */
export function seloManual(dataValor: string, ctx: ContextoMercado): SeloVista {
  const desatualizado = dataValor < somarDias(ctx.dataLocal, -PRECO_MANUAL_DIAS);
  return desatualizado
    ? {
        estado: "preco_manual_atrasado",
        tom: "alerta",
        forte: false,
        texto: `Valor informado por você em ${formatarData(dataValor)} · desatualizado desde ${formatarDiaMes(dataValor)}`,
      }
    : { estado: "preco_manual", tom: "neutro", forte: false, texto: `Valor informado por você em ${formatarData(dataValor)}` };
}

export function mapaDeFontes(fontes: readonly Fonte[]): Map<string, Fonte> {
  return new Map(fontes.map((f) => [f.id, f]));
}

/** Selo de uma cotacao automatica coletada. */
export function seloDaCotacao(
  c: { coletadoEm: string; referenciaEm: string | null; fonteId: string },
  fontes: ReadonlyMap<string, Fonte>,
  ctx: ContextoMercado,
): SeloVista | null {
  const coletado = lerInstante(c.coletadoEm);
  if (!coletado) return null;
  const fonte = fontes.get(c.fonteId);
  return estadoDaCotacao(
    {
      coletadoEm: coletado,
      referenciaEm: lerInstante(c.referenciaEm),
      fonteNome: fonte?.nome ?? c.fonteId,
      atrasoNominalMin: fonte?.atraso_nominal_min ?? null,
    },
    ctx,
  );
}

/** Data local da cotacao, a mesma regra de posicoes_carteira: data de (referencia_em, senao coletado_em) em Brasilia. */
export function dataDaCotacao(coletadoEm: string, referenciaEm: string | null): string | null {
  const d = lerInstante(referenciaEm) ?? lerInstante(coletadoEm);
  return d ? dataLocalIso(d) : null;
}

/** Vale a cotacao quando e de data mais recente que o preco informado; empate vale o informado. */
export function cotacaoVale(dataCotacao: string | null, dataManual: string | null): boolean {
  if (!dataCotacao) return false;
  return dataManual === null || dataCotacao > dataManual;
}

export type Atualizacao = "Automática" | "Informada por você" | "Sem dado";

export interface LinhaListaVista {
  origem: LinhaLista["origem"];
  ativoId: string | null;
  classe: string;
  codigo: string;
  nome: string | null;
  preco: string | null;
  variacaoPct: string | null;
  atualizacao: Atualizacao;
  selo: SeloVista;
}

export function montarLinhaLista(l: LinhaLista, fontes: ReadonlyMap<string, Fonte>, ctx: ContextoMercado): LinhaListaVista {
  const dataCot = l.preco !== null && l.coletado_em ? dataDaCotacao(l.coletado_em, l.referencia_em) : null;
  const base = { origem: l.origem, ativoId: l.ativo_id, classe: l.classe, codigo: l.codigo, nome: l.nome };
  if (l.preco !== null && l.coletado_em && l.cotacao_fonte_id && cotacaoVale(dataCot, l.data_preco_manual)) {
    const selo = seloDaCotacao({ coletadoEm: l.coletado_em, referenciaEm: l.referencia_em, fonteId: l.cotacao_fonte_id }, fontes, ctx);
    if (selo) return { ...base, preco: l.preco, variacaoPct: l.variacao_pct, atualizacao: "Automática", selo };
  }
  if (l.preco_manual !== null && l.data_preco_manual) {
    return { ...base, preco: l.preco_manual, variacaoPct: null, atualizacao: "Informada por você", selo: seloManual(l.data_preco_manual, ctx) };
  }
  const fonteNome = l.cotacao_fonte_id ? (fontes.get(l.cotacao_fonte_id)?.nome ?? null) : null;
  return {
    ...base,
    preco: null,
    variacaoPct: null,
    atualizacao: "Sem dado",
    selo: estadoSemCotacao({ coberto: l.cobertura_automatica, situacao: l.situacao, fonteNome: fonteNome ?? primeiraFonteAutomatica(fontes) }),
  };
}

function primeiraFonteAutomatica(fontes: ReadonlyMap<string, Fonte>): string | null {
  for (const f of fontes.values()) if (f.habilitada && f.automatica && f.classes_cobertas) return f.nome;
  return null;
}

export type OrdemLista = "ativo" | "variacao";
export type DirecaoLista = "asc" | "desc";

export function lerOrdemLista(ordem: unknown, dir: unknown): { ordem: OrdemLista; dir: DirecaoLista } {
  return { ordem: ordem === "variacao" ? "variacao" : "ativo", dir: dir === "desc" ? "desc" : "asc" };
}

/** Ordena dentro do grupo, so por comparacao (texto para o codigo, decimal em texto para a variacao). Sem valor vai por ultimo. */
export function ordenarLista(linhas: readonly LinhaListaVista[], ordem: OrdemLista, dir: DirecaoLista): LinhaListaVista[] {
  const sinal = dir === "asc" ? 1 : -1;
  return [...linhas].sort((a, b) => {
    if (ordem === "ativo") return sinal * a.codigo.localeCompare(b.codigo, "pt-BR");
    if (a.variacaoPct === null && b.variacaoPct === null) return a.codigo.localeCompare(b.codigo, "pt-BR");
    if (a.variacaoPct === null) return 1;
    if (b.variacaoPct === null) return -1;
    return sinal * (compararDecimais(a.variacaoPct, b.variacaoPct) ?? 0) || a.codigo.localeCompare(b.codigo, "pt-BR");
  });
}

export type CoberturaB3 = { tipo: "nenhuma" } | { tipo: "restrita"; codigos: string[] } | { tipo: "ampla" };

const CLASSES_B3 = ["acao", "fii", "etf", "bdr"];

/** Cobertura automatica das classes da B3 (acao, FII, ETF, BDR) pelas fontes habilitadas: base da nota da lista. */
export function coberturaB3(fontes: readonly Fonte[]): CoberturaB3 {
  const ativas = fontes.filter(
    (f) => f.habilitada && f.termos_revisados && f.automatica && f.classes_cobertas?.some((c) => CLASSES_B3.includes(c)),
  );
  if (ativas.length === 0) return { tipo: "nenhuma" };
  if (ativas.some((f) => f.cobertura === "ampla")) return { tipo: "ampla" };
  const codigos = new Set<string>();
  for (const f of ativas) for (const c of f.ativos_cobertos ?? []) codigos.add(c);
  return { tipo: "restrita", codigos: [...codigos].sort() };
}

export interface CotaDaFonte {
  fonteId: string;
  nome: string;
  usado: number;
  limite: number;
  /** Percentual 0..100 como texto decimal (vem do banco) e como numero so para as faixas de 70% e 90%. */
  pctTexto: string;
  pct: number;
  periodo: "dia" | "mes";
}

/** Cota da fonte que atende a lista (cotacao de ativos da B3): so o titular recebe estes dados. */
export function cotaDaFonteDeCotacao(fontes: readonly Fonte[], usos: readonly UsoCota[]): CotaDaFonte | null {
  const fonte = fontes.find(
    (f) => f.habilitada && f.automatica && f.cota_limite !== null && f.classes_cobertas?.some((c) => CLASSES_B3.includes(c)),
  );
  const uso = fonte ? usos.find((u) => u.fonte_id === fonte.id) : undefined;
  if (!fonte || !uso || fonte.cota_limite === null || uso.uso_pct === null || (fonte.cota_periodo !== "dia" && fonte.cota_periodo !== "mes")) {
    return null;
  }
  return {
    fonteId: fonte.id,
    nome: fonte.nome,
    usado: uso.requisicoes,
    limite: fonte.cota_limite,
    pctTexto: uso.uso_pct,
    pct: Number(uso.uso_pct),
    periodo: fonte.cota_periodo,
  };
}

/**
 * Alguma fonte de cotacao ligada cobre (classe, codigo)? Mesma regra de private.cobertura_automatica no banco
 * (habilitada, termos revisados, automatica, classe coberta e, no modo restrito, codigo na lista), aplicada
 * aos dados da tabela `fonte` que todo membro apto le. Serve a telas de ativos que nao estao na lista do membro.
 */
export function fonteCobreAtivo(fontes: readonly Fonte[], classe: string, codigo: string): Fonte | null {
  return (
    fontes.find(
      (f) =>
        f.habilitada &&
        f.termos_revisados &&
        f.automatica &&
        (f.classes_cobertas?.includes(classe) ?? false) &&
        (f.cobertura === "ampla" || (f.ativos_cobertos?.includes(codigo) ?? false)),
    ) ?? null
  );
}
