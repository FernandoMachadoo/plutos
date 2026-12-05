/**
 * Pecas dos estados de carregando: anuncio para leitores de tela e blocos decorativos com a forma final.
 * A pulsacao dos blocos e desligada por prefers-reduced-motion (globals.css).
 */
export function AnuncioCarregando({ texto = "Carregando…" }: { texto?: string }) {
  return (
    <p role="status" className="sr-only">
      {texto}
    </p>
  );
}

export function Bloco({ className }: { className: string }) {
  return <div aria-hidden="true" data-esqueleto="" className={`esqueleto ${className}`} />;
}

export function BlocoLinhas({ quantas = 5, altura = "h-[60px]" }: { quantas?: number; altura?: string }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-border">
      {Array.from({ length: quantas }, (_, i) => (
        <div key={i} data-esqueleto="" className={`esqueleto ${altura}`} />
      ))}
    </div>
  );
}

export function BlocoCartoes({ quantos = 4, altura = "h-[150px]" }: { quantos?: number; altura?: string }) {
  return (
    <div aria-hidden="true" className="grid gap-3 lg:grid-cols-2">
      {Array.from({ length: quantos }, (_, i) => (
        <div key={i} data-esqueleto="" className={`esqueleto rounded-lg ${altura}`} />
      ))}
    </div>
  );
}
