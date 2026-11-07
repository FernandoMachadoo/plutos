import { ROTULO_CLASSE_SINGULAR, ROTULO_INDEXADOR, type Indexador } from "@/domain/carteira/classes";
import { formatarData, formatarMoeda, formatarPrecoUnitario, formatarQuantidade } from "@/domain/carteira/formato";
import { Mensagem } from "@/components/ui/aviso";
import type { Instrumento, Operacao, PrecoManual, ValorRendaFixa } from "@/modules/carteira/tipos";
import { apagarLancamentoAcao } from "@/modules/carteira/acoes";
import { ConfirmarExclusao } from "./confirmar-exclusao";

const ROTULO_TIPO = { compra: "Compra", venda: "Venda", aplicacao: "Aplicação", resgate: "Resgate" } as const;

function Item({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-fg-muted">{titulo}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

function rotuloIndexador(valor: string | null): string {
  return valor && valor in ROTULO_INDEXADOR ? ROTULO_INDEXADOR[valor as Indexador] : "—";
}

export function CabecalhoInstrumento({ instrumento }: { instrumento: Instrumento }) {
  return (
    <p className="text-fg-muted">
      {ROTULO_CLASSE_SINGULAR[instrumento.classe]}
      {instrumento.nome ? ` · ${instrumento.nome}` : ""}
      {instrumento.emissor ? ` · ${instrumento.emissor}` : ""}
    </p>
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
      {/* `relative`: o conteudo sr-only (absoluto) fica contido na area de rolagem e nao estende a pagina (WCAG 1.4.10). */}
      <div className="relative overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <caption className="sr-only">Lançamentos de {codigo}, do mais antigo para o mais recente</caption>
        <thead>
          <tr className="border-b border-border-strong">
            <th scope="col" className="py-2 pr-3">Data</th>
            <th scope="col" className="py-2 pr-3">Operação</th>
            <th scope="col" className="py-2 pr-3 text-right">Quantidade</th>
            <th scope="col" className="py-2 pr-3 text-right">Preço unitário</th>
            <th scope="col" className="py-2 pr-3 text-right">Valor</th>
            <th scope="col" className="py-2 pr-3 text-right">Taxas</th>
            <th scope="col" className="py-2 pr-3">Origem</th>
            <th scope="col" className="py-2"><span className="sr-only">Ações</span></th>
          </tr>
        </thead>
        <tbody>
          {operacoes.map((o) => (
            <tr key={o.id} className="border-b border-border align-top">
              <th scope="row" className="py-2 pr-3 text-left font-normal tabular-nums">{formatarData(o.data_operacao)}</th>
              <td className="py-2 pr-3">{ROTULO_TIPO[o.tipo]}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatarQuantidade(o.quantidade)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatarPrecoUnitario(o.preco_unitario)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatarMoeda(o.valor)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{formatarMoeda(o.taxas)}</td>
              <td className="py-2 pr-3">{o.origem === "csv" ? "Planilha" : "Manual"}</td>
              <td className="py-2">
                <ConfirmarExclusao
                  acao={apagarLancamentoAcao}
                  id={o.id}
                  rotulo="Apagar"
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
    <table className="w-full max-w-md border-collapse text-left">
      <caption className="sr-only">Preços informados por você</caption>
      <thead>
        <tr className="border-b border-border-strong">
          <th scope="col" className="py-2 pr-3">Data</th>
          <th scope="col" className="py-2 text-right">Preço</th>
        </tr>
      </thead>
      <tbody>
        {precos.map((p) => (
          <tr key={p.id} className="border-b border-border">
            <th scope="row" className="py-2 pr-3 text-left font-normal tabular-nums">{formatarData(p.data_preco)}</th>
            <td className="py-2 text-right tabular-nums">{formatarMoeda(p.preco)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface PontoCurva {
  data: string;
  valor: ValorRendaFixa | null;
}

/** Renda fixa na curva (H-10): premissas, rotulo obrigatorio de estimativa e a evolucao por data. */
export function BlocoRendaFixa({ instrumento, atual, curva }: { instrumento: Instrumento; atual: ValorRendaFixa | null; curva: readonly PontoCurva[] }) {
  if (!atual) {
    return <Mensagem tipo="info">Não foi possível calcular o valor na curva agora. Confira se há lançamentos e tente de novo.</Mensagem>;
  }
  const pct = atual.percentual_indexador_pct;
  const taxa = atual.taxa_aa_pct;
  return (
    <div className="flex flex-col gap-4">
      <p className="rounded-md border border-warn bg-warn-bg p-3 text-warn">
        <strong>Estimativa bruta, antes de impostos, pela curva contratada; o valor de resgate antecipado não é público.</strong>
        {atual.estimativa ? " Faltam taxas do índice para parte do período, então o valor pode mudar quando elas forem publicadas." : ""}
        {atual.vencido ? " Título vencido: o valor está congelado no vencimento; confira na sua corretora." : ""}
      </p>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Item titulo="Valor bruto na curva">{formatarMoeda(atual.valor_bruto)}</Item>
        <Item titulo="Principal aplicado (líquido de resgates)">{formatarMoeda(atual.principal_liquido)}</Item>
        <Item titulo="Calculado até">{formatarData(atual.data_calculo)}</Item>
        <Item titulo="Dados do índice até">{atual.dados_ate ? formatarData(atual.dados_ate) : "sem dados carregados"}</Item>
      </dl>
      <section aria-labelledby="titulo-premissas" className="flex flex-col gap-2">
        <h3 id="titulo-premissas" className="font-semibold">Premissas</h3>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Item titulo="Indexador">{rotuloIndexador(atual.indexador ?? instrumento.indexador)}</Item>
          {pct ? <Item titulo="Percentual do indexador">{pct}%</Item> : null}
          {taxa ? <Item titulo="Taxa ao ano">{taxa}%</Item> : null}
          <Item titulo="Vencimento">{formatarData(atual.vencimento ?? instrumento.vencimento)}</Item>
        </dl>
      </section>
      {curva.length > 1 ? (
        <section aria-labelledby="titulo-curva" className="flex flex-col gap-2">
          <h3 id="titulo-curva" className="font-semibold">Evolução na curva</h3>
          <table className="w-full max-w-xl border-collapse text-left">
            <caption className="sr-only">Valor bruto estimado do título em datas selecionadas</caption>
            <thead>
              <tr className="border-b border-border-strong">
                <th scope="col" className="py-2 pr-3">Data</th>
                <th scope="col" className="py-2 pr-3 text-right">Valor bruto</th>
                <th scope="col" className="py-2">Situação</th>
              </tr>
            </thead>
            <tbody>
              {curva.map((p) => (
                <tr key={p.data} className="border-b border-border">
                  <th scope="row" className="py-2 pr-3 text-left font-normal tabular-nums">{formatarData(p.data)}</th>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatarMoeda(p.valor?.valor_bruto)}</td>
                  <td className="py-2">{p.valor === null ? "sem valor" : p.valor.estimativa ? "estimativa" : p.valor.vencido ? "vencido" : "na curva"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
