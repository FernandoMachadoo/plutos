import type { ReactNode } from "react";
import { Aviso } from "@/components/ui/aviso";
import { Marca } from "./marca";

/**
 * Layout das telas publicas (entrar, definir senha, consentimento, acesso suspenso, erros):
 * em telas largas, painel de tinta com a marca ao lado do conteudo; no celular, faixa de tinta no topo.
 * A marca nao e heading: o h1 e o titulo da tela.
 */
export function Coluna({
  titulo,
  largura = "estreita",
  semAviso = false,
  carregando = false,
  children,
}: {
  titulo: string;
  /** Esqueleto de carregamento: sem h1 (o titulo so aparece com a tela pronta) e com aria-busy. */
  carregando?: boolean;
  /** "leitura" para textos longos (consentimento). */
  largura?: "estreita" | "leitura";
  /** Quando o corpo da tela ja traz o aviso completo. */
  semAviso?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-2">
      <header className="relative flex h-24 items-center overflow-hidden bg-ink px-4 text-ink-foreground sm:px-8 lg:h-auto lg:min-h-dvh lg:items-stretch lg:p-14">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-24 size-[360px] rounded-full bg-[radial-gradient(closest-side,rgb(226_184_102/0.16),transparent)]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-20 hidden size-[420px] rounded-full border border-brass/15 lg:block"
        />
        <div className="relative flex w-full flex-col justify-between">
          <Marca escura className="text-[1.0625rem]" />
          <p className="hidden max-w-sm text-[1.75rem] font-[650] leading-tight tracking-[-0.02em] lg:block">
            Análise da carteira da família. O PLUTOS não compra nem vende.
          </p>
          <span className="hidden lg:block" />
        </div>
      </header>

      <div className="flex min-w-0 flex-col px-4 py-8 sm:px-8 lg:min-h-dvh lg:px-14 lg:py-14">
        <main id="conteudo" aria-busy={carregando || undefined} className={`mx-auto flex w-full flex-1 flex-col justify-center gap-5 ${largura === "leitura" ? "max-w-[640px]" : "max-w-[420px]"}`}>
          {carregando ? (
            <div aria-hidden="true" className="esqueleto h-8 w-40 rounded-md" />
          ) : (
            <h1 className="text-2xl font-[650] leading-tight tracking-[-0.015em]">{titulo}</h1>
          )}
          {children}
        </main>
        {semAviso ? null : (
          <div className={`mx-auto mt-8 w-full ${largura === "leitura" ? "max-w-[640px]" : "max-w-[420px]"}`}>
            <Aviso forma="compacto" />
          </div>
        )}
      </div>
    </div>
  );
}
