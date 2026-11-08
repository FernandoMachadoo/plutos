import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlocoRendaFixa, CabecalhoInstrumento, Fato, PrecosManuais, TabelaLancamentos, type PontoCurva } from "@/components/carteira/detalhe";
import { ConfirmarExclusao } from "@/components/carteira/confirmar-exclusao";
import { FormPrecoManual } from "@/components/carteira/form-preco-manual";
import { ResultadoPilula, SeloValor } from "@/components/carteira/painel";
import { Pagina } from "@/components/layout/pagina";
import { Mensagem } from "@/components/ui/aviso";
import { Dinheiro } from "@/components/ui/dinheiro";
import { ehRendaFixa } from "@/domain/carteira/classes";
import { datasDaCurva } from "@/domain/carteira/curva";
import { formatarMoeda, formatarPrecoUnitario, formatarQuantidade } from "@/domain/carteira/formato";
import { apagarPosicaoAcao, salvarPrecoManualAcao } from "@/modules/carteira/acoes";
import { lerDetalhe, lerValorRendaFixa } from "@/modules/carteira/servicos";
import { exigirRota } from "@/server/sessao";
import { criarClienteServidor } from "@/server/supabase";

export const metadata: Metadata = { title: "Detalhe do ativo" };

/** Detalhe de um ativo: posicao, lancamentos, preco manual e, na renda fixa, a curva (H-10). */
export default async function PaginaDetalhe({ params }: { params: Promise<{ id: string }> }) {
  await exigirRota("/");
  const { id } = await params;
  const supabase = await criarClienteServidor();
  const r = await lerDetalhe(supabase, id);
  if (!r.ok && r.motivo === "nao-encontrado") notFound();
  if (!r.ok) {
    return (
      <Pagina titulo="Detalhe do ativo" atual="carteira" voltar={{ href: "/carteira", rotulo: "Carteira" }}>
        <Mensagem tipo="erro">Não foi possível carregar este ativo. Tente de novo. Se o problema continuar, avise o titular.</Mensagem>
      </Pagina>
    );
  }
  const { instrumento, operacoes, totalOperacoes, precos, posicao } = r.detalhe;
  const rf = ehRendaFixa(instrumento.classe);

  let atual = null;
  let curva: PontoCurva[] = [];
  if (rf) {
    atual = await lerValorRendaFixa(supabase, instrumento.id);
    const primeira = operacoes[0]?.data_operacao;
    if (atual && primeira) {
      const datas = datasDaCurva(primeira, atual.data_calculo);
      curva = await Promise.all(datas.map(async (data) => ({ data, valor: await lerValorRendaFixa(supabase, instrumento.id, data) })));
    }
  }

  return (
    <Pagina
      titulo={instrumento.codigo}
      atual="carteira"
      voltar={{ href: "/carteira", rotulo: "Carteira" }}
      subtitulo={<CabecalhoInstrumento instrumento={instrumento} />}
    >

      {posicao && !posicao.encerrada ? (
        <section aria-labelledby="titulo-posicao" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card">
          <h2 id="titulo-posicao" className="text-[1.0625rem] font-semibold">Posição</h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-4xl font-[650] leading-none tracking-[-0.025em]">
              <Dinheiro valor={posicao.valor_atual} />
            </p>
            <SeloValor posicao={posicao} />
          </div>
          <div>
            <ResultadoPilula valor={posicao.resultado} pct={posicao.resultado_pct} />
          </div>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 border-t border-border pt-4 sm:grid-cols-3">
            {rf ? null : <Fato titulo="Quantidade">{formatarQuantidade(posicao.quantidade)}</Fato>}
            {rf ? null : <Fato titulo="Preço médio">{formatarPrecoUnitario(posicao.preco_medio)}</Fato>}
            <Fato titulo="Custo">{formatarMoeda(posicao.custo)}</Fato>
          </dl>
        </section>
      ) : null}

      {rf ? (
        <section aria-labelledby="titulo-rf" className="flex flex-col gap-3">
          <h2 id="titulo-rf" className="text-[1.0625rem] font-semibold">Valor na curva</h2>
          <BlocoRendaFixa instrumento={instrumento} atual={atual} curva={curva} />
        </section>
      ) : (
        <section aria-labelledby="titulo-preco" className="flex flex-col gap-3">
          <h2 id="titulo-preco" className="text-[1.0625rem] font-semibold">Preço informado por você</h2>
          <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card">
              <p className="text-fg-muted">
                O PLUTOS ainda não tem cotações automáticas. Informe o preço por unidade e a data para o ativo entrar nos totais. Informar a mesma data de novo atualiza o preço.
              </p>
              <FormPrecoManual acao={salvarPrecoManualAcao} instrumentoId={instrumento.id} unidade={instrumento.classe === "fundo" ? "da cota" : "por unidade"} />
            </div>
            <PrecosManuais precos={precos} />
          </div>
        </section>
      )}

      <section aria-labelledby="titulo-lanc" className="flex flex-col gap-3">
        <h2 id="titulo-lanc" className="text-[1.0625rem] font-semibold">Lançamentos</h2>
        <TabelaLancamentos operacoes={operacoes} codigo={instrumento.codigo} total={totalOperacoes} />
      </section>

      <section
        aria-labelledby="titulo-excluir"
        className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-1">
          <h2 id="titulo-excluir" className="text-[1.0625rem] font-semibold">Excluir este ativo</h2>
          <p className="text-fg-muted">Apaga os lançamentos e os preços deste ativo. Não é possível desfazer.</p>
        </div>
        <ConfirmarExclusao
          acao={apagarPosicaoAcao}
          id={instrumento.id}
          rotulo="Excluir ativo da carteira"
          contexto={instrumento.codigo}
          rotuloConfirmar="Excluir"
          pergunta={`Excluir ${instrumento.codigo} da carteira? Os lançamentos e os preços deste ativo serão apagados. Não é possível desfazer.`}
        />
      </section>
    </Pagina>
  );
}
