import { MSG } from "@/modules/identidade/mensagens";

/** Erro como o PostgREST devolve (SQLSTATE em `code`). A decisao e SEMPRE pelo codigo, nunca pelo texto. */
export interface ErroRpc {
  code?: string | undefined;
  message?: string | undefined;
  details?: string | null | undefined;
}

export interface Falha {
  erro?: string;
  campos?: Record<string, string>;
}

export const MSG_CARTEIRA = {
  vendaAcima: "Você não tem essa quantidade para vender. Confira os seus lançamentos deste ativo.",
  apagarSustenta: "Este lançamento sustenta vendas posteriores. Apague as vendas antes e tente de novo.",
  desfazerSustenta: "Há vendas posteriores que dependem deste lote. Apague essas vendas antes de desfazer a importação.",
  regra: "Os dados não seguem as regras do cadastro. Confira a data, a operação e os valores.",
  termos: "Este ativo já existe com outro indexador, outra taxa ou outro vencimento. Use os mesmos termos ou apague os lançamentos antes.",
  duplicado: "Este ativo já está cadastrado.",
  acesso: "Seu acesso aos dados não está liberado agora. Recarregue a página para ver o motivo.",
  loteInvalido: "A importação aceita de 1 a 2.000 linhas por arquivo.",
  loteNaoEncontrado: "Importação não encontrada. Ela pode já ter sido desfeita.",
  nadaEncontrado: "Nenhuma operação encontrada neste arquivo.",
  arquivoIlegivel: "Não foi possível ler o arquivo. Confira se é um CSV e tente de novo.",
  arquivoGrande: "O arquivo passa de 1 MB. Envie um período menor.",
  linhasDemais: "O arquivo passa de 2.000 linhas. Divida em arquivos menores.",
  colunasDemais: "O arquivo tem colunas demais (o limite é 50). Use o modelo de planilha ou remova as colunas que não são do PLUTOS.",
  importacoesDemais: "Muitas importações em pouco tempo. Aguarde um minuto e tente de novo.",
  semNovas: "Nenhuma linha nova para importar.",
  salvo: "Lançamento salvo.",
  precoSalvo: "Preço salvo.",
  apagado: "Lançamento apagado.",
  limiteLancamentos: "Você chegou ao limite de 5.000 lançamentos. Apague lançamentos antigos ou encerrados e tente de novo.",
  limiteRendaFixa: "Você chegou ao limite de 1.500 lançamentos de renda fixa. Apague lançamentos antigos ou encerrados e tente de novo.",
  tenteNovamente: "O cadastro estava ocupado com outra operação sua. Tente novamente.",
  limiteImportacao: "Com este arquivo você passaria do limite de lançamentos da sua carteira. Apague lançamentos antigos ou encerrados, ou envie menos linhas, e tente de novo.",
} as const;

/** RB005: a decisao e pelo code; o texto do banco so escolhe entre as duas frases (renda fixa x geral). */
function mensagemLimite(erro: ErroRpc): string {
  return /renda\s+fixa/i.test(erro.message ?? "") ? MSG_CARTEIRA.limiteRendaFixa : MSG_CARTEIRA.limiteLancamentos;
}

/** Codigo de erro por lote (nao por linha) devolvido em importar_operacoes().erros[]. */
export const CODIGO_LIMITE_IMPORTACAO = "limite_de_lancamentos";

/** Deadlock detectado pelo Postgres: a operacao foi desfeita por inteiro e pode ser repetida. */
export function ehDeadlock(erro: ErroRpc): boolean {
  return erro.code === "40P01";
}

/** Campos que o formulario conhece; qualquer outro nome do banco cai na mensagem geral. */
const CAMPOS_FORM = new Set([
  "classe", "tipo", "codigo", "nome", "data", "quantidade", "preco_unitario", "valor", "taxas", "corretora",
  "emissor", "indexador", "percentual_indexador", "taxa", "vencimento",
]);

function geral(erro: ErroRpc): string | null {
  switch (erro.code) {
    case "28000":
      return MSG.sessaoExpirada;
    case "42501":
      return MSG_CARTEIRA.acesso;
    case "40P01":
      return MSG_CARTEIRA.tenteNovamente;
    case undefined:
    case "":
      return MSG.semConexao;
    default:
      return null;
  }
}

/** Erros de registrar_operacao. RB002 traz `details` = "codigo:campo". */
export function falhaDeRegistro(erro: ErroRpc): Falha {
  const g = geral(erro);
  if (g) return { erro: g };
  switch (erro.code) {
    case "RB001":
      return { campos: { quantidade: MSG_CARTEIRA.vendaAcima } };
    case "RB002": {
      const [codigo = "", campo = ""] = (erro.details ?? "").split(":");
      if (codigo === "termos_divergentes") return { campos: { codigo: MSG_CARTEIRA.termos } };
      if (CAMPOS_FORM.has(campo)) return { campos: { [campo]: MSG_CARTEIRA.regra } };
      return { erro: MSG_CARTEIRA.regra };
    }
    case "RB005":
      return { erro: mensagemLimite(erro) };
    case "23505":
      return { campos: { codigo: MSG_CARTEIRA.duplicado } };
    case "23514":
      return { erro: MSG_CARTEIRA.regra };
    default:
      return { erro: MSG.erroServidor };
  }
}

export function mensagemApagar(erro: ErroRpc): string {
  return geral(erro) ?? (erro.code === "RB001" ? MSG_CARTEIRA.apagarSustenta : MSG.erroServidor);
}

export function mensagemDesfazer(erro: ErroRpc): string {
  const g = geral(erro);
  if (g) return g;
  if (erro.code === "RB001") return MSG_CARTEIRA.desfazerSustenta;
  if (erro.code === "RB004") return MSG_CARTEIRA.loteNaoEncontrado;
  return MSG.erroServidor;
}

/** Falha de importar_operacoes como um todo (nao por linha). */
export function mensagemImportacao(erro: ErroRpc): string {
  const g = geral(erro);
  if (g) return g;
  if (erro.code === "RB003") return MSG_CARTEIRA.loteInvalido;
  if (erro.code === "RB001") return MSG_CARTEIRA.vendaAcima;
  if (erro.code === "RB005") return mensagemLimite(erro);
  return MSG.erroServidor;
}

/** Erro por linha devolvido em importar_operacoes().erros[]. */
export function mensagemErroLinhaBanco(e: { codigo: string; campo: string | null }): { campo: string | null; mensagem: string } {
  switch (e.codigo) {
    case "venda_acima_da_quantidade":
      return { campo: "quantidade", mensagem: MSG_CARTEIRA.vendaAcima };
    case "termos_divergentes":
      return { campo: "codigo", mensagem: MSG_CARTEIRA.termos };
    case "formato_invalido":
      return { campo: e.campo, mensagem: "Formato inválido neste campo. Confira o valor no arquivo." };
    case CODIGO_LIMITE_IMPORTACAO:
      return { campo: null, mensagem: MSG_CARTEIRA.limiteImportacao };
    case "regra_negocio":
    case "violacao_regra":
      return { campo: null, mensagem: MSG_CARTEIRA.regra };
    default:
      return { campo: null, mensagem: "Linha não aceita pelo cadastro. Confira os valores no arquivo." };
  }
}
