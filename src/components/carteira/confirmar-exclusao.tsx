"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import type { EstadoCarteira } from "@/modules/carteira/acoes";

type Acao = (anterior: EstadoCarteira, dados: FormData) => Promise<EstadoCarteira>;

/** Botao destrutivo com confirmacao em duas etapas (EX-01). A acao roda no servidor. */
export function ConfirmarExclusao({
  acao,
  id,
  rotulo,
  contexto,
  pergunta,
  rotuloConfirmar = "Apagar",
  estilo = "contorno",
}: {
  acao: Acao;
  id: string;
  rotulo: string;
  /** Distingue botoes iguais na pagina. O nome acessivel e sempre "<rotulo>: <contexto>" (WCAG 2.5.3). */
  contexto?: string;
  pergunta: string;
  rotuloConfirmar?: string;
  /** "texto": discreto, para linhas de tabela. */
  estilo?: "contorno" | "texto";
}) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const [aberto, setAberto] = useState(false);
  const idPergunta = useId();

  if (estado?.ok) return <Mensagem tipo="info">{estado.mensagem ?? "Pronto."}</Mensagem>;

  if (!aberto) {
    return (
      <div className="flex flex-col gap-1">
        <Botao
          variante={estilo === "texto" ? "destrutivo-texto" : "destrutivo"}
          onClick={() => setAberto(true)}
          aria-label={contexto ? `${rotulo}: ${contexto}` : undefined}
        >
          {estilo === "texto" ? null : <Trash2 {...ICONE_PEQUENO} />}
          {rotulo}
        </Botao>
        {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      </div>
    );
  }
  return (
    <form
      action={formAction}
      role="group"
      aria-labelledby={idPergunta}
      className="flex min-w-60 flex-col gap-3 rounded-lg border border-destructive bg-surface p-4 text-left"
    >
      <p id={idPergunta} className="text-foreground">
        {pergunta}
      </p>
      <input type="hidden" name="id" value={id} />
      {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}
      <div className="flex flex-wrap gap-2">
        <Botao type="submit" variante="destrutivo" disabled={pendente} aria-disabled={pendente} autoFocus>
          {pendente ? "Apagando…" : rotuloConfirmar}
        </Botao>
        <Botao variante="secundario" onClick={() => setAberto(false)}>
          Cancelar
        </Botao>
      </div>
    </form>
  );
}
