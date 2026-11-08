import { CirclePlus, Upload, Wallet, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EstadoInicial } from "@/components/carteira/estado-inicial";
import { ResumoHero } from "@/components/carteira/painel";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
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

/** Area inicial do app. So chega aqui quem o BANCO diz que e ativo e consentiu. */
export default async function Inicio() {
  await exigirRota("/");
  const supabase = await criarClienteServidor();
  const resultado = await lerPainel(supabase);

  const total = resultado.ok ? totalDoResumo(resultado.painel.resumo) : null;
  const vazio = resultado.ok && (!total || (total.n_posicoes === 0 && resultado.painel.posicoes.every((p) => !p.encerrada)));
  const haEstimativa = resultado.ok && resultado.painel.posicoes.some((p) => !p.encerrada && p.fonte_valor === "curva" && p.estimativa);

  return (
    <Pagina titulo="Início" atual="inicio">
      <p>Você está dentro. A carteira já está disponível; regras e sinais entram nas próximas etapas.</p>

      {!resultado.ok ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Mensagem tipo="erro">Não foi possível carregar a carteira. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
          </div>
          <Link href="/" className={classesBotao("secundario")}>
            Tentar de novo
          </Link>
        </div>
      ) : vazio || !total ? (
        <EstadoInicial />
      ) : (
        <ResumoHero total={total} haEstimativa={haEstimativa} />
      )}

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

      <ExcluirConta acao={excluirConta} />
    </Pagina>
  );
}
