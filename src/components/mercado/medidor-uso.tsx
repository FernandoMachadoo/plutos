/**
 * Medidor de uso de um limite (m2-telas-mercado.md, 4.4). O texto numerico fica FORA da barra e e o
 * `aria-valuetext`. Os valores chegam prontos: `usado` e `limite` sao contagens inteiras (nao dinheiro)
 * e `pct` e o percentual arredondado calculado no servidor. Aqui so se escolhe a faixa de cor.
 */
export function MedidorUso({
  nome,
  usado,
  limite,
  pct,
  texto,
}: {
  nome: string;
  usado: number;
  limite: number;
  /** Percentual 0..100 (inteiro ou decimal) para a largura e as faixas de 70% e 90%. */
  pct: number;
  /** Texto visivel e valuetext, ex.: "7 de 30 ativos adicionados por você". */
  texto: string;
}) {
  const largura = Math.min(100, Math.max(0, pct));
  const cor = pct >= 70 ? "bg-warn" : "bg-primary";
  return (
    <div className="flex flex-col gap-1.5">
      <p className={`text-sm ${pct >= 90 ? "font-semibold" : "font-medium"}`}>{texto}</p>
      <div
        role="meter"
        aria-label={nome}
        aria-valuemin={0}
        aria-valuemax={limite}
        aria-valuenow={Math.min(usado, limite)}
        aria-valuetext={texto}
        className="relative h-3.5 overflow-hidden rounded-[7px] bg-surface-muted"
      >
        <div className={`h-full rounded-[7px] ${cor}`} style={{ width: `${largura}%` }} />
        <span aria-hidden="true" className="absolute inset-y-0 left-[70%] w-px bg-border-strong/60" />
        <span aria-hidden="true" className="absolute inset-y-0 left-[90%] w-px bg-border-strong/60" />
      </div>
    </div>
  );
}
