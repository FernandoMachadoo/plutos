import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { sinalDecimal } from "@/domain/carteira/decimal";
import { formatarPercentual } from "@/domain/carteira/formato";
import { ICONE_PEQUENO } from "@/components/ui/icones";

/** Variacao percentual do dia: seta, "alta:" ou "queda:" para leitor de tela e sinal (U+2212). Nunca so cor. */
export function VariacaoPct({ valor }: { valor: string | null | undefined }) {
  const sinal = valor === null || valor === undefined ? null : sinalDecimal(valor);
  if (valor === null || valor === undefined || sinal === null) return <span className="text-fg-muted">—</span>;
  const Seta = sinal === 1 ? ArrowUpRight : sinal === -1 ? ArrowDownRight : Minus;
  const leitura = sinal === 1 ? "alta" : sinal === -1 ? "queda" : "sem variação";
  const cor = sinal === 1 ? "text-up" : sinal === -1 ? "text-down" : "text-fg-muted";
  return (
    <span className={`num inline-flex items-center gap-1 font-semibold ${cor}`}>
      <Seta {...ICONE_PEQUENO} />
      <span className="sr-only">{leitura}: </span>
      {formatarPercentual(valor)}
    </span>
  );
}
