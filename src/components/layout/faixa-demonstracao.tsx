import { FlaskConical } from "lucide-react";
import { ICONE_PEQUENO } from "@/components/ui/icones";

/** Marca visivel de que a instalacao esta com dados inventados (npm run seed:demo). So texto, sem dado algum. */
export function FaixaDemonstracao() {
  return (
    <p role="note" className="flex items-start gap-2.5 rounded-md border border-dashed border-warn-line bg-warn-bg px-3.5 py-2.5 text-[0.8125rem] text-warn">
      <FlaskConical {...ICONE_PEQUENO} className="mt-px shrink-0" />
      <span>
        <strong className="font-semibold">Demonstração com dados fictícios.</strong> Carteira, cotações e notícias foram inventadas por um script. Nada aqui é informação real de mercado.
      </span>
    </p>
  );
}
