/**
 * Redirecionamentos internos sem redirecionamento aberto.
 *
 * - O CAMINHO vem de uma lista fixa (ROTAS_DESTINO); nunca de parametro da URL.
 * - O HOST vem dos cabecalhos da propria requisicao (x-forwarded-host, depois Host),
 *   nunca de query string ou corpo. Assim o redirect fica no host em que o usuario
 *   esta (o cookie de sessao e por host: 127.0.0.1 e localhost sao hosts distintos).
 *   Um cliente so consegue mandar a si mesmo para o host que ele proprio escreveu.
 *   Atras de proxy fora da Vercel, o proxy deve sobrescrever esses cabecalhos.
 * - Cabecalho malformado (com caminho, credenciais, espacos etc.) e ignorado e
 *   cai para a origem calculada pelo Next.
 */
export const ROTAS_DESTINO = [
  "/entrar?aviso=convite-invalido",
  "/entrar?aviso=convite",
  "/definir-senha",
] as const;

export type RotaDestino = (typeof ROTAS_DESTINO)[number];

// hostname (letras, digitos, hifen, ponto) ou IPv4, ou [IPv6], com porta opcional.
const HOST_VALIDO = /^(?:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?|\[[0-9a-f:.]{2,45}\])(?::\d{1,5})?$/i;

type Leitor = { get(nome: string): string | null };

function primeiroValor(valor: string | null): string | null {
  const primeiro = valor?.split(",")[0]?.trim();
  return primeiro ? primeiro : null;
}

/** Origem (esquema + host) da requisicao, a partir dos cabecalhos; `fallback` se invalidos. */
export function origemDaRequisicao(cabecalhos: Leitor, fallback: string): string {
  const host = primeiroValor(cabecalhos.get("x-forwarded-host")) ?? primeiroValor(cabecalhos.get("host"));
  if (!host || !HOST_VALIDO.test(host)) return fallback;

  const protoCabecalho = primeiroValor(cabecalhos.get("x-forwarded-proto"))?.toLowerCase();
  const proto =
    protoCabecalho === "http" || protoCabecalho === "https" ? protoCabecalho : new URL(fallback).protocol.slice(0, -1);

  return `${proto}://${host}`;
}

/** URL absoluta de um destino fixo, no host da requisicao. */
export function urlDestino(rota: RotaDestino, cabecalhos: Leitor, fallback: string): URL {
  return new URL(rota, origemDaRequisicao(cabecalhos, fallback));
}
