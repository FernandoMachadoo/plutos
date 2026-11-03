"use client";

import { useActionState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { CampoSenha } from "@/components/ui/campo-senha";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoForm } from "@/modules/identidade/acoes";
import { SENHA_MIN } from "@/modules/identidade/schemas";

type Acao = (anterior: EstadoForm, dados: FormData) => Promise<EstadoForm>;

export function FormDefinirSenha({ acao }: { acao: Acao }) {
  const [estado, formAction, pendente] = useActionState(acao, null);

  const erros: ErroDeCampo[] = [];
  if (estado?.campos?.senha) erros.push({ idCampo: "senha", mensagem: estado.campos.senha });
  if (estado?.campos?.confirmacao) erros.push({ idCampo: "confirmacao", mensagem: estado.campos.confirmacao });

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <ResumoErros erros={erros} />
      {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      <CampoSenha
        id="senha"
        name="senha"
        rotulo="Nova senha"
        ajuda={`Use pelo menos ${SENHA_MIN} caracteres. Você pode colar a senha de um gerenciador.`}
        autoComplete="new-password"
        required
        minLength={SENHA_MIN}
        erro={estado?.campos?.senha}
      />
      <CampoSenha
        id="confirmacao"
        name="confirmacao"
        rotulo="Repita a senha"
        autoComplete="new-password"
        required
        erro={estado?.campos?.confirmacao}
      />
      <Botao type="submit" disabled={pendente} aria-disabled={pendente}>
        {pendente ? "Salvando…" : "Salvar senha e continuar"}
      </Botao>
    </form>
  );
}
