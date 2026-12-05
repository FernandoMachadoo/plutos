import { Activity, CirclePlus, Eye, House, Info, Newspaper, Upload, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { ICONE } from "@/components/ui/icones";
import { obterPapel } from "@/server/sessao";

export type ItemNav = "inicio" | "carteira" | "acompanhar" | "noticias" | "novo" | "importar" | "status" | "fontes";

interface Item {
  id: ItemNav;
  href: string;
  /** Nome completo (nome acessivel). */
  rotulo: string;
  /** Rotulo visivel no celular (WCAG 2.5.3: o nome acessivel comeca com o texto visivel). */
  curto: string;
  Icone: LucideIcon;
  /** Sem rotulo curto, o item so aparece no desktop (a barra inferior do celular tem 5 espacos). */
  soDesktop?: boolean;
  /** Visivel so para o titular. */
  soTitular?: boolean;
  /**
   * O nome acessivel vem do conteudo visivel de cada largura (o <span> escondido sai do nome): no celular
   * "Acompanhar", no desktop "Lista de acompanhamento". Necessario quando o rotulo curto nao esta contido no longo
   * (WCAG 2.5.3, rotulo no nome).
   */
  nomePeloConteudo?: boolean;
}

const ITENS: Item[] = [
  { id: "inicio", href: "/", rotulo: "Início", curto: "Início", Icone: House },
  { id: "carteira", href: "/carteira", rotulo: "Carteira", curto: "Carteira", Icone: Wallet },
  { id: "acompanhar", href: "/acompanhar", rotulo: "Lista de acompanhamento", curto: "Acompanhar", Icone: Eye, nomePeloConteudo: true },
  { id: "noticias", href: "/noticias", rotulo: "Notícias", curto: "Notícias", Icone: Newspaper },
  { id: "novo", href: "/carteira/novo", rotulo: "Adicionar ativo", curto: "Adicionar", Icone: CirclePlus, soDesktop: true },
  { id: "importar", href: "/carteira/importar", rotulo: "Importar planilha (CSV)", curto: "Importar", Icone: Upload, soDesktop: true },
  { id: "status", href: "/status", rotulo: "Status das fontes", curto: "Status", Icone: Activity, soDesktop: true, soTitular: true },
  { id: "fontes", href: "/fontes-e-avisos", rotulo: "Fontes e avisos", curto: "Fontes", Icone: Info },
];

/**
 * Navegacao principal: um unico <nav> que muda de forma por CSS (menu lateral escuro no desktop,
 * barra inferior no celular). Server Component: o item ativo vem da tela (`atual`).
 */
export async function NavPrincipal({ atual, carregando = false }: { atual?: ItemNav | undefined; carregando?: boolean }) {
  // O papel decide so se o item "Status das fontes" aparece; quem decide o acesso e o banco (RLS) e a propria rota.
  const titular = carregando ? false : (await obterPapel()) === "titular";
  return (
    <nav aria-label="Principal" className="lg:flex-1">
      <ul className="grid grid-cols-5 lg:flex lg:h-full lg:flex-col lg:gap-0.5">
        {ITENS.filter((i) => !i.soTitular || titular).map(({ id, href, rotulo, curto, Icone, soDesktop, nomePeloConteudo }) => {
          const ativo = id === atual;
          return (
            <li key={id} className={[soDesktop ? "hidden lg:block" : "", id === "fontes" ? "lg:mt-auto lg:border-t lg:border-white/10 lg:pt-3" : ""].filter(Boolean).join(" ") || undefined}>
              <Link
                href={href}
                aria-label={nomePeloConteudo ? undefined : rotulo}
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
