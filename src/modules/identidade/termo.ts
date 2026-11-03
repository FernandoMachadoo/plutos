/**
 * Termo de consentimento (conteudo-e-avisos.md, secao 12). Texto em rascunho:
 * precisa de validacao juridica e de seguranca antes de abrir a pessoas de fora
 * da familia. Qualquer mudanca no texto exige nova versao.
 */
export const VERSAO_TERMO = "1";

export interface ItemTermo {
  id: string;
  titulo: string;
  texto: string;
}

export const ITENS_TERMO: readonly ItemTermo[] = [
  {
    id: "CO-05",
    titulo: "O que o PLUTOS guarda",
    texto:
      "Os ativos e as operações que você cadastrar ou importar, as regras que você configurar e as suas preferências. O PLUTOS não pede CPF, número da conta nem senha de corretora.",
  },
  { id: "CO-06", titulo: "Para quê", texto: "Gerar análises, relatórios e sinais só para você." },
  {
    id: "CO-07",
    titulo: "Quem vê",
    texto:
      "Só você vê a sua carteira no PLUTOS. O aplicativo não mostra a sua carteira ao titular nem aos outros membros. O titular opera o sistema e tem acesso técnico ao banco de dados, e os backups cifrados só são abertos com a chave que fica com o titular.",
  },
  {
    id: "CO-08",
    titulo: "Onde ficam",
    texto:
      "Em servidores do Supabase. A região do banco ainda está sendo definida e pode ficar fora do Brasil, o que seria uma transferência internacional de dados.",
  },
  { id: "CO-09", titulo: "Por quanto tempo", texto: "Até você pedir a exclusão ou encerrar o acesso." },
  {
    id: "CO-10",
    titulo: "Seus direitos",
    texto: "Ver, corrigir, baixar e excluir os seus dados a qualquer momento, em Conta e privacidade.",
  },
];

/** CO-11 */
export const TEXTO_CAIXA_TRATAMENTO =
  "Li e concordo com o tratamento dos dados da minha carteira para as finalidades acima.";
/** CO-12 (tratada como obrigatoria enquanto a regiao do banco nao for definida) */
export const TEXTO_CAIXA_TRANSFERENCIA =
  "Estou ciente de que os dados são armazenados em servidores que podem ficar fora do Brasil.";
