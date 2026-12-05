import { pregoesEntre, type DiasFechados } from "./calendario";
import { dataLocalIso, formatarDiaMesLocal, formatarHora, minutosEntre } from "./formato";
import { pregoesSemColeta, type ContextoMercado, type TomMercado } from "./frescor";

/**
 * Estado de uma fonte de dados na tela de status do titular (m2-telas-mercado.md, 3.6 e 5.3).
 * Funcao PURA com relogio injetado. Os limiares sao premissas [S] do design, concentradas aqui para
 * calibrar com a medicao real (conciliacao m5). Nada de dinheiro.
 */
export type EstadoFonte = "em_dia" | "atrasada" | "falhou" | "desligada" | "sem_chave";

export interface ExecucaoResumo {
  status: "em_andamento" | "ok" | "parcial" | "falha" | "pulada";
  inicio: Date;
  fim: Date | null;
}

export interface EntradaFonte {
  id: string;
  habilitada: boolean;
  termosRevisados: boolean;
  requerChave: boolean;
  cobertura: "ampla" | "restrita";
  /** Fim da ultima execucao com status "ok". */
  ultimaOk: Date | null;
  /** Execucao mais recente (qualquer status), se houver. */
  ultima: ExecucaoResumo | null;
  /** Quantidade de ativos cobertos no modo restrito. */
  nCobertos: number | null;
}

export interface ResultadoFonte {
  estado: EstadoFonte;
  rotulo: string;
  tom: TomMercado;
  forte: boolean;
  /** Frase de apoio sob o estado (texto simples; nunca vem do banco). */
  observacao: string | null;
}

type Regra = { tipo: "pregao" } | { tipo: "minutos"; max: number } | { tipo: "dias_uteis"; max: number };

/** Limiar de "atrasada" por fonte (5.3). Fontes novas caem no padrao de 2 dias uteis. */
const REGRAS: Record<string, Regra> = {
  brapi: { tipo: "pregao" },
  "b3-cotahist-arquivo": { tipo: "dias_uteis", max: 2 },
  "bcb-sgs": { tipo: "dias_uteis", max: 2 },
  tesouro: { tipo: "dias_uteis", max: 2 },
  "cvm-informe": { tipo: "dias_uteis", max: 2 },
  "cvm-cadastro": { tipo: "minutos", max: 10 * 1440 },
  "cvm-ipe": { tipo: "minutos", max: 10 * 1440 },
  gdelt: { tipo: "minutos", max: 6 * 60 },
  "sec-edgar": { tipo: "minutos", max: 6 * 60 },
};
const REGRA_PADRAO: Regra = { tipo: "dias_uteis", max: 2 };

/** Idade (min) a partir da qual uma fonte de NOTICIAS conta como fora do ar: o mesmo limiar da tela de status (5.3). */
export function limiteForaDoArMin(fonteId: string): number {
  const regra = REGRAS[fonteId];
  return regra?.tipo === "minutos" ? regra.max : 6 * 60;
}

function atrasada(f: EntradaFonte, ctx: ContextoMercado): boolean {
  if (!f.ultimaOk) return true;
  const regra = REGRAS[f.id] ?? REGRA_PADRAO;
  switch (regra.tipo) {
    case "pregao":
      return pregoesSemColeta(f.ultimaOk, ctx) >= 1 || (ctx.pregaoAbertoAgora && minutosEntre(f.ultimaOk, ctx.agora) > 60);
    case "minutos":
      return minutosEntre(f.ultimaOk, ctx.agora) > regra.max;
    case "dias_uteis":
      return diasUteisDesde(f.ultimaOk, ctx.dataLocal, ctx.fechados) > regra.max;
  }
}

function diasUteisDesde(ultimaOk: Date, hoje: string, fechados: DiasFechados): number {
  return pregoesEntre(dataLocalIso(ultimaOk), hoje, fechados).length;
}

export function estadoDaFonte(f: EntradaFonte, ctx: ContextoMercado): ResultadoFonte {
  if (!f.habilitada) {
    return {
      estado: "desligada",
      rotulo: "Desligada",
      tom: "neutro",
      forte: false,
      observacao: f.termosRevisados ? "Desligada pela configuração." : "Desligada: os termos de uso ainda não foram revisados.",
    };
  }
  const falhouDepois = f.ultima?.status === "falha" && (!f.ultimaOk || f.ultimaOk < f.ultima.inicio);
  if (falhouDepois && f.ultima) {
    const quando = f.ultima.fim ?? f.ultima.inicio;
    return {
      estado: "falhou",
      rotulo: "Falhou",
      tom: "alerta",
      forte: true,
      observacao: `Última tentativa em ${formatarDiaMesLocal(quando)} às ${formatarHora(quando)}.`,
    };
  }
  if (f.requerChave && f.cobertura === "restrita") {
    return {
      estado: "sem_chave",
      rotulo: "Modo de testes (sem chave)",
      tom: "info",
      forte: false,
      observacao: `Modo de testes: cobre ${f.nCobertos ?? "poucos"} ativos. Uma chave gratuita amplia a cobertura (decisão do titular).`,
    };
  }
  if (atrasada(f, ctx)) {
    const desde = f.ultimaOk ? ` desde ${formatarDiaMesLocal(f.ultimaOk)} às ${formatarHora(f.ultimaOk)}` : "";
    return {
      estado: "atrasada",
      rotulo: "Atrasada",
      tom: "alerta",
      forte: false,
      observacao: f.ultimaOk
        ? `Sem falha registrada: o coletor não rodou${desde}. O computador pode ter ficado desligado.`
        : "Nenhuma coleta bem-sucedida registrada ainda.",
    };
  }
  return { estado: "em_dia", rotulo: "Em dia", tom: "neutro", forte: false, observacao: null };
}
