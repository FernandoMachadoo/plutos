import type { ButtonHTMLAttributes } from "react";

type Variante = "primario" | "secundario" | "destrutivo";

const BASE =
  "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-semibold transition-colors " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const VARIANTES: Record<Variante, string> = {
  primario: "bg-primary text-primary-foreground hover:bg-primary-hover",
  secundario: "border border-border-strong bg-surface text-foreground hover:bg-surface-muted",
  destrutivo: "border border-destructive bg-surface text-destructive hover:bg-destructive-bg",
};

export function classesBotao(variante: Variante = "primario", extra = ""): string {
  return `${BASE} ${VARIANTES[variante]} ${extra}`.trim();
}

interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
}

export function Botao({ variante = "primario", className = "", type = "button", ...resto }: BotaoProps) {
  return <button type={type} className={classesBotao(variante, className)} {...resto} />;
}
