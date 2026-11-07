/**
 * Opcoes dos cookies de sessao. O padrao do @supabase/ssr grava httpOnly: false e sem
 * Secure (porque o createBrowserClient precisa ler o cookie). Este app NAO tem cliente
 * Supabase no navegador: a sessao so e lida no servidor (Server Components, Server
 * Actions, proxy e route handlers), entao o cookie pode ser inacessivel ao JavaScript.
 */
export function opcoesCookieSessao<T extends object>(opcoes: T | undefined): T & {
  httpOnly: true;
  secure: boolean;
} {
  return {
    ...(opcoes as T),
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  };
}
