import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/layout/pagina";
import { MedidorUso } from "@/components/mercado/medidor-uso";
import { SeloMercado } from "@/components/mercado/selo-mercado";
import { Mensagem } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { formatarParticipacao } from "@/domain/carteira/formato";
import { formatarDataHora, formatarDataHoraCurta, formatarIdade } from "@/domain/mercado/formato";
import { carregarMercado } from "@/modules/mercado/pagina";
import { lerUsoCota } from "@/modules/mercado/servicos";
import { lerExecucoes, montarStatus, ROTULO_RESULTADO, type CotaVista, type LinhaStatus } from "@/modules/mercado/status";
import { agoraDaRequisicao } from "@/server/relogio";
import { exigirRota, obterPapel } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Status das fontes" };

const TITULO = "text-[1.0625rem] font-semibold";
const CARTAO = "rounded-lg border border-border bg-surface shadow-card";

function textoCota(c: CotaVista): string {
  return `${c.usado.toLocaleString("pt-BR")} de ${c.limite.toLocaleString("pt-BR")} consultas ${c.periodo === "mes" ? "neste mês" : "hoje"} (${formatarParticipacao(c.pctTexto)})`;
}

function UsoDoLimite({ l }: { l: LinhaStatus }) {
  const c = l.cota;
  if (!c) {
    return (
      <span className="text-fg-muted">
        {l.fonte.id === "gdelt"
          ? "Sem limite documentado; o PLUTOS faz no máximo 1 consulta a cada 10 s"
          : l.fonte.habilitada
            ? "Sem limite conhecido"
            : "—"}
      </span>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <MedidorUso nome={`Uso da cota da ${l.fonte.nome}`} usado={c.usado} limite={c.limite} pct={c.pct} texto={textoCota(c)} />
      {c.pct >= 90 ? (
        <p className="text-[0.8125rem] font-semibold text-warn">Acima de 90% da cota: a lista de acompanhamento passa a ser atualizada uma vez por dia.</p>
      ) : c.pct >= 70 ? (
        <p className="text-[0.8125rem] text-warn">Acima de 70% da cota. O alerta foi registrado.</p>
      ) : null}
    </div>
  );
}

function nomeDaLinha(l: LinhaStatus): string {
  return l.fonte.funcao ? `${l.fonte.nome}: ${l.fonte.funcao}` : l.fonte.nome;
}

function Observacao({ l }: { l: LinhaStatus }) {
  const falha = l.estado.estado === "falhou" ? l.execucoes.find((e) => e.status === "falha") : undefined;
  return (
    <>
      {l.estado.observacao ? <span className="block text-[0.8125rem] text-fg-muted">{l.estado.observacao}</span> : null}
      {/* erro_resumo e texto de terceiros: so texto, sem link nem HTML (SEG-60). O React escapa. */}
      {falha?.erro_resumo ? <span className="block text-[0.8125rem] text-fg-muted">“{falha.erro_resumo}”</span> : null}
    </>
  );
}

function LinkTermos({ l }: { l: LinhaStatus }) {
  return (
    <Link
      href={`/fontes-e-avisos#fonte-${l.fonte.id}`}
      aria-label={`Termos e atribuição: ${l.fonte.nome}`}
      className="inline-flex min-h-11 items-center text-link underline underline-offset-2"
    >
      Termos e atribuição
    </Link>
  );
}

function ListaExecucoes({ l }: { l: LinhaStatus }) {
  if (l.execucoes.length === 0) return null;
  return (
    <details className={`${CARTAO} text-sm`}>
      <summary className="flex min-h-11 cursor-pointer items-center px-4 py-2 font-medium">Últimas execuções de {nomeDaLinha(l)}</summary>
      <div className="relative overflow-x-auto px-4 pb-4">
        <table className="w-full min-w-[34rem] border-collapse text-left">
          <caption className="sr-only">Últimas {l.execucoes.length} execuções de {nomeDaLinha(l)}</caption>
          <thead>
            <tr className="border-b border-border text-xs font-semibold text-fg-muted">
              <th scope="col" className="py-2 pr-3">Início</th>
              <th scope="col" className="px-3 py-2">Resultado</th>
              <th scope="col" className="px-3 py-2 text-right">Itens</th>
              <th scope="col" className="px-3 py-2 text-right">Requisições</th>
              <th scope="col" className="py-2 pl-3">Observação</th>
            </tr>
          </thead>
          <tbody>
            {l.execucoes.map((e) => (
              <tr key={e.id} className="border-t border-border align-top first:border-t-0">
                <th scope="row" className="num py-2 pr-3 text-left font-normal">{formatarDataHoraCurta(new Date(e.inicio))}</th>
                <td className="px-3 py-2">{ROTULO_RESULTADO[e.status]}</td>
                <td className="num px-3 py-2 text-right">{e.itens}</td>
                <td className="num px-3 py-2 text-right">{e.requisicoes}</td>
                <td className="py-2 pl-3 text-fg-muted">{e.erro_resumo ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Status das fontes e dos limites (H-28). Area do titular: para os demais a pagina so diz isso e nao le nada operacional. */
export default async function PaginaStatus() {
  await exigirRota("/");
  if ((await obterPapel()) !== "titular") {
    return (
      <Pagina titulo="Esta área é do titular.">
        <p>Você não precisa fazer nada. O PLUTOS mostra aqui o estado das coletas só para o titular do grupo.</p>
        <p>
          <Link href="/" className={classesBotao("secundario")}>
            Voltar ao Início
          </Link>
        </p>
      </Pagina>
    );
  }

  const supabase = await criarClienteServidor();
  const agora = await agoraDaRequisicao();
  const [mercado, execucoes, usos] = await Promise.all([carregarMercado(supabase, agora), lerExecucoes(supabase), lerUsoCota(supabase, agora)]);

  const subtitulo = (
    <span className="flex flex-wrap items-center gap-x-3">
      <span>Verificado agora (leitura do banco local). Este computador precisa estar ligado para o PLUTOS coletar dados.</span>
      <Link href="/fontes-e-avisos" aria-label="Fontes e avisos: termos e atribuições" className="inline-flex min-h-11 items-center text-sm font-medium text-link underline underline-offset-2">
        Fontes e avisos
      </Link>
    </span>
  );

  if (!mercado.contexto || !execucoes || !usos) {
    return (
      <Pagina titulo="Status das fontes" atual="status" subtitulo={subtitulo}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Mensagem tipo="erro">Não foi possível carregar o status das fontes. Tente de novo. Se o problema continuar, veja o registro do coletor neste computador.</Mensagem>
          </div>
          <Link href="/status" className={classesBotao("secundario")}>
            Tentar de novo
          </Link>
        </div>
      </Pagina>
    );
  }

  const s = montarStatus(mercado.fontes, execucoes, usos, mercado.contexto.ctx);
  const partes: string[] = [];
  if (s.resumo.atrasadas > 0) partes.push(`${s.resumo.atrasadas} ${s.resumo.atrasadas === 1 ? "atrasada" : "atrasadas"}`);
  if (s.resumo.falharam > 0) partes.push(`${s.resumo.falharam} ${s.resumo.falharam === 1 ? "falhou" : "falharam"}`);

  return (
    <Pagina titulo="Status das fontes" atual="status" subtitulo={subtitulo}>
      {s.semExecucoes ? (
        <Mensagem tipo="info">
          Nenhuma coleta foi registrada ainda. Rode o coletor neste computador (npm run coleta:tick) ou aguarde a tarefa agendada.
        </Mensagem>
      ) : null}

      <section aria-labelledby="titulo-resumo-status" className={`${CARTAO} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 p-5`}>
        <h2 id="titulo-resumo-status" className="sr-only">
          Resumo
        </h2>
        {s.resumo.atencao > 0 ? (
          <p className="font-semibold text-warn">
            {s.resumo.atencao} {s.resumo.atencao === 1 ? "fonte pede atenção" : "fontes pedem atenção"}: {partes.join(", ")}.
          </p>
        ) : (
          <p className="font-semibold">Todas as fontes ligadas estão em dia.</p>
        )}
        <p className="text-sm text-fg-muted">
          {s.resumo.emDia} em dia · {s.resumo.desligadas} {s.resumo.desligadas === 1 ? "desligada" : "desligadas"}
          {s.resumo.testes > 0 ? ` · ${s.resumo.testes} em modo de testes` : ""}
        </p>
      </section>

      <section aria-labelledby="titulo-coletor" className={`${CARTAO} flex flex-col gap-3 p-5`}>
        <h2 id="titulo-coletor" className={TITULO}>
          Coletor neste computador
        </h2>
        <p>
          {s.coletor.ultimaExecucao && s.coletor.idadeMin !== null
            ? `Última execução: ${formatarDataHora(s.coletor.ultimaExecucao)} (${formatarIdade(s.coletor.idadeMin)}). Esperado: a cada 15 minutos.`
            : "Nenhuma execução registrada."}
        </p>
        {s.coletor.estado ? (
          <SeloMercado
            selo={{
              estado: s.coletor.estado,
              tom: s.coletor.estado === "em_dia" ? "neutro" : "alerta",
              forte: false,
              texto: s.coletor.estado === "em_dia" ? "Em dia" : "Atrasado",
            }}
          />
        ) : null}
        <p className="text-sm text-fg-muted">
          Se o computador estiver desligado ou em repouso, a coleta para. Ao ligar, a próxima execução recupera os dias úteis sem dado (até 3 meses). Dias fora desse prazo ficam “sem dado”, nunca preenchidos.
        </p>
      </section>

      <section aria-labelledby="titulo-fontes-status" className="flex flex-col gap-3">
        <h2 id="titulo-fontes-status" className={TITULO}>
          Fontes
        </h2>

        {/* Celular: um cartao por fonte. */}
        <ul className="flex flex-col gap-3 sm:hidden">
          {s.linhas.map((l) => (
            <li key={l.fonte.id}>
              <article aria-labelledby={`f-${l.fonte.id}`} className={`${CARTAO} flex flex-col gap-2.5 p-4`}>
                <h3 id={`f-${l.fonte.id}`} className="font-semibold">
                  {nomeDaLinha(l)}
                </h3>
                <div>
                  <SeloMercado selo={{ estado: l.estado.estado, tom: l.estado.tom, forte: l.estado.forte, texto: l.estado.rotulo }} />
                  <Observacao l={l} />
                </div>
                <dl className="grid gap-1.5 text-sm">
                  <div>
                    <dt className="text-fg-muted">Última coleta</dt>
                    <dd className="num">{l.ultimaOk ? formatarDataHora(l.ultimaOk) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Idade</dt>
                    <dd>{l.idadeMin !== null ? formatarIdade(l.idadeMin) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted">Uso do limite</dt>
                    <dd>
                      <UsoDoLimite l={l} />
                    </dd>
                  </div>
                </dl>
                <LinkTermos l={l} />
                <ListaExecucoes l={l} />
              </article>
            </li>
          ))}
        </ul>

        {/* >= 720 px: tabela. */}
        <div className={`${CARTAO} relative hidden overflow-x-auto sm:block`}>
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">Estado de cada fonte de dados</caption>
            <thead>
              <tr className="border-b border-border bg-surface-muted text-xs font-semibold text-fg-muted">
                <th scope="col" className="px-4 py-2.5">Fonte</th>
                <th scope="col" className="px-4 py-2.5">Estado</th>
                <th scope="col" className="whitespace-nowrap px-4 py-2.5">Última coleta OK</th>
                <th scope="col" className="px-4 py-2.5">Idade</th>
                <th scope="col" className="px-4 py-2.5">Uso do limite</th>
                <th scope="col" className="px-4 py-2.5">Links</th>
              </tr>
            </thead>
            <tbody>
              {s.linhas.map((l) => (
                <tr key={l.fonte.id} className="border-t border-border align-top first:border-t-0">
                  <th scope="row" className="px-4 py-3 text-left font-medium">{nomeDaLinha(l)}</th>
                  <td className="px-4 py-3">
                    <SeloMercado selo={{ estado: l.estado.estado, tom: l.estado.tom, forte: l.estado.forte, texto: l.estado.rotulo }} />
                    <Observacao l={l} />
                  </td>
                  <td className="num px-4 py-3">{l.ultimaOk ? formatarDataHoraCurta(l.ultimaOk) : "—"}</td>
                  <td className="whitespace-nowrap px-4 py-3">{l.idadeMin !== null ? formatarIdade(l.idadeMin) : "—"}</td>
                  <td className="min-w-56 px-4 py-3">
                    <UsoDoLimite l={l} />
                  </td>
                  <td className="px-4 py-1">
                    <LinkTermos l={l} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="hidden flex-col gap-3 sm:flex">
          {s.linhas.map((l) => (
            <ListaExecucoes key={l.fonte.id} l={l} />
          ))}
        </div>
      </section>
    </Pagina>
  );
}
