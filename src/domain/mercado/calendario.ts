/**
 * Calendario de pregao no cliente do app. Usado so para CONTAR sessoes sem dado (selo de frescor);
 * a verdade do calendario e do banco (private.pregao_aberto). `fechados` traz feriado + pregao_fechado_extra.
 * Datas sao strings ISO "AAAA-MM-DD" e a aritmetica e em UTC (sem fuso).
 */
export type DiasFechados = ReadonlySet<string>;

const DIA_MS = 86_400_000;

function paraUtc(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function deUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function somarDias(iso: string, dias: number): string {
  return deUtc(paraUtc(iso) + dias * DIA_MS);
}

/** Segunda a sexta e fora de feriado / dia de B3 fechada. */
export function ehPregao(iso: string, fechados: DiasFechados): boolean {
  const ms = paraUtc(iso);
  if (Number.isNaN(ms)) return false;
  const dow = new Date(ms).getUTCDay();
  return dow >= 1 && dow <= 5 && !fechados.has(iso);
}

/** Dias de pregao em (depoisDe, ate], ou seja, depois de `depoisDe` e ate `ate` inclusive. Limite de 400 dias. */
export function pregoesEntre(depoisDe: string, ate: string, fechados: DiasFechados): string[] {
  const inicio = paraUtc(depoisDe);
  const fim = paraUtc(ate);
  if (Number.isNaN(inicio) || Number.isNaN(fim)) return [];
  const saida: string[] = [];
  for (let ms = inicio + DIA_MS, n = 0; ms <= fim && n < 400; ms += DIA_MS, n++) {
    const iso = deUtc(ms);
    if (ehPregao(iso, fechados)) saida.push(iso);
  }
  return saida;
}

/** Ultimo pregao em ou antes de `iso` (janela de 20 dias); null se nao achar. */
export function ultimoPregaoAte(iso: string, fechados: DiasFechados): string | null {
  let d = iso;
  for (let i = 0; i < 20; i++) {
    if (ehPregao(d, fechados)) return d;
    d = somarDias(d, -1);
  }
  return null;
}

export interface SituacaoDia {
  /** Data local de hoje (Brasilia). */
  dataLocal: string;
  diaDePregao: boolean;
  pregaoAbertoAgora: boolean;
  /** Hora local atual "HH:MM" e fechamento do pregao "HH:MM" (null em dia sem pregao). */
  horaLocal: string;
  fechamento: string | null;
}

/**
 * Ultimo pregao CONCLUIDO: hoje, se hoje teve pregao e ele ja fechou; senao o pregao anterior a hoje.
 * O pregao em andamento (ou que ainda nao abriu) nao conta como concluido.
 */
export function ultimoPregaoConcluido(s: SituacaoDia, fechados: DiasFechados): string | null {
  const encerradoHoje = s.diaDePregao && !s.pregaoAbertoAgora && s.fechamento !== null && s.horaLocal >= s.fechamento;
  return encerradoHoje ? s.dataLocal : ultimoPregaoAte(somarDias(s.dataLocal, -1), fechados);
}
