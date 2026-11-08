/** Marca do PLUTOS: quadrado de tinta com "P" em latao. Nao e titulo (heading); o h1 e sempre o da tela. */
export function Marca({ escura = false, className = "" }: { escura?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 font-bold tracking-[0.06em] ${escura ? "text-white" : "text-foreground"} ${className}`}>
      <span
        aria-hidden="true"
        className="grid size-[30px] place-items-center rounded-[9px] bg-ink text-base font-bold tracking-normal text-brass shadow-[inset_0_0_0_1px_rgb(226_184_102/0.35)]"
      >
        P
      </span>
      <span>PLUTOS</span>
    </span>
  );
}
