import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { opcoesCookieSessao } from "@/lib/cookies";
import { lerAmbientePublico } from "@/lib/env";

/**
 * Cliente Supabase do servidor (chave publica + sessao do usuario por cookie via
 * @supabase/ssr). Nunca usa chave secreta.
 *
 * O @supabase/ssr grava o cookie SEM HttpOnly por padrao (para o cliente de navegador
 * poder le-lo). Como este app nao tem cliente de navegador, os cookies sao regravados
 * aqui com httpOnly e, em producao, Secure (ver opcoesCookieSessao). Mesmo assim, o
 * cookie nunca e a decisao de acesso: quem decide e o banco (meu_estado + RLS), a
 * cada pagina e acao.
 */
export async function criarClienteServidor() {
  // cookies() primeiro: marca a rota como dinamica (nunca pre-renderizada no build).
  const armazem = await cookies();
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = lerAmbientePublico();

  return createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return armazem.getAll();
      },
      setAll(lista) {
        try {
          for (const { name, value, options } of lista) armazem.set(name, value, opcoesCookieSessao(options));
        } catch {
          // Chamado de um Server Component (cookies somente leitura). O proxy
          // renova a sessao, entao ignorar aqui e seguro.
        }
      },
    },
  });
}
