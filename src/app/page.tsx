import type { Metadata } from "next";
import Link from "next/link";
import { CirclePlus, Upload, Wallet } from "lucide-react";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import { Pagina } from "@/components/layout/pagina";
import { classesBotao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { excluirConta } from "@/modules/identidade/acoes";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Início" };

/** Area inicial do app. So chega aqui quem o BANCO diz que e ativo e consentiu. */
export default async function Inicio() {
  await exigirRota("/");

  return (
    <Pagina titulo="Início" atual="inicio">
      <p>Você está dentro. A carteira já está disponível; regras e sinais entram nas próximas etapas.</p>
      <nav aria-label="Carteira" className="flex flex-wrap gap-3">
        <Link href="/carteira" className={classesBotao("primario")}>
          <Wallet {...ICONE_PEQUENO} />
          Minha carteira
        </Link>
        <Link href="/carteira/novo" className={classesBotao("secundario")}>
          <CirclePlus {...ICONE_PEQUENO} />
          Adicionar ativo
        </Link>
        <Link href="/carteira/importar" className={classesBotao("secundario")}>
          <Upload {...ICONE_PEQUENO} />
          Importar planilha (CSV)
        </Link>
      </nav>
      <ExcluirConta acao={excluirConta} />
    </Pagina>
  );
}
