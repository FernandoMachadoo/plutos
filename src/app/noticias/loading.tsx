import { AnuncioCarregando, Bloco, BlocoCartoes } from "@/components/layout/esqueleto";
import { Pagina } from "@/components/layout/pagina";

/** Carregamento de /noticias: filtros e cartoes. */
export default function CarregandoNoticias() {
  return (
    <Pagina titulo="" atual="noticias" carregando>
      <AnuncioCarregando texto="Carregando as notícias…" />
      <Bloco className="h-[120px] rounded-lg" />
      <BlocoCartoes />
    </Pagina>
  );
}
