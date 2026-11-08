import type { Metadata } from "next";
import { Coluna } from "@/components/layout/coluna";
import { Pagina } from "@/components/layout/pagina";
import { Aviso } from "@/components/ui/aviso";
import { decidirRota } from "@/modules/identidade/estado";
import { obterSituacao } from "@/server/sessao";

export const metadata: Metadata = { title: "Fontes e avisos" };

/** P16 (parcial no M0): so o aviso completo. Fontes e atribuicoes entram com os coletores. */
export default async function PaginaFontesEAvisos() {
  const conteudo = (
    <>
      <Aviso forma="completo" />
      <p className="text-fg-muted">A lista de fontes de dados e as atribuições entram com as próximas etapas.</p>
    </>
  );
  // Publica e logada: com sessao valida usa o shell (com o item do menu ativo); sem ela, o layout publico.
  const logado = decidirRota(await obterSituacao()) === "/";
  return logado ? (
    <Pagina titulo="Fontes e avisos" atual="fontes" semAviso>
      {conteudo}
    </Pagina>
  ) : (
    <Coluna titulo="Fontes e avisos" semAviso>{conteudo}</Coluna>
  );
}
