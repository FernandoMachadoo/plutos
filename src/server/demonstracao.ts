import "server-only";
import { cache } from "react";
import { EMAIL_DEMO, PREFIXO_FONTE_DEMO } from "@/lib/demonstracao";
import { obterEmailDaSessao } from "./sessao";
import { criarClienteServidor } from "./supabase";

/**
 * A demonstracao e reconhecida pelos DADOS, sem variavel de ambiente: a conta ficticia do seed ou uma fonte
 * "demo-*" ligada no catalogo (npm run seed:demo:completo). Falha de leitura = sem faixa. Uma consulta por requisicao.
 */
export const ehDemonstracao = cache(async (): Promise<boolean> => {
  if ((await obterEmailDaSessao()) === EMAIL_DEMO) return true;
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.from("fonte").select("id").like("id", `${PREFIXO_FONTE_DEMO}%`).eq("habilitada", true).limit(1);
  return !error && (data?.length ?? 0) > 0;
});
