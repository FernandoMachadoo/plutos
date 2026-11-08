import { CirclePlus, House, Info, Upload, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { ICONE } from "@/components/ui/icones";

export type ItemNav = "inicio" | "carteira" | "novo" | "importar" | "fontes";

interface Item {
  id: ItemNav;
  href: string;
  /** Nome completo (nome acessivel). */
  rotulo: string;
  /** Rotulo visivel no celular (WCAG 2.5.3: o nome acessivel comeca com o texto visivel). */
  curto: string;
  Icone: LucideIcon;
}

const ITENS: Item[] = [
  { id: "inicio", href: "/", rotulo: "Início", curto: "Início", Icone: House },
  { id: "carteira", href: "/carteira", rotulo: "Carteira", curto: "Carteira", Icone: Wallet },
  { id: "novo", href: "/carteira/novo", rotulo: "Adicionar ativo", curto: "Adicionar", Icone: CirclePlus },
  { id: "importar", href: "/carteira/importar", rotulo: "Importar planilha (CSV)", curto: "Importar", Icone: Upload },
  { id: "fontes", href: "/fontes-e-avisos", rotulo: "Fontes e avisos", curto: "Fontes", Icone: Info },
];

/**
 * Navegacao principal: um unico <nav> que muda de forma por CSS (menu lateral escuro no desktop,
 * barra inferior no celular). Server Component: o item ativo vem da tela (`atual`).
 */
export function NavPrincipal({ atual }: { atual?: ItemNav | undefined }) {
  return (
    <nav aria-label="Principal" className="lg:flex-1">
      <ul className="grid grid-cols-5 lg:flex lg:h-full lg:flex-col lg:gap-0.5">
        {ITENS.map(({ id, href, rotulo, curto, Icone }) => {
          const ativo = id === atual;
          return (
            <li key={id} className={id === "fontes" ? "lg:mt-auto lg:border-t lg:border-white/10 lg:pt-3" : undefined}>
              <Link
                href={href}
                aria-label={rotulo}
                aria-current={ativo ? "page" : undefined}
                className={`relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-0.5 py-1.5 text-xs font-medium text-ink-muted transition-colors duration-150 hover:text-white focus-visible:-outline-offset-[3px] focus-visible:outline-brass aria-[current=page]:text-white lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-md lg:px-3 lg:py-0 lg:text-[0.875rem] lg:hover:bg-ink-hover lg:aria-[current=page]:bg-ink-active`}
              >
                {ativo ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-[22%] top-0 h-[3px] rounded-b-[3px] bg-brass lg:inset-x-auto lg:inset-y-2.5 lg:left-0 lg:h-auto lg:w-[3px] lg:rounded-b-none lg:rounded-r-[3px]"
                  />
                ) : null}
                <Icone {...ICONE} />
                <span>
                  <span className="lg:hidden">{curto}</span>
                  <span className="hidden lg:inline">{rotulo}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
