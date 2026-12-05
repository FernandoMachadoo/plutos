import { z } from "zod";

/**
 * Formas das respostas do banco para o mercado. Todo numeric vira TEXTO (o PostgREST o entrega como
 * numero JSON): o texto vai direto a formatacao e nunca entra em conta.
 */
const numerico = z.union([z.number(), z.string()]).transform((v) => String(v));
const numericoOuNulo = numerico.nullable();
const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}/).transform((s) => s.slice(0, 10));

export const CLASSES_ATIVO = ["acao", "fii", "etf", "bdr", "fundo", "tesouro", "acao_eua"] as const;
export type ClasseAtivo = (typeof CLASSES_ATIVO)[number];

export const ROTULO_CLASSE_ATIVO: Record<ClasseAtivo, string> = {
  acao: "Ação",
  fii: "FII",
  etf: "ETF",
  bdr: "BDR",
  fundo: "Fundo",
  tesouro: "Tesouro",
  acao_eua: "Ação dos EUA",
};

export const estadoMercadoSchema = z.object({
  agora: z.string(),
  data_local: dataIso,
  dia_de_pregao: z.boolean(),
  abertura: z.string().nullable(),
  fechamento: z.string().nullable(),
  pregao_aberto_agora: z.boolean(),
  ultimo_pregao: dataIso.nullable(),
  ultima_cotacao_em: z.string().nullable(),
  ultimo_fechamento: dataIso.nullable(),
});
export type EstadoMercadoBanco = z.infer<typeof estadoMercadoSchema>;

export const fonteSchema = z.object({
  id: z.string(),
  nome: z.string(),
  funcao: z.string().nullable(),
  url_termos: z.string().nullable(),
  licenca: z.string().nullable(),
  atribuicao: z.string().nullable(),
  atraso_nominal_min: z.number().int().nullable(),
  requer_chave: z.boolean(),
  automatica: z.boolean(),
  classes_cobertas: z.array(z.string()).nullable(),
  cobertura: z.enum(["ampla", "restrita"]),
  ativos_cobertos: z.array(z.string()).nullable(),
  cota_limite: z.number().int().nullable(),
  cota_periodo: z.enum(["dia", "mes"]).nullable(),
  habilitada: z.boolean(),
  termos_revisados: z.boolean(),
});
export type Fonte = z.infer<typeof fonteSchema>;
export const COLUNAS_FONTE =
  "id,nome,funcao,url_termos,licenca,atribuicao,atraso_nominal_min,requer_chave,automatica,classes_cobertas,cobertura,ativos_cobertos,cota_limite,cota_periodo,habilitada,termos_revisados";

export const ativoSchema = z.object({
  id: z.uuid(),
  classe: z.enum(CLASSES_ATIVO),
  codigo: z.string(),
  nome: z.string().nullable(),
  situacao: z.enum(["pendente", "ativo", "sem_dado", "inativo"]),
});
export type AtivoMercado = z.infer<typeof ativoSchema>;

export const cotacaoAtualSchema = z.object({
  ativo_id: z.uuid(),
  preco: numerico,
  variacao_pct: numericoOuNulo,
  referencia_em: z.string().nullable(),
  coletado_em: z.string(),
  fonte_id: z.string(),
});
export type CotacaoAtual = z.infer<typeof cotacaoAtualSchema>;

export const linhaListaSchema = z.object({
  origem: z.enum(["carteira", "adicionado"]),
  ativo_id: z.uuid().nullable(),
  classe: z.string(),
  codigo: z.string(),
  nome: z.string().nullable(),
  situacao: z.string().nullable(),
  preco: numericoOuNulo,
  variacao_pct: numericoOuNulo,
  referencia_em: z.string().nullable(),
  coletado_em: z.string().nullable(),
  cotacao_fonte_id: z.string().nullable(),
  atraso_nominal_min: z.number().nullable(),
  cobertura_automatica: z.boolean(),
  preco_manual: numericoOuNulo,
  data_preco_manual: dataIso.nullable(),
});
export type LinhaLista = z.infer<typeof linhaListaSchema>;

export const usoListaSchema = z.object({
  adicionados: z.number().int(),
  limite: z.number().int(),
  da_carteira: z.number().int(),
});
export type UsoLista = z.infer<typeof usoListaSchema>;

export const usoCotaSchema = z.object({
  fonte_id: z.string(),
  cota_limite: z.number().int().nullable(),
  cota_periodo: z.string().nullable(),
  periodo_inicio: dataIso,
  requisicoes: z.number(),
  uso_pct: numericoOuNulo,
});
export type UsoCota = z.infer<typeof usoCotaSchema>;

export const pontoSerieSchema = z.object({
  data: dataIso,
  fechamento: numerico,
  x: z.number().int(),
  y: z.number().int(),
  lacuna_antes: z.boolean(),
  ajustado: z.boolean(),
  fonte_id: z.string(),
  historico_desde: dataIso,
  total_periodo: z.number().int(),
  truncada: z.boolean(),
});
export type PontoSerieBanco = z.infer<typeof pontoSerieSchema>;

export const linhaHistoricoSchema = z.object({
  data: dataIso,
  maxima: numericoOuNulo,
  minima: numericoOuNulo,
  volume: numericoOuNulo,
  origem: z.enum(["coleta_diaria", "carga_inicial", "importacao_arquivo"]),
});
export type LinhaHistorico = z.infer<typeof linhaHistoricoSchema>;

export const TIPOS_CONTEUDO = ["fato_oficial", "noticia", "opiniao"] as const;
export type TipoConteudo = (typeof TIPOS_CONTEUDO)[number];

export const noticiaSchema = z.object({
  id: z.uuid(),
  url_canonica: z.string(),
  titulo: z.string(),
  veiculo: z.string().nullable(),
  idioma: z.string(),
  publicado_em: z.string(),
  coletado_em: z.string(),
  fonte_id: z.string(),
  tipo_conteudo: z.enum(TIPOS_CONTEUDO),
});
export type NoticiaBanco = z.infer<typeof noticiaSchema>;
export const COLUNAS_NOTICIA = "id,url_canonica,titulo,veiculo,idioma,publicado_em,coletado_em,fonte_id,tipo_conteudo";

export const vinculoSchema = z.object({
  noticia_id: z.uuid(),
  ativo_id: z.uuid(),
  motivo: z.enum(["ticker_no_titulo", "razao_social_no_titulo", "documento_oficial", "sugerido"]),
  confianca: z.enum(["alta", "media", "baixa"]),
  ativo: z.object({ codigo: z.string(), classe: z.string() }).nullable(),
});
export type VinculoNoticia = z.infer<typeof vinculoSchema>;

export const analiseSchema = z.object({
  noticia_id: z.uuid(),
  tom: z.enum(["positivo", "neutro", "negativo"]),
});
export type AnaliseNoticia = z.infer<typeof analiseSchema>;

export const execucaoSchema = z.object({
  id: z.number().int(),
  job: z.string(),
  fonte_id: z.string().nullable(),
  inicio: z.string(),
  fim: z.string().nullable(),
  status: z.enum(["em_andamento", "ok", "parcial", "falha", "pulada"]),
  itens: z.number().int(),
  requisicoes: z.number().int(),
  erro_resumo: z.string().nullable(),
});
export type Execucao = z.infer<typeof execucaoSchema>;
