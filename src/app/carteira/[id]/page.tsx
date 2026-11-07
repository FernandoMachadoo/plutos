import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BlocoRendaFixa, CabecalhoInstrumento, PrecosManuais, TabelaLancamentos, type PontoCurva } from "@/components/carteira/detalhe";
import { ConfirmarExclusao } from "@/components/carteira/confirmar-exclusao";
import { FormPrecoManual } from "@/components/carteira/form-preco-manual";
import { SeloValor, Resultado } from "@/components/carteira/painel";
import { Pagina } from "@/components/layout/pagina";
import { Mensagem } from "@/components/ui/aviso";
import { ehRendaFixa } from "@/domain/carteira/classes";
import { datasDaCurva } from "@/domain/carteira/curva";
import { formatarMoeda } from "@/domain/carteira/formato";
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
      <Pagina titulo="Detalhe do ativo" atual="carteira">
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
    <Pagina titulo={instrumento.codigo} atual="carteira">
      <CabecalhoInstrumento instrumento={instrumento} />

      {posicao && !posicao.encerrada ? (
        <section aria-labelledby="titulo-posicao" className="flex flex-col gap-2">
          <h2 id="titulo-posicao" className="text-lg font-semibold">Posição</h2>
          <p className="text-xl font-semibold tabular-nums">{formatarMoeda(posicao.valor_atual)}</p>
          <SeloValor posicao={posicao} />
          <p>
            Resultado: <Resultado valor={posicao.resultado} pct={posicao.resultado_pct} />
          </p>
        </section>
      ) : null}

      {rf ? (
        <section aria-labelledby="titulo-rf" className="flex flex-col gap-3">
          <h2 id="titulo-rf" className="text-lg font-semibold">Valor na curva</h2>
          <BlocoRendaFixa instrumento={instrumento} atual={atual} curva={curva} />
        </section>
      ) : (
        <section aria-labelledby="titulo-preco" className="flex flex-col gap-3">
          <h2 id="titulo-preco" className="text-lg font-semibold">Preço informado por você</h2>
          <p className="max-w-2xl text-fg-muted">
            O PLUTOS ainda não tem cotações automáticas. Informe o preço por unidade e a data para o ativo entrar nos totais. Informar a mesma data de novo atualiza o preço.
          </p>
          <FormPrecoManual acao={salvarPrecoManualAcao} instrumentoId={instrumento.id} unidade={instrumento.classe === "fundo" ? "da cota" : "por unidade"} />
          <PrecosManuais precos={precos} />
        </section>
      )}

      <section aria-labelledby="titulo-lanc" className="flex flex-col gap-3">
        <h2 id="titulo-lanc" className="text-lg font-semibold">Lançamentos</h2>
        <TabelaLancamentos operacoes={operacoes} codigo={instrumento.codigo} total={totalOperacoes} />
      </section>

      <section aria-labelledby="titulo-excluir" className="flex max-w-xl flex-col gap-3 border-t border-border pt-6">
        <h2 id="titulo-excluir" className="text-lg font-semibold">Excluir este ativo</h2>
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
