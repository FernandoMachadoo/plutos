import Link from "next/link";
import { Pagina } from "@/components/layout/pagina";
import { classesBotao } from "@/components/ui/botao";

/** Codigo que nao existe no catalogo (so chega aqui quem ja passou por exigirRota). */
export default function AtivoNaoEncontrado() {
  return (
    <Pagina titulo="Página não encontrada" atual="acompanhar">
      <p>Não há ativo com este código no catálogo do PLUTOS. Confira o código ou adicione o ativo pela lista de acompanhamento.</p>
      <p className="flex flex-wrap gap-3">
        <Link href="/acompanhar" className={classesBotao("primario")}>
          Ir para a lista de acompanhamento
        </Link>
        <Link href="/" className={classesBotao("secundario")}>
          Voltar ao início
        </Link>
      </p>
    </Pagina>
  );
}
