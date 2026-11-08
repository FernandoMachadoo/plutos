import Link from "next/link";
import { Coluna } from "@/components/layout/coluna";
import { Pagina } from "@/components/layout/pagina";
import { classesBotao } from "@/components/ui/botao";
import { decidirRota } from "@/modules/identidade/estado";
import { obterSituacao } from "@/server/sessao";

/** 404 dentro do shell quando ha sessao valida; caso contrario, no layout publico. */
export default async function NaoEncontrada() {
  const conteudo = (
    <>
      <p>O endereço pode estar errado ou a página foi movida.</p>
      <p>
        <Link href="/" className={classesBotao("secundario")}>
          Voltar ao início
        </Link>
      </p>
    </>
  );
  const logado = decidirRota(await obterSituacao()) === "/";
  return logado ? (
    <Pagina titulo="Página não encontrada">{conteudo}</Pagina>
  ) : (
    <Coluna titulo="Página não encontrada">{conteudo}</Coluna>
  );
}
