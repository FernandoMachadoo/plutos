import { CirclePlus, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DistribuicaoClasses, EstadoVazio, ResumoHero, TabelaPosicoes } from "@/components/carteira/painel";
import { Pagina } from "@/components/layout/pagina";
import { AtualizacaoMercado } from "@/components/mercado/atualizacao-mercado";
import { Mensagem } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { lerOrdenacao, totalDoResumo } from "@/modules/carteira/painel";
import { lerPainel } from "@/modules/carteira/servicos";
import { selosDasPosicoes } from "@/modules/mercado/carteira";
import { carregarMercado, type MercadoDaPagina } from "@/modules/mercado/pagina";
import { agoraDaRequisicao } from "@/server/relogio";
import { exigirRota, obterPapel } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Carteira" };

type Busca = Promise<Record<string, string | string[] | undefined>>;

/** Painel da carteira (H-08). Totais e distribuicao vem do servidor (resumo_carteira). */
export default async function PaginaCarteira({ searchParams }: { searchParams: Busca }) {
  await exigirRota("/");
  const busca = await searchParams;
  const { ordem, dir } = lerOrdenacao(busca.ordem, busca.dir);
  const supabase = await criarClienteServidor();
  const agora = await agoraDaRequisicao();
  const [resultado, mercado, papel] = await Promise.all([lerPainel(supabase), carregarMercado(supabase, agora), obterPapel()]);
  const titular = papel === "titular";

  const acoes = (
    <>
      <Link href="/carteira/importar" className={classesBotao("secundario", "flex-1 sm:flex-none")}>
        <Upload {...ICONE_PEQUENO} />
        Importar planilha (CSV)
      </Link>
      <Link href="/carteira/novo" className={classesBotao("primario", "flex-1 sm:flex-none")}>
        <CirclePlus {...ICONE_PEQUENO} />
        Adicionar ativo
      </Link>
    </>
  );

  return (
    <Pagina
      titulo="Carteira"
      atual="carteira"
      acoes={acoes}
      subtitulo={mercado.linha ? <AtualizacaoMercado linha={mercado.linha} titular={titular} /> : undefined}
    >
      {busca.salvo ? <Mensagem tipo="info">Lançamento salvo.</Mensagem> : null}
      {busca.apagado ? <Mensagem tipo="info">Posição apagada.</Mensagem> : null}
      {!resultado.ok ? (
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <Mensagem tipo="erro">Não foi possível carregar a carteira. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
          </div>
          <Link href="/carteira" className={classesBotao("secundario")}>
            Tentar de novo
          </Link>
        </div>
      ) : (
        <Conteudo painel={resultado.painel} ordem={ordem} dir={dir} mercado={mercado} titular={titular} />
      )}
    </Pagina>
  );
}

function Conteudo({
  painel,
  ordem,
  dir,
  mercado,
  titular,
}: {
  mercado: MercadoDaPagina;
  titular: boolean;
  painel: Extract<Awaited<ReturnType<typeof lerPainel>>, { ok: true }>["painel"];
  ordem: ReturnType<typeof lerOrdenacao>["ordem"];
  dir: ReturnType<typeof lerOrdenacao>["dir"];
}) {
  const total = totalDoResumo(painel.resumo);
  if (!total || (total.n_posicoes === 0 && painel.posicoes.every((p) => !p.encerrada))) return <EstadoVazio />;
  const haEstimativa = painel.posicoes.some((p) => !p.encerrada && p.fonte_valor === "curva" && p.estimativa);
  const { selos, nAtrasadas } = mercado.contexto
    ? selosDasPosicoes(painel.posicoes, mercado.fontesPorId, mercado.contexto.ctx)
    : { selos: {}, nAtrasadas: 0 };
  return (
    <>
      <ResumoHero total={total} haEstimativa={haEstimativa} nCotacaoAtrasada={nAtrasadas} titular={titular}>
        <DistribuicaoClasses resumo={painel.resumo} />
      </ResumoHero>
      <TabelaPosicoes posicoes={painel.posicoes} resumo={painel.resumo} ordem={ordem} dir={dir} selos={selos} />
    </>
  );
}
