import { AnuncioCarregando, Bloco, BlocoLinhas } from "@/components/layout/esqueleto";
import { Pagina } from "@/components/layout/pagina";

/** Carregamento de /status: resumo e uma linha por fonte. */
export default function CarregandoStatus() {
  return (
    <Pagina titulo="" atual="status" carregando>
      <AnuncioCarregando texto="Carregando o status das fontes…" />
      <Bloco className="h-[96px] rounded-lg" />
      <BlocoLinhas quantas={6} altura="h-[72px]" />
    </Pagina>
  );
}
