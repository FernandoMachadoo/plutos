import type { Metadata } from "next";
import { Coluna } from "@/components/layout/coluna";
import { Aviso } from "@/components/ui/aviso";

export const metadata: Metadata = { title: "Fontes e avisos" };

/** P16 (parcial no M0): so o aviso completo. Fontes e atribuicoes entram com os coletores. */
export default function PaginaFontesEAvisos() {
  return (
    <Coluna titulo="Fontes e avisos">
      <Aviso forma="completo" />
      <p className="text-fg-muted">A lista de fontes de dados e as atribuições entram com as próximas etapas.</p>
    </Coluna>
  );
}
