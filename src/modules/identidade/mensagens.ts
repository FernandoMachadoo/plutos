/** Textos de conteudo-e-avisos.md (IDs no comentario). Voz do produto: "voce". */
export const MSG = {
  /** ER-06 */
  loginIncorreto: "E-mail ou senha incorretos.",
  /** ER-07 */
  muitasTentativas: "Muitas tentativas. Aguarde 5 minutos e tente de novo.",
  /** ER-02 (sem codigo tecnico) */
  erroServidor: "Algo deu errado no PLUTOS. Tente de novo. Se continuar, avise o titular.",
  /** ER-15 */
  semConexao: "Sem conexão. Seus dados não foram perdidos: conecte-se e tente de novo.",
  /** ER-12 */
  campoObrigatorio: "Preencha este campo.",
  emailInvalido: "Informe um e-mail válido.",
  /** ER-05 */
  acessoEncerrado: "Seu acesso foi encerrado pelo titular.",
  /** ER-03 */
  sessaoExpirada: "Sua sessão expirou. Entre de novo para continuar de onde parou.",
  /** ER-08 e ER-09: o Auth nao distingue convite expirado de ja usado. */
  conviteIndisponivel:
    "Este link expirou ou já foi usado. Se foi você, entre com seu e-mail e senha. Se não, peça um novo convite ao titular.",
  /** ER-10 */
  conviteInvalido: "Este link de convite não é válido.",
  /** CO-14 */
  marcarCaixa: "Marque esta caixa para continuar. Sem a sua autorização não é possível criar o acesso.",
  /** CO-15 (sem data: o prazo do convite vem do Supabase) */
  recusa:
    "Sem o seu consentimento o PLUTOS não pode criar o acesso. Você pode sair agora ou excluir a sua conta.",
  /** EX-13 */
  senhaIncorreta: "Senha incorreta. Tente de novo.",
  contaExcluida: "Seus dados foram excluídos.",
  senhaCurta: "Use pelo menos 12 caracteres.",
  senhaLonga: "Use no máximo 72 caracteres.",
  senhasDiferentes: "As senhas não são iguais.",
  senhaFraca: "Escolha uma senha menos comum. Misture palavras e números ou use um gerenciador de senhas.",
  confirmarExclusao: "Marque esta caixa para confirmar a exclusão.",
} as const;

/** Mensagem de exclusao de conta a partir do erro da RPC (sem vazar detalhe tecnico). */
export function mensagemExclusaoConta(erro: { message?: string; code?: string } | null): string {
  // Decide SOMENTE pelo codigo SQLSTATE; o texto da mensagem nunca classifica o erro.
  if (erro?.code === "55000") {
    return "Você é o único titular ativo do grupo, então a conta não pode ser excluída agora. Transfira o papel de titular a outra pessoa (pelo painel do Supabase) e tente de novo.";
  }
  if (erro?.code === "RA001") {
    return "Por segurança, confirme a sua senha mais uma vez e repita a exclusão. Digite a senha de novo e envie o formulário.";
  }
  return "Não foi possível excluir a sua conta agora. Nada foi apagado. Tente de novo. Se continuar, avise o titular.";
}

/**
 * Classifica falha de login do Supabase Auth. Credencial errada, usuario
 * inexistente, e-mail nao confirmado e conta banida viram a MESMA mensagem
 * (nao revela se o e-mail existe). Apenas limite de taxa e falha de servico
 * ganham texto proprio, que nao depende do e-mail.
 */
export function mensagemFalhaLogin(erro: { status?: number; code?: string; name?: string }): string {
  if (erro.status === 429 || erro.code === "over_request_rate_limit" || erro.code === "over_email_send_rate_limit") {
    return MSG.muitasTentativas;
  }
  if (erro.name === "AuthRetryableFetchError" || erro.status === 0) {
    return MSG.semConexao;
  }
  if (typeof erro.status === "number" && erro.status >= 500) {
    return MSG.erroServidor;
  }
  return MSG.loginIncorreto;
}

/** Erros de updateUser(password) do Auth, em texto claro. */
export function mensagemFalhaDefinirSenha(erro: { status?: number; code?: string }): string {
  if (erro.code === "weak_password") return MSG.senhaFraca;
  if (erro.status === 401 || erro.status === 403 || erro.code === "session_not_found" || erro.code === "not_authenticated") {
    return MSG.sessaoExpirada;
  }
  if (erro.status === 429) return MSG.muitasTentativas;
  return MSG.erroServidor;
}
