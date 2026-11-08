"use client";

import { useActionState, useState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Caixa } from "@/components/ui/caixa";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoForm } from "@/modules/identidade/acoes";
import { MSG } from "@/modules/identidade/mensagens";
import { TEXTO_CAIXA_TRANSFERENCIA, TEXTO_CAIXA_TRATAMENTO } from "@/modules/identidade/termo";

type Acao = (anterior: EstadoForm, dados: FormData) => Promise<EstadoForm>;

/** Caixas desmarcadas por padrao; botao sempre habilitado (wireframe P02). */
export function FormConsentimento({ acao }: { acao: Acao }) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const [recusou, setRecusou] = useState(false);

  const erros: ErroDeCampo[] = [];
  if (estado?.campos?.tratamento) erros.push({ idCampo: "tratamento", mensagem: estado.campos.tratamento });
  if (estado?.campos?.transferencia) erros.push({ idCampo: "transferencia", mensagem: estado.campos.transferencia });

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <ResumoErros erros={erros} />
      {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      {recusou ? <Mensagem tipo="info">{MSG.recusa}</Mensagem> : null}
      <Caixa id="tratamento" name="tratamento" erro={estado?.campos?.tratamento}>
        {TEXTO_CAIXA_TRATAMENTO}
      </Caixa>
      <Caixa id="transferencia" name="transferencia" erro={estado?.campos?.transferencia}>
        {TEXTO_CAIXA_TRANSFERENCIA}
      </Caixa>
      <div className="flex flex-wrap gap-3">
        <Botao type="submit" disabled={pendente} aria-disabled={pendente} onClick={() => setRecusou(false)}>
          {pendente ? "Registrando…" : "Aceitar e continuar"}
        </Botao>
        <Botao variante="secundario" onClick={() => setRecusou(true)}>
          Não aceito
        </Botao>
      </div>
    </form>
  );
}
