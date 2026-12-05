import { pregoesEntre, type DiasFechados } from "./calendario";
import {
  dataLocalIso,
  formatarDiaMesLocal,
  formatarHora,
  formatarIdade,
  minutosEntre,
} from "./formato";

/**
 * Selo de frescor (m2-telas-mercado.md, secao 3). Funcao PURA: recebe o relogio (`agora`) e devolve
 * o estado, o tom e o texto. A idade e o tempo desde a COLETA pelo PLUTOS (coletado_em), nunca o
 * horario declarado pela fonte (SEG-28). Nenhum valor monetario passa por aqui.
 */
export type EstadoSelo =
  | "atualizado"
  | "fechado"
  | "atrasado"
  | "desatualizado"
  | "sem_cotacao"
  | "sem_cobertura"
  | "aguardando";

export type TomMercado = "neutro" | "info" | "alerta";

export interface ResultadoSelo {
  estado: EstadoSelo;
  tom: TomMercado;
  /** Variante forte do alerta (desatualizado e fonte que falhou): borda mais grossa, negrito, outro icone. */
  forte: boolean;
  texto: string;
  /** Texto so para leitor de tela. */
  textoExtra?: string;
}

/** Limite, em minutos, para o dado ainda contar como "atualizado" com o pregao aberto. */
export const LIMITE_ATUALIZADO_MIN = 60;

export interface ContextoMercado {
  agora: Date;
  /** Data local de hoje (ISO). */
  dataLocal: string;
  pregaoAbertoAgora: boolean;
  /** Ultimo pregao concluido (ISO) ou null se o calendario nao o achou. */
  ultimoPregaoConcluido: string | null;
  fechados: DiasFechados;
}

export interface CotacaoParaSelo {
  coletadoEm: Date;
  referenciaEm: Date | null;
  fonteNome: string;
  atrasoNominalMin: number | null;
}

/** Quantos pregoes ja concluidos passaram desde a data da coleta (a sessao da propria data nao conta). */
export function pregoesSemColeta(coletadoEm: Date, ctx: ContextoMercado): number {
  if (!ctx.ultimoPregaoConcluido) return 0;
  return pregoesEntre(dataLocalIso(coletadoEm), ctx.ultimoPregaoConcluido, ctx.fechados).length;
}

function quando(coletadoEm: Date, ctx: ContextoMercado): string {
  return dataLocalIso(coletadoEm) === ctx.dataLocal
    ? `às ${formatarHora(coletadoEm)}`
    : `em ${formatarDiaMesLocal(coletadoEm)} às ${formatarHora(coletadoEm)}`;
}

/** Estado e texto do selo de uma cotacao automatica ja coletada. */
export function estadoDaCotacao(c: CotacaoParaSelo, ctx: ContextoMercado): ResultadoSelo {
  const idadeMin = minutosEntre(c.coletadoEm, ctx.agora);
  const faltaram = pregoesSemColeta(c.coletadoEm, ctx);

  if (faltaram >= 2) {
    return {
      estado: "desatualizado",
      tom: "alerta",
      forte: true,
      texto: `Desatualizado desde ${formatarDiaMesLocal(c.coletadoEm)} às ${formatarHora(c.coletadoEm)} · ${c.fonteNome}`,
      textoExtra: "O valor mostrado é o último coletado.",
    };
  }
  if (faltaram === 1 || (ctx.pregaoAbertoAgora && idadeMin > LIMITE_ATUALIZADO_MIN)) {
    return {
      estado: "atrasado",
      tom: "alerta",
      forte: false,
      texto: `Atrasado: última atualização ${quando(c.coletadoEm, ctx)} (${formatarIdade(idadeMin)}) · ${c.fonteNome}`,
    };
  }
  if (ctx.pregaoAbertoAgora) {
    const instante = c.referenciaEm ? formatarHora(c.referenciaEm) : `coletado às ${formatarHora(c.coletadoEm)}`;
    const atraso = c.atrasoNominalMin !== null ? ` · atraso até ${c.atrasoNominalMin} min` : "";
    return { estado: "atualizado", tom: "neutro", forte: false, texto: `${c.fonteNome} · ${instante}${atraso}` };
  }
  const data = c.referenciaEm ?? c.coletadoEm;
  return {
    estado: "fechado",
    tom: "neutro",
    forte: false,
    texto: `${c.fonteNome} · Fechamento de ${formatarDiaMesLocal(data)}`,
  };
}

/** Selo de um ativo SEM cotacao automatica gravada. */
export function estadoSemCotacao(
  o: { coberto: boolean; situacao: string | null; fonteNome: string | null },
): ResultadoSelo {
  if (!o.coberto) {
    return { estado: "sem_cobertura", tom: "info", forte: false, texto: "Sem cotação automática nesta etapa" };
  }
  if (o.situacao === "sem_dado") {
    return {
      estado: "sem_cotacao",
      tom: "alerta",
      forte: false,
      texto: `Sem cotação na fonte${o.fonteNome ? ` · ${o.fonteNome} não tem dado deste ativo` : ""}`,
    };
  }
  return { estado: "aguardando", tom: "info", forte: false, texto: "Aguardando a primeira coleta" };
}

/** Linha de atualizacao do cabecalho das telas (secao 2.2). */
export interface LinhaAtualizacao {
  texto: string;
  tom: TomMercado;
}

export function linhaAtualizacaoMercado(
  o: { ultimaCotacaoEm: Date | null },
  ctx: ContextoMercado,
): LinhaAtualizacao {
  if (!o.ultimaCotacaoEm) {
    return { texto: "Ainda não há dados de mercado coletados neste computador.", tom: "info" };
  }
  const idadeMin = minutosEntre(o.ultimaCotacaoEm, ctx.agora);
  const faltaram = pregoesSemColeta(o.ultimaCotacaoEm, ctx);
  const atrasada = faltaram >= 1 || (ctx.pregaoAbertoAgora && idadeMin > LIMITE_ATUALIZADO_MIN);
  if (atrasada) {
    return {
      texto: `Dados de mercado atrasados: última coleta ${quando(o.ultimaCotacaoEm, ctx)} (${formatarIdade(idadeMin)}).`,
      tom: "alerta",
    };
  }
  if (ctx.pregaoAbertoAgora) {
    return { texto: `Dados de mercado atualizados às ${formatarHora(o.ultimaCotacaoEm)}.`, tom: "neutro" };
  }
  const fechamento = ctx.ultimoPregaoConcluido ? `${ctx.ultimoPregaoConcluido.slice(8, 10)}/${ctx.ultimoPregaoConcluido.slice(5, 7)}/${ctx.ultimoPregaoConcluido.slice(0, 4)}` : "—";
  return { texto: `Mercado fechado. Último fechamento: ${fechamento}.`, tom: "neutro" };
}
