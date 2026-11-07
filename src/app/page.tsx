import type { Metadata } from "next";
import Link from "next/link";
import { Botao, classesBotao } from "@/components/ui/botao";
import { Coluna } from "@/components/layout/coluna";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import { excluirConta, sair } from "@/modules/identidade/acoes";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Início" };

/** Area inicial do app. So chega aqui quem o BANCO diz que e ativo e consentiu. */
export default async function Inicio() {
  await exigirRota("/");

  return (
    <Coluna titulo="PLUTOS">
      <p>Você está dentro. A carteira já está disponível; regras e sinais entram nas próximas etapas.</p>
      <nav aria-label="Carteira" className="flex flex-wrap gap-3">
        <Link href="/carteira" className={classesBotao("primario")}>
          Minha carteira
        </Link>
        <Link href="/carteira/novo" className={classesBotao("secundario")}>
          Adicionar ativo
        </Link>
        <Link href="/carteira/importar" className={classesBotao("secundario")}>
          Importar planilha (CSV)
        </Link>
      </nav>
      <form action={sair}>
        <Botao type="submit" variante="secundario">
          Sair
        </Botao>
      </form>
      <ExcluirConta acao={excluirConta} />
    </Coluna>
  );
}
