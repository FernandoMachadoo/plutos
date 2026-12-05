import { CirclePlus, Eye, Newspaper, Upload, Wallet, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { EstadoInicial } from "@/components/carteira/estado-inicial";
import { ResumoHero } from "@/components/carteira/painel";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import { AnuncioCarregando, Bloco } from "@/components/layout/esqueleto";
import { Pagina } from "@/components/layout/pagina";
import { Mensagem } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { ICONE } from "@/components/ui/icones";
import { excluirConta } from "@/modules/identidade/acoes";
import { totalDoResumo } from "@/modules/carteira/painel";
import { lerPainel } from "@/modules/carteira/servicos";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Início" };

const ATALHOS: { href: string; rotulo: string; Icone: LucideIcon; destaque?: boolean }[] = [
  { href: "/carteira", rotulo: "Minha carteira", Icone: Wallet, destaque: true },
  { href: "/carteira/novo", rotulo: "Adicionar ativo", Icone: CirclePlus },
  { href: "/carteira/importar", rotulo: "Importar planilha (CSV)", Icone: Upload },
];

const ATALHOS_MERCADO: { href: string; rotulo: string; Icone: LucideIcon }[] = [
  { href: "/acompanhar", rotulo: "Lista de acompanhamento", Icone: Eye },
  { href: "/noticias", rotulo: "Notícias", Icone: Newspaper },
];

/** Resumo da carteira: chega por streaming, depois do shell e dos atalhos. */
async function Resumo() {
  const supabase = await criarClienteServidor();
  const resultado = await lerPainel(supabase);

  if (!resultado.ok) {
    return (
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <Mensagem tipo="erro">Não foi possível carregar a carteira. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
        </div>
        <Link href="/" className={classesBotao("secundario")}>
          Tentar de novo
        </Link>
      </div>
    );
  }

  const total = totalDoResumo(resultado.painel.resumo);
  const vazio = !total || (total.n_posicoes === 0 && resultado.painel.posicoes.every((p) => !p.encerrada));
  const haEstimativa = resultado.painel.posicoes.some((p) => !p.encerrada && p.fonte_valor === "curva" && p.estimativa);
  return vazio || !total ? <EstadoInicial /> : <ResumoHero total={total} haEstimativa={haEstimativa} />;
}

/**
 * Area inicial do app. So chega aqui quem o BANCO diz que e ativo e consentiu. O carregando e um Suspense local
 * (e nao app/loading.tsx): um loading na raiz valeria para todas as rotas e tiraria o status 404 dos detalhes.
 */
export default async function Inicio() {
  await exigirRota("/");

  return (
    <Pagina titulo="Início" atual="inicio">
      <p>Você está dentro. A carteira já está disponível; regras e sinais entram nas próximas etapas.</p>

      <Suspense
        fallback={
          <>
            <AnuncioCarregando texto="Carregando o resumo da carteira…" />
            <Bloco className="h-[200px] rounded-xl" />
          </>
        }
      >
        <Resumo />
      </Suspense>

      <nav aria-label="Carteira" className="grid gap-3 sm:grid-cols-3">
        {ATALHOS.map(({ href, rotulo, Icone, destaque }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-[72px] items-center gap-3 rounded-lg border border-border bg-surface p-4 font-semibold shadow-card transition-colors duration-150 hover:bg-surface-muted"
          >
            <span
              aria-hidden="true"
              className={`grid size-10 shrink-0 place-items-center rounded-full ${destaque ? "bg-primary text-primary-foreground" : "bg-selected text-primary"}`}
            >
              <Icone {...ICONE} />
            </span>
            {rotulo}
          </Link>
        ))}
      </nav>

      <nav aria-label="Mercado" className="grid gap-3 sm:grid-cols-2">
        {ATALHOS_MERCADO.map(({ href, rotulo, Icone }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-[72px] items-center gap-3 rounded-lg border border-border bg-surface p-4 font-semibold shadow-card transition-colors duration-150 hover:bg-surface-muted"
          >
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-selected text-primary">
              <Icone {...ICONE} />
            </span>
            {rotulo}
          </Link>
        ))}
      </nav>

      <ExcluirConta acao={excluirConta} />
    </Pagina>
  );
}
