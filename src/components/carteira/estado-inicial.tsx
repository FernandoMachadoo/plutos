/** Inicio sem posicoes: tres passos para comecar (os atalhos logo abaixo levam a cada um). */
export function EstadoInicial() {
  return (
    <section aria-labelledby="titulo-comece" className="rounded-lg border border-border bg-surface p-5 shadow-card">
      <h2 id="titulo-comece" className="text-[1.0625rem] font-semibold">
        Comece por aqui
      </h2>
      <ol className="mt-3 flex flex-col gap-2.5">
        {[
          "Adicione um ativo ou importe uma planilha.",
          "Informe o preço atual de cada ativo.",
          "Acompanhe o resultado e a distribuição.",
        ].map((texto, i) => (
          <li key={texto} className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-selected text-[0.8125rem] font-bold text-primary">
              {i + 1}
            </span>
            <span>{texto}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
