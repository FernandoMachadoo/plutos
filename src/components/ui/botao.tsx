import type { ButtonHTMLAttributes } from "react";

export type VarianteBotao = "primario" | "secundario" | "fantasma" | "destrutivo" | "destrutivo-texto";

const BASE =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold " +
  "transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
  "disabled:cursor-not-allowed disabled:opacity-60";

// A cor da borda fica em cada variante: duas utilitarias de cor na mesma lista se anulam pela ordem do CSS
// (um "border-transparent" na base apagava o contorno do secundario e do destrutivo).
const VARIANTES: Record<VarianteBotao, string> = {
  primario: "border-transparent bg-primary text-primary-foreground hover:bg-primary-hover",
  secundario: "border-border-strong bg-surface text-foreground hover:bg-surface-muted",
  fantasma: "border-transparent bg-transparent text-foreground hover:bg-surface-muted",
  // Acao perigosa nunca domina a tela: contorno pequeno, nunca preenchido nem em largura total.
  destrutivo: "border-destructive bg-transparent text-destructive hover:bg-destructive-bg sm:min-h-9",
  "destrutivo-texto": "border-transparent bg-transparent px-3 text-destructive hover:bg-destructive-bg sm:min-h-9",
};

export function classesBotao(variante: VarianteBotao = "primario", extra = ""): string {
  return `${BASE} ${VARIANTES[variante]} ${extra}`.trim();
}

interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBotao;
}

export function Botao({ variante = "primario", className = "", type = "button", ...resto }: BotaoProps) {
  return <button type={type} className={classesBotao(variante, className)} {...resto} />;
}
