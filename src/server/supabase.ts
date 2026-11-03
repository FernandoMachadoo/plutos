import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { lerAmbientePublico } from "@/lib/env";

/**
 * Cliente Supabase do servidor (chave publica + sessao do usuario por cookie
 * httpOnly via @supabase/ssr). Nunca usa chave secreta.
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
          for (const { name, value, options } of lista) armazem.set(name, value, options);
        } catch {
          // Chamado de um Server Component (cookies somente leitura). O proxy
          // renova a sessao, entao ignorar aqui e seguro.
        }
      },
    },
  });
}
