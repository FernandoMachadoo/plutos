import Link from "next/link";
import type { ReactNode } from "react";

export type ItemNav = "inicio" | "carteira" | "novo" | "importar";

const ITENS: { id: ItemNav; href: string; rotulo: string }[] = [
  { id: "inicio", href: "/", rotulo: "Início" },
  { id: "carteira", href: "/carteira", rotulo: "Carteira" },
  { id: "novo", href: "/carteira/novo", rotulo: "Adicionar ativo" },
  { id: "importar", href: "/carteira/importar", rotulo: "Importar planilha (CSV)" },
];

/** Pagina larga da area logada: marca, navegacao principal e titulo. Funciona de 360 a 1280 px. */
export function Pagina({
  titulo,
  atual,
  acoes,
  children,
}: {
  titulo: string;
  atual: ItemNav;
  acoes?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-6">
          <p className="text-lg font-bold tracking-tight">PLUTOS</p>
          <nav aria-label="Principal">
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {ITENS.map((i) => (
                <li key={i.id}>
                  <Link
                    href={i.href}
                    aria-current={i.id === atual ? "page" : undefined}
                    className="inline-flex min-h-11 items-center underline-offset-4 hover:underline aria-[current=page]:font-semibold aria-[current=page]:underline"
                  >
                    {i.rotulo}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main id="conteudo" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">{titulo}</h1>
          {acoes ? <div className="flex flex-wrap gap-3">{acoes}</div> : null}
        </div>
        {children}
      </main>
    </>
  );
}
