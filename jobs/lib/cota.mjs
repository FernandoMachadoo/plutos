// Governador de cota (H-13.4, SEG-11, AC-10). O consumo e PERSISTENTE em public.fonte_consumo (nunca em fonte:
// AMC-04) e a RESERVA acontece antes da chamada, de forma atomica: um crash depois da reserva nao devolve cota.
//   alerta   >= 70% do limite   (lista de acompanhamento cai para 1 passada por hora)
//   degradado >= 90%            (lista passa a 1 coleta por dia; a carteira mantem a frequencia)
//   parada   usado >= limite - reserva (200 requisicoes de folga para recargas e erros)
import { ErroColeta } from "./erros.mjs";
import { dataSaoPaulo } from "./calendario.mjs";

export const RESERVA_COTA = 200;
export const LIMIAR_ALERTA = 0.7;
export const LIMIAR_DEGRADA = 0.9;

/** Primeiro dia do periodo da cota (America/Sao_Paulo): o proprio dia ou o dia 1 do mes. */
export function periodoInicio(agora, periodo) {
  const hoje = dataSaoPaulo(agora);
  return periodo === "mes" ? `${hoje.slice(0, 8)}01` : hoje;
}

export function avaliarCota({ usado, limite, reserva = RESERVA_COTA }) {
  if (!Number.isFinite(limite) || limite <= 0) return { pct: 0, nivel: "normal", restante: Infinity };
  const pct = usado / limite;
  const teto = Math.max(0, limite - reserva);
  let nivel = "normal";
  if (usado >= teto) nivel = "parada";
  else if (pct >= LIMIAR_DEGRADA) nivel = "degradado";
  else if (pct >= LIMIAR_ALERTA) nivel = "alerta";
  return { pct: Math.round(pct * 1000) / 10, nivel, restante: Math.max(0, teto - usado) };
}

export async function lerUsoCota(db, fonte, agora) {
  if (!fonte.cota_limite) return { usado: 0, ...avaliarCota({ usado: 0, limite: 0 }) };
  const r = await db.query("select requisicoes from public.fonte_consumo where fonte_id = $1 and periodo_inicio = $2::date", [
    fonte.id,
    periodoInicio(agora, fonte.cota_periodo),
  ]);
  const usado = r.rows[0]?.requisicoes ?? 0;
  return { usado, limite: fonte.cota_limite, ...avaliarCota({ usado, limite: fonte.cota_limite }) };
}

/**
 * Reserva `n` requisicoes. Atomico: ou soma ou nao muda nada. Lanca ErroColeta('cota_esgotada') se passaria do teto.
 * Fonte sem cota configurada nao tem governador.
 */
export async function reservarCota(db, fonte, n, agora) {
  if (!fonte.cota_limite) return null;
  const teto = Math.max(0, fonte.cota_limite - RESERVA_COTA);
  const r = await db.query(
    `insert into public.fonte_consumo (fonte_id, periodo_inicio, requisicoes)
     select $1::text, $2::date, $3::int where $3::int <= $4::int
     on conflict (fonte_id, periodo_inicio) do update
       set requisicoes = public.fonte_consumo.requisicoes + $3::int
       where public.fonte_consumo.requisicoes + $3::int <= $4::int
     returning requisicoes`,
    [fonte.id, periodoInicio(agora, fonte.cota_periodo), n, teto],
  );
  if (r.rowCount === 0) throw new ErroColeta("cota_esgotada", { pulada: true });
  return r.rows[0].requisicoes;
}

/**
 * Quais ativos coletar agora. Pura (testavel por simulacao sem consumir cota real).
 * @param {{universo: Array<{codigo: string, origem: string}>, ultima: Map<string, Date>, agora: Date, nivel: string, fatorRitmo?: number, intervaloMin?: number}} p
 */
export function selecionarParaColetar({ universo, ultima, agora, nivel, fatorRitmo = 1, intervaloMin = 30 }) {
  if (nivel === "parada") return [];
  const idadeMin = (c) => {
    const t = ultima.get(c);
    return t ? (agora.getTime() - t.getTime()) / 60000 : Infinity;
  };
  const carteira = intervaloMin * fatorRitmo;
  const lista = (nivel === "degradado" ? 24 * 60 : nivel === "alerta" ? 60 : intervaloMin) * fatorRitmo;
  return universo
    .filter((u) => idadeMin(u.codigo) >= (u.origem === "carteira" ? carteira : lista))
    .sort((a, b) => (a.origem === b.origem ? idadeMin(b.codigo) - idadeMin(a.codigo) : a.origem === "carteira" ? -1 : 1));
}

/** Espaco minimo entre chamadas (ex.: GDELT 10 s, modo de testes da brapi 3,5 s). `sleep` injetavel. */
export function criarRitmo({ intervaloMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), agora = () => Date.now() }) {
  let ultima = null;
  return {
    async aguardar() {
      if (ultima !== null) {
        const falta = intervaloMs - (agora() - ultima);
        if (falta > 0) await sleep(falta);
      }
      ultima = agora();
    },
  };
}
