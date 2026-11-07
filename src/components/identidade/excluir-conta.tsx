"use client";

import { useActionState, useId, useState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { CampoSenha } from "@/components/ui/campo-senha";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import type { EstadoForm } from "@/modules/identidade/acoes";

type Acao = (anterior: EstadoForm, dados: FormData) => Promise<EstadoForm>;

/**
 * Exclusao da propria conta (H-03.1): confirmacao em duas etapas, com senha
 * (EX-08). A chamada a RPC acontece no servidor; aqui so ha interface.
 */
export function ExcluirConta({ acao }: { acao: Acao }) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const [aberto, setAberto] = useState(false);
  const idTitulo = useId();

  const erros: ErroDeCampo[] = [];
  if (estado?.campos?.senha) erros.push({ idCampo: "senha-exclusao", mensagem: estado.campos.senha });
  if (estado?.campos?.confirmo) erros.push({ idCampo: "confirmo", mensagem: estado.campos.confirmo });

  if (!aberto) {
    return (
      <section aria-labelledby={idTitulo} className="flex flex-col gap-3 border-t border-border pt-6">
        <h2 id={idTitulo} className="text-lg font-semibold">
          Excluir meus dados
        </h2>
        <p>Apaga a sua conta e os seus dados no PLUTOS. Não é possível desfazer.</p>
        <div>
          <Botao variante="destrutivo" onClick={() => setAberto(true)}>
            Excluir minha conta e meus dados
          </Botao>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby={idTitulo} className="flex flex-col gap-3 border-t border-border pt-6">
      <h2 id={idTitulo} className="text-lg font-semibold">
        Excluir minha conta e meus dados
      </h2>
      <p>
        Serão apagados a sua carteira (ativos, lançamentos, preços e importações), suas regras e sinais, seus lembretes, suas preferências e o
        seu acesso. Depois da exclusão não será possível recuperar os dados.
      </p>
      <form action={formAction} noValidate className="flex flex-col gap-4">
        <ResumoErros erros={erros} />
        {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
        <CampoSenha
          id="senha-exclusao"
          autoFocus
          name="senha"
          rotulo="Digite sua senha para confirmar"
          autoComplete="current-password"
          required
          erro={estado?.campos?.senha}
        />
        <div className="flex flex-col gap-1">
          <div className="flex items-start gap-3">
            <input
              id="confirmo"
              name="confirmo"
              type="checkbox"
              className="mt-1 size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              aria-invalid={estado?.campos?.confirmo ? true : undefined}
              aria-describedby={estado?.campos?.confirmo ? "confirmo-erro" : undefined}
            />
            <label htmlFor="confirmo">
              Entendo que, depois da exclusão, não será possível recuperar meus dados.
            </label>
          </div>
          {estado?.campos?.confirmo ? (
            <p id="confirmo-erro" className="pl-8 text-destructive">
              {estado.campos.confirmo}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-3">
          <Botao type="submit" variante="destrutivo" disabled={pendente} aria-disabled={pendente}>
            {pendente ? "Excluindo…" : "Excluir meus dados"}
          </Botao>
          <Botao variante="secundario" onClick={() => setAberto(false)}>
            Cancelar
          </Botao>
        </div>
      </form>
    </section>
  );
}
