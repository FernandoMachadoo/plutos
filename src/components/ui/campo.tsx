import type { InputHTMLAttributes, ReactNode } from "react";

interface CampoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name"> {
  id: string;
  name: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string | undefined;
  /** Conteudo ao lado do campo (por exemplo, o botao Mostrar). */
  acessorio?: ReactNode;
}

const CLASSE_CAMPO =
  "min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-foreground " +
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring " +
  "aria-[invalid=true]:border-destructive";

/** Campo de texto com rotulo visivel, ajuda e erro ligados por aria-describedby. */
export function Campo({ id, name, rotulo, erro, ajuda, acessorio, ...resto }: CampoProps) {
  const idErro = `${id}-erro`;
  const idAjuda = `${id}-ajuda`;
  const descricao = [erro ? idErro : null, ajuda ? idAjuda : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {rotulo}
      </label>
      {ajuda ? (
        <p id={idAjuda} className="text-fg-muted">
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
      {erro ? (
        <p id={idErro} className="text-destructive">
          {erro}
        </p>
      ) : null}
    </div>
  );
}
