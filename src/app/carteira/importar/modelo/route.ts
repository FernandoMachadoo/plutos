import { modeloCsv } from "@/domain/carteira/importacao";
import { decidirRota } from "@/modules/identidade/estado";
import { obterSituacao } from "@/server/sessao";

/** Modelo de planilha (H-07.1). Conteudo fixo e fictício; so para quem o BANCO diz que e ativo e consentiu. */
export async function GET() {
  if (decidirRota(await obterSituacao()) !== "/") return new Response(null, { status: 401 });
  // BOM UTF-8: o Excel em portugues abre acentos corretamente.
  return new Response(`﻿${modeloCsv()}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="modelo-plutos.csv"',
      "Cache-Control": "private, no-store",
    },
  });
}
