import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { estadoDaFonte, type EstadoFonte, type ResultadoFonte } from "@/domain/mercado/estado-fonte";
import { lerInstante, minutosEntre } from "@/domain/mercado/formato";
import type { ContextoMercado } from "@/domain/mercado/frescor";
import { execucaoSchema, type Execucao, type Fonte, type UsoCota } from "./tipos";

/**
 * Status das fontes (H-28), SO para o titular. As leituras abaixo dependem de tabelas e funcoes que o banco
 * restringe ao titular (execucao_coleta, uso_cota_fontes): para outro papel a RLS devolve vazio ou recusa.
 */
export async function lerExecucoes(supabase: SupabaseClient): Promise<Execucao[] | null> {
  const { data, error } = await supabase
    .from("execucao_coleta")
    .select("id,job,fonte_id,inicio,fim,status,itens,requisicoes,erro_resumo")
    .order("inicio", { ascending: false })
    .limit(400);
  if (error) return null;
  const r = z.array(execucaoSchema).safeParse(data);
  return r.success ? r.data : null;
}

export interface CotaVista {
  usado: number;
  limite: number;
  /** Percentual 0..100, ja arredondado pelo banco (texto decimal) e como numero so para as faixas. */
  pctTexto: string;
  pct: number;
  periodo: "dia" | "mes";
}

export interface LinhaStatus {
  fonte: Fonte;
  estado: ResultadoFonte;
  ultimaOk: Date | null;
  idadeMin: number | null;
  cota: CotaVista | null;
  /** Execucoes mais recentes (ate 10). */
  execucoes: Execucao[];
}

export interface ResumoStatus {
  atencao: number;
  atrasadas: number;
  falharam: number;
  emDia: number;
  desligadas: number;
  testes: number;
}

export interface Coletor {
  ultimaExecucao: Date | null;
  idadeMin: number | null;
  /** O coletor "ta em dia" se rodou na ultima hora (cadencia esperada: 15 min com o computador ligado). */
  estado: Extract<EstadoFonte, "em_dia" | "atrasada"> | null;
}

export interface StatusMontado {
  linhas: LinhaStatus[];
  resumo: ResumoStatus;
  coletor: Coletor;
  semExecucoes: boolean;
}

/** Junta fontes, execucoes e cotas numa visao pronta. Funcao pura (relogio no contexto). */
export function montarStatus(
  fontes: readonly Fonte[],
  execucoes: readonly Execucao[],
  usos: readonly UsoCota[],
  ctx: ContextoMercado,
): StatusMontado {
  const linhas: LinhaStatus[] = fontes
    .filter((f) => f.id !== "manual")
    .map((fonte) => {
      const deles = execucoes.filter((e) => e.fonte_id === fonte.id);
      const ultima = deles[0];
      const ok = deles.find((e) => e.status === "ok" && e.fim);
      const ultimaOk = lerInstante(ok?.fim);
      const estado = estadoDaFonte(
        {
          id: fonte.id,
          habilitada: fonte.habilitada && fonte.termos_revisados,
          termosRevisados: fonte.termos_revisados,
          requerChave: fonte.requer_chave,
          cobertura: fonte.cobertura,
          ultimaOk,
          ultima: ultima ? { status: ultima.status, inicio: new Date(ultima.inicio), fim: lerInstante(ultima.fim) } : null,
          nCobertos: fonte.ativos_cobertos?.length ?? null,
        },
        ctx,
      );
      const uso = usos.find((u) => u.fonte_id === fonte.id);
      const cota: CotaVista | null =
        uso && fonte.cota_limite !== null && uso.uso_pct !== null && (fonte.cota_periodo === "dia" || fonte.cota_periodo === "mes")
          ? { usado: uso.requisicoes, limite: fonte.cota_limite, pctTexto: uso.uso_pct, pct: Number(uso.uso_pct), periodo: fonte.cota_periodo }
          : null;
      return {
        fonte,
        estado,
        ultimaOk,
        idadeMin: ultimaOk ? minutosEntre(ultimaOk, ctx.agora) : null,
        cota,
        execucoes: deles.slice(0, 10),
      };
    });

  const conta = (e: EstadoFonte) => linhas.filter((l) => l.estado.estado === e).length;
  const resumo: ResumoStatus = {
    atrasadas: conta("atrasada"),
    falharam: conta("falhou"),
    emDia: conta("em_dia"),
    desligadas: conta("desligada"),
    testes: conta("sem_chave"),
    atencao: conta("atrasada") + conta("falhou"),
  };

  const ultimaExecucao = lerInstante(execucoes[0]?.fim ?? execucoes[0]?.inicio);
  const idadeMin = ultimaExecucao ? minutosEntre(ultimaExecucao, ctx.agora) : null;
  const coletor: Coletor = {
    ultimaExecucao,
    idadeMin,
    estado: idadeMin === null ? null : idadeMin <= 60 ? "em_dia" : "atrasada",
  };
  return { linhas, resumo, coletor, semExecucoes: execucoes.length === 0 };
}

export const ROTULO_RESULTADO: Record<Execucao["status"], string> = {
  ok: "Concluída",
  parcial: "Parcial",
  falha: "Falhou",
  pulada: "Pulada",
  em_andamento: "Em andamento",
};
