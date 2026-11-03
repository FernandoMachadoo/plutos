"use client";

import { useActionState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { Campo } from "@/components/ui/campo";
import { CampoSenha } from "@/components/ui/campo-senha";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoForm } from "@/modules/identidade/acoes";

type Acao = (anterior: EstadoForm, dados: FormData) => Promise<EstadoForm>;

export function FormEntrar({ acao }: { acao: Acao }) {
  const [estado, formAction, pendente] = useActionState(acao, null);

  const erros: ErroDeCampo[] = [];
  if (estado?.campos?.email) erros.push({ idCampo: "email", mensagem: estado.campos.email });
  if (estado?.campos?.senha) erros.push({ idCampo: "senha", mensagem: estado.campos.senha });

  return (
    <form action={formAction} noValidate className="flex flex-col gap-4">
      <ResumoErros erros={erros} />
      {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      <Campo
        id="email"
        name="email"
        rotulo="E-mail"
        type="email"
        autoComplete="username"
        inputMode="email"
        required
        defaultValue={estado?.valores?.email ?? ""}
        erro={estado?.campos?.email}
      />
      <CampoSenha
        id="senha"
        name="senha"
        rotulo="Senha"
        autoComplete="current-password"
        required
        erro={estado?.campos?.senha}
      />
      <Botao type="submit" disabled={pendente} aria-disabled={pendente}>
        {pendente ? "Entrando…" : "Entrar"}
      </Botao>
      <p className="text-fg-muted">O PLUTOS é privado. O acesso é por convite.</p>
    </form>
  );
}
