import { NextResponse, type NextRequest } from "next/server";
import { urlDestino, type RotaDestino } from "@/lib/destino";
import { confirmacaoSchema } from "@/modules/identidade/schemas";
import { criarClienteServidor } from "@/server/supabase";

/**
 * Destino do link do e-mail de convite (e de redefinicao). Troca o token_hash
 * por uma sessao (cookie gravado com httpOnly; ver src/server/supabase.ts) e manda
 * para a tela de criar senha.
 *
 * Redirecionamento aberto: o caminho vem de uma lista fixa (nao existe parametro
 * "next") e o host vem dos cabecalhos da requisicao, nunca da URL (ver lib/destino).
 * O host da requisicao e preservado porque o cookie de sessao e por host.
 *
 * Requer o modelo de e-mail do Supabase apontando para este caminho:
 *   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const analise = confirmacaoSchema.safeParse({
    token_hash: url.searchParams.get("token_hash"),
    type: url.searchParams.get("type"),
  });

  const para = (rota: RotaDestino) =>
    NextResponse.redirect(urlDestino(rota, request.headers, url.origin));

  if (!analise.success) return para("/entrar?aviso=convite-invalido");

  const supabase = await criarClienteServidor();
  const { error } = await supabase.auth.verifyOtp({
    type: analise.data.type,
    token_hash: analise.data.token_hash,
  });

  // O Auth nao distingue expirado de ja usado: uma mensagem unica para os dois.
  if (error) return para("/entrar?aviso=convite");
  return para("/definir-senha");
}
