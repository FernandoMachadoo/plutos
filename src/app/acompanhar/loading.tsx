import { Pagina } from "@/components/layout/pagina";

/** Carregamento de /acompanhar: formulario (bloco de 140 px) e 5 linhas, anunciado a leitores de tela. */
export default function CarregandoAcompanhar() {
  return (
    <Pagina titulo="" atual="acompanhar" carregando>
      <p role="status" className="sr-only">
        Carregando…
      </p>
      <div aria-hidden="true" className="esqueleto h-[140px] rounded-lg" />
      <div aria-hidden="true" className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-border">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="esqueleto h-[60px]" />
        ))}
      </div>
    </Pagina>
  );
}
