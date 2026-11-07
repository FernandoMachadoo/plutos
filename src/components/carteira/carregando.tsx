/**
 * Estado de carregamento das paginas da carteira (anunciado a leitores de tela).
 * Fica de fora de `carteira/[id]`: ali o `notFound()` precisa rodar antes do streaming
 * para a resposta sair com status 404 de verdade.
 */
export function Carregando() {
  return (
    <main id="conteudo" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 px-4 py-6" aria-busy="true">
      <p role="status" className="text-fg-muted">
        Carregando…
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-20 rounded-lg border border-border bg-surface-muted" />
        ))}
      </div>
      <div className="h-48 rounded-lg border border-border bg-surface-muted" aria-hidden="true" />
    </main>
  );
}
