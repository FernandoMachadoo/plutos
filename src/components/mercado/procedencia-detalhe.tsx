import Link from "next/link";
import type { LinhaProcedencia } from "@/modules/mercado/procedencia";

/**
 * Procedencia da cotacao (m2-telas-mercado.md, 3.3): <details open> com uma <dl>. Aparece no cartao de
 * cotacao do detalhe do ativo e fica ausente das listas.
 */
export function ProcedenciaDetalhe({ linhas, ancora }: { linhas: readonly LinhaProcedencia[]; ancora?: string | undefined }) {
  return (
    <details open className="rounded-md border border-border bg-surface-muted">
      <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-semibold">Procedência da cotação</summary>
      <div className="px-4 pb-3 text-sm">
        <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
          {linhas.map((l) => (
            <div key={l.rotulo} className="grid gap-0.5 sm:col-span-2 sm:grid-cols-subgrid">
              <dt className="text-fg-muted">{l.rotulo}</dt>
              <dd>{l.valor}</dd>
            </div>
          ))}
        </dl>
        <Link
          href={ancora ? `/fontes-e-avisos#fonte-${ancora}` : "/fontes-e-avisos"}
          aria-label="Fontes e avisos: termos e atribuição da fonte"
          className="mt-1 inline-flex min-h-11 items-center text-link underline underline-offset-2"
        >
          Fontes e avisos
        </Link>
      </div>
    </details>
  );
}
