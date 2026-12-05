import { Clock } from "lucide-react";
import { GrupoRadio } from "@/components/ui/selecao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { formatarMoeda, formatarQuantidade } from "@/domain/carteira/formato";
import { PERIODOS, type LacunaGrafico, type PeriodoGrafico, type SerieGrafico } from "@/domain/mercado/grafico";
import { dataIsoParaBr, dataIsoParaDiaMes } from "@/domain/mercado/formato";
import type { LinhaHistorico } from "@/modules/mercado/tipos";

/**
 * Grafico de fechamento em SVG sem texto (m2-telas-mercado.md, secao 6). Os pontos (x, y) ja chegam
 * normalizados do banco e o componente so desenha: nao soma, nao multiplica e nao divide dinheiro.
 * Rotulos de eixo em HTML (12 px reais a 360 px). Os tres periodos vao no HTML e os radios nativos
 * escolhem o visivel por CSS (`.periodos`), sem JavaScript e sem perder o foco.
 */
const ORIGEM = { carga_inicial: "Carga inicial", coleta_diaria: "Coleta diária", importacao_arquivo: "Arquivo importado" } as const;

function NotaLacunas({ lacunas }: { lacunas: readonly LacunaGrafico[] }) {
  if (lacunas.length === 0) return null;
  let total = 0;
  for (const l of lacunas) total += l.n;
  const faixas = lacunas.map((l) => (l.de === l.ate ? dataIsoParaDiaMes(l.de) : `${dataIsoParaDiaMes(l.de)} a ${dataIsoParaDiaMes(l.ate)}`)).join("; ");
  return (
    <p className="text-[0.8125rem] text-fg-muted">
      {total} {total === 1 ? "pregão sem dado" : "pregões sem dado"} ({faixas}). Ficam em branco, não são preenchidos.
    </p>
  );
}

function Painel({ s, historicoDesde, fonteNome }: { s: SerieGrafico; historicoDesde: string; fonteNome: string }) {
  const p = s.periodo;
  const ultimo = s.pontos[s.pontos.length - 1]!;
  const todosMarcadores = s.pontos.length <= 20;
  const comecaNoInicio = s.pontos[0]!.data === historicoDesde;
  const mostrarDesde = s.pontos.length < 20 || (p !== "desde-inicio" && comecaNoInicio);
  return (
    <figure className={`painel-periodo painel-${p} flex flex-col gap-3`}>
      <span id={`g-tit-${p}`} className="sr-only">
        {s.titulo}
      </span>
      <figcaption id={`g-desc-${p}`} className="text-sm">
        {s.descricao}
        <span className="sr-only"> Os mesmos pontos estão na tabela abaixo.</span>
      </figcaption>
      {s.pontos.length === 1 ? (
        <p className="text-sm text-fg-muted">
          Há 1 fechamento: {formatarMoeda(ultimo.fechamento)} em {dataIsoParaBr(ultimo.data)}. O gráfico aparece a partir de 2 pontos.
        </p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          <div aria-hidden="true" className="num flex flex-col justify-between pb-0.5 text-right text-xs text-fg-muted">
            <span>{s.maximo}</span>
            <span>{s.minimo}</span>
          </div>
          <div className="min-w-0">
            <div
              role="img"
              aria-labelledby={`g-tit-${p}`}
              aria-describedby={`g-desc-${p}`}
              className="relative h-[168px] border-b border-border sm:h-60"
            >
              <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
                {[60, 500, 940].map((y) => (
                  <line key={y} x1="0" x2="1000" y1={y} y2={y} className="grafico-grade" />
                ))}
                {s.area ? <path d={s.area} className="grafico-area" /> : null}
                <path d={s.linha} className="grafico-linha" />
              </svg>
              {s.pontos.map((pt, i) =>
                todosMarcadores || i === s.pontos.length - 1 ? (
                  <span
                    key={pt.data}
                    aria-hidden="true"
                    className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-surface"
                    style={{ left: `${pt.x / 10}%`, top: `${pt.y / 10}%` }}
                  />
                ) : null,
              )}
            </div>
            <div aria-hidden="true" className="num mt-1 flex justify-between text-xs text-fg-muted">
              <span>{s.primeiraData}</span>
              <span>{s.ultimaData}</span>
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <p className="text-[0.8125rem] text-fg-muted">
          {s.ajustado
            ? "Preços de fechamento ajustados por proventos e desdobramentos pela fonte."
            : "Preços de fechamento sem ajuste por proventos nem desdobramentos."}
        </p>
        <NotaLacunas lacunas={s.lacunas} />
        {mostrarDesde ? (
          <p className="text-[0.8125rem] text-fg-muted">
            Histórico disponível desde {dataIsoParaBr(historicoDesde)}. O PLUTOS começou a guardar o histórico deste ativo nessa data. Períodos maiores ficam disponíveis com o tempo.
          </p>
        ) : null}
        {s.truncada ? (
          <p className="text-[0.8125rem] text-fg-muted">
            O gráfico e a tabela mostram os {s.pontos.length} pregões mais recentes de {s.totalPeriodo}.
          </p>
        ) : null}
        <p className="text-[0.8125rem] text-fg-muted">
          Fonte: {fonteNome} · fechamento diário · coletado pelo PLUTOS desde {dataIsoParaBr(historicoDesde)}.
        </p>
      </div>
    </figure>
  );
}

function TabelaPontos({ s, codigo, linhas }: { s: SerieGrafico; codigo: string; linhas: ReadonlyMap<string, LinhaHistorico> | null }) {
  const recentesPrimeiro = [...s.pontos].reverse();
  return (
    <div className={`painel-periodo painel-${s.periodo} relative overflow-x-auto`}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">
          Fechamentos de {codigo} em {PERIODOS.find((x) => x.valor === s.periodo)?.extenso}
        </caption>
        <thead>
          <tr className="border-b border-border bg-surface-muted text-xs font-semibold text-fg-muted">
            <th scope="col" className="px-4 py-2.5">Data</th>
            <th scope="col" className="px-4 py-2.5 text-right">Fechamento</th>
            <th scope="col" className="px-4 py-2.5 text-right">Máxima</th>
            <th scope="col" className="px-4 py-2.5 text-right">Mínima</th>
            <th scope="col" className="hidden px-4 py-2.5 text-right sm:table-cell">Volume</th>
            <th scope="col" className="hidden px-4 py-2.5 sm:table-cell">Origem</th>
          </tr>
        </thead>
        <tbody>
          {/* A lacuna fica ENTRE este ponto e o anterior (mais antigo): na ordem invertida, logo abaixo da linha. */}
          {recentesPrimeiro.map((pt) => (
            <TrechoLinha key={pt.data} pt={pt} extra={linhas?.get(pt.data)} proximaLacuna={pt.lacuna} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TrechoLinha({
  pt,
  extra,
  proximaLacuna,
}: {
  pt: SerieGrafico["pontos"][number];
  extra: LinhaHistorico | undefined;
  proximaLacuna: LacunaGrafico | null;
}) {
  return (
    <>
      <tr className="border-t border-border first:border-t-0">
        <th scope="row" className="num px-4 py-2.5 text-left font-normal">{dataIsoParaBr(pt.data)}</th>
        <td className="num px-4 py-2.5 text-right font-semibold">{formatarMoeda(pt.fechamento)}</td>
        <td className="num px-4 py-2.5 text-right">{formatarMoeda(extra?.maxima)}</td>
        <td className="num px-4 py-2.5 text-right">{formatarMoeda(extra?.minima)}</td>
        <td className="num hidden px-4 py-2.5 text-right sm:table-cell">{extra?.volume ? formatarQuantidade(extra.volume) : "—"}</td>
        <td className="hidden px-4 py-2.5 sm:table-cell">{extra ? ORIGEM[extra.origem] : "—"}</td>
      </tr>
      {proximaLacuna ? (
        <tr className="border-t border-border bg-warn-bg text-warn">
          <td colSpan={6} className="px-4 py-2.5">
            {proximaLacuna.de === proximaLacuna.ate
              ? dataIsoParaBr(proximaLacuna.de)
              : `${dataIsoParaDiaMes(proximaLacuna.de)} a ${dataIsoParaBr(proximaLacuna.ate)}`}
            : sem dado. O PLUTOS não preenche dias sem coleta.
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function GraficoSerie({
  codigo,
  series,
  padrao,
  linhas,
  historicoDesde,
  fonteNome,
  avisoAtraso,
}: {
  codigo: string;
  series: readonly SerieGrafico[];
  padrao: PeriodoGrafico;
  linhas: ReadonlyMap<string, LinhaHistorico> | null;
  historicoDesde: string;
  fonteNome: string;
  /** Texto de alerta quando o ultimo fechamento ficou para tras. */
  avisoAtraso: string | null;
}) {
  const descricoes = Object.fromEntries(series.map((s) => [s.periodo, `g-desc-${s.periodo}`]));
  return (
    <div className="periodos flex flex-col gap-4">
      <GrupoRadio
        id="g-periodo"
        legenda="Período do gráfico"
        name="periodo"
        radiogroup
        defaultValue={padrao}
        opcoes={PERIODOS.map((p) => ({ valor: p.valor, rotulo: p.rotulo }))}
        descricoes={descricoes}
      />
      {avisoAtraso ? (
        <p className="flex items-start gap-2.5 rounded-md border border-warn-line bg-warn-bg px-3.5 py-2.5 text-[0.8125rem] text-warn">
          <Clock {...ICONE_PEQUENO} className="mt-px shrink-0" />
          <span>{avisoAtraso}</span>
        </p>
      ) : null}
      {series.map((s) => (
        <Painel key={s.periodo} s={s} historicoDesde={historicoDesde} fonteNome={fonteNome} />
      ))}
      <details className="rounded-md border border-border">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-medium">
          <span>
            Ver os pontos em tabela{" "}
            {series.map((s) => (
              <span key={s.periodo} className={`painel-periodo painel-${s.periodo}`}>
                ({s.pontos.length} {s.pontos.length === 1 ? "pregão" : "pregões"})
              </span>
            ))}
          </span>
        </summary>
        {series.map((s) => (
          <TabelaPontos key={s.periodo} s={s} codigo={codigo} linhas={linhas} />
        ))}
      </details>
    </div>
  );
}
