import type { ReactNode } from "react";
import { ErroDeCampoTexto } from "./campo";

/** Caixa de selecao com alvo de toque de 44 px (a linha inteira e o rotulo) e erro ligado por aria-describedby. */
export function Caixa({
  id,
  name,
  children,
  erro,
}: {
  id: string;
  name: string;
  children: ReactNode;
  erro?: string | undefined;
}) {
  const idErro = `${id}-erro`;
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-border bg-surface p-3 hover:bg-surface-muted"
      >
        <input
          id={id}
          name={name}
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 cursor-pointer accent-primary"
          aria-invalid={erro ? true : undefined}
          aria-describedby={erro ? idErro : undefined}
        />
        <span>{children}</span>
      </label>
      {erro ? <ErroDeCampoTexto id={idErro}>{erro}</ErroDeCampoTexto> : null}
    </div>
  );
}
