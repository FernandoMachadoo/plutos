/**
 * Datas para mostrar a evolucao na curva de um titulo de renda fixa: a primeira
 * aplicacao, o mesmo dia de ate quatro meses anteriores a `fim` e o proprio `fim`
 * (hoje ou o vencimento, o que vier antes). So calendario; nenhum valor monetario.
 */
export function datasDaCurva(primeira: string, fim: string, maximo = 6): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(primeira) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) || primeira >= fim) return [fim];
  const [a = 0, m = 1, d = 1] = fim.split("-").map(Number);
  const datas = new Set<string>([primeira, fim]);
  for (let i = 1; i <= maximo - 2; i++) {
    const total = a * 12 + (m - 1) - i;
    const ano = Math.floor(total / 12);
    const mes = (total % 12) + 1;
    const dia = Math.min(d, new Date(Date.UTC(ano, mes, 0)).getUTCDate());
    const iso = `${String(ano).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    if (iso > primeira) datas.add(iso);
  }
  return [...datas].sort().slice(-maximo);
}
