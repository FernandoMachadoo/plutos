import Link from "next/link";
import { ROTULO_CLASSE, ehRendaFixa } from "@/domain/carteira/classes";
import { sinalDecimal, proporcaoPct } from "@/domain/carteira/decimal";
import {
  formatarData,
  formatarDiaMes,
  formatarMoeda,
  formatarParticipacao,
  formatarPercentual,
  formatarPrecoUnitario,
  formatarQuantidade,
} from "@/domain/carteira/formato";
import { classesBotao } from "@/components/ui/botao";
import { agruparPosicoes, totalDoResumo, type Direcao, type Ordem } from "@/modules/carteira/painel";
import type { LinhaResumo, Posicao } from "@/modules/carteira/tipos";

/** Rotulos fixos de procedencia (contrato 5.1 e conteudo-e-avisos.md, DA-06 e DA-11). */
export function textoSelo(p: Pick<Posicao, "fonte_valor" | "data_valor" | "desatualizada" | "estimativa" | "vencido">): {
  texto: string;
  destaque: boolean;
} {
  switch (p.fonte_valor) {
    case "preco_manual":
      return p.desatualizada
        ? { texto: `Valor informado por você em ${formatarData(p.data_valor)} · desatualizado desde ${formatarDiaMes(p.data_valor)}`, destaque: true }
        : { texto: `Valor informado por você em ${formatarData(p.data_valor)}`, destaque: false };
    case "sem_preco":
      return { texto: "Sem preço", destaque: true };
    case "curva":
      if (p.vencido) return { texto: "Vencido; confira na sua corretora", destaque: true };
      return p.estimativa ? { texto: "Estimativa na curva", destaque: true } : { texto: "Na curva contratada, valor bruto", destaque: false };
    case "encerrada":
      return { texto: "Posição encerrada", destaque: false };
  }
}

export function SeloValor({ posicao }: { posicao: Posicao }) {
  const { texto, destaque } = textoSelo(posicao);
  return (
    <span
      className={`inline-block rounded-md border px-2 py-0.5 text-xs ${
        destaque ? "border-warn bg-warn-bg text-warn" : "border-border bg-surface-muted text-fg-muted"
      }`}
    >
      {texto}
    </span>
  );
}

/** Resultado com sinal por texto e seta (nunca so por cor). */
export function Resultado({ valor, pct }: { valor: string | null; pct?: string | null }) {
  if (valor === null) return <span>—</span>;
  const sinal = sinalDecimal(valor);
  const seta = sinal === 1 ? "▲" : sinal === -1 ? "▼" : "";
  const leitura = sinal === 1 ? "alta" : sinal === -1 ? "queda" : "sem variação";
  return (
    <span>
      <span aria-hidden="true">{seta} </span>
      <span className="sr-only">{leitura}: </span>
      {formatarMoeda(valor)}
      {pct !== undefined && pct !== null ? <span className="block text-xs text-fg-muted">{formatarPercentual(pct)}</span> : null}
    </span>
  );
}

export function EstadoVazio() {
  return (
    <section aria-labelledby="titulo-vazio" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-6">
      <h2 id="titulo-vazio" className="text-lg font-semibold">
        Sua carteira está vazia
      </h2>
      <p>Adicione o que você já tem ou importe uma planilha CSV. Se você ainda não investe, veja como o PLUTOS funciona.</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/carteira/novo" className={classesBotao("primario")}>
          Adicionar ativo
        </Link>
        <Link href="/carteira/importar" className={classesBotao("secundario")}>
          Importar planilha (CSV)
        </Link>
        <Link href="/fontes-e-avisos" className={classesBotao("secundario")}>
          Como o PLUTOS funciona
        </Link>
      </div>
    </section>
  );
}

function Cartao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4">
      <dt className="text-fg-muted">{titulo}</dt>
      <dd className="text-xl font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** Totais: SO do servidor (resumo_carteira). Nenhuma soma no cliente. */
export function ResumoCartoes({ total, haEstimativa }: { total: LinhaResumo; haEstimativa: boolean }) {
  const pct = total.resultado !== null && total.custo_com_valor !== null ? proporcaoPct(total.resultado, total.custo_com_valor, 2) : null;
  return (
    <section aria-labelledby="titulo-resumo" className="flex flex-col gap-3">
      <h2 id="titulo-resumo" className="sr-only">
        Resumo da carteira
      </h2>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Cartao titulo="Valor estimado da carteira">{formatarMoeda(total.valor_atual)}</Cartao>
        <Cartao titulo="Custo">{formatarMoeda(total.custo)}</Cartao>
        <Cartao titulo="Resultado">
          <Resultado valor={total.resultado} pct={pct} />
        </Cartao>
        <Cartao titulo="Posições">{total.n_posicoes}</Cartao>
      </dl>
      <ul className="flex flex-col gap-1 text-fg-muted">
        {total.n_desatualizadas > 0 ? (
          <li>
            Inclui {total.n_desatualizadas} {total.n_desatualizadas === 1 ? "posição desatualizada" : "posições desatualizadas"}.
          </li>
        ) : null}
        {total.n_sem_valor > 0 ? (
          <li>
            {total.n_sem_valor} {total.n_sem_valor === 1 ? "posição sem valor fica" : "posições sem valor ficam"} fora do total. Informe um preço para incluir.
          </li>
        ) : null}
        {haEstimativa ? <li>Inclui estimativas de renda fixa na curva: valor bruto, antes de impostos, não é o valor de resgate.</li> : null}
      </ul>
    </section>
  );
}

/** Distribuicao por classe em tabela (a barra e so decoracao). Percentuais por divisao inteira (BigInt). */
export function DistribuicaoClasses({ resumo }: { resumo: readonly LinhaResumo[] }) {
  const total = totalDoResumo(resumo);
  const classes = resumo.filter((r) => !r.total && r.classe !== null && r.valor_atual !== null && sinalDecimal(r.valor_atual) === 1);
  if (!total?.valor_atual || classes.length === 0) return null;
  return (
    <section aria-labelledby="titulo-dist" className="flex flex-col gap-3">
      <h2 id="titulo-dist" className="text-lg font-semibold">
        Distribuição por tipo de ativo
      </h2>
      <table className="w-full max-w-3xl border-collapse text-left">
        <caption className="sr-only">Valor e participação de cada tipo de ativo na carteira</caption>
        <thead>
          <tr className="border-b border-border-strong">
            <th scope="col" className="py-2 pr-3">Tipo</th>
            <th scope="col" className="py-2 pr-3 text-right">Valor</th>
            <th scope="col" className="py-2 pr-3 text-right">Participação</th>
            <th scope="col" className="hidden w-1/3 py-2 sm:table-cell"><span className="sr-only">Barra</span></th>
          </tr>
        </thead>
        <tbody>
          {classes.map((r) => {
            const parte = r.valor_atual ? proporcaoPct(r.valor_atual, total.valor_atual ?? "0", 1) : null;
            return (
              <tr key={r.classe} className="border-b border-border">
                <th scope="row" className="py-2 pr-3 font-normal">{ROTULO_CLASSE[r.classe!]}</th>
                <td className="py-2 pr-3 text-right tabular-nums">{formatarMoeda(r.valor_atual)}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{formatarParticipacao(parte)}</td>
                <td className="hidden py-2 sm:table-cell" aria-hidden="true">
                  <div className="h-3 w-full rounded-sm bg-surface-muted">
                    <div className="h-3 rounded-sm bg-primary" style={{ width: `${parte ?? "0"}%` }} />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function CabecalhoOrdenavel({ rotulo, chave, ordem, dir, alinhar }: { rotulo: string; chave: Ordem; ordem: Ordem; dir: Direcao; alinhar?: "right" }) {
  const ativo = ordem === chave;
  const proxima: Direcao = ativo && dir === "asc" ? "desc" : "asc";
  return (
    <th
      scope="col"
      aria-sort={ativo ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={`py-2 pr-3 ${alinhar === "right" ? "text-right" : ""}`}
    >
      <Link
        href={`/carteira?ordem=${chave}&dir=${proxima}`}
        className="inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:underline"
        aria-label={`Ordenar por ${rotulo.toLowerCase()}, ${proxima === "asc" ? "crescente" : "decrescente"}`}
      >
        {rotulo}
        <span aria-hidden="true">{ativo ? (dir === "asc" ? "▲" : "▼") : ""}</span>
      </Link>
    </th>
  );
}

function NomeAtivo({ p }: { p: Posicao }) {
  return (
    <>
      <Link href={`/carteira/${p.instrumento_id}`} className="font-semibold text-link underline" aria-label={`Ver detalhes de ${p.codigo}`}>
        {p.codigo}
      </Link>
      {p.nome ? <span className="block text-xs text-fg-muted">{p.nome}</span> : null}
    </>
  );
}

export function TabelaPosicoes({
  posicoes,
  resumo,
  ordem,
  dir,
}: {
  posicoes: readonly Posicao[];
  resumo: readonly LinhaResumo[];
  ordem: Ordem;
  dir: Direcao;
}) {
  const { grupos, encerradas } = agruparPosicoes(posicoes, resumo, ordem, dir);
  if (grupos.length === 0 && encerradas.length === 0) return null;
  return (
    <section aria-labelledby="titulo-posicoes" className="flex flex-col gap-3">
      <h2 id="titulo-posicoes" className="text-lg font-semibold">
        Posições
      </h2>

      {/* Telas estreitas: lista (ativo, valor, resultado). */}
      <div className="flex flex-col gap-4 sm:hidden">
        {grupos.map((g) => (
          <section key={g.classe} aria-label={ROTULO_CLASSE[g.classe]} className="flex flex-col gap-2">
            <h3 className="font-semibold">
              {ROTULO_CLASSE[g.classe]}
              {g.resumo ? <span className="font-normal text-fg-muted"> · subtotal {formatarMoeda(g.resumo.valor_atual)}</span> : null}
            </h3>
            <ul className="flex flex-col gap-2">
              {g.posicoes.map((p) => (
                <li key={p.instrumento_id} className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-3">
                  <NomeAtivo p={p} />
                  <span className="tabular-nums">{formatarMoeda(p.valor_atual)}</span>
                  <SeloValor posicao={p} />
                  <Resultado valor={p.resultado} pct={p.resultado_pct} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Telas largas: tabela com cabecalhos e ordenacao. */}
      <div className="relative hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Posições da carteira, agrupadas por tipo de ativo</caption>
          <thead>
            <tr className="border-b border-border-strong">
              <CabecalhoOrdenavel rotulo="Ativo" chave="ativo" ordem={ordem} dir={dir} />
              <th scope="col" className="py-2 pr-3 text-right">Quantidade</th>
              <th scope="col" className="py-2 pr-3 text-right">Preço médio</th>
              <th scope="col" className="py-2 pr-3 text-right">Custo</th>
              <CabecalhoOrdenavel rotulo="Valor atual" chave="valor" ordem={ordem} dir={dir} alinhar="right" />
              <CabecalhoOrdenavel rotulo="Resultado" chave="resultado" ordem={ordem} dir={dir} alinhar="right" />
            </tr>
          </thead>
          {grupos.map((g) => (
            <tbody key={g.classe}>
              <tr className="bg-surface-muted">
                <th scope="rowgroup" colSpan={4} className="py-2 pr-3 text-left">
                  {ROTULO_CLASSE[g.classe]}
                </th>
                <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                  <span className="sr-only">Subtotal </span>
                  {formatarMoeda(g.resumo?.valor_atual)}
                </td>
                <td />
              </tr>
              {g.posicoes.map((p) => (
                <tr key={p.instrumento_id} className="border-b border-border align-top">
                  <th scope="row" className="py-2 pr-3 text-left font-normal">
                    <NomeAtivo p={p} />
                  </th>
                  <td className="py-2 pr-3 text-right tabular-nums">{ehRendaFixa(p.classe) ? "—" : formatarQuantidade(p.quantidade)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{ehRendaFixa(p.classe) ? "—" : formatarPrecoUnitario(p.preco_medio)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatarMoeda(p.custo)}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    {formatarMoeda(p.valor_atual)}
                    <span className="mt-1 block">
                      <SeloValor posicao={p} />
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">
                    <Resultado valor={p.resultado} pct={p.resultado_pct} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {encerradas.length > 0 ? (
        <details className="rounded-lg border border-border bg-surface p-3">
          <summary className="min-h-11 cursor-pointer py-2">Posições encerradas ({encerradas.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {encerradas.map((p) => (
              <li key={p.instrumento_id} className="flex flex-wrap items-baseline justify-between gap-2">
                <NomeAtivo p={p} />
                <span className="text-fg-muted">Resultado realizado: {formatarMoeda(p.resultado_realizado)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
