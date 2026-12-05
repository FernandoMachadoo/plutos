import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { CLASSES_ATIVO } from "./tipos";
import { falhaDeAcompanhar, MSG_LISTA, type ResultadoAcompanhar } from "./mensagens";

/** Regras da lista de acompanhamento, sem Next.js: recebem o cliente Supabase ligado a sessao do membro. */
const CODIGO = /^[A-Z0-9][A-Z0-9.-]{0,39}$/;

export function normalizarCodigo(bruto: unknown): string {
  return typeof bruto === "string" ? bruto.trim().toUpperCase() : "";
}

export const ehCodigoValido = (codigo: string) => CODIGO.test(codigo);

const respostaSchema = z.object({
  resultado: z.enum(["adicionado", "ja_acompanha", "na_carteira", "nao_encontrado"]),
  codigo: z.string().optional(),
  cobertura_automatica: z.boolean().optional(),
});

/** Adiciona o ativo a lista do chamador. A entrada e validada aqui e de novo no banco. */
export async function acompanhar(supabase: SupabaseClient, codigoBruto: unknown, classe: string | null, limite: number | null): Promise<ResultadoAcompanhar> {
  const codigo = normalizarCodigo(codigoBruto);
  if (!codigo) return { tipo: "erro", erro: MSG_LISTA.codigoVazio, campo: "codigo" };
  if (!ehCodigoValido(codigo)) return { tipo: "erro", erro: MSG_LISTA.codigoInvalido, campo: "codigo" };
  if (classe !== null && !(CLASSES_ATIVO as readonly string[]).includes(classe)) {
    return { tipo: "erro", erro: MSG_LISTA.codigoInvalido, campo: "codigo" };
  }
  const { data, error } = await supabase.rpc("acompanhar_ativo", { p_codigo: codigo, p_classe: classe });
  if (error) return falhaDeAcompanhar(error, limite);
  const r = respostaSchema.safeParse(data);
  if (!r.success) return { tipo: "erro", erro: MSG_LISTA.erroCarga };
  if (r.data.resultado === "nao_encontrado") return { tipo: "nao_encontrado", codigo };
  return { tipo: r.data.resultado, codigo: r.data.codigo ?? codigo, cobertura: r.data.cobertura_automatica ?? false };
}

/** Mensagem de sucesso (ou informativa) para o resultado. */
export function mensagemDoResultado(r: Exclude<ResultadoAcompanhar, { tipo: "erro" } | { tipo: "nao_encontrado" }>): string {
  switch (r.tipo) {
    case "adicionado":
      return r.cobertura ? MSG_LISTA.adicionadoComCobertura(r.codigo) : MSG_LISTA.adicionadoSemCobertura(r.codigo);
    case "ja_acompanha":
      return MSG_LISTA.jaAcompanha(r.codigo);
    case "na_carteira":
      return MSG_LISTA.naCarteira(r.codigo);
  }
}

const uuid = z.uuid();

export type ResultadoRemocao = { ok: true } | { ok: false };

/** Remove da lista do chamador (a RLS so deixa apagar a propria linha). */
export async function pararDeAcompanhar(supabase: SupabaseClient, ativoId: unknown): Promise<ResultadoRemocao> {
  const id = uuid.safeParse(ativoId);
  if (!id.success) return { ok: false };
  const { data, error } = await supabase.from("lista_acompanhamento").delete().eq("ativo_id", id.data).select("ativo_id");
  if (error || !data || data.length === 0) return { ok: false };
  return { ok: true };
}
