"use client";

import { useActionState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { ResumoErros } from "@/components/ui/resumo-erros";
import type { EstadoAcompanhar } from "@/modules/mercado/acoes";

type Acao = (anterior: EstadoAcompanhar, dados: FormData) => Promise<EstadoAcompanhar>;

/**
 * Campo "Codigo do ativo" + botao "Acompanhar" (m2-telas-mercado.md, 4.4). Cliente minimo: so o estado da acao.
 * O codigo e normalizado para maiusculas e validado no servidor; em erro o valor digitado volta ao campo.
 * Com o limite atingido o conjunto fica em `fieldset disabled`.
 */
export function FormAcompanhar({ acao, bloqueado }: { acao: Acao; bloqueado: boolean }) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const erro = estado?.erro;
  return (
    <form action={formAction} noValidate className="flex flex-col gap-3">
      {erro ? <ResumoErros erros={[{ idCampo: "ac-codigo", mensagem: erro }]} /> : null}
      {estado?.mensagem ? <Mensagem tipo="info">{estado.mensagem}</Mensagem> : null}
      <fieldset disabled={bloqueado} className="min-w-0 border-0 p-0 disabled:opacity-60">
        <legend className="sr-only">Acompanhar um ativo</legend>
        <div className="grid gap-3 sm:items-end sm:grid-cols-[minmax(0,26rem)_auto]">
          <Campo
            id="ac-codigo"
            name="codigo"
            rotulo="Código do ativo"
            ajuda="Ações, FIIs, ETFs, BDRs, fundos e títulos do Tesouro. Exemplo: PETR4. Ativos sem cotação automática ficam sem preço, mas as notícias deles aparecem."
            type="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            maxLength={40}
            defaultValue={estado?.valor ?? ""}
            erro={erro}
          />
          <div>
            <Botao type="submit" disabled={pendente || bloqueado} aria-disabled={pendente || bloqueado} className="w-full sm:w-auto">
              {pendente ? "Acompanhando…" : "Acompanhar"}
            </Botao>
          </div>
        </div>
      </fieldset>
    </form>
  );
}
