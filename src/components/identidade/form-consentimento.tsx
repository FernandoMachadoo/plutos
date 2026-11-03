"use client";

import { useActionState, useState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoForm } from "@/modules/identidade/acoes";
import { MSG } from "@/modules/identidade/mensagens";
import { TEXTO_CAIXA_TRANSFERENCIA, TEXTO_CAIXA_TRATAMENTO } from "@/modules/identidade/termo";

type Acao = (anterior: EstadoForm, dados: FormData) => Promise<EstadoForm>;

function Caixa({ id, texto, erro }: { id: string; texto: string; erro?: string | undefined }) {
  const idErro = `${id}-erro`;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-3">
        <input
          id={id}
          name={id}
          type="checkbox"
          className="mt-1 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? idErro : undefined}
        />
        <label htmlFor={id}>{texto}</label>
      </div>
      {erro ? (
        <p id={idErro} className="pl-8 text-destructive">
          {erro}
        </p>
      ) : null}
    </div>
  );
}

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
      <Caixa id="tratamento" texto={TEXTO_CAIXA_TRATAMENTO} erro={estado?.campos?.tratamento} />
      <Caixa id="transferencia" texto={TEXTO_CAIXA_TRANSFERENCIA} erro={estado?.campos?.transferencia} />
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
