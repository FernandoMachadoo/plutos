import { ChevronDown } from "lucide-react";
import type { ReactNode, SelectHTMLAttributes } from "react";
import { CLASSE_CAMPO, ErroDeCampoTexto } from "./campo";
import { ICONE } from "./icones";

interface SelecaoProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "id" | "name"> {
  id: string;
  name: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string | undefined;
  children: ReactNode;
}

/** Lista de opcoes nativa (aparencia propria, mesma altura dos campos) com rotulo visivel, ajuda e erro ligados por aria-describedby. */
export function Selecao({ id, name, rotulo, erro, ajuda, children, ...resto }: SelecaoProps) {
  const descricao = [erro ? `${id}-erro` : null, ajuda ? `${id}-ajuda` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.875rem] font-semibold">
        {rotulo}
      </label>
      {ajuda ? (
        <p id={`${id}-ajuda`} className="text-[0.8125rem] text-fg-muted">
          {ajuda}
        </p>
      ) : null}
      <div className="relative">
        <select
          id={id}
          name={name}
          className={`${CLASSE_CAMPO} appearance-none pr-10`}
          aria-invalid={erro ? true : undefined}
          aria-describedby={descricao}
          {...resto}
        >
          {children}
        </select>
        <ChevronDown {...ICONE} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-muted" />
      </div>
      {erro ? <ErroDeCampoTexto id={`${id}-erro`}>{erro}</ErroDeCampoTexto> : null}
    </div>
  );
}

interface OpcaoRadio {
  valor: string;
  rotulo: string;
}

/**
 * Grupo de opcoes como controle segmentado (fieldset/legend). Continuam sendo radios de verdade:
 * o input cobre a opcao inteira (invisivel, focavel) e o aspecto vem do irmao seguinte.
 */
export function GrupoRadio({
  legenda,
  name,
  opcoes,
  valor,
  onChange,
  defaultValue,
  erro,
  id,
  radiogroup = false,
  descricoes,
}: {
  legenda: string;
  name: string;
  opcoes: readonly OpcaoRadio[];
  valor?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  erro?: string | undefined;
  id: string;
  /** Expoe o conjunto como radiogroup (o fieldset ja agrupa; o papel explicito ajuda leitores e testes). */
  radiogroup?: boolean;
  /** id do elemento que descreve cada opcao (aria-describedby do radio), por valor. */
  descricoes?: Readonly<Record<string, string>>;
}) {
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-1.5"
      aria-describedby={erro ? `${id}-erro` : undefined}
      role={radiogroup ? "radiogroup" : undefined}
    >
      <legend className="mb-1.5 text-[0.875rem] font-semibold">{legenda}</legend>
      <div className="inline-flex max-w-full flex-wrap gap-1 self-start rounded-md border border-border-strong bg-surface-muted p-0.5" id={id}>
        {opcoes.map((o) => (
          <label key={o.valor} className="relative flex min-h-11 cursor-pointer items-stretch">
            <input
              type="radio"
              name={name}
              value={o.valor}
              className="peer absolute inset-0 m-0 size-full cursor-pointer opacity-0"
              aria-describedby={descricoes?.[o.valor]}
              {...(valor !== undefined
                ? { checked: valor === o.valor, onChange: () => onChange?.(o.valor) }
                : { defaultChecked: defaultValue === o.valor })}
            />
            <span
              className="flex items-center rounded-[8px] px-4 text-sm font-semibold text-fg-muted transition-colors duration-150 peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring"
            >
              {o.rotulo}
            </span>
          </label>
        ))}
      </div>
      {erro ? <ErroDeCampoTexto id={`${id}-erro`}>{erro}</ErroDeCampoTexto> : null}
    </fieldset>
  );
}
