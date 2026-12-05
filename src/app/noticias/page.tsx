import { Clock, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/layout/pagina";
import { AtualizacaoMercado } from "@/components/mercado/atualizacao-mercado";
import { CartaoNoticia, RotuloConteudoPilula } from "@/components/mercado/cartao-noticia";
import { FiltrosNoticiasForm } from "@/components/mercado/filtros-noticias";
import { SeloMercado } from "@/components/mercado/selo-mercado";
import { Aviso, Mensagem } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { estadoDaFonte, limiteForaDoArMin } from "@/domain/mercado/estado-fonte";
import { dataIsoParaBr, dataLocalIso, formatarHora, formatarIdade, lerInstante, minutosEntre } from "@/domain/mercado/formato";
import {
  consultaDosFiltros,
  horasDoPeriodo,
  idsDaFonte,
  lerFiltrosNoticias,
  PERIODOS_NOTICIAS,
} from "@/modules/mercado/filtros-noticias";
import { FONTES_NOTICIAS, idsDeAtivos, lerNoticias, lerUltimaColetaDeNoticias, type NoticiaVista } from "@/modules/mercado/noticias";
import { carregarMercado } from "@/modules/mercado/pagina";
import { lerAtivoPorCodigo, lerLista } from "@/modules/mercado/servicos";
import { agoraDaRequisicao } from "@/server/relogio";
import { exigirRota, obterPapel } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Notícias" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

const POR_PAGINA = 20;

function rotuloDoDia(iso: string, hoje: string, ontem: string): string {
  if (iso === hoje) return "Hoje";
  if (iso === ontem) return "Ontem";
  return dataIsoParaBr(iso);
}

function agruparPorDia(itens: readonly NoticiaVista[], agora: Date): { dia: string; itens: NoticiaVista[] }[] {
  const hoje = dataLocalIso(agora);
  const ontem = dataLocalIso(new Date(agora.getTime() - 86_400_000));
  const grupos: { dia: string; itens: NoticiaVista[] }[] = [];
  for (const item of itens) {
    const d = lerInstante(item.noticia.publicado_em);
    const rotulo = d ? rotuloDoDia(dataLocalIso(d), hoje, ontem) : "Sem data";
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === rotulo) ultimo.itens.push(item);
    else grupos.push({ dia: rotulo, itens: [item] });
  }
  return grupos;
}

/** Noticias (H-17): so metadados, atribuicao, rotulos de conteudo e filtros por GET. */
export default async function PaginaNoticias({ searchParams }: { searchParams: Busca }) {
  await exigirRota("/");
  const filtros = lerFiltrosNoticias(await searchParams);
  const supabase = await criarClienteServidor();
  const agora = await agoraDaRequisicao();
  const papel = await obterPapel();
  const titular = papel === "titular";

  const [mercado, lista, ultimaColeta] = await Promise.all([carregarMercado(supabase, agora), lerLista(supabase), lerUltimaColetaDeNoticias(supabase)]);
  const subtitulo = mercado.linha ? <AtualizacaoMercado linha={mercado.linha} titular={titular} /> : undefined;
  const meusIds = lista ? idsDeAtivos(lista) : [];
  const temAtivos = meusIds.length > 0;
  const escopo: "meus" | "todas" = filtros.escopo ?? (temAtivos ? "meus" : "todas");

  // Ativo escolhido (qualquer ativo do catalogo; o link "Ver todas" do detalhe pode trazer um que nao e do membro).
  const ativoEscolhido = filtros.ativo ? await lerAtivoPorCodigo(supabase, filtros.ativo) : null;
  const ativoIds: string[] | null = ativoEscolhido?.ok ? [ativoEscolhido.ativo.id] : escopo === "meus" && temAtivos ? meusIds : null;
  const codigosDoSelect = [...new Set([...(lista ?? []).map((l) => l.codigo), ...(ativoEscolhido?.ok ? [ativoEscolhido.ativo.codigo] : [])])].sort();

  const pagina = await lerNoticias(supabase, {
    ativoIds,
    desde: new Date(agora.getTime() - horasDoPeriodo(filtros.periodo) * 3_600_000),
    ate: agora,
    fontes: idsDaFonte(filtros.fonte),
    antes: filtros.antes,
    limite: POR_PAGINA,
  });

  const fontesDeNoticias = mercado.fontes.filter((f) => FONTES_NOTICIAS.includes(f.id));
  const ligadas = fontesDeNoticias.filter((f) => f.habilitada && f.termos_revisados);
  const periodoAtual = PERIODOS_NOTICIAS.find((p) => p.valor === filtros.periodo);
  const tomHabilitado = pagina?.itens.some((i) => i.tom !== null) ?? false;

  const resumoFiltros = `${escopo === "meus" ? "meus ativos" : "todas"}, ${periodoAtual?.rotulo ?? "72 horas"}`;
  const valoresForm = { valores: filtros, escopoEfetivo: escopo, codigos: codigosDoSelect };

  // Fontes ligadas com a ultima coleta alem do limiar DA FONTE (GDELT 6 h; CVM IPE, semanal, 10 dias): aviso no topo.
  const foraDoAr = ligadas
    .map((f) => ({ f, coleta: lerInstante(ultimaColeta?.get(f.id)) }))
    .filter((x): x is { f: (typeof ligadas)[number]; coleta: Date } => x.coleta !== null && minutosEntre(x.coleta, agora) > limiteForaDoArMin(x.f.id));

  const grupos = pagina ? agruparPorDia(pagina.itens, agora) : [];
  const ultimo = pagina?.itens[pagina.itens.length - 1];
  const haGdelt = pagina?.itens.some((i) => i.noticia.fonte_id === "gdelt") ?? false;
  const gdelt = mercado.fontesPorId.get("gdelt");

  return (
    <Pagina titulo="Notícias" atual="noticias" subtitulo={subtitulo} semAviso>
      <Aviso forma="compacto" />
      <p className="flex items-start gap-2.5 rounded-md border border-border bg-surface px-3.5 py-2.5 text-[0.8125rem] text-fg-muted">
        <Info {...ICONE_PEQUENO} className="mt-px shrink-0 text-info" />
        <span>
          A ligação das notícias a ativos é automática e pode errar. Não é recomendação de investimento. O PLUTOS mostra só título, veículo, data e um resumo próprio. Para ler a matéria, abra o link.
        </span>
      </p>

      <details className="rounded-md border border-border bg-surface">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-medium">Como ler os rótulos</summary>
        <ul className="flex flex-col gap-2 px-4 pb-3 text-sm">
          <li className="flex flex-wrap items-center gap-2">
            <RotuloConteudoPilula rotulo="Fato oficial" /> documento protocolado pela própria empresa na CVM ou na SEC.
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <RotuloConteudoPilula rotulo="Notícia" /> reportagem de um veículo; a ligação ao ativo é automática.
          </li>
          <li className="flex flex-wrap items-center gap-2">
            <RotuloConteudoPilula rotulo="Opinião" /> texto identificado como coluna ou análise do veículo, não é fato verificado pelo PLUTOS.
          </li>
        </ul>
      </details>

      {!temAtivos && filtros.escopo === null ? (
        <p className="text-sm text-fg-muted">Você ainda não tem ativos na carteira nem na lista. Mostrando notícias gerais do mercado.</p>
      ) : null}

      {/* Celular: filtros recolhidos, com o estado atual no resumo. Desktop: sempre abertos. */}
      <section aria-label="Filtros das notícias" className="rounded-lg border border-border bg-surface shadow-card">
        <details className="sm:hidden">
          <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-semibold">Filtros ({resumoFiltros})</summary>
          <div className="px-4 pb-4">
            <FiltrosNoticiasForm prefixo="m" {...valoresForm} />
          </div>
        </details>
        <div className="hidden p-5 sm:block">
          <FiltrosNoticiasForm prefixo="d" {...valoresForm} />
        </div>
      </section>

      {foraDoAr.map(({ f, coleta }) => (
        <p key={f.id} className="flex items-start gap-2.5 rounded-md border border-warn-line bg-warn-bg px-3.5 py-2.5 text-[0.8125rem] text-warn">
          <Clock {...ICONE_PEQUENO} className="mt-px shrink-0" />
          <span>
            O PLUTOS não conseguiu atualizar as notícias do {f.nome}. Mostrando as coletadas até as {formatarHora(coleta)}.{" "}
            {titular ? (
              <Link href="/status" className="font-medium underline underline-offset-2">
                Ver o status das fontes
              </Link>
            ) : null}
          </span>
        </p>
      ))}

      {pagina === null ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Mensagem tipo="erro">Não foi possível carregar as notícias. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
          </div>
          <Link href={`/noticias${consultaDosFiltros(filtros)}`} className={classesBotao("secundario")}>
            Tentar de novo
          </Link>
        </div>
      ) : ligadas.length === 0 ? (
        <section aria-labelledby="titulo-sem-fonte" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-6 shadow-card">
          <h2 id="titulo-sem-fonte" className="text-lg font-semibold">
            Nenhuma fonte de notícias está ligada
          </h2>
          <p className="text-fg-muted">
            Nenhuma fonte de notícias está ligada neste computador.{" "}
            {titular ? (
              <>
                Ligue uma fonte depois de revisar os termos. Veja o{" "}
                <Link href="/status" className="text-link underline underline-offset-2">
                  Status das fontes
                </Link>
                .
              </>
            ) : (
              "Avise o titular."
            )}
          </p>
        </section>
      ) : pagina.itens.length === 0 && !filtros.antes && (ultimaColeta?.size ?? 0) === 0 ? (
        <section aria-labelledby="titulo-nada-coletado" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-6 shadow-card">
          <h2 id="titulo-nada-coletado" className="text-lg font-semibold">
            As notícias ainda não foram coletadas
          </h2>
          <p className="text-fg-muted">As notícias ainda não foram coletadas. A primeira coleta roda quando o computador estiver ligado.</p>
        </section>
      ) : pagina.itens.length === 0 ? (
        <section aria-labelledby="titulo-vazio" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-6 shadow-card">
          <h2 id="titulo-vazio" className="text-lg font-semibold">
            Nenhuma notícia encontrada
          </h2>
          <p className="text-fg-muted">
            Nenhuma notícia nos últimos {periodoAtual?.extenso ?? "3 dias"} para os filtros escolhidos. Isso não significa que nada aconteceu: o PLUTOS só vê as fontes listadas em Fontes e avisos.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {filtros.periodo !== "30d" ? (
              <Link href={`/noticias${consultaDosFiltros({ ...filtros, antes: null }, { periodo: "30d" })}`} className={classesBotao("primario")}>
                Ampliar para 30 dias
              </Link>
            ) : null}
            <Link href="/noticias" className={classesBotao("secundario")}>
              Limpar filtros
            </Link>
            <Link href="/fontes-e-avisos" aria-label="Fontes e avisos: o que o PLUTOS consulta" className="inline-flex min-h-11 items-center text-link underline underline-offset-2">
              Fontes e avisos
            </Link>
          </div>
        </section>
      ) : (
        <>
          {grupos.map((g) => (
            <section key={g.dia} aria-labelledby={`dia-${g.dia.replace(/[^a-z0-9]/gi, "-")}`} className="flex flex-col gap-3">
              <h2 id={`dia-${g.dia.replace(/[^a-z0-9]/gi, "-")}`} className="text-[1.0625rem] font-semibold">
                {g.dia}
              </h2>
              <ul aria-label={`Notícias de ${g.dia}`} className="grid gap-3 lg:grid-cols-2">
                {g.itens.map((item) => (
                  <li key={item.noticia.id}>
                    <CartaoNoticia
                      item={item}
                      agora={agora}
                      nomeFonte={mercado.fontesPorId.get(item.noticia.fonte_id)?.nome ?? item.noticia.fonte_id}
                      tomHabilitado={tomHabilitado}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {pagina.temMais && ultimo ? (
            <p>
              <Link
                href={`/noticias${consultaDosFiltros(filtros, { antes: ultimo.noticia.publicado_em })}`}
                className={classesBotao("secundario")}
              >
                Ver notícias anteriores
              </Link>
            </p>
          ) : null}
        </>
      )}

      <details className="rounded-md border border-border bg-surface">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 text-sm font-medium">Fontes desta lista</summary>
        <ul className="flex flex-col gap-2 px-4 pb-3 text-sm">
          {fontesDeNoticias.map((f) => {
            const coleta = lerInstante(ultimaColeta?.get(f.id));
            const e = estadoDaFonte(
              {
                id: f.id,
                habilitada: f.habilitada && f.termos_revisados,
                termosRevisados: f.termos_revisados,
                requerChave: f.requer_chave,
                cobertura: f.cobertura,
                ultimaOk: coleta,
                ultima: null,
                nCobertos: null,
              },
              mercado.contexto?.ctx ?? { agora, dataLocal: dataLocalIso(agora), pregaoAbertoAgora: false, ultimoPregaoConcluido: null, fechados: new Set() },
            );
            const texto =
              e.estado === "desligada"
                ? `${f.nome} · Desligada`
                : !coleta
                  ? `${f.nome} · Ainda sem coleta`
                  : e.estado === "atrasada"
                    ? `Atrasado: última coleta às ${formatarHora(coleta)} (${formatarIdade(minutosEntre(coleta, agora))}) · ${f.nome}`
                    : `${f.nome} · coletado às ${formatarHora(coleta)} (${formatarIdade(minutosEntre(coleta, agora))})`;
            return (
              <li key={f.id}>
                <SeloMercado selo={{ estado: e.estado, tom: e.estado === "desligada" || !coleta ? "neutro" : e.tom, forte: false, texto }} />
              </li>
            );
          })}
        </ul>
      </details>

      <div className="flex flex-col gap-1 text-xs text-fg-muted">
        {haGdelt ? (
          <p>
            Notícias localizadas com o apoio do{" "}
            {gdelt?.url_termos?.startsWith("https://") ? (
              <a href={gdelt.url_termos} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="text-link underline underline-offset-2">
                GDELT Project<span className="sr-only"> (abre em nova aba)</span>
              </a>
            ) : (
              "GDELT Project"
            )}
            .
          </p>
        ) : null}
        <p>
          Títulos e links pertencem aos veículos indicados.{" "}
          <Link href="/fontes-e-avisos" aria-label="Fontes e avisos: atribuições das fontes" className="text-link underline underline-offset-2">
            Fontes e avisos
          </Link>
        </p>
      </div>
    </Pagina>
  );
}
