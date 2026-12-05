import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Aviso } from "@/components/ui/aviso";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { AvisoDemonstracao } from "./aviso-demonstracao";
import { Marca } from "./marca";
import { NavPrincipal, type ItemNav } from "./nav-principal";
import { Usuario } from "./usuario";

export type { ItemNav } from "./nav-principal";

/**
 * Shell das telas logadas: menu lateral escuro (barra inferior no celular), barra superior com
 * a conta e o "Sair", conteudo e o aviso fixo alinhado a ele. Funciona de 360 a 1280+ px.
 */
export function Pagina({
  titulo,
  atual,
  acoes,
  voltar,
  subtitulo,
  semAviso = false,
  carregando = false,
  children,
}: {
  titulo: string;
  atual?: ItemNav | undefined;
  acoes?: ReactNode;
  voltar?: { href: string; rotulo: string };
  /** Linha sob o titulo (tipo e nome do ativo, por exemplo). O h1 contem so o titulo. */
  subtitulo?: ReactNode;
  /** Quando o corpo da tela ja traz o aviso completo (Fontes e avisos). */
  semAviso?: boolean;
  /** Esqueleto de carregamento: mantem o shell, sem titulo (h1) nem conta (nada espera pelo servidor). */
  carregando?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-ink pb-[env(safe-area-inset-bottom)] text-ink-foreground lg:sticky lg:inset-x-auto lg:bottom-auto lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-t-0 lg:border-white/5 lg:px-3.5 lg:pb-[18px] lg:pt-5">
        <div className="hidden px-2.5 pb-[22px] pt-1.5 text-[1.0625rem] lg:block">
          <Marca escura />
        </div>
        <NavPrincipal atual={atual} carregando={carregando} />
      </aside>

      <div className="min-w-0 pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-0">
        <header className="sticky top-0 z-20 flex h-[60px] items-center gap-2 border-b border-border bg-background/85 px-4 backdrop-blur sm:px-8">
          <Marca className="lg:hidden" />
          <span className="flex-1" />
          {carregando ? null : <Usuario />}
        </header>

        <main id="conteudo" aria-busy={carregando || undefined} className="mx-auto w-full max-w-[1240px] px-4 pb-2 pt-5 sm:px-8 sm:pt-7">
          {voltar ? (
            <Link
              href={voltar.href}
              className="mb-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-link underline-offset-2 hover:underline"
            >
              <ArrowLeft {...ICONE_PEQUENO} />
              {voltar.rotulo}
            </Link>
          ) : null}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              {carregando ? (
                <div aria-hidden="true" className="esqueleto h-8 w-40 rounded-md" />
              ) : (
                <h1 className="text-2xl font-[650] leading-tight tracking-[-0.015em]">{titulo}</h1>
              )}
              {subtitulo ? <div className="mt-1 text-fg-muted">{subtitulo}</div> : null}
            </div>
            {acoes ? <div className="flex w-full flex-wrap gap-2.5 sm:w-auto">{acoes}</div> : null}
          </div>
          <div className="flex flex-col gap-5">
            {carregando ? null : <AvisoDemonstracao />}
            {children}
          </div>
        </main>

        {semAviso ? null : (
          <div className="mx-auto w-full max-w-[1240px] px-4 pb-8 pt-7 sm:px-8">
            <Aviso forma="compacto" />
          </div>
        )}
      </div>
    </div>
  );
}
