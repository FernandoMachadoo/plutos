import type { Metadata } from "next";
import { FormLancamento } from "@/components/carteira/form-lancamento";
import { Pagina } from "@/components/layout/pagina";
import { registrarLancamentoAcao } from "@/modules/carteira/acoes";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Adicionar ativo" };

export default async function PaginaNovo({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirRota("/");
  const busca = await searchParams;
  return (
    <Pagina titulo="Adicionar ativo" atual="novo">
      <p className="max-w-2xl text-fg-muted">
        Registre uma compra, venda, aplicação ou resgate que você fez na sua corretora. O PLUTOS não se conecta à corretora e não pede CPF, número de conta nem senha.
      </p>
      <FormLancamento acao={registrarLancamentoAcao} salvo={Boolean(busca.salvo)} />
    </Pagina>
  );
}
