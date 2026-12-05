import { z } from "zod";
import { CLASSES } from "@/domain/carteira/classes";

/**
 * Formas das respostas do banco. Todo numeric vira TEXTO (o PostgREST o entrega como
 * numero JSON/double): o texto vai direto a formatacao e nunca entra em conta.
 */
const numerico = z.union([z.number(), z.string()]).transform((v) => String(v));
const numericoOuNulo = numerico.nullable();
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}/).transform((s) => s.slice(0, 10));

export const linhaResumoSchema = z.object({
  classe: z.enum(CLASSES).nullable(),
  total: z.boolean(),
  n_posicoes: z.number().int(),
  n_sem_valor: z.number().int(),
  n_desatualizadas: z.number().int(),
  custo: numericoOuNulo,
  custo_com_valor: numericoOuNulo,
  valor_atual: numericoOuNulo,
  resultado: numericoOuNulo,
  resultado_realizado: numericoOuNulo,
});
export type LinhaResumo = z.infer<typeof linhaResumoSchema>;

export const FONTES_VALOR = ["preco_manual", "cotacao", "sem_preco", "curva", "encerrada"] as const;

export const posicaoSchema = z.object({
  instrumento_id: z.uuid(),
  classe: z.enum(CLASSES),
  codigo: z.string(),
  nome: z.string().nullable(),
  quantidade: numericoOuNulo,
  preco_medio: numericoOuNulo,
  custo: numericoOuNulo,
  resultado_realizado: numericoOuNulo,
  valor_atual: numericoOuNulo,
  resultado: numericoOuNulo,
  resultado_pct: numericoOuNulo,
  fonte_valor: z.enum(FONTES_VALOR),
  data_valor: dataIso.nullable(),
  desatualizada: z.boolean(),
  estimativa: z.boolean(),
  vencido: z.boolean(),
  encerrada: z.boolean(),
  /** Presentes (nao nulos) so quando fonte_valor = cotacao. Opcionais para aceitar respostas anteriores a migracao 9. */
  cotacao_variacao_pct: numericoOuNulo.optional(),
  cotacao_referencia_em: z.string().nullable().optional(),
  cotacao_coletado_em: z.string().nullable().optional(),
  cotacao_fonte_id: z.string().nullable().optional(),
});
export type Posicao = z.infer<typeof posicaoSchema>;

export const valorRendaFixaSchema = z.object({
  valor_bruto: numericoOuNulo,
  principal_liquido: numericoOuNulo,
  data_calculo: dataIso,
  vencido: z.boolean(),
  estimativa: z.boolean(),
  dados_ate: dataIso.nullable(),
  indexador: z.string().nullable(),
  percentual_indexador_pct: numericoOuNulo,
  taxa_aa_pct: numericoOuNulo,
  vencimento: dataIso.nullable(),
});
export type ValorRendaFixa = z.infer<typeof valorRendaFixaSchema>;

export const instrumentoSchema = z.object({
  id: z.uuid(),
  classe: z.enum(CLASSES),
  codigo: z.string(),
  nome: z.string().nullable(),
  emissor: z.string().nullable(),
  indexador: z.string().nullable(),
  percentual_indexador_pct: numericoOuNulo,
  taxa_aa_pct: numericoOuNulo,
  vencimento: dataIso.nullable(),
});
export type Instrumento = z.infer<typeof instrumentoSchema>;

export const operacaoSchema = z.object({
  id: z.uuid(),
  tipo: z.enum(["compra", "venda", "aplicacao", "resgate"]),
  data_operacao: dataIso,
  quantidade: numericoOuNulo,
  preco_unitario: numericoOuNulo,
  valor: numericoOuNulo,
  taxas: numericoOuNulo,
  corretora: z.string().nullable(),
  origem: z.string(),
  importacao_id: z.uuid().nullable(),
});
export type Operacao = z.infer<typeof operacaoSchema>;

export const precoManualSchema = z.object({
  id: z.uuid(),
  data_preco: dataIso,
  preco: numerico,
});
export type PrecoManual = z.infer<typeof precoManualSchema>;

export const importacaoSchema = z.object({
  id: z.uuid(),
  linhas_novas: z.number().int(),
  linhas_existentes: z.number().int(),
  status: z.enum(["confirmada", "desfeita"]),
  criado_em: z.string(),
});
export type ImportacaoLote = z.infer<typeof importacaoSchema>;

export const resultadoImportarSchema = z.object({
  confirmada: z.boolean(),
  importacao_id: z.uuid().nullable(),
  novas: z.number().int(),
  existentes: z.number().int(),
  erros: z
    .array(
      z.object({
        indice: z.number().int(),
        linha: z.union([z.number(), z.string()]).nullable().optional(),
        codigo: z.string(),
        campo: z.string().nullable().optional(),
        mensagem: z.string().optional(),
      }),
    )
    .default([]),
});
export type ResultadoImportar = z.infer<typeof resultadoImportarSchema>;
