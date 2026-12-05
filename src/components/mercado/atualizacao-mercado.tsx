import { Clock, Info } from "lucide-react";
import Link from "next/link";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import type { LinhaAtualizacao } from "@/domain/mercado/frescor";

/**
 * Linha de atualizacao do mercado sob o titulo das telas (m2-telas-mercado.md, 2.2). Nao e role="status":
 * nao muda sozinha na pagina. So o titular recebe o link para o status das fontes (H-28.3).
 */
export function AtualizacaoMercado({ linha, titular }: { linha: LinhaAtualizacao; titular: boolean }) {
  const cor = linha.tom === "alerta" ? "text-warn" : linha.tom === "info" ? "text-info" : "text-fg-muted";
  const Icone = linha.tom === "alerta" ? Clock : linha.tom === "info" ? Info : null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      <span className={`inline-flex items-start gap-1.5 ${cor}`}>
        {Icone ? <Icone {...ICONE_PEQUENO} size={14} className="mt-1 shrink-0" /> : null}
        <span data-atualizacao={linha.tom}>{linha.texto}</span>
      </span>
      {titular ? (
        <Link href="/status" aria-label="Status das fontes: ver as coletas" className="inline-flex min-h-11 items-center text-sm font-medium text-link underline underline-offset-2">
          Status das fontes
        </Link>
      ) : null}
    </span>
  );
}
