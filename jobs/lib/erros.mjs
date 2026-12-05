// Erros dos coletores e resumos SEGUROS (SEG-44): o texto que vai para o banco e para os logs vem de um MODELO
// indexado por codigo enumerado. Nunca inclui trecho de resposta, URL, mensagem bruta de biblioteca ou segredo.

/** Codigos enumerados (cabem em execucao_coleta.erro_codigo: ate 40 caracteres de [A-Za-z0-9_.:-]). */
export const RESUMOS = Object.freeze({
  config_invalida: "configuracao invalida ou insegura; a coleta nao iniciou",
  banco_indisponivel: "banco de dados indisponivel",
  fonte_desabilitada: "fonte desligada ou com termos nao revisados; nao consultada",
  fonte_sem_chave: "fonte exige chave e nao ha chave configurada",
  importador_desligado: "importador manual desligado por padrao; nenhum arquivo aberto",
  interruptor_parar: "interruptor de emergencia ativo (arquivo PARAR); nenhuma requisicao feita",
  lock_ocupado: "outra execucao do mesmo job esta em andamento",
  disjuntor_aberto: "fonte recusou credencial (401/403); nao consultada ate intervencao ou 24 h",
  backoff_ativo: "fonte pediu espera (429); aguardando o prazo",
  cota_esgotada: "cota da fonte esgotada ou na reserva; coleta interrompida",
  url_recusada: "URL fora da lista permitida da fonte",
  ip_bloqueado: "destino resolvido para endereco nao publico; bloqueado",
  redirecionamento_recusado: "redirecionamento fora das regras; abortado",
  timeout: "tempo limite da requisicao excedido",
  corpo_grande: "resposta acima do tamanho maximo; abortada",
  tipo_inesperado: "tipo de conteudo inesperado na resposta",
  codificacao_inesperada: "codificacao de transporte inesperada",
  rede: "falha de rede",
  http_401: "fonte respondeu 401 (nao autorizado)",
  http_403: "fonte respondeu 403 (proibido)",
  http_404: "recurso nao encontrado na fonte",
  http_429: "fonte limitou o ritmo (429)",
  http_5xx: "fonte com erro de servidor (5xx)",
  http_outro: "fonte respondeu com status inesperado",
  parse: "resposta fora do formato esperado",
  validacao: "dados fora das regras de validacao; nada gravado",
  zip_invalido: "arquivo ZIP rejeitado pelas regras de seguranca",
  arquivo_invalido: "arquivo rejeitado pelas regras de seguranca",
  arquivo_ausente: "arquivo de entrada nao encontrado",
  ja_importado: "arquivo ja importado (mesmo hash); nada a fazer",
  sem_pendencia: "nada pendente",
  orfa: "execucao anterior interrompida (processo encerrado)",
  erro_interno: "erro interno do coletor",
});

export class ErroColeta extends Error {
  /**
   * @param {keyof typeof RESUMOS} codigo
   * @param {{esperaS?: number, pulada?: boolean, detalhe?: string}} [extra] detalhe nunca vai para o banco
   */
  constructor(codigo, extra = {}) {
    super(RESUMOS[codigo] ?? RESUMOS.erro_interno);
    this.name = "ErroColeta";
    this.codigo = RESUMOS[codigo] ? codigo : "erro_interno";
    this.esperaS = extra.esperaS ?? null;
    this.pulada = extra.pulada ?? false;
  }
}

export class ErroConfig extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroConfig";
  }
}

/** Codigo + resumo seguros para qualquer excecao. */
export function descreverErro(e) {
  if (e instanceof ErroColeta) return { codigo: e.codigo, resumo: RESUMOS[e.codigo] };
  if (e instanceof ErroConfig) return { codigo: "config_invalida", resumo: RESUMOS.config_invalida };
  return { codigo: "erro_interno", resumo: RESUMOS.erro_interno };
}

/** Codigos de saida do processo (documentados em docs/coletores.md). */
export const SAIDA = Object.freeze({ OK: 0, FALHA: 1, CONFIG: 2, BANCO: 3, PARCIAL: 10 });
