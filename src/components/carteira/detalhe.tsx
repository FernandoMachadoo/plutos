import { TriangleAlert } from "lucide-react";
import { ROTULO_CLASSE_SINGULAR, ROTULO_INDEXADOR, type Indexador } from "@/domain/carteira/classes";
import { formatarData, formatarMoeda, formatarPrecoUnitario, formatarQuantidade } from "@/domain/carteira/formato";
import { Mensagem } from "@/components/ui/aviso";
import { Dinheiro } from "@/components/ui/dinheiro";
import { ICONE } from "@/components/ui/icones";
import type { Instrumento, Operacao, PrecoManual, ValorRendaFixa } from "@/modules/carteira/tipos";
import { apagarLancamentoAcao } from "@/modules/carteira/acoes";
import { ConfirmarExclusao } from "./confirmar-exclusao";

const ROTULO_TIPO = { compra: "Compra", venda: "Venda", aplicacao: "Aplicação", resgate: "Resgate" } as const;

const CARTAO = "rounded-lg border border-border bg-surface shadow-card";
/** No celular a celula vira um par rotulo (::before) + valor, em duas colunas do cartao. */
const CELULA_CARTAO =
  "max-sm:flex max-sm:flex-col max-sm:gap-0.5 max-sm:p-0 max-sm:text-left max-sm:before:content-[attr(data-rotulo)] max-sm:before:text-xs max-sm:before:font-semibold max-sm:before:text-fg-muted";
const CABECALHO_TABELA ="bg-surface-muted text-xs font-semibold text-fg-muted";

/** Fato do detalhe: rotulo em tom suave e valor em destaque (dt e dd diretos, ou dentro de um div). */
export function Fato({ titulo, grande = false, children }: { titulo: string; grande?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[0.8125rem] text-fg-muted">{titulo}</dt>
      <dd className={`num font-semibold ${grande ? "text-[1.75rem] leading-tight tracking-[-0.02em]" : ""}`}>{children}</dd>
    </div>
  );
}

function rotuloIndexador(valor: string | null): string {
  return valor && valor in ROTULO_INDEXADOR ? ROTULO_INDEXADOR[valor as Indexador] : "—";
}

/** Tipo (etiqueta), nome e emissor do ativo, em elementos irmaos do h1 (o h1 tem so o codigo). */
export function CabecalhoInstrumento({ instrumento }: { instrumento: Instrumento }) {
  const detalhe = [instrumento.nome, instrumento.emissor].filter(Boolean).join(" · ");
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-fg-muted">
        {ROTULO_CLASSE_SINGULAR[instrumento.classe]}
      </span>
      {detalhe ? <span>{detalhe}</span> : null}
    </span>
  );
}

export function TabelaLancamentos({ operacoes, codigo, total }: { operacoes: readonly Operacao[]; codigo: string; total?: number }) {
  if (operacoes.length === 0) return <p>Nenhum lançamento neste ativo.</p>;
  const cortada = total !== undefined && total > operacoes.length;
  return (
    <>
      {cortada ? (
        <Mensagem tipo="info">
          Mostrando os {operacoes.length} lançamentos mais antigos de {total}. Os mais recentes não aparecem nesta lista, mas entram no cálculo da posição.
        </Mensagem>
      ) : null}
      {/* `relative`: o conteudo sr-only (absoluto) fica contido na area de rolagem e nao estende a pagina (WCAG 1.4.10).
          Em telas largas e uma tabela que pode rolar nesta regiao (focavel por teclado). No celular (< 640 px) o
          MESMO DOM vira uma lista de cartoes por CSS (cada celula traz o rotulo via data-rotulo + ::before, que nao
          entra no textContent); os papeis ARIA explicitos mantem a semantica de tabela quando o display muda. */}
      <div role="region" aria-label="Rolagem horizontal" tabIndex={0} className={`relative overflow-x-auto ${CARTAO}`}>
        <table role="table" className="w-full border-collapse text-left text-sm max-sm:block sm:min-w-160">
          <caption className="sr-only">Lançamentos de {codigo}, do mais antigo para o mais recente</caption>
          <thead role="rowgroup" className="max-sm:sr-only">
            <tr role="row" className={`border-b border-border ${CABECALHO_TABELA}`}>
              <th role="columnheader" scope="col" className="py-2.5 pl-5 pr-3 text-left">Data</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-left">Operação</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-right">Quantidade</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-right">Preço unitário</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-right">Valor</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-right">Taxas</th>
              <th role="columnheader" scope="col" className="px-3 py-2.5 text-left">Origem</th>
              <th role="columnheader" scope="col" className="py-2.5 pl-3 pr-5"><span className="sr-only">Ações</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="max-sm:block">
            {operacoes.map((o) => (
              <tr
                key={o.id}
                role="row"
                className="border-t border-border align-top first:border-t-0 max-sm:grid max-sm:grid-cols-2 max-sm:items-start max-sm:gap-x-4 max-sm:gap-y-2 max-sm:p-4"
              >
                <th role="rowheader" scope="row" className="num py-2 pl-5 pr-3 text-left font-normal max-sm:p-0 max-sm:font-semibold">{formatarData(o.data_operacao)}</th>
                <td role="cell" className="px-3 py-3 max-sm:p-0 max-sm:text-right max-sm:font-semibold">{ROTULO_TIPO[o.tipo]}</td>
                <td role="cell" data-rotulo="Quantidade" className={`num px-3 py-3 text-right ${CELULA_CARTAO}`}>{formatarQuantidade(o.quantidade)}</td>
                <td role="cell" data-rotulo="Preço unitário" className={`num px-3 py-3 text-right ${CELULA_CARTAO}`}>{formatarPrecoUnitario(o.preco_unitario)}</td>
                <td role="cell" data-rotulo="Valor" className={`num px-3 py-3 text-right ${CELULA_CARTAO}`}>{formatarMoeda(o.valor)}</td>
                <td role="cell" data-rotulo="Taxas" className={`num px-3 py-3 text-right ${CELULA_CARTAO}`}>{formatarMoeda(o.taxas)}</td>
                <td role="cell" data-rotulo="Origem" className={`px-3 py-3 text-fg-muted ${CELULA_CARTAO} max-sm:col-span-2`}>{o.origem === "csv" ? "Planilha" : "Manual"}</td>
                <td role="cell" className="py-1 pl-3 pr-3 text-right max-sm:col-span-2 max-sm:p-0 max-sm:text-left">
                  <ConfirmarExclusao
                    acao={apagarLancamentoAcao}
                    id={o.id}
                    rotulo="Apagar"
                    estilo="texto"
                    contexto={`lançamento de ${ROTULO_TIPO[o.tipo].toLowerCase()} de ${formatarData(o.data_operacao)}`}
                    pergunta="Apagar este lançamento? Não é possível desfazer; para corrigir, apague e lance de novo."
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function PrecosManuais({ precos }: { precos: readonly PrecoManual[] }) {
  if (precos.length === 0) return <p className="text-fg-muted">Nenhum preço informado ainda.</p>;
  return (
    <div className={`relative overflow-x-auto ${CARTAO}`}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Preços informados por você</caption>
        <thead>
          <tr className={`border-b border-border ${CABECALHO_TABELA}`}>
            <th scope="col" className="py-2.5 pl-5 pr-3">Data</th>
            <th scope="col" className="py-2.5 pl-3 pr-5 text-right">Preço</th>
          </tr>
        </thead>
        <tbody>
          {precos.map((p) => (
            <tr key={p.id} className="border-t border-border first:border-t-0">
              <th scope="row" className="num py-3 pl-5 pr-3 text-left font-normal">{formatarData(p.data_preco)}</th>
              <td className="num py-3 pl-3 pr-5 text-right">{formatarMoeda(p.preco)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface PontoCurva {
  data: string;
  valor: ValorRendaFixa | null;
}

/** Renda fixa na curva (H-10): estimativa em destaque, fatos, premissas e a evolucao por data (sem grafico). */
export function BlocoRendaFixa({ instrumento, atual, curva }: { instrumento: Instrumento; atual: ValorRendaFixa | null; curva: readonly PontoCurva[] }) {
  if (!atual) {
    return <Mensagem tipo="info">Não foi possível calcular o valor na curva agora. Confira se há lançamentos e tente de novo.</Mensagem>;
  }
  const pct = atual.percentual_indexador_pct;
  const taxa = atual.taxa_aa_pct;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-3 rounded-md border-l-[3px] border-warn-line bg-warn-bg p-4 text-warn">
        <TriangleAlert {...ICONE} className="mt-0.5 shrink-0" />
        <p>
          <strong>Estimativa bruta, antes de impostos, pela curva contratada; o valor de resgate antecipado não é público.</strong>
          {atual.estimativa ? " Faltam taxas do índice para parte do período, então o valor pode mudar quando elas forem publicadas." : ""}
          {atual.vencido ? " Título vencido: o valor está congelado no vencimento; confira na sua corretora." : ""}
        </p>
      </div>
      <dl className={`grid grid-cols-1 gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-4 ${CARTAO}`}>
        <Fato titulo="Valor bruto na curva" grande>
          <Dinheiro valor={atual.valor_bruto} />
        </Fato>
        <Fato titulo="Principal aplicado (líquido de resgates)">{formatarMoeda(atual.principal_liquido)}</Fato>
        <Fato titulo="Calculado até">{formatarData(atual.data_calculo)}</Fato>
        <Fato titulo="Dados do índice até">{atual.dados_ate ? formatarData(atual.dados_ate) : "sem dados carregados"}</Fato>
      </dl>
      <section aria-labelledby="titulo-premissas" className="flex flex-col gap-2">
        <h3 id="titulo-premissas" className="font-semibold">Premissas</h3>
        <dl className={`grid grid-cols-1 gap-x-6 gap-y-4 p-5 sm:grid-cols-2 lg:grid-cols-4 ${CARTAO}`}>
          <Fato titulo="Indexador">{rotuloIndexador(atual.indexador ?? instrumento.indexador)}</Fato>
          {pct ? <Fato titulo="Percentual do indexador">{pct}%</Fato> : null}
          {taxa ? <Fato titulo="Taxa ao ano">{taxa}%</Fato> : null}
          <Fato titulo="Vencimento">{formatarData(atual.vencimento ?? instrumento.vencimento)}</Fato>
        </dl>
      </section>
      {curva.length > 1 ? (
        <section aria-labelledby="titulo-curva" className="flex flex-col gap-2">
          <h3 id="titulo-curva" className="font-semibold">Evolução na curva</h3>
          <div role="region" aria-label="Rolagem horizontal da evolução" tabIndex={0} className={`relative overflow-x-auto ${CARTAO}`}>
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Valor bruto estimado do título em datas selecionadas</caption>
              <thead>
                <tr className={`border-b border-border ${CABECALHO_TABELA}`}>
                  <th scope="col" className="py-2.5 pl-5 pr-3">Data</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Valor bruto</th>
                  <th scope="col" className="py-2.5 pl-3 pr-5">Situação</th>
                </tr>
              </thead>
              <tbody>
                {curva.map((p) => {
                  const situacao = p.valor === null ? "sem valor" : p.valor.estimativa ? "estimativa" : p.valor.vencido ? "vencido" : "na curva";
                  return (
                    <tr key={p.data} className="border-t border-border first:border-t-0">
                      <th scope="row" className="num py-3 pl-5 pr-3 text-left font-normal">{formatarData(p.data)}</th>
                      <td className="num px-3 py-3 text-right">{formatarMoeda(p.valor?.valor_bruto)}</td>
                      <td className="py-3 pl-3 pr-5">
                        <span
                          className={
                            situacao === "estimativa"
                              ? "rounded-full bg-info-bg px-2.5 py-0.5 text-xs font-medium text-info"
                              : situacao === "na curva"
                                ? "text-fg-muted"
                                : "rounded-full bg-warn-bg px-2.5 py-0.5 text-xs font-medium text-warn"
                          }
                        >
                          {situacao}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
