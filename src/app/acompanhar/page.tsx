import { Clock, Eye, Info } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/layout/pagina";
import { AtualizacaoMercado } from "@/components/mercado/atualizacao-mercado";
import { TabelaAcompanhamento } from "@/components/mercado/acompanhamento";
import { FormAcompanhar } from "@/components/mercado/form-acompanhar";
import { MedidorUso } from "@/components/mercado/medidor-uso";
import { Mensagem } from "@/components/ui/aviso";
import { Botao, classesBotao } from "@/components/ui/botao";
import { ICONE, ICONE_PEQUENO } from "@/components/ui/icones";
import { formatarParticipacao } from "@/domain/carteira/formato";
import { acompanharAcao, desfazerAcao } from "@/modules/mercado/acoes";
import { ehCodigoValido } from "@/modules/mercado/acompanhar";
import { MSG_LISTA } from "@/modules/mercado/mensagens";
import { carregarMercado } from "@/modules/mercado/pagina";
import { lerLista, lerUsoCota, lerUsoLista } from "@/modules/mercado/servicos";
import { CLASSES_ATIVO } from "@/modules/mercado/tipos";
import {
  coberturaB3,
  cotaDaFonteDeCotacao,
  lerOrdemLista,
  montarLinhaLista,
  type CoberturaB3,
} from "@/modules/mercado/visao";
import { agoraDaRequisicao } from "@/server/relogio";
import { exigirRota, obterPapel } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Lista de acompanhamento" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

function NotaCobertura({ cobertura }: { cobertura: CoberturaB3 }) {
  const texto =
    cobertura.tipo === "ampla"
      ? "A cotação automática cobre os ativos da B3 disponíveis na fonte."
      : cobertura.tipo === "restrita"
        ? `Neste computador, a cotação automática cobre ${cobertura.codigos.length} ${cobertura.codigos.length === 1 ? "ativo" : "ativos"}: ${listaTexto(cobertura.codigos)}. Para os demais, o valor vem do preço que você informar. As notícias não dependem disso.`
        : "Neste computador ainda não há cotação automática de ações, FIIs, ETFs e BDRs. O valor vem do preço que você informar. As notícias não dependem disso.";
  return (
    <p className="flex items-start gap-2.5 rounded-md border border-border bg-surface px-3.5 py-2.5 text-[0.8125rem] text-fg-muted">
      <Info {...ICONE_PEQUENO} className="mt-px shrink-0 text-info" />
      <span>{texto}</span>
    </p>
  );
}

function listaTexto(itens: readonly string[]): string {
  if (itens.length <= 1) return itens.join("");
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** Lista de acompanhamento (H-19). Privada do membro: quem le e o banco (RLS) pelas funcoes minha_lista_*. */
export default async function PaginaAcompanhar({ searchParams }: { searchParams: Busca }) {
  await exigirRota("/");
  const busca = await searchParams;
  const { ordem, dir } = lerOrdemLista(busca.ordem, busca.dir);
  const supabase = await criarClienteServidor();
  const agora = await agoraDaRequisicao();
  const papel = await obterPapel();
  const titular = papel === "titular";

  const [lista, uso, mercado, cotas] = await Promise.all([
    lerLista(supabase),
    lerUsoLista(supabase),
    carregarMercado(supabase, agora),
    titular ? lerUsoCota(supabase, agora) : Promise.resolve(null),
  ]);

  const subtitulo = mercado.linha ? <AtualizacaoMercado linha={mercado.linha} titular={titular} /> : undefined;
  if (!lista || !uso || !mercado.contexto) {
    return (
      <Pagina titulo="Lista de acompanhamento" atual="acompanhar" subtitulo={subtitulo}>
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Mensagem tipo="erro">{MSG_LISTA.erroCarga}</Mensagem>
          </div>
          <Link href="/acompanhar" className={classesBotao("secundario")}>
            Tentar de novo
          </Link>
        </div>
      </Pagina>
    );
  }

  const linhas = lista.map((l) => montarLinhaLista(l, mercado.fontesPorId, mercado.contexto!.ctx));
  const cobertura = coberturaB3(mercado.fontes);
  const cota = cotas ? cotaDaFonteDeCotacao(mercado.fontes, cotas) : null;
  const limiteAtingido = uso.adicionados >= uso.limite;
  const pct = uso.limite > 0 ? (uso.adicionados / uso.limite) * 100 : 0;

  const removido = um(busca.removido);
  const classeRemovida = um(busca.classe);
  const voltou = um(busca.voltou);
  const podeDesfazer = removido && ehCodigoValido(removido) && classeRemovida && (CLASSES_ATIVO as readonly string[]).includes(classeRemovida);

  return (
    <Pagina titulo="Lista de acompanhamento" atual="acompanhar" subtitulo={subtitulo}>
      <NotaCobertura cobertura={cobertura} />

      {podeDesfazer ? (
        <Mensagem tipo="info">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{MSG_LISTA.removido(removido)}</span>
            <form action={desfazerAcao}>
              <input type="hidden" name="codigo" value={removido} />
              <input type="hidden" name="classe" value={classeRemovida} />
              <Botao type="submit" variante="secundario">
                Desfazer
              </Botao>
            </form>
          </div>
        </Mensagem>
      ) : null}
      {voltou && ehCodigoValido(voltou) ? <Mensagem tipo="info">{MSG_LISTA.voltou(voltou)}</Mensagem> : null}
      {um(busca.erro) === "desfazer" ? <Mensagem tipo="erro">Não foi possível desfazer. Adicione o ativo de novo pelo campo abaixo.</Mensagem> : null}

      {limiteAtingido ? <Mensagem tipo="info">{MSG_LISTA.limite(uso.limite)}</Mensagem> : null}
      {cota && cota.pct >= 90 ? (
        <p className="flex items-start gap-2.5 rounded-md border border-warn-line bg-warn-bg px-3.5 py-2.5 text-[0.8125rem] text-warn">
          <Clock {...ICONE_PEQUENO} className="mt-px shrink-0" />
          <span>
            A cota mensal da fonte está quase no fim. Os ativos que você só acompanha passam a ser atualizados uma vez por dia. Os da sua carteira continuam com a frequência normal.
          </span>
        </p>
      ) : null}

      <section aria-labelledby="titulo-acompanhar" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card">
        <h2 id="titulo-acompanhar" className="text-[1.0625rem] font-semibold">
          Acompanhar um ativo
        </h2>
        <FormAcompanhar acao={acompanharAcao} bloqueado={limiteAtingido} />
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <MedidorUso
            nome="Ativos adicionados por você"
            usado={uso.adicionados}
            limite={uso.limite}
            pct={pct}
            texto={`${uso.adicionados} de ${uso.limite} ativos adicionados por você`}
          />
          <p className="text-[0.8125rem] text-fg-muted">
            Ativos da carteira ({uso.da_carteira}) ficam na lista sem ocupar vaga.
          </p>
          <details className="text-sm">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium text-link">Por que há um limite?</summary>
            <p className="pb-2 text-fg-muted">
              As fontes gratuitas de cotação permitem um número limitado de consultas por mês. O limite evita que a lista gaste a cota que a sua carteira precisa.
            </p>
          </details>
          {cota ? (
            <p className="text-sm text-fg-muted">
              Consultas da {cota.nome} {cota.periodo === "mes" ? "neste mês" : "hoje"}: {cota.usado.toLocaleString("pt-BR")} de {cota.limite.toLocaleString("pt-BR")} (
              {formatarParticipacao(cota.pctTexto)}){" "}
              <Link href="/status" aria-label="Status das fontes: ver o uso da cota" className="font-medium text-link underline underline-offset-2">
                Status das fontes
              </Link>
            </p>
          ) : null}
        </div>
      </section>

      {linhas.length === 0 ? (
        <section
          aria-labelledby="titulo-vazio"
          className="mx-auto flex w-full max-w-xl flex-col items-center gap-4 rounded-xl border border-border bg-surface p-8 text-center shadow-card"
        >
          <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-selected text-primary">
            <Eye {...ICONE} size={26} />
          </span>
          <h2 id="titulo-vazio" className="text-lg font-semibold">
            Você ainda não acompanha nenhum ativo
          </h2>
          <p className="text-fg-muted">Digite o código de um ativo para vê-lo aqui. O campo está acima.</p>
        </section>
      ) : (
        <TabelaAcompanhamento linhas={linhas} ordem={ordem} dir={dir} />
      )}
    </Pagina>
  );
}
