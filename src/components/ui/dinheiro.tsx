import { partesMoeda } from "@/domain/carteira/formato";

/**
 * Valor em reais com o "R$" e os centavos menores. So formata o texto decimal que veio do servidor
 * (Intl.formatToParts); o texto concatenado continua "R$ 50.197,75" (espaco nao separavel).
 * O tamanho vem do elemento pai (use classes de fonte nele); `mudo` colore o "R$" e os centavos.
 */
export function Dinheiro({ valor, mudo = "text-fg-muted" }: { valor: string | null | undefined; mudo?: string }) {
  const p = partesMoeda(valor);
  if (!p) return <span className="num">—</span>;
  return (
    <span className="num">
      {p.sinal}
      <span className={`mr-[0.1em] text-[0.42em] font-medium tracking-normal ${mudo}`}>{p.moeda}</span>
      {" "}
      {p.inteiro}
      <span className={`text-[0.55em] font-[550] tracking-normal ${mudo}`}>{p.centavos}</span>
    </span>
  );
}
