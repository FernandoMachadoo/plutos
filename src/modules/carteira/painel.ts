import { CLASSES, type Classe } from "@/domain/carteira/classes";
import { compararDecimais } from "@/domain/carteira/decimal";
import type { LinhaResumo, Posicao } from "./tipos";

export type Ordem = "ativo" | "valor" | "resultado";
export type Direcao = "asc" | "desc";

export function lerOrdenacao(ordem: unknown, dir: unknown): { ordem: Ordem; dir: Direcao } {
  const o: Ordem = ordem === "valor" || ordem === "resultado" ? ordem : "ativo";
  const d: Direcao = dir === "desc" ? "desc" : "asc";
  return { ordem: o, dir: d };
}

export interface Grupo {
  classe: Classe;
  resumo: LinhaResumo | null;
  posicoes: Posicao[];
}

function chave(p: Posicao, ordem: Ordem): string | null {
  return ordem === "valor" ? p.valor_atual : ordem === "resultado" ? p.resultado : null;
}

/** Ordena so por comparacao (sem conta): texto para o ativo, decimal em texto para valores. Sem valor vai por ultimo. */
export function ordenar(posicoes: readonly Posicao[], ordem: Ordem, dir: Direcao): Posicao[] {
  const sinal = dir === "asc" ? 1 : -1;
  return [...posicoes].sort((a, b) => {
    if (ordem === "ativo") return sinal * a.codigo.localeCompare(b.codigo, "pt-BR");
    const x = chave(a, ordem);
    const y = chave(b, ordem);
    if (x === null && y === null) return a.codigo.localeCompare(b.codigo, "pt-BR");
    if (x === null) return 1;
    if (y === null) return -1;
    return sinal * (compararDecimais(x, y) ?? 0) || a.codigo.localeCompare(b.codigo, "pt-BR");
  });
}

/** Agrupa por classe (ordem fixa), com o subtotal vindo do SERVIDOR. Posicoes encerradas ficam a parte. */
export function agruparPosicoes(
  posicoes: readonly Posicao[],
  resumo: readonly LinhaResumo[],
  ordem: Ordem,
  dir: Direcao,
): { grupos: Grupo[]; encerradas: Posicao[] } {
  const encerradas = posicoes.filter((p) => p.encerrada);
  const abertas = posicoes.filter((p) => !p.encerrada);
  const grupos: Grupo[] = [];
  for (const classe of CLASSES) {
    const doGrupo = abertas.filter((p) => p.classe === classe);
    if (doGrupo.length === 0) continue;
    grupos.push({
      classe,
      resumo: resumo.find((r) => !r.total && r.classe === classe) ?? null,
      posicoes: ordenar(doGrupo, ordem, dir),
    });
  }
  return { grupos, encerradas };
}

export function totalDoResumo(resumo: readonly LinhaResumo[]): LinhaResumo | null {
  return resumo.find((r) => r.total) ?? null;
}
