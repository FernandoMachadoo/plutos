import type { ReactNode, SelectHTMLAttributes } from "react";

interface SelecaoProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "name"> {
  id: string;
  name: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string | undefined;
  children: ReactNode;
}

const CLASSE_SELECAO =
  "min-h-11 w-full rounded-md border border-border-strong bg-surface px-3 text-base text-foreground " +
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring " +
  "aria-[invalid=true]:border-destructive";

/** Lista de opcoes nativa com rotulo visivel, ajuda e erro ligados por aria-describedby. */
export function Selecao({ id, name, rotulo, erro, ajuda, children, ...resto }: SelecaoProps) {
  const descricao = [erro ? `${id}-erro` : null, ajuda ? `${id}-ajuda` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {rotulo}
      </label>
      {ajuda ? (
        <p id={`${id}-ajuda`} className="text-fg-muted">
          {ajuda}
        </p>
      ) : null}
      <select id={id} name={name} className={CLASSE_SELECAO} aria-invalid={erro ? true : undefined} aria-describedby={descricao} {...resto}>
        {children}
      </select>
      {erro ? (
        <p id={`${id}-erro`} className="text-destructive">
          {erro}
        </p>
      ) : null}
    </div>
  );
}

interface OpcaoRadio {
  valor: string;
  rotulo: string;
}

/** Grupo de botoes de opcao com legenda (fieldset/legend). */
export function GrupoRadio({
  legenda,
  name,
  opcoes,
  valor,
  onChange,
  defaultValue,
  erro,
  id,
}: {
  legenda: string;
  name: string;
  opcoes: readonly OpcaoRadio[];
  valor?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  erro?: string | undefined;
  id: string;
}) {
  return (
    <fieldset className="flex flex-col gap-1" aria-describedby={erro ? `${id}-erro` : undefined}>
      <legend className="font-semibold">{legenda}</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-1" id={id}>
        {opcoes.map((o) => (
          <label key={o.valor} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={name}
              value={o.valor}
              className="size-5 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              {...(valor !== undefined
                ? { checked: valor === o.valor, onChange: () => onChange?.(o.valor) }
                : { defaultChecked: defaultValue === o.valor })}
            />
            {o.rotulo}
          </label>
        ))}
      </div>
      {erro ? (
        <p id={`${id}-erro`} className="text-destructive">
          {erro}
        </p>
      ) : null}
    </fieldset>
  );
}
