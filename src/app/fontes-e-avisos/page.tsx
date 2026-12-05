import { Activity, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Coluna } from "@/components/layout/coluna";
import { Pagina } from "@/components/layout/pagina";
import { Aviso } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { decidirRota } from "@/modules/identidade/estado";
import { lerFontes } from "@/modules/mercado/servicos";
import type { Fonte } from "@/modules/mercado/tipos";
import { coberturaB3 } from "@/modules/mercado/visao";
import { obterPapel, obterSituacao } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Fontes e avisos" };

interface LinhaFonte {
  dado: string;
  origem: string;
  atualizacao: string;
  observacao: string;
}

const RENDA_FIXA: LinhaFonte = {
  dado: "Renda fixa na curva",
  origem: "Curva contratada por você e séries de CDI, Selic e IPCA do Banco Central do Brasil",
  atualizacao: "Até a última taxa publicada",
  observacao: "Estimativa bruta, antes de impostos; não é o valor de resgate.",
};

/**
 * Linha do preço de ação, FII, ETF, BDR e fundo. Sem fonte de cotação automática ligada, o texto e o de
 * sempre (M1); com ela, diz qual e o atraso nominal, que vem da tabela de fontes.
 */
function linhaPreco(fontes: readonly Fonte[] | null): LinhaFonte {
  const cobertura = fontes ? coberturaB3(fontes) : { tipo: "nenhuma" as const };
  const cotacao = fontes?.find((f) => f.habilitada && f.termos_revisados && f.automatica && f.classes_cobertas?.includes("acao"));
  if (cobertura.tipo === "nenhuma" || !cotacao) {
    return {
      dado: "Preço de ação, FII, ETF, BDR e fundo",
      origem: "Informado por você",
      atualizacao: "Quando você informar",
      observacao: "O PLUTOS não tem cotações automáticas nesta etapa.",
    };
  }
  const atraso = cotacao.atraso_nominal_min ? `, atraso de até ${cotacao.atraso_nominal_min} minutos` : "";
  return {
    dado: "Preço de ação, FII, ETF, BDR e fundo",
    origem: `Cotação automática (${cotacao.nome}) ou informado por você`,
    atualizacao: "Na coleta, com o computador ligado; ou quando você informar",
    observacao: `Cotação automática (${cotacao.nome}${atraso}) para os ativos cobertos; os demais usam o preço informado por você.`,
  };
}

function textoAtualizacao(f: Fonte): string {
  const n = f.atraso_nominal_min;
  if (n === null || n === 0) return "Conforme a publicação da fonte";
  if (n === 1440) return "Diária";
  if (n === 10080) return "Semanal";
  return `Atraso de até ${n} minutos`;
}

const TITULO = "text-[1.0625rem] font-semibold";

/** Conteudo de leitura: o que o PLUTOS e, de onde vem cada numero e as licencas de terceiros. */
function Conteudo({ fontes, titular }: { fontes: readonly Fonte[] | null; titular: boolean }) {
  const FONTES = [linhaPreco(fontes), RENDA_FIXA];
  const dadosDeMercado = (fontes ?? []).filter((f) => f.id !== "manual");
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

      {dadosDeMercado.length > 0 ? (
        <section aria-labelledby="titulo-mercado" className="flex flex-col gap-3">
          <h2 id="titulo-mercado" className={TITULO}>
            Fontes de dados de mercado
          </h2>
          <p className="text-fg-muted">
            Os códigos dos ativos que você acompanha podem ser enviados às fontes ligadas para consultar cotações e notícias. Nenhum dado seu é enviado.
          </p>
          {titular ? (
            <Link href="/status" className="flex min-h-11 items-center gap-2 self-start font-medium text-link underline underline-offset-2">
              <Activity {...ICONE_PEQUENO} />
              Ver o status das fontes
            </Link>
          ) : null}
          <ul className="flex flex-col gap-3">
            {dadosDeMercado.map((f) => (
              <li key={f.id} id={`fonte-${f.id}`} className="scroll-mt-24 rounded-lg border border-border bg-surface p-4 shadow-card">
                <h3 className="font-semibold">{f.nome}</h3>
                <dl className="mt-2 grid gap-1.5 text-sm">
                  {f.funcao ? (
                    <div><dt className="text-fg-muted">O que fornece</dt><dd>{f.funcao}</dd></div>
                  ) : null}
                  <div><dt className="text-fg-muted">Atualização</dt><dd>{textoAtualizacao(f)}</dd></div>
                  <div>
                    <dt className="text-fg-muted">Situação</dt>
                    <dd>{f.habilitada ? "Ligada" : "Desligada: ainda não está em uso neste computador"}</dd>
                  </div>
                  {f.atribuicao ? (
                    <div><dt className="text-fg-muted">Atribuição</dt><dd>{f.atribuicao}</dd></div>
                  ) : null}
                  {f.licenca ? (
                    <div><dt className="text-fg-muted">Termos</dt><dd>{f.licenca}</dd></div>
                  ) : null}
                </dl>
                {f.url_termos && f.url_termos.startsWith("https://") ? (
                  <a
                    href={f.url_termos}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    referrerPolicy="no-referrer"
                    className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-link underline underline-offset-2"
                  >
                    Termos e atribuição: {f.nome}
                    <ExternalLink {...ICONE_PEQUENO} size={14} />
                    <span className="sr-only"> (abre em nova aba)</span>
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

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
  // As fontes de mercado so sao legiveis por membro apto; sem sessao, a tela mostra so o conteudo fixo.
  const [fontes, papel] = logado ? await Promise.all([criarClienteServidor().then(lerFontes), obterPapel()]) : [null, null];
  return logado ? (
    <Pagina titulo="Fontes e avisos" atual="fontes" semAviso>
      <Conteudo fontes={fontes} titular={papel === "titular"} />
    </Pagina>
  ) : (
    <Coluna titulo="Fontes e avisos" largura="leitura" semAviso>
      <Conteudo fontes={null} titular={false} />
      <p>
        <Link href="/entrar" className={classesBotao("secundario")}>
          Voltar para entrar
        </Link>
      </p>
    </Coluna>
  );
}
