// Calendario e relogio (CR-9). O relogio e injetavel; instantes em UTC; fuso fixo America/Sao_Paulo.
// Feriados e dias sem sessao vem do BANCO (private.pregao_aberto); aqui so ha o horario do pregao, que o
// banco tem em private.horario_pregao mas essa funcao nao e concedida ao job_coleta (replicada, com teste).

const FMT_DATA = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" });
const FMT_HORA = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

export const dataSaoPaulo = (agora) => FMT_DATA.format(agora);
export function minutosDoDia(agora) {
  const [h, m] = FMT_HORA.format(agora).split(":").map(Number);
  return h * 60 + m;
}
export function somaDiasIso(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = domingo ... 6 = sabado, da DATA em ISO. */
export const diaDaSemana = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/**
 * Sessao regular de acoes em minutos desde 00:00 (Brasilia). Segue private.horario_pregao: durante o horario de
 * verao dos EUA (2o domingo de marco ate o 1o domingo de novembro) a B3 fecha 16:55; no resto do ano, 17:55.
 */
export function horarioPregao(iso) {
  const ano = Number(iso.slice(0, 4));
  const dow = (a, m) => new Date(Date.UTC(a, m - 1, 1)).getUTCDay();
  const inicio = new Date(Date.UTC(ano, 2, 1 + ((7 - dow(ano, 3)) % 7) + 7)).toISOString().slice(0, 10);
  const fim = new Date(Date.UTC(ano, 10, 1 + ((7 - dow(ano, 11)) % 7))).toISOString().slice(0, 10);
  const dst = iso >= inicio && iso < fim;
  return { abertura: 10 * 60, fechamento: dst ? 16 * 60 + 55 : 17 * 60 + 55 };
}

/** Janela em que a cotacao muda: da abertura ate 35 min depois do fechamento (atraso de 30 min da fonte). */
export function dentroDaJanelaDeCotacao(agora, pregaoHoje) {
  if (!pregaoHoje) return false;
  const { abertura, fechamento } = horarioPregao(dataSaoPaulo(agora));
  const m = minutosDoDia(agora);
  return m >= abertura && m <= fechamento + 35;
}
