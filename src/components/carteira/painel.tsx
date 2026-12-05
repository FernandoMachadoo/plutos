import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  Clock,
  Info,
  Minus,
  PenLine,
  RefreshCw,
  TrendingUp,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { ROTULO_CLASSE, ehRendaFixa } from "@/domain/carteira/classes";
import { compararDecimais, proporcaoPct, sinalDecimal } from "@/domain/carteira/decimal";
import {
  formatarData,
  formatarDiaMes,
  formatarMoeda,
  formatarMoedaComSinal,
  formatarParticipacao,
  formatarPercentual,
  formatarPrecoUnitario,
  formatarQuantidade,
} from "@/domain/carteira/formato";
import { classesBotao } from "@/components/ui/botao";
import { Dinheiro } from "@/components/ui/dinheiro";
import { ICONE, ICONE_PEQUENO } from "@/components/ui/icones";
import { agruparPosicoes, totalDoResumo, type Direcao, type Ordem } from "@/modules/carteira/painel";
import type { LinhaResumo, Posicao } from "@/modules/carteira/tipos";
import { SeloMercado, type SeloDados } from "@/components/mercado/selo-mercado";
import { FUNDO_CLASSE } from "./cores";

export type TomSelo = "neutro" | "info" | "alerta";

/** Rotulos fixos de procedencia (contrato 5.1 e conteudo-e-avisos.md, DA-06 e DA-11) e o tom visual de cada um. */
export function textoSelo(p: Pick<Posicao, "fonte_valor" | "data_valor" | "desatualizada" | "estimativa" | "vencido">): {
  texto: string;
  tom: TomSelo;
} {
  switch (p.fonte_valor) {
    case "preco_manual":
      return p.desatualizada
        ? { texto: `Valor informado por você em ${formatarData(p.data_valor)} · desatualizado desde ${formatarDiaMes(p.data_valor)}`, tom: "alerta" }
        : { texto: `Valor informado por você em ${formatarData(p.data_valor)}`, tom: "neutro" };
    case "cotacao":
      // O texto de uma cotacao depende do relogio e da fonte: vem pronto do servidor (SeloMercado). Este e so o reserva.
      return { texto: "Cotação automática", tom: "neutro" };
    case "sem_preco":
      return { texto: "Sem preço", tom: "alerta" };
    case "curva":
      if (p.vencido) return { texto: "Vencido; confira na sua corretora", tom: "alerta" };
      return p.estimativa ? { texto: "Estimativa na curva", tom: "info" } : { texto: "Na curva contratada, valor bruto", tom: "neutro" };
    case "encerrada":
      return { texto: "Posição encerrada", tom: "neutro" };
  }
}

function iconeDoSelo(p: Pick<Posicao, "fonte_valor" | "desatualizada">) {
  const props = { ...ICONE_PEQUENO, size: 14, className: "mt-px shrink-0" };
  switch (p.fonte_valor) {
    case "preco_manual":
      return p.desatualizada ? <Clock {...props} /> : <PenLine {...props} />;
    case "cotacao":
      return <RefreshCw {...props} />;
    case "sem_preco":
      return <TriangleAlert {...props} />;
    case "curva":
      return <TrendingUp {...props} />;
    case "encerrada":
      return null;
  }
}

const CLASSE_SELO: Record<TomSelo, string> = {
  neutro: "text-fg-muted",
  info: "rounded-lg bg-info-bg px-2.5 py-0.5 text-info",
  alerta: "rounded-lg bg-warn-bg px-2.5 py-0.5 text-warn shadow-[inset_0_0_0_1px_var(--warn-line)]",
};

/** Selo de procedencia em tres niveis: neutro sem caixa, informativo e alerta em pilula. */
export function SeloValor({ posicao, seloMercado }: { posicao: Posicao; seloMercado?: SeloDados | undefined }) {
  if (posicao.fonte_valor === "cotacao" && seloMercado) return <SeloMercado selo={seloMercado} />;
  const { texto, tom } = textoSelo(posicao);
  return (
    <span className={`inline-flex max-w-full items-start gap-1.5 text-xs font-medium leading-snug ${CLASSE_SELO[tom]}`}>
      {iconeDoSelo(posicao)}
      <span>{texto}</span>
    </span>
  );
}

/** Resultado com cor, sinal (+ ou −) e seta em texto/SVG (nunca so cor). So formata o que veio do servidor. */
export function Resultado({ valor, pct }: { valor: string | null; pct?: string | null }) {
  if (valor === null) return <span>—</span>;
  const sinal = sinalDecimal(valor);
  const Seta = sinal === 1 ? ArrowUpRight : sinal === -1 ? ArrowDownRight : Minus;
  const leitura = sinal === 1 ? "alta" : sinal === -1 ? "queda" : "sem variação";
  const cor = sinal === 1 ? "text-up" : sinal === -1 ? "text-down" : "text-fg-muted";
  return (
    <span className={`inline-flex flex-col items-end gap-0.5 font-semibold ${cor}`}>
      <span className="inline-flex items-center gap-1">
        <Seta {...ICONE_PEQUENO} />
        <span className="sr-only">{leitura}: </span>
        {formatarMoedaComSinal(valor)}
      </span>
      {pct !== undefined && pct !== null ? <span className="text-xs">{formatarPercentual(pct)}</span> : null}
    </span>
  );
}

/** Pilula de resultado sobre fundo claro (cartao de posicao): cor, sinal e seta; "alta:" ou "queda:" para leitor de tela. */
export function ResultadoPilula({ valor, pct }: { valor: string | null; pct?: string | null }) {
  const sinal = valor === null ? null : sinalDecimal(valor);
  if (valor === null || sinal === null) return <span className="text-fg-muted">Resultado indisponível</span>;
  const Seta = sinal === 1 ? ArrowUpRight : sinal === -1 ? ArrowDownRight : Minus;
  const leitura = sinal === 1 ? "alta" : sinal === -1 ? "queda" : "sem variação";
  const cor = sinal === 1 ? "bg-up-bg text-up" : sinal === -1 ? "bg-down-bg text-down" : "bg-surface-muted text-fg-muted";
  return (
    <span className={`num inline-flex items-center gap-1.5 rounded-full py-1 pl-2 pr-3 text-[0.9375rem] font-semibold ${cor}`}>
      <Seta {...ICONE_PEQUENO} />
      <span className="sr-only">{leitura}: </span>
      {formatarMoedaComSinal(valor)}
      {pct !== undefined && pct !== null ? (
        <>
          <span aria-hidden="true"> · </span>
          {formatarPercentual(pct)}
        </>
      ) : null}
    </span>
  );
}

export function EstadoVazio() {
  return (
    <section
      aria-labelledby="titulo-vazio"
      className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 rounded-xl border border-border bg-surface p-8 text-center shadow-card"
    >
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-selected text-primary">
        <Wallet {...ICONE} size={26} />
      </span>
      <h2 id="titulo-vazio" className="text-lg font-semibold">
        Sua carteira está vazia
      </h2>
      <p className="text-fg-muted">Adicione o que você já tem ou importe uma planilha CSV. Se você ainda não investe, veja como o PLUTOS funciona.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/carteira/novo" className={classesBotao("primario")}>
          Adicionar ativo
        </Link>
        <Link href="/carteira/importar" className={classesBotao("secundario")}>
          Importar planilha (CSV)
        </Link>
        <Link href="/fontes-e-avisos" className={classesBotao("fantasma")}>
          Como o PLUTOS funciona
        </Link>
      </div>
    </section>
  );
}

/** Pilula de resultado do heroi: cor, sinal e seta; texto para leitor de tela ("alta:" ou "queda:"). */
function PilulaResultado({ resultado, pct }: { resultado: string | null; pct: string | null }) {
  const sinal = resultado === null ? null : sinalDecimal(resultado);
  if (resultado === null || sinal === null) {
    return (
      <>
        <dd className="num text-[0.9375rem] font-semibold text-hero-muted">—</dd>
        <dd className="text-[0.8125rem] text-hero-muted">Resultado indisponível</dd>
      </>
    );
  }
  const Seta = sinal === 1 ? ArrowUpRight : sinal === -1 ? ArrowDownRight : Minus;
  const leitura = sinal === 1 ? "alta" : sinal === -1 ? "queda" : "sem variação";
  const cor = sinal === 1 ? "bg-hero-up-bg text-hero-up" : sinal === -1 ? "bg-hero-down-bg text-hero-down" : "bg-white/10 text-hero-muted";
  return (
    <>
      <dd className={`num inline-flex items-center gap-1.5 rounded-full py-1.5 pl-2 pr-3 text-[0.9375rem] font-semibold ${cor}`}>
        <Seta {...ICONE_PEQUENO} />
        <span className="sr-only">{leitura}: </span>
        {formatarMoedaComSinal(resultado)}
        {pct !== null ? (
          <>
            <span aria-hidden="true"> · </span>
            {formatarPercentual(pct)}
          </>
        ) : null}
      </dd>
      <dd className="text-[0.8125rem] text-hero-muted">Resultado sobre o custo</dd>
    </>
  );
}

function Nota({ tom, icone: Icone, children }: { tom: "alerta" | "info"; icone: LucideIcon; children: React.ReactNode }) {
  return (
    <li
      className={`flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-[0.8125rem] ${
        tom === "alerta" ? "border-warn-line bg-warn-bg text-warn" : "border-border bg-surface text-fg-muted"
      }`}
    >
      <Icone {...ICONE_PEQUENO} className={`mt-px shrink-0 ${tom === "info" ? "text-info" : ""}`} />
      <span>{children}</span>
    </li>
  );
}

/**
 * Resumo: heroi escuro (patrimonio em destaque), a composicao ao lado (children) e as notas do dado.
 * Totais: SO do servidor (resumo_carteira). Nenhuma soma no cliente.
 */
export function ResumoHero({
  total,
  haEstimativa,
  nCotacaoAtrasada = 0,
  titular = false,
  children,
}: {
  total: LinhaResumo;
  haEstimativa: boolean;
  /** Posicoes com cotacao automatica atrasada (contagem vinda do servidor; mostra o horario na linha). */
  nCotacaoAtrasada?: number;
  /** So o titular ve o link para o status das fontes. */
  titular?: boolean;
  children?: React.ReactNode;
}) {
  const pct = total.resultado !== null && total.custo_com_valor !== null ? proporcaoPct(total.resultado, total.custo_com_valor, 2) : null;
  const haNotas = total.n_desatualizadas > 0 || total.n_sem_valor > 0 || haEstimativa || nCotacaoAtrasada > 0;
  const linkStatus = titular ? (
    <>
      {" "}
      <Link href="/status" className="font-medium text-link underline underline-offset-2">
        Ver status das fontes
      </Link>
    </>
  ) : null;
  return (
    <section aria-labelledby="titulo-resumo" className="flex flex-col gap-4">
      <h2 id="titulo-resumo" className="sr-only">
        Resumo da carteira
      </h2>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] [&>:only-child]:col-span-full">
        <div className="relative overflow-hidden rounded-xl bg-[radial-gradient(120%_150%_at_100%_0%,rgb(226_184_102/0.16),transparent_55%)] bg-hero p-6 text-hero-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.07),var(--shadow-2)] sm:p-8">
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-[60px] -right-10 size-[180px] rounded-full border border-brass/15" />
          <span aria-hidden="true" className="pointer-events-none absolute -bottom-[90px] -right-2.5 size-[240px] rounded-full border border-brass/15" />
          <dl className="relative grid grid-cols-2">
            <div className="col-span-2">
              <dt className="text-[0.8125rem] font-medium text-hero-muted">Valor estimado da carteira</dt>
              <dd className="mt-1 block text-[clamp(2.125rem,1.5rem+2.6vw,3.25rem)] font-[650] leading-[1.05] tracking-[-0.025em]">
                <Dinheiro valor={total.valor_atual} mudo="text-hero-muted" />
              </dd>
            </div>
            <div className="col-span-2 mt-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-2">
              <dt className="sr-only">Resultado</dt>
              <PilulaResultado resultado={total.resultado} pct={pct} />
            </div>
            <div className="mt-[22px] border-t border-hero-line pt-[18px]">
                <dt className="text-[0.8125rem] font-medium text-hero-muted">Custo</dt>
                <dd className="num mt-0.5 text-xl font-semibold tracking-[-0.01em]">{formatarMoeda(total.custo)}</dd>
            </div>
            <div className="mt-[22px] border-t border-hero-line pl-4 pt-[18px]">
                <dt className="text-[0.8125rem] font-medium text-hero-muted">Posições</dt>
                <dd className="num mt-0.5 text-xl font-semibold tracking-[-0.01em]">{total.n_posicoes}</dd>
            </div>
          </dl>
        </div>
        {children}
      </div>
      {haNotas ? (
        <ul className="flex flex-col gap-2">
          {total.n_desatualizadas > 0 ? (
            <Nota tom="alerta" icone={Clock}>
              Inclui {total.n_desatualizadas} {total.n_desatualizadas === 1 ? "posição desatualizada" : "posições desatualizadas"}.
              {linkStatus}
            </Nota>
          ) : null}
          {nCotacaoAtrasada > 0 ? (
            <Nota tom="alerta" icone={Clock}>
              Inclui {nCotacaoAtrasada} {nCotacaoAtrasada === 1 ? "posição com cotação atrasada" : "posições com cotação atrasada"}.
              {linkStatus}
            </Nota>
          ) : null}
          {total.n_sem_valor > 0 ? (
            <Nota tom="alerta" icone={TriangleAlert}>
              {total.n_sem_valor} {total.n_sem_valor === 1 ? "posição sem valor fica" : "posições sem valor ficam"} fora do total. Informe um preço para incluir.
            </Nota>
          ) : null}
          {haEstimativa ? (
            <Nota tom="info" icone={Info}>
              Inclui estimativas de renda fixa na curva: valor bruto, antes de impostos, não é o valor de resgate.
            </Nota>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

const MAX_SEGMENTOS = 6;

/**
 * Distribuicao por classe: barra segmentada (decorativa) e tabela-legenda (o dado acessivel).
 * As larguras vem de proporcaoPct (divisao inteira com BigInt); nada e somado em JavaScript:
 * da 7a classe em diante, a barra mostra um unico segmento "Outros" que ocupa o espaco restante.
 */
export function DistribuicaoClasses({ resumo }: { resumo: readonly LinhaResumo[] }) {
  const total = totalDoResumo(resumo);
  const classes = resumo
    .filter((r) => !r.total && r.classe !== null && r.valor_atual !== null && sinalDecimal(r.valor_atual) === 1)
    .sort((a, b) => compararDecimais(b.valor_atual ?? "0", a.valor_atual ?? "0") ?? 0);
  if (!total?.valor_atual || classes.length === 0) return null;
  const linhas = classes.map((r) => ({ r, parte: r.valor_atual ? proporcaoPct(r.valor_atual, total.valor_atual ?? "0", 1) : null }));
  const naBarra = linhas.slice(0, classes.length > MAX_SEGMENTOS ? MAX_SEGMENTOS : classes.length);
  const cauda = classes.length > MAX_SEGMENTOS;
  return (
    <section aria-labelledby="titulo-dist" className="rounded-lg border border-border bg-surface p-5 shadow-card">
      <h2 id="titulo-dist" className="text-[1.0625rem] font-semibold tracking-[-0.005em]">
        Distribuição por tipo de ativo
      </h2>
      <div className="barra-seg my-4 flex h-3.5 gap-[3px]" aria-hidden="true">
        {naBarra.map(({ r, parte }) => (
          <i key={r.classe} className={`block min-w-1.5 rounded-[7px] ${FUNDO_CLASSE[r.classe!]}`} style={{ width: `${parte ?? "0"}%` }} />
        ))}
        {cauda ? <i className={`block min-w-1.5 flex-1 rounded-[7px] ${FUNDO_CLASSE.outro}`} /> : null}
      </div>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">Valor e participação de cada tipo de ativo na carteira</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Tipo</th>
            <th scope="col">Valor</th>
            <th scope="col">Participação</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(({ r, parte }) => (
            <tr key={r.classe} className="border-t border-border first:border-t-0">
              <th scope="row" className="py-2.5 pr-3 font-medium">
                <span aria-hidden="true" className={`mr-2.5 inline-block size-2.5 rounded-[3px] align-[-1px] ${FUNDO_CLASSE[r.classe!]}`} />
                {ROTULO_CLASSE[r.classe!]}
              </th>
              <td className="num py-2.5 text-right">{formatarMoeda(r.valor_atual)}</td>
              <td className="num w-16 py-2.5 pl-3 text-right text-fg-muted">{formatarParticipacao(parte)}</td>
            </tr>
          ))}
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
      className={`px-4 text-xs font-semibold first:pl-5 last:pr-5 ${alinhar === "right" ? "text-right" : "text-left"}`}
    >
      <Link
        href={`/carteira?ordem=${chave}&dir=${proxima}`}
        className={`inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:text-foreground hover:underline ${ativo ? "text-foreground" : ""}`}
        aria-label={`Ordenar por ${rotulo.toLowerCase()}, ${proxima === "asc" ? "crescente" : "decrescente"}`}
      >
        {rotulo}
        {ativo ? dir === "asc" ? <ArrowUp {...ICONE_PEQUENO} size={14} /> : <ArrowDown {...ICONE_PEQUENO} size={14} /> : null}
      </Link>
    </th>
  );
}

function NomeAtivo({ p, selo = false, selos }: { p: Posicao; selo?: boolean; selos?: SelosPorInstrumento | undefined }) {
  return (
    <div className="grid justify-items-start gap-[3px]">
      <Link
        href={`/carteira/${p.instrumento_id}`}
        className="cod font-[650] tracking-[0.01em] text-foreground underline decoration-border-strong decoration-1 underline-offset-4 hover:text-link hover:decoration-link"
        aria-label={`Ver detalhes de ${p.codigo}`}
      >
        {p.codigo}
      </Link>
      {p.nome && p.nome !== p.codigo ? <span className="text-[0.8125rem] font-normal text-fg-muted">{p.nome}</span> : null}
      {selo ? <SeloValor posicao={p} seloMercado={selos?.[p.instrumento_id]} /> : null}
    </div>
  );
}

/** Selos de cotacao automatica por instrumento, calculados no servidor com o relogio da requisicao. */
export type SelosPorInstrumento = Readonly<Record<string, SeloDados>>;

export function TabelaPosicoes({
  posicoes,
  resumo,
  ordem,
  dir,
  selos,
}: {
  posicoes: readonly Posicao[];
  resumo: readonly LinhaResumo[];
  ordem: Ordem;
  dir: Direcao;
  selos?: SelosPorInstrumento | undefined;
}) {
  const { grupos, encerradas } = agruparPosicoes(posicoes, resumo, ordem, dir);
  if (grupos.length === 0 && encerradas.length === 0) return null;
  return (
    <section aria-labelledby="titulo-posicoes" className="rounded-lg border border-border bg-surface shadow-card">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-3 pt-5">
        <h2 id="titulo-posicoes" className="text-[1.0625rem] font-semibold tracking-[-0.005em]">
          Posições
        </h2>
        <p className="text-[0.8125rem] text-fg-muted">Agrupadas por tipo de ativo</p>
      </div>

      {/* Telas estreitas (< 720 px): lista agrupada, ativo e selo a esquerda, valor e resultado a direita. */}
      <div className="sm:hidden">
        {grupos.map((g) => (
          <section key={g.classe} aria-label={ROTULO_CLASSE[g.classe]}>
            <h3 className="flex items-center justify-between gap-3 border-t border-border bg-surface-muted px-5 py-2.5 text-[0.8125rem] font-semibold text-fg-muted">
              <span className="flex items-center">
                <span aria-hidden="true" className={`mr-2 inline-block size-2 rounded-full ${FUNDO_CLASSE[g.classe]}`} />
                {ROTULO_CLASSE[g.classe]}
              </span>
              {g.resumo ? (
                <span className="num text-foreground">
                  <span className="sr-only">Subtotal </span>
                  {formatarMoeda(g.resumo.valor_atual)}
                </span>
              ) : null}
            </h3>
            <ul>
              {g.posicoes.map((p) => (
                <li key={p.instrumento_id} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-border px-5 py-3.5 first:border-t-0">
                  <NomeAtivo p={p} selo selos={selos} />
                  <div className="grid justify-items-end gap-0.5 text-sm">
                    <span className="num font-semibold">{formatarMoeda(p.valor_atual)}</span>
                    <Resultado valor={p.resultado} pct={p.resultado_pct} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* Telas largas (>= 720 px): tabela com cabecalhos ordenaveis. */}
      <div className="relative hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Posições da carteira, agrupadas por tipo de ativo</caption>
          <thead>
            <tr className="border-y border-border bg-surface-muted text-fg-muted">
              <CabecalhoOrdenavel rotulo="Ativo" chave="ativo" ordem={ordem} dir={dir} />
              <th scope="col" className="whitespace-nowrap px-4 text-right text-xs font-semibold">Quantidade</th>
              <th scope="col" className="whitespace-nowrap px-4 text-right text-xs font-semibold">Preço médio</th>
              <th scope="col" className="whitespace-nowrap px-4 text-right text-xs font-semibold">Custo</th>
              <CabecalhoOrdenavel rotulo="Valor atual" chave="valor" ordem={ordem} dir={dir} alinhar="right" />
              <CabecalhoOrdenavel rotulo="Resultado" chave="resultado" ordem={ordem} dir={dir} alinhar="right" />
            </tr>
          </thead>
          {grupos.map((g) => (
            <tbody key={g.classe}>
              <tr>
                <th scope="rowgroup" colSpan={4} className="px-5 pb-2 pt-3.5 text-left text-[0.8125rem] font-semibold text-fg-muted">
                  <span aria-hidden="true" className={`mr-2 inline-block size-2 rounded-full ${FUNDO_CLASSE[g.classe]}`} />
                  {ROTULO_CLASSE[g.classe]}
                </th>
                <td className="num px-4 pb-2 pt-3.5 text-right text-[0.8125rem] font-semibold">
                  <span className="sr-only">Subtotal </span>
                  {formatarMoeda(g.resumo?.valor_atual)}
                </td>
                <td />
              </tr>
              {g.posicoes.map((p) => (
                <tr key={p.instrumento_id} className="border-t border-border align-top hover:bg-surface-muted">
                  <th scope="row" className="py-3 pl-5 pr-4 text-left font-normal">
                    <NomeAtivo p={p} selo selos={selos} />
                  </th>
                  <td className="num px-4 py-3.5 text-right">{ehRendaFixa(p.classe) ? "—" : formatarQuantidade(p.quantidade)}</td>
                  <td className="num px-4 py-3.5 text-right">{ehRendaFixa(p.classe) ? "—" : formatarPrecoUnitario(p.preco_medio)}</td>
                  <td className="num px-4 py-3.5 text-right">{formatarMoeda(p.custo)}</td>
                  <td className="num px-4 py-3.5 text-right font-semibold">{formatarMoeda(p.valor_atual)}</td>
                  <td className="num py-3.5 pl-4 pr-5 text-right">
                    <Resultado valor={p.resultado} pct={p.resultado_pct} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {encerradas.length > 0 ? (
        <details className="group border-t border-border">
          <summary className="flex min-h-11 cursor-pointer items-center px-5 py-2 text-sm font-medium hover:bg-surface-muted">
            Posições encerradas ({encerradas.length})
          </summary>
          <ul className="flex flex-col gap-2 px-5 pb-4">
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
