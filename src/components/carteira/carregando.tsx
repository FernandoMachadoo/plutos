import { AnuncioCarregando } from "@/components/layout/esqueleto";
import { Pagina, type ItemNav } from "@/components/layout/pagina";

/**
 * Esqueleto de carregamento das paginas da carteira (anunciado a leitores de tela), com a forma final:
 * heroi, cartao de composicao e linhas. Fica de fora de `carteira/[id]`: ali o `notFound()` precisa
 * rodar antes do streaming para a resposta sair com status 404 de verdade.
 */
export function Carregando({ atual }: { atual: ItemNav }) {
  return (
    <Pagina titulo="" atual={atual} carregando>
      <AnuncioCarregando />
      <div aria-hidden="true" className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <div className="esqueleto h-[200px] rounded-xl" />
        <div className="esqueleto h-[200px] rounded-lg" />
      </div>
      <div aria-hidden="true" className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-border">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="esqueleto h-[60px]" />
        ))}
      </div>
    </Pagina>
  );
}
