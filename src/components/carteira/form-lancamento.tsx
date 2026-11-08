"use client";

import { useActionState, useState } from "react";
import { CLASSES, ROTULO_CLASSE_SINGULAR, ehClasse, ehRendaFixa, type Classe } from "@/domain/carteira/classes";
import { Botao } from "@/components/ui/botao";
import { Campo, ErroDeCampoTexto } from "@/components/ui/campo";
import { Mensagem } from "@/components/ui/aviso";
import { ResumoErros, type ErroDeCampo } from "@/components/ui/resumo-erros";
import { GrupoRadio, Selecao } from "@/components/ui/selecao";
import type { EstadoCarteira } from "@/modules/carteira/acoes";

type Acao = (anterior: EstadoCarteira, dados: FormData) => Promise<EstadoCarteira>;

const ORDEM_CAMPOS = [
  "classe", "tipo", "codigo", "nome", "emissor", "data", "quantidade", "preco_unitario", "valor", "taxas",
  "corretora", "indexador", "percentual_indexador", "taxa", "vencimento",
] as const;

const OPCOES_INDEXADOR = {
  tesouro: [
    { valor: "pre", rotulo: "Prefixado" },
    { valor: "selic", rotulo: "Percentual da Selic" },
    { valor: "ipca", rotulo: "IPCA mais taxa" },
  ],
  banco: [
    { valor: "pre", rotulo: "Prefixado" },
    { valor: "cdi", rotulo: "Percentual do CDI" },
    { valor: "ipca", rotulo: "IPCA mais taxa" },
  ],
} as const;

const DICAS_CODIGO: Record<Classe, { rotulo: string; ajuda?: string; placeholder?: string }> = {
  acao: { rotulo: "Código (ticker)", placeholder: "PETR4" },
  fii: { rotulo: "Código (ticker)", placeholder: "HGLG11" },
  etf: { rotulo: "Código (ticker)", placeholder: "BOVA11" },
  bdr: { rotulo: "Código (ticker)", placeholder: "AAPL34" },
  tesouro: { rotulo: "Título", placeholder: "Tesouro Selic 2029" },
  cdb: { rotulo: "Identificação do título", ajuda: "Um nome seu para reconhecer o título, por exemplo CDB Banco X 2028.", placeholder: "CDB Banco X 2028" },
  lci: { rotulo: "Identificação do título", ajuda: "Um nome seu para reconhecer o título, por exemplo LCI Banco X 2027.", placeholder: "LCI Banco X 2027" },
  lca: { rotulo: "Identificação do título", ajuda: "Um nome seu para reconhecer o título, por exemplo LCA Banco X 2027.", placeholder: "LCA Banco X 2027" },
  fundo: { rotulo: "CNPJ do fundo", ajuda: "Pode digitar com ou sem pontos e barra.", placeholder: "00.000.000/0000-00" },
  outro: { rotulo: "Identificação do ativo", ajuda: "Para ativos sem fonte de preço. Depois informe o preço atual na página do ativo.", placeholder: "Ativo externo 1" },
};

/**
 * Cadastro manual de lancamento (H-05). A classe define quais campos aparecem; as
 * mesmas regras (zod) rodam no servidor. Nao existe campo para CPF, conta ou senha de corretora.
 */
export function FormLancamento({ acao, salvo = false }: { acao: Acao; salvo?: boolean }) {
  const [estado, formAction, pendente] = useActionState(acao, null);
  const v = estado?.valores ?? {};
  const campos = estado?.campos ?? {};

  const [classeEscolhida, setClasse] = useState<string>(v.classe ?? "acao");
  const classe: Classe = ehClasse(classeEscolhida) ? classeEscolhida : "acao";
  const [indexador, setIndexador] = useState<string>(v.indexador ?? "");
  const [modo, setModo] = useState<string>("valor");
  const [operacao, setOperacao] = useState<string>("aplicar");

  const rf = ehRendaFixa(classe);
  const banco = classe === "cdb" || classe === "lci" || classe === "lca";
  const tesouro = classe === "tesouro";
  const porValor = banco || (tesouro && modo === "valor");
  const porQuantidade = !porValor;
  const dica = DICAS_CODIGO[classe];
  const opcoesIndexador = tesouro ? OPCOES_INDEXADOR.tesouro : OPCOES_INDEXADOR.banco;
  const indexadorValido = opcoesIndexador.some((o) => o.valor === indexador) ? indexador : "";
  const usaPercentual = indexadorValido === "cdi" || indexadorValido === "selic";

  const id = (c: string) => `l-${c}`;
  const erros: ErroDeCampo[] = ORDEM_CAMPOS.filter((c) => campos[c]).map((c) => ({ idCampo: id(c), mensagem: campos[c] ?? "" }));
  const e = (c: string) => campos[c];

  const grade = "grid items-end gap-x-4 gap-y-4 sm:grid-cols-2";
  const tituloGrupo = "text-[0.8125rem] font-semibold text-fg-muted";

  return (
    <form action={formAction} noValidate className="flex max-w-[760px] flex-col rounded-lg border border-border bg-surface shadow-card">
      <div className="flex flex-col gap-6 p-5 sm:p-6">
        {salvo ? <Mensagem tipo="info">Lançamento salvo. Você pode adicionar outro.</Mensagem> : null}
        <ResumoErros erros={erros} />
        {estado?.erro ? <Mensagem tipo="erro">{estado.erro}</Mensagem> : null}

        <div className="flex flex-col gap-4">
          <h2 className={tituloGrupo}>Tipo e operação</h2>
          {/* items-start: rotulo/legenda e controles comecam na mesma linha (o controle segmentado e 4 px mais alto que o select). */}
          <div className={grade.replace("items-end", "items-start")}>
            <Selecao id={id("classe")} name="classe" rotulo="Tipo de ativo" value={classeEscolhida} onChange={(ev) => setClasse(ev.target.value)} erro={e("classe")}>
              {CLASSES.map((c) => (
                <option key={c} value={c}>
                  {ROTULO_CLASSE_SINGULAR[c]}
                </option>
              ))}
            </Selecao>

            {tesouro ? (
              <GrupoRadio id="l-operacao" legenda="Operação" name="operacao" valor={operacao} onChange={setOperacao}
                opcoes={[{ valor: "aplicar", rotulo: "Compra / aplicação" }, { valor: "resgatar", rotulo: "Venda / resgate" }]} />
            ) : (
              <GrupoRadio
                id={id("tipo")}
                legenda="Operação"
                name="tipo"
                key={banco ? "banco" : "variavel"}
                defaultValue={v.tipo ?? (banco ? "aplicacao" : "compra")}
                erro={e("tipo")}
                opcoes={banco ? [{ valor: "aplicacao", rotulo: "Aplicação" }, { valor: "resgate", rotulo: "Resgate" }] : [{ valor: "compra", rotulo: "Compra" }, { valor: "venda", rotulo: "Venda" }]}
              />
            )}
            {tesouro ? (
              <GrupoRadio id="l-modo" legenda="Informar por" name="modo" valor={modo} onChange={setModo}
                opcoes={[{ valor: "valor", rotulo: "Valor total" }, { valor: "quantidade", rotulo: "Quantidade e preço unitário" }]} />
            ) : null}
          </div>
          {tesouro && e("tipo") ? <ErroDeCampoTexto id={id("tipo")}>{e("tipo") ?? ""}</ErroDeCampoTexto> : null}
        </div>

        <div className="flex flex-col gap-4">
          <h2 className={tituloGrupo}>O ativo</h2>
          <div className={grade}>
            <Campo id={id("codigo")} name="codigo" rotulo={dica.rotulo} ajuda={dica.ajuda} placeholder={dica.placeholder}
              defaultValue={v.codigo} erro={e("codigo")} autoComplete="off" maxLength={60} required />
            <Campo id={id("nome")} name="nome" rotulo="Nome (opcional)" defaultValue={v.nome} erro={e("nome")} maxLength={120} />
            {banco ? <Campo id={id("emissor")} name="emissor" rotulo="Emissor (opcional)" defaultValue={v.emissor} erro={e("emissor")} maxLength={80} /> : null}
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <h2 className={tituloGrupo}>Data e valores</h2>
          <div className={grade}>
            <Campo id={id("data")} name="data" rotulo="Data da operação" ajuda="dd/mm/aaaa" inputMode="numeric"
              defaultValue={v.data} erro={e("data")} autoComplete="off" required />

            {porQuantidade ? (
              <>
                <Campo id={id("quantidade")} name="quantidade" rotulo={classe === "fundo" ? "Quantidade de cotas" : "Quantidade"}
                  inputMode="decimal" defaultValue={v.quantidade} erro={e("quantidade")} autoComplete="off" required />
                <div className="sm:col-span-2">
                  <Campo id={id("preco_unitario")} name="preco_unitario" rotulo={classe === "fundo" ? "Preço da cota (R$)" : "Preço por unidade (R$)"}
                    ajuda="Sem incluir taxas; informe as taxas no campo abaixo." inputMode="decimal" defaultValue={v.preco_unitario}
                    erro={e("preco_unitario")} autoComplete="off" required />
                </div>
                <div className="sm:col-span-2">
                  <Campo id={id("taxas")} name="taxas" rotulo="Taxas e custos (R$, opcional)" inputMode="decimal" defaultValue={v.taxas} erro={e("taxas")} autoComplete="off" />
                </div>
              </>
            ) : (
              <Campo id={id("valor")} name="valor" rotulo="Valor total (R$)" inputMode="decimal" defaultValue={v.valor} erro={e("valor")} autoComplete="off" required />
            )}
          </div>
        </div>

        {rf ? (
          <div className="flex flex-col gap-4">
            <h2 className={tituloGrupo}>Condições do título</h2>
            <div className={grade}>
              <Selecao id={id("indexador")} name="indexador" rotulo="Indexador" value={indexadorValido} onChange={(ev) => setIndexador(ev.target.value)} erro={e("indexador")}>
                <option value="">Escolha…</option>
                {opcoesIndexador.map((o) => (
                  <option key={o.valor} value={o.valor}>
                    {o.rotulo}
                  </option>
                ))}
              </Selecao>
              {indexadorValido === "" ? null : usaPercentual ? (
                <Campo id={id("percentual_indexador")} name="percentual_indexador"
                  rotulo={indexadorValido === "cdi" ? "Percentual do CDI (%)" : "Percentual da Selic (%)"}
                  ajuda="Por exemplo, 110 para 110% do indicador." inputMode="decimal"
                  defaultValue={v.percentual_indexador} erro={e("percentual_indexador")} autoComplete="off" required />
              ) : (
                <Campo id={id("taxa")} name="taxa" rotulo={indexadorValido === "ipca" ? "Taxa ao ano acima do IPCA (%)" : "Taxa ao ano (%)"}
                  ajuda="Por exemplo, 12,5." inputMode="decimal" defaultValue={v.taxa} erro={e("taxa")} autoComplete="off" required />
              )}
              <Campo id={id("vencimento")} name="vencimento" rotulo="Vencimento" ajuda="dd/mm/aaaa" inputMode="numeric"
                defaultValue={v.vencimento} erro={e("vencimento")} autoComplete="off" required />
            </div>
          </div>
        ) : null}

        <Campo id={id("corretora")} name="corretora" rotulo="Corretora (opcional)" defaultValue={v.corretora} erro={e("corretora")} maxLength={80} />
      </div>

      <div className="flex flex-wrap gap-3 rounded-b-lg border-t border-border bg-surface-muted p-4 max-lg:sticky max-lg:bottom-[calc(60px+env(safe-area-inset-bottom))] max-lg:z-10 sm:px-6">
        <Botao type="submit" disabled={pendente} aria-disabled={pendente}>
          {pendente ? "Salvando…" : "Salvar"}
        </Botao>
        <Botao type="submit" variante="secundario" name="depois" value="outro" disabled={pendente} aria-disabled={pendente}>
          Salvar e adicionar outro
        </Botao>
      </div>
    </form>
  );
}
