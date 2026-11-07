import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { opcoesCookieSessao } from "@/lib/cookies";
import { lerAmbientePublico } from "@/lib/env";

/**
 * Proxy (Next.js 16): apenas RENOVA a sessao e regrava os cookies.
 * Nao decide acesso: quem decide e o banco (meu_estado + RLS), consultado em
 * cada pagina e Server Action. Um cookie valido nao basta para entrar na area.
 */
export async function proxy(request: NextRequest) {
  let resposta = NextResponse.next({ request });
  const { NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY } = lerAmbientePublico();

  const supabase = createServerClient(NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(lista, cabecalhos) {
        for (const { name, value } of lista) request.cookies.set(name, value);
        resposta = NextResponse.next({ request });
        for (const { name, value, options } of lista) resposta.cookies.set(name, value, opcoesCookieSessao(options));
        for (const [chave, valor] of Object.entries(cabecalhos)) resposta.headers.set(chave, valor);
      },
    },
  });

  // Valida o token no servidor do Auth e renova se necessario.
  await supabase.auth.getUser();
  return resposta;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
