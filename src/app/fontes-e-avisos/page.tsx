import type { Metadata } from "next";
import Link from "next/link";
import { Coluna } from "@/components/layout/coluna";
import { Pagina } from "@/components/layout/pagina";
import { Aviso } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { decidirRota } from "@/modules/identidade/estado";
import { obterSituacao } from "@/server/sessao";

export const metadata: Metadata = { title: "Fontes e avisos" };

const FONTES = [
  {
    dado: "Preço de ação, FII, ETF, BDR e fundo",
    origem: "Informado por você",
    atualizacao: "Quando você informar",
    observacao: "O PLUTOS não tem cotações automáticas nesta etapa.",
  },
  {
    dado: "Renda fixa na curva",
    origem: "Curva contratada por você e séries de CDI, Selic e IPCA do Banco Central do Brasil",
    atualizacao: "Até a última taxa publicada",
    observacao: "Estimativa bruta, antes de impostos; não é o valor de resgate.",
  },
] as const;

const TITULO = "text-[1.0625rem] font-semibold";

/** Conteudo de leitura: o que o PLUTOS e, de onde vem cada numero e as licencas de terceiros. */
function Conteudo() {
  return (
    <div className="flex max-w-[720px] flex-col gap-6">
      <Aviso forma="completo" />

      <section aria-labelledby="titulo-funciona" className="flex flex-col gap-2">
        <h2 id="titulo-funciona" className={TITULO}>
          Como o PLUTOS funciona
        </h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>Mostra o valor e o resultado da sua carteira com os dados que você informa.</li>
          <li>Não compra nem vende. Confira na sua corretora e decida lá.</li>
          <li>Só você vê a sua carteira no PLUTOS.</li>
        </ul>
      </section>

      <section aria-labelledby="titulo-fontes" className="flex flex-col gap-3">
        <h2 id="titulo-fontes" className={TITULO}>
          De onde vêm os números
        </h2>
        <div className="relative overflow-x-auto rounded-lg border border-border bg-surface shadow-card max-sm:hidden">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Origem e atualização de cada dado mostrado no PLUTOS</caption>
            <thead>
              <tr className="border-b border-border bg-surface-muted text-xs font-semibold text-fg-muted">
                <th scope="col" className="px-4 py-2.5">Dado</th>
                <th scope="col" className="px-4 py-2.5">Origem</th>
                <th scope="col" className="px-4 py-2.5">Atualização</th>
                <th scope="col" className="px-4 py-2.5">Observação</th>
              </tr>
            </thead>
            <tbody>
              {FONTES.map((f) => (
                <tr key={f.dado} className="border-t border-border align-top first:border-t-0">
                  <th scope="row" className="px-4 py-3 text-left font-medium">{f.dado}</th>
                  <td className="px-4 py-3">{f.origem}</td>
                  <td className="px-4 py-3">{f.atualizacao}</td>
                  <td className="px-4 py-3 text-fg-muted">{f.observacao}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Abaixo de 640 px a tabela vira lista de definicoes. */}
        <ul className="flex flex-col gap-3 sm:hidden">
          {FONTES.map((f) => (
            <li key={f.dado} className="rounded-lg border border-border bg-surface p-4 shadow-card">
              <p className="font-semibold">{f.dado}</p>
              <dl className="mt-2 grid gap-1.5 text-sm">
                <div><dt className="text-fg-muted">Origem</dt><dd>{f.origem}</dd></div>
                <div><dt className="text-fg-muted">Atualização</dt><dd>{f.atualizacao}</dd></div>
                <div><dt className="text-fg-muted">Observação</dt><dd>{f.observacao}</dd></div>
              </dl>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="titulo-licencas">
        <details className="rounded-lg border border-border bg-surface shadow-card">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2">
            <h2 id="titulo-licencas" className={TITULO}>
              Licenças de terceiros
            </h2>
          </summary>
          <ul className="list-disc space-y-1 px-4 pb-4 pl-9">
            <li>Inter, fonte de texto: SIL Open Font License 1.1.</li>
            <li>Lucide, ícones: licença ISC.</li>
          </ul>
        </details>
      </section>
    </div>
  );
}

/** P16 (parcial no M0): aviso completo, como funciona, fontes dos dados e licencas. */
export default async function PaginaFontesEAvisos() {
  // Publica e logada: com sessao valida usa o shell (com o item do menu ativo); sem ela, o layout publico.
  const logado = decidirRota(await obterSituacao()) === "/";
  return logado ? (
    <Pagina titulo="Fontes e avisos" atual="fontes" semAviso>
      <Conteudo />
    </Pagina>
  ) : (
    <Coluna titulo="Fontes e avisos" largura="leitura" semAviso>
      <Conteudo />
      <p>
        <Link href="/entrar" className={classesBotao("secundario")}>
          Voltar para entrar
        </Link>
      </p>
    </Coluna>
  );
}
