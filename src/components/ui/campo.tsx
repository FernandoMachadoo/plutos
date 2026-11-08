import { CircleAlert } from "lucide-react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { ICONE_PEQUENO } from "./icones";

interface CampoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name"> {
  id: string;
  name: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string | undefined;
  /** Conteudo ao lado do campo (por exemplo, o botao Mostrar). */
  acessorio?: ReactNode;
}

export const CLASSE_CAMPO =
  "min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-foreground " +
  "placeholder:text-fg-subtle focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring " +
  "read-only:bg-surface-muted aria-[invalid=true]:border-destructive";

/** Mensagem de erro de campo: texto (nunca so cor), com icone, ligada ao campo por aria-describedby. */
export function ErroDeCampoTexto({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="flex items-start gap-1.5 text-[0.875rem] text-destructive">
      <CircleAlert {...ICONE_PEQUENO} className="mt-0.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Campo de texto com rotulo visivel, ajuda e erro ligados por aria-describedby. */
export function Campo({ id, name, rotulo, erro, ajuda, acessorio, ...resto }: CampoProps) {
  const idErro = `${id}-erro`;
  const idAjuda = `${id}-ajuda`;
  const descricao = [erro ? idErro : null, ajuda ? idAjuda : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.875rem] font-semibold">
        {rotulo}
      </label>
      {ajuda ? (
        <p id={idAjuda} className="text-[0.8125rem] text-fg-muted">
          {ajuda}
        </p>
      ) : null}
      <div className="flex gap-2">
        <input
          id={id}
          name={name}
          className={CLASSE_CAMPO}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricao}
          {...resto}
        />
        {acessorio}
      </div>
      {erro ? <ErroDeCampoTexto id={idErro}>{erro}</ErroDeCampoTexto> : null}
    </div>
  );
}
