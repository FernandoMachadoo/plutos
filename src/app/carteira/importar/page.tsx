import type { Metadata } from "next";
import { ConfirmarExclusao } from "@/components/carteira/confirmar-exclusao";
import { ImportadorCsv } from "@/components/carteira/importador-csv";
import { Pagina } from "@/components/layout/pagina";
import { formatarData } from "@/domain/carteira/formato";
import {
  analisarArquivoAcao,
  confirmarImportacaoAcao,
  desfazerImportacaoAcao,
  previaImportacaoAcao,
} from "@/modules/carteira/acoes";
import { listarImportacoes } from "@/modules/carteira/servicos";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Importar planilha (CSV)" };

export default async function PaginaImportar() {
  await exigirRota("/");
  const supabase = await criarClienteServidor();
  const recentes = await listarImportacoes(supabase);

  return (
    <Pagina titulo="Importar planilha (CSV)" atual="importar">
      <ImportadorCsv
        acoes={{ analisar: analisarArquivoAcao, previa: previaImportacaoAcao, confirmar: confirmarImportacaoAcao, desfazer: desfazerImportacaoAcao }}
      />
      {recentes.length > 0 ? (
        <section aria-labelledby="titulo-recentes" className="flex max-w-3xl flex-col gap-3 rounded-lg border border-border bg-surface p-5 shadow-card">
          <h2 id="titulo-recentes" className="text-[1.0625rem] font-semibold">Importações recentes</h2>
          <ul className="flex flex-col">
            {recentes.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3 first:border-t-0">
                <span>
                  {formatarData(i.criado_em)}: {i.linhas_novas} novas, {i.linhas_existentes} já existentes
                </span>
                <ConfirmarExclusao
                  acao={desfazerImportacaoAcao}
                  id={i.id}
                  rotulo="Desfazer"
                  contexto={`importação de ${formatarData(i.criado_em)}`}
                  rotuloConfirmar="Desfazer"
                  pergunta="Desfazer esta importação? Os lançamentos deste arquivo serão apagados."
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Pagina>
  );
}
