import { dataLocalIso, formatarDataHora, formatarHora, formatarIdade, lerInstante, minutosEntre, dataIsoParaBr } from "@/domain/mercado/formato";
import { LIMITE_ATUALIZADO_MIN, type ContextoMercado } from "@/domain/mercado/frescor";
import type { CoberturaB3 } from "./visao";
import type { Fonte } from "./tipos";

export interface LinhaProcedencia {
  rotulo: string;
  valor: string;
}

/**
 * Procedencia detalhada da cotacao (m2-telas-mercado.md, 3.3). Funcao pura: o estado vem do selo
 * ja calculado; os textos de fonte, atraso e aviso vem da tabela `fonte`, nunca fixos no componente.
 */
export function linhasDaProcedencia(
  o: {
    estado: string;
    fonte: Fonte | null;
    fonteId: string;
    coletadoEm: string | null;
    referenciaEm: string | null;
    cobertura: CoberturaB3;
  },
  ctx: ContextoMercado,
): LinhaProcedencia[] {
  const linhas: LinhaProcedencia[] = [];
  const nomeFonte = o.fonte ? `${o.fonte.nome}${o.fonte.funcao ? ` (${o.fonte.funcao})` : ""}` : o.fonteId;
  const coletado = lerInstante(o.coletadoEm);
  const referencia = lerInstante(o.referenciaEm);
  const temDado = coletado !== null && ["atualizado", "fechado", "atrasado", "desatualizado"].includes(o.estado);

  if (temDado) linhas.push({ rotulo: "Fonte", valor: nomeFonte });
  if (temDado && referencia) {
    linhas.push({ rotulo: "Horário da cotação na fonte", valor: `${formatarDataHora(referencia)} (horário de Brasília)` });
  }
  if (temDado && coletado) linhas.push({ rotulo: "Coletada pelo PLUTOS", valor: formatarDataHora(coletado) });

  const idade = coletado ? minutosEntre(coletado, ctx.agora) : 0;
  const quando = coletado
    ? dataLocalIso(coletado) === ctx.dataLocal
      ? `às ${formatarHora(coletado)}`
      : `em ${formatarDataHora(coletado)}`
    : "";
  switch (o.estado) {
    case "atualizado":
      linhas.push({ rotulo: "Estado", valor: `Atualizado (a coleta tem ${idade} min; o limite é ${LIMITE_ATUALIZADO_MIN} min).` });
      break;
    case "fechado":
      linhas.push({
        rotulo: "Estado",
        valor: `Mercado fechado. Mostrando o fechamento de ${dataIsoParaBr(referencia ? dataLocalIso(referencia) : coletado ? dataLocalIso(coletado) : "")}.`,
      });
      break;
    case "atrasado":
      linhas.push({ rotulo: "Estado", valor: `Atrasado. A última atualização foi ${quando} (${formatarIdade(idade)}). O preço pode ter mudado.` });
      break;
    case "desatualizado":
      linhas.push({
        rotulo: "Estado",
        valor: `Desatualizado. Não há coleta desde ${coletado ? dataIsoParaBr(dataLocalIso(coletado)) : "—"}. O PLUTOS tenta de novo a cada 15 minutos enquanto o computador estiver ligado.`,
      });
      break;
    case "sem_cotacao":
      linhas.push({ rotulo: "Estado", valor: "A fonte não devolveu dado para este código." });
      break;
    case "sem_cobertura":
      linhas.push({
        rotulo: "Estado",
        valor:
          o.cobertura.tipo === "restrita"
            ? `A fonte gratuita usada neste computador cobre poucos ativos: ${listaTexto(o.cobertura.codigos)}.`
            : "Nenhuma fonte de cotação automática cobre este ativo neste computador.",
      });
      break;
    case "aguardando":
      linhas.push({ rotulo: "Estado", valor: "Aguardando a primeira coleta. A cotação aparece depois dela." });
      break;
  }

  if (temDado && o.fonte?.atraso_nominal_min) {
    linhas.push({
      rotulo: "Atraso",
      valor: `A fonte atualiza a cada ${o.fonte.atraso_nominal_min} minutos. O valor pode estar defasado e pode diferir do que a sua corretora mostra.`,
    });
  }
  if (temDado && o.fonte?.atribuicao) linhas.push({ rotulo: "Aviso da fonte", valor: o.fonte.atribuicao });
  return linhas;
}

function listaTexto(itens: readonly string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}
