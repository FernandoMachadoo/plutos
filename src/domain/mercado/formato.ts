/**
 * Formatacao de hora, data e idade para o mercado (pt-BR, fuso de Brasilia).
 * Nada aqui toca em dinheiro: so instantes. O relogio e sempre INJETADO (`agora` e argumento),
 * para o E2E ser deterministico.
 */
const FUSO = "America/Sao_Paulo";

const partesFormato = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface PartesLocais {
  ano: string;
  mes: string;
  dia: string;
  hora: string;
  minuto: string;
}

/** Partes do instante no fuso de Brasilia. */
export function partesLocais(d: Date): PartesLocais {
  const mapa: Record<string, string> = {};
  for (const p of partesFormato.formatToParts(d)) mapa[p.type] = p.value;
  return { ano: mapa.year ?? "", mes: mapa.month ?? "", dia: mapa.day ?? "", hora: mapa.hour ?? "", minuto: mapa.minute ?? "" };
}

/** "2026-11-06T17:35:00Z" -> "14:35". */
export function formatarHora(d: Date): string {
  const p = partesLocais(d);
  return `${p.hora}:${p.minuto}`;
}

/** Data local (Brasilia) em ISO: "2026-11-06". */
export function dataLocalIso(d: Date): string {
  const p = partesLocais(d);
  return `${p.ano}-${p.mes}-${p.dia}`;
}

/** "06/11". */
export function formatarDiaMesLocal(d: Date): string {
  const p = partesLocais(d);
  return `${p.dia}/${p.mes}`;
}

/** "06/11/2026 às 14:30". */
export function formatarDataHora(d: Date): string {
  const p = partesLocais(d);
  return `${p.dia}/${p.mes}/${p.ano} às ${p.hora}:${p.minuto}`;
}

/** "06/11 14:30" (compacto, para tabelas). */
export function formatarDataHoraCurta(d: Date): string {
  const p = partesLocais(d);
  return `${p.dia}/${p.mes} ${p.hora}:${p.minuto}`;
}

/** Minutos inteiros entre dois instantes (nunca negativo: relogio de teste pode ficar antes de uma coleta). */
export function minutosEntre(de: Date, ate: Date): number {
  return Math.max(0, Math.floor((ate.getTime() - de.getTime()) / 60_000));
}

/** Idade como o design pede: "há 12 min", "há 3 h 20 min", "há 2 dias". */
export function formatarIdade(minutos: number): string {
  const m = Math.max(0, Math.floor(minutos));
  if (m < 1) return "há menos de 1 min";
  if (m < 60) return `há ${m} min`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const resto = m % 60;
    return resto === 0 ? `há ${h} h` : `há ${h} h ${resto} min`;
  }
  const dias = Math.floor(m / 1440);
  return `há ${dias} ${dias === 1 ? "dia" : "dias"}`;
}

/** ISO do banco ("2026-11-06T17:30:00+00:00") para Date; null se invalido. */
export function lerInstante(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Data ISO "2026-11-06" -> "06/11/2026" (sem Date). */
export function dataIsoParaBr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
}

/** Data ISO "2026-11-06" -> "06/11". */
export function dataIsoParaDiaMes(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}` : "—";
}
