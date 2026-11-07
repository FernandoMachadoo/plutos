"use client";

import { useActionState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoCarteira } from "@/modules/carteira/acoes";

type Acao = (anterior: EstadoCarteira, dados: FormData) => Promise<EstadoCarteira>;

/** Preco (ou valor) informado pelo membro, com a data. Mesma data = atualiza o preco (upsert). */
export function FormPrecoManual({ acao, instrumentoId, unidade }: { acao: Acao; instrumentoId: string; unidade: string }) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const v = estado?.valores ?? {};
  const erros: ErroDeCampo[] = [];
  if (estado?.campos?.data) erros.push({ idCampo: "pm-data", mensagem: estado.campos.data });
  if (estado?.campos?.preco) erros.push({ idCampo: "pm-preco", mensagem: estado.campos.preco });

  return (
    <form action={formAction} noValidate className="flex max-w-md flex-col gap-4">
      <input type="hidden" name="instrumento_id" value={instrumentoId} />
      <ResumoErros erros={erros} />
      {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      {estado?.ok && estado.mensagem ? <Mensagem tipo="info">{estado.mensagem}</Mensagem> : null}
      <Campo id="pm-data" name="data" rotulo="Data do preço" placeholder="dd/mm/aaaa" inputMode="numeric" defaultValue={v.data} erro={estado?.campos?.data} autoComplete="off" required />
      <Campo id="pm-preco" name="preco" rotulo={`Preço ${unidade} (R$)`} inputMode="decimal" defaultValue={v.preco} erro={estado?.campos?.preco} autoComplete="off" required />
      <div>
        <Botao type="submit" disabled={pendente} aria-disabled={pendente}>
          {pendente ? "Salvando…" : "Salvar preço"}
        </Botao>
      </div>
    </form>
  );
}
