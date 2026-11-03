import { z } from "zod";

const esquema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
});

export type AmbientePublico = z.infer<typeof esquema>;

/**
 * Le somente as variaveis publicas do Supabase. As referencias literais a
 * process.env.NEXT_PUBLIC_* sao necessarias para o Next.js inlinar os valores.
 * Nenhuma chave secreta e lida pelo app (ver npm run check:secrets).
 */
export function lerAmbientePublico(): AmbientePublico {
  const resultado = esquema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!resultado.success) {
    throw new Error(
      "Variaveis NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY ausentes ou invalidas. Veja .env.example.",
    );
  }
  return resultado.data;
}
