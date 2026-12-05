import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { COOKIE_RELOGIO_TESTE, resolverAgora } from "@/lib/relogio";

/** "Agora" da requisicao (deduplicado): relogio real, ou o fixado pelo cookie de teste fora de producao. */
export const agoraDaRequisicao = cache(async (): Promise<Date> => {
  const armazem = await cookies();
  return resolverAgora(armazem.get(COOKIE_RELOGIO_TESTE)?.value, process.env.NODE_ENV);
});
