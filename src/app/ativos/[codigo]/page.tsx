import { ChartNoAxesColumn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AnuncioCarregando, Bloco } from "@/components/layout/esqueleto";
import { Pagina, type ItemNav } from "@/components/layout/pagina";
import { CartaoNoticia } from "@/components/mercado/cartao-noticia";
import { GraficoSerie } from "@/components/mercado/grafico-serie";
import { ProcedenciaDetalhe } from "@/components/mercado/procedencia-detalhe";
import { SeloMercado } from "@/components/mercado/selo-mercado";
import { VariacaoPct } from "@/components/mercado/variacao-pct";
import { Mensagem } from "@/components/ui/aviso";
import { Botao, classesBotao } from "@/components/ui/botao";
import { Dinheiro } from "@/components/ui/dinheiro";
import { ICONE } from "@/components/ui/icones";
import { pregoesEntre } from "@/domain/mercado/calendario";
import { dataIsoParaDiaMes } from "@/domain/mercado/formato";
import { montarSerie, PERIODOS, periodoPadrao, type PeriodoGrafico, type SerieGrafico } from "@/domain/mercado/grafico";
import { estadoDaCotacao, estadoSemCotacao } from "@/domain/mercado/frescor";
import { acompanharDoDetalheAcao, pararDoDetalheAcao } from "@/modules/mercado/acoes";
import { ehCodigoValido, normalizarCodigo } from "@/modules/mercado/acompanhar";
import { lerNoticias } from "@/modules/mercado/noticias";
import { carregarMercado } from "@/modules/mercado/pagina";
import { linhasDaProcedencia } from "@/modules/mercado/procedencia";
import {
  lerAtivoPorCodigo,
  lerCotacaoAtual,
  lerLinhasHistorico,
  lerLista,
  lerSerie,
  type SerieBanco,
} from "@/modules/mercado/servicos";
import { ROTULO_CLASSE_ATIVO } from "@/modules/mercado/tipos";
import { coberturaB3, dataDaCotacao, fonteCobreAtivo } from "@/modules/mercado/visao";
import { agoraDaRequisicao } from "@/server/relogio";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";
import type { SupabaseClient } from "@supabase/supabase-js";

type Busca = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({ params }: { params: Promise<{ codigo: string }> }): Promise<Metadata> {
  const { codigo } = await params;
  return { title: `Ativo ${normalizarCodigo(safeDecode(codigo))}` };
}

function safeDecode(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return "";
  }
}

const ORIGENS: Record<string, { atual: ItemNav; voltar: { href: string; rotulo: string } }> = {
  acompanhar: { atual: "acompanhar", voltar: { href: "/acompanhar", rotulo: "Lista de acompanhamento" } },
  carteira: { atual: "carteira", voltar: { href: "/carteira", rotulo: "Carteira" } },
  noticias: { atual: "noticias", voltar: { href: "/noticias", rotulo: "Notícias" } },
};

const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const CARTAO = "flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card";
const TITULO = "text-[1.0625rem] font-semibold";

/** Os tres periodos do grafico, em paralelo. null = falha de leitura; "vazio" = ativo sem historico. */
async function lerSeries(supabase: SupabaseClient, ativoId: string) {
  const [m1, m3, tudo] = await Promise.all(PERIODOS.map((p) => lerSerie(supabase, ativoId, p.valor)));
  return { "1m": m1, "3m": m3, "desde-inicio": tudo } as Record<PeriodoGrafico, SerieBanco | null | "vazio" | undefined>;
}

/** Detalhe de mercado de um ativo (H-14, H-15): cotacao e procedencia, grafico acessivel, noticias. */
export default async function PaginaAtivo({ params, searchParams }: { params: Promise<{ codigo: string }>; searchParams: Busca }) {
  await exigirRota("/");
  const codigo = normalizarCodigo(safeDecode((await params).codigo));
  if (!ehCodigoValido(codigo)) notFound();
  const busca = await searchParams;
  const de = um(busca.de) ?? "";
  const origem = ORIGENS[de];

  const supabase = await criarClienteServidor();
  const agora = await agoraDaRequisicao();
  const achado = await lerAtivoPorCodigo(supabase, codigo);
  if (!achado.ok && achado.motivo === "nao-encontrado") notFound();
  if (!achado.ok) {
    return (
      <Pagina titulo={codigo} {...(origem ? { atual: origem.atual, voltar: origem.voltar } : {})}>
        <Mensagem tipo="erro">Não foi possível carregar este ativo. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
      </Pagina>
    );
  }
  const ativo = achado.ativo;

  // O Suspense vem DEPOIS da checagem de existencia: um codigo desconhecido continua respondendo 404 de verdade.
  return (
    <Pagina
      titulo={ativo.codigo}
      {...(origem ? { atual: origem.atual, voltar: origem.voltar } : {})}
      subtitulo={
        <span className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-xs font-semibold text-fg-muted">{ROTULO_CLASSE_ATIVO[ativo.classe]}</span>
          {ativo.nome ? <span>{ativo.nome}</span> : null}
        </span>
      }
    >
      <Suspense
        fallback={
          <>
            <AnuncioCarregando texto="Carregando a cotação, o histórico e as notícias…" />
            <Bloco className="h-[190px] rounded-lg" />
            <Bloco className="h-[320px] rounded-lg" />
          </>
        }
      >
        <CorpoDoAtivo supabase={supabase} ativo={ativo} agora={agora} de={de} erro={um(busca.erro)} />
      </Suspense>
    </Pagina>
  );
}

type Ativo = Extract<Awaited<ReturnType<typeof lerAtivoPorCodigo>>, { ok: true }>["ativo"];

async function CorpoDoAtivo({ supabase, ativo, agora, de, erro }: { supabase: SupabaseClient; ativo: Ativo; agora: Date; de: string; erro: string | undefined }) {
  const [cot, mercado, lista, series, noticias, instrumento] = await Promise.all([
    lerCotacaoAtual(supabase, ativo.id),
    carregarMercado(supabase, agora),
    lerLista(supabase),
    lerSeries(supabase, ativo.id),
    lerNoticias(supabase, {
      ativoIds: [ativo.id],
      desde: new Date(agora.getTime() - 30 * 86_400_000),
      ate: agora,
      fontes: null,
      antes: null,
      limite: 5,
    }),
    supabase.from("instrumento").select("id").eq("classe", ativo.classe).eq("codigo", ativo.codigo).maybeSingle(),
  ]);

  const ctx = mercado.contexto?.ctx ?? null;
  const cobertura = coberturaB3(mercado.fontes);
  const linhaDaLista = lista?.find((l) => l.codigo === ativo.codigo && l.classe === ativo.classe);
  const fonteQueCobre = fonteCobreAtivo(mercado.fontes, ativo.classe, ativo.codigo);
  const cobertoAutomatico = fonteQueCobre !== null;

  /* ---- cotacao e selo ---- */
  const cotacao = cot.ok ? cot.cotacao : null;
  const fonteDaCotacao = cotacao ? mercado.fontesPorId.get(cotacao.fonte_id) : undefined;
  const coletado = cotacao ? new Date(cotacao.coletado_em) : null;
  const selo =
    ctx && cotacao && coletado && !Number.isNaN(coletado.getTime())
      ? estadoDaCotacao(
          {
            coletadoEm: coletado,
            referenciaEm: cotacao.referencia_em ? new Date(cotacao.referencia_em) : null,
            fonteNome: fonteDaCotacao?.nome ?? cotacao.fonte_id,
            atrasoNominalMin: fonteDaCotacao?.atraso_nominal_min ?? null,
          },
          ctx,
        )
      : ctx && !cotacao
        ? estadoSemCotacao({
            coberto: cobertoAutomatico,
            situacao: ativo.situacao,
            fonteNome: fonteQueCobre?.nome ?? null,
          })
        : null;
  const procedencia =
    ctx && selo
      ? linhasDaProcedencia(
          {
            estado: selo.estado,
            fonte: fonteDaCotacao ?? null,
            fonteId: cotacao?.fonte_id ?? "",
            coletadoEm: cotacao?.coletado_em ?? null,
            referenciaEm: cotacao?.referencia_em ?? null,
            cobertura,
          },
          ctx,
        )
      : [];

  /* ---- grafico ---- */
  const erroHistorico = Object.values(series).some((s) => s === null);
  const brutas = series["desde-inicio"];
  const temHistorico = !erroHistorico && brutas !== "vazio" && brutas !== null && brutas !== undefined;
  let montadas: SerieGrafico[] = [];
  let linhasTabela = null;
  let historicoDesde = "";
  let fonteHistorico = "";
  let avisoAtraso: string | null = null;
  if (temHistorico && ctx) {
    const rotuloSerie = ativo.classe === "fundo" ? "Cota" : "Fechamento";
    for (const p of PERIODOS) {
      const s = series[p.valor];
      if (!s || s === "vazio") continue;
      const m = montarSerie(s.pontos, { codigo: ativo.codigo, periodo: p.valor, rotuloSerie, totalPeriodo: s.totalPeriodo, truncada: s.truncada, fechados: ctx.fechados });
      if (m) montadas = [...montadas, m];
    }
    historicoDesde = brutas.historicoDesde;
    fonteHistorico = mercado.fontesPorId.get(brutas.fonteId)?.nome ?? brutas.fonteId;
    linhasTabela = await lerLinhasHistorico(supabase, ativo.id, brutas.fonteId, brutas.pontos[0]?.data ?? historicoDesde);
    const ultima = brutas.pontos[brutas.pontos.length - 1]?.data;
    if (ultima && ctx.ultimoPregaoConcluido) {
      const faltam = pregoesEntre(ultima, ctx.ultimoPregaoConcluido, ctx.fechados).length;
      if (faltam > 0) avisoAtraso = `O último fechamento é de ${dataIsoParaDiaMes(ultima)}. Há ${faltam} ${faltam === 1 ? "pregão" : "pregões"} sem dado.`;
    }
  }
  const padrao = periodoPadrao(brutas && brutas !== "vazio" && brutas !== null && brutas !== undefined ? brutas.totalPeriodo : 0);

  /* ---- acao de acompanhar ---- */
  const naCarteira = linhaDaLista?.origem === "carteira";
  const adicionado = linhaDaLista?.origem === "adicionado";
  const idInstrumento = instrumento.data && typeof instrumento.data.id === "string" ? instrumento.data.id : null;

  return (
    <>
      {erro === "acompanhar" ? (
        <Mensagem tipo="erro">Não foi possível adicionar este ativo à lista. Confira o limite de ativos adicionados na Lista de acompanhamento e tente de novo.</Mensagem>
      ) : null}
      {erro === "parar" ? <Mensagem tipo="erro">Não foi possível tirar este ativo da lista. Tente de novo.</Mensagem> : null}

      <section aria-labelledby="titulo-cotacao" className={CARTAO}>
        <h2 id="titulo-cotacao" className={TITULO}>
          Cotação
        </h2>
        {mercado.contexto === null || !selo ? (
          <Mensagem tipo="erro">Não foi possível carregar a cotação. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <p className="text-4xl font-[650] leading-none tracking-[-0.025em]">
                <Dinheiro valor={cotacao?.preco ?? null} />
              </p>
              {cotacao?.variacao_pct != null ? (
                <p className="flex items-center gap-1.5 text-[0.9375rem]">
                  <VariacaoPct valor={cotacao.variacao_pct} />
                  <span className="text-fg-muted">
                    {cotacao.coletado_em && dataDaCotacao(cotacao.coletado_em, cotacao.referencia_em) === ctx?.dataLocal ? "no dia" : "no último pregão"}
                  </span>
                </p>
              ) : null}
            </div>
            <SeloMercado selo={selo} />
            <ProcedenciaDetalhe linhas={procedencia} ancora={cotacao?.fonte_id} />
          </>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          {naCarteira ? (
            <p className="text-sm text-fg-muted">Está na sua carteira (acompanhado automaticamente).</p>
          ) : adicionado && linhaDaLista?.ativo_id ? (
            <form action={pararDoDetalheAcao}>
              <input type="hidden" name="ativo_id" value={linhaDaLista.ativo_id} />
              <input type="hidden" name="codigo" value={ativo.codigo} />
              <input type="hidden" name="de" value={de} />
              <Botao type="submit" variante="secundario">
                Parar de acompanhar {ativo.codigo}
              </Botao>
            </form>
          ) : (
            <form action={acompanharDoDetalheAcao}>
              <input type="hidden" name="codigo" value={ativo.codigo} />
              <input type="hidden" name="classe" value={ativo.classe} />
              <input type="hidden" name="de" value={de} />
              <Botao type="submit">Acompanhar {ativo.codigo}</Botao>
            </form>
          )}
          {naCarteira && idInstrumento ? (
            <Link href={`/carteira/${idInstrumento}`} className={classesBotao("fantasma")}>
              Ver na carteira
            </Link>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="titulo-historico" className={CARTAO}>
        <h2 id="titulo-historico" className={TITULO}>
          Histórico de preços
        </h2>
        {erroHistorico ? (
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <Mensagem tipo="erro">Não foi possível carregar o histórico. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
            </div>
            <Link href={`/ativos/${encodeURIComponent(ativo.codigo)}${de ? `?de=${de}` : ""}`} className={classesBotao("secundario")}>
              Tentar de novo
            </Link>
          </div>
        ) : !temHistorico || montadas.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-md bg-surface-muted p-6 text-center">
            <span aria-hidden="true" className="grid size-12 place-items-center rounded-full bg-selected text-primary">
              <ChartNoAxesColumn {...ICONE} />
            </span>
            <p className="font-semibold">O histórico deste ativo ainda não foi coletado.</p>
            <p className="max-w-prose text-fg-muted">
              {cobertoAutomatico
                ? "A carga inicial de até 3 meses roda na próxima coleta, com o computador ligado."
                : "Não há fonte automática de histórico para este ativo nesta etapa. O histórico começa quando houver cotação automática."}
            </p>
          </div>
        ) : (
          <GraficoSerie
            codigo={ativo.codigo}
            series={montadas}
            padrao={padrao}
            linhas={linhasTabela}
            historicoDesde={historicoDesde}
            fonteNome={fonteHistorico}
            avisoAtraso={avisoAtraso}
          />
        )}
      </section>

      <section aria-labelledby="titulo-noticias" className="flex flex-col gap-3">
        <h2 id="titulo-noticias" className={TITULO}>
          Notícias de {ativo.codigo}
        </h2>
        {noticias === null ? (
          <Mensagem tipo="erro">Não foi possível carregar as notícias. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
        ) : noticias.itens.length === 0 ? (
          <p className="text-fg-muted">
            Nenhuma notícia de {ativo.codigo} nos últimos 30 dias. Isso não significa que nada aconteceu: o PLUTOS só vê as fontes listadas em{" "}
            <Link href="/fontes-e-avisos" className="text-link underline underline-offset-2">
              Fontes e avisos
            </Link>
            .
          </p>
        ) : (
          <>
            <ul aria-label="Notícias" className="flex flex-col gap-3">
              {noticias.itens.map((item) => (
                <li key={item.noticia.id}>
                  <CartaoNoticia
                    item={item}
                    agora={agora}
                    nomeFonte={mercado.fontesPorId.get(item.noticia.fonte_id)?.nome ?? item.noticia.fonte_id}
                    tomHabilitado={noticias.itens.some((i) => i.tom !== null)}
                  />
                </li>
              ))}
            </ul>
            <p>
              <Link
                href={`/noticias?escopo=todas&ativo=${encodeURIComponent(ativo.codigo)}&periodo=30d`}
                className="inline-flex min-h-11 items-center font-medium text-link underline underline-offset-2"
              >
                Ver todas as notícias de {ativo.codigo}
              </Link>
            </p>
          </>
        )}
      </section>
    </>
  );
}
