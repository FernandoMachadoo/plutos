import type { ReactNode } from "react";

/** Coluna unica de leitura (wireframe P01/P02), igual em desktop e celular. */
export function Coluna({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main id="conteudo" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-8">
      <p className="text-lg font-bold tracking-tight">PLUTOS</p>
      <h1 className="text-2xl font-semibold">{titulo}</h1>
      {children}
    </main>
  );
}
