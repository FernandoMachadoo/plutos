// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlocoRendaFixa, TabelaLancamentos } from "@/components/carteira/detalhe";
import { ConfirmarExclusao } from "@/components/carteira/confirmar-exclusao";
import { FormLancamento } from "@/components/carteira/form-lancamento";
import { FormPrecoManual } from "@/components/carteira/form-preco-manual";
import { DistribuicaoClasses, EstadoVazio, ResumoCartoes, TabelaPosicoes, textoSelo } from "@/components/carteira/painel";
import type { EstadoCarteira } from "@/modules/carteira/acoes";
import { posicaoSchema, linhaResumoSchema, instrumentoSchema, valorRendaFixaSchema, operacaoSchema } from "@/modules/carteira/tipos";

afterEach(cleanup);
const nbsp = (s: string | null) => (s ?? "").replace(/[  ]/g, " ");

const ID = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const posicao = (extra: Record<string, unknown> = {}) =>
  posicaoSchema.parse({
    instrumento_id: ID, classe: "acao", codigo: "PETR4", nome: "Petrobras PN", quantidade: 150, preco_medio: 11, custo: 1650,
    resultado_realizado: 0, valor_atual: 1800, resultado: 150, resultado_pct: 9.0909, fonte_valor: "preco_manual",
    data_valor: "2026-11-05", desatualizada: false, estimativa: false, vencido: false, encerrada: false, ...extra,
  });
const resumo = (extra: Record<string, unknown> = {}) =>
  linhaResumoSchema.parse({
    classe: null, total: true, n_posicoes: 1, n_sem_valor: 0, n_desatualizadas: 0, custo: 1650, custo_com_valor: 1650,
    valor_atual: 1800, resultado: 150, resultado_realizado: 0, ...extra,
  });

describe("Painel: totais vem do servidor, so formatados", () => {
  it("0,1 + 0,2 chega do servidor como 0.3 e aparece 0,30 (H-05.7)", () => {
    render(<ResumoCartoes total={resumo({ valor_atual: 0.3, custo: 0.3, resultado: 0, custo_com_valor: 0.3 })} haEstimativa={false} />);
    const valor = screen.getByText("Valor estimado da carteira").nextElementSibling;
    expect(nbsp(valor?.textContent ?? null)).toBe("R$ 0,30");
  });

  it("mostra avisos de posicoes desatualizadas, sem valor e estimativa", () => {
    render(<ResumoCartoes total={resumo({ n_desatualizadas: 2, n_sem_valor: 1 })} haEstimativa />);
    expect(screen.getByText("Inclui 2 posições desatualizadas.")).toBeInTheDocument();
    expect(screen.getByText(/1 posição sem valor fica fora do total/)).toBeInTheDocument();
    expect(screen.getByText(/Inclui estimativas de renda fixa na curva/)).toBeInTheDocument();
  });

  it("resultado tem sinal em texto e seta, nao so cor", () => {
    render(<ResumoCartoes total={resumo({ resultado: -20 })} haEstimativa={false} />);
    expect(screen.getByText(/queda:/)).toBeInTheDocument();
  });

  it("estado vazio traz as acoes e o texto CA-03", () => {
    render(<EstadoVazio />);
    expect(screen.getByRole("heading", { name: "Sua carteira está vazia" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Adicionar ativo" })).toHaveAttribute("href", "/carteira/novo");
    expect(screen.getByRole("link", { name: "Importar planilha (CSV)" })).toHaveAttribute("href", "/carteira/importar");
  });

  it("distribuicao por classe e uma tabela com cabecalhos e percentuais por BigInt", () => {
    const linhas = [
      resumo({ classe: "acao", total: false, valor_atual: 1800 }),
      resumo({ classe: "cdb", total: false, valor_atual: 200 }),
      resumo({ valor_atual: 2000 }),
    ];
    render(<DistribuicaoClasses resumo={linhas} />);
    const tabela = screen.getByRole("table", { name: /participação de cada tipo/i });
    expect(within(tabela).getAllByRole("columnheader").length).toBeGreaterThanOrEqual(3);
    expect(nbsp(within(tabela).getByRole("row", { name: /Ações/ }).textContent)).toContain("90,0 %");
    expect(nbsp(within(tabela).getByRole("row", { name: /CDB/ }).textContent)).toContain("10,0 %");
  });
});

describe("Painel: selos de procedencia", () => {
  it("textos fixos do contrato", () => {
    expect(textoSelo(posicao()).texto).toBe("Valor informado por você em 05/11/2026");
    expect(textoSelo(posicao({ desatualizada: true })).texto).toContain("desatualizado desde 05/11");
    expect(textoSelo(posicao({ fonte_valor: "sem_preco", valor_atual: null })).texto).toBe("Sem preço");
    expect(textoSelo(posicao({ fonte_valor: "curva", estimativa: true, classe: "cdb" })).texto).toBe("Estimativa na curva");
    expect(textoSelo(posicao({ fonte_valor: "curva", vencido: true, classe: "cdb" })).texto).toBe("Vencido; confira na sua corretora");
  });

  it("tabela: legenda, cabecalhos, ordenacao acessivel, estimativa visivel e subtotal do servidor", () => {
    const cdb = posicao({ instrumento_id: "4a1b2c3d-6e5f-4a7b-9c8d-0e1f2a3b4c5d", classe: "cdb", codigo: "CDB Banco X", quantidade: null, preco_medio: null, fonte_valor: "curva", estimativa: true, desatualizada: false, valor_atual: 10027.53, custo: 10000, resultado: 27.53, resultado_pct: 0.2753 });
    render(
      <TabelaPosicoes
        posicoes={[posicao(), cdb]}
        resumo={[resumo({ classe: "acao", total: false, valor_atual: 1800 }), resumo({ classe: "cdb", total: false, valor_atual: 10027.53 }), resumo({ valor_atual: 11827.53 })]}
        ordem="valor"
        dir="desc"
      />,
    );
    const tabela = screen.getByRole("table", { name: /Posições da carteira/ });
    expect(within(tabela).getByRole("columnheader", { name: /valor atual/i })).toHaveAttribute("aria-sort", "descending");
    expect(within(tabela).getByRole("columnheader", { name: /ativo/i })).toHaveAttribute("aria-sort", "none");
    expect(within(tabela).getByRole("link", { name: "Ordenar por ativo, crescente" })).toHaveAttribute("href", "/carteira?ordem=ativo&dir=asc");
    expect(within(tabela).getByText("Estimativa na curva")).toBeInTheDocument();
    expect(within(tabela).getByText("Valor informado por você em 05/11/2026")).toBeInTheDocument();
    expect(nbsp(tabela.textContent)).toContain("R$ 10.027,53");
    expect(within(tabela).getByRole("link", { name: "Ver detalhes de PETR4" })).toHaveAttribute("href", `/carteira/${ID}`);
    // Renda fixa nao tem quantidade nem preco medio.
    expect(within(within(tabela).getByRole("row", { name: /CDB Banco X/ })).getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });
});

const acaoNula = async (): Promise<EstadoCarteira> => null;

describe("FormLancamento (H-05)", () => {
  it("campos de renda variavel e nenhum campo de CPF, conta ou senha (H-05.7)", () => {
    render(<FormLancamento acao={acaoNula} />);
    for (const rotulo of ["Tipo de ativo", "Código (ticker)", "Data da operação", "Quantidade", "Preço por unidade (R$)", "Taxas e custos (R$, opcional)", "Corretora (opcional)"]) {
      expect(screen.getByLabelText(rotulo)).toBeInTheDocument();
    }
    expect(screen.queryByLabelText(/cpf|conta|senha/i)).toBeNull();
    expect(screen.getByRole("radio", { name: "Compra" })).toBeChecked();
  });

  it("CDB mostra emissor, indexador, vencimento e valor; percentual so com CDI", async () => {
    const usuario = userEvent.setup();
    render(<FormLancamento acao={acaoNula} />);
    await usuario.selectOptions(screen.getByLabelText("Tipo de ativo"), "cdb");
    expect(screen.getByLabelText("Valor total (R$)")).toBeInTheDocument();
    expect(screen.getByLabelText("Emissor (opcional)")).toBeInTheDocument();
    expect(screen.getByLabelText("Vencimento")).toBeInTheDocument();
    expect(screen.queryByLabelText("Quantidade")).toBeNull();
    expect(screen.getByRole("radio", { name: "Aplicação" })).toBeChecked();
    await usuario.selectOptions(screen.getByLabelText("Indexador"), "cdi");
    expect(screen.getByLabelText("Percentual do CDI (%)")).toBeInTheDocument();
    await usuario.selectOptions(screen.getByLabelText("Indexador"), "ipca");
    expect(screen.getByLabelText("Taxa ao ano acima do IPCA (%)")).toBeInTheDocument();
  });

  it("Tesouro: valor total ou quantidade e preco; fundo pede CNPJ", async () => {
    const usuario = userEvent.setup();
    render(<FormLancamento acao={acaoNula} />);
    await usuario.selectOptions(screen.getByLabelText("Tipo de ativo"), "tesouro");
    expect(screen.getByLabelText("Valor total (R$)")).toBeInTheDocument();
    await usuario.click(screen.getByRole("radio", { name: "Quantidade e preço unitário" }));
    expect(screen.getByLabelText("Quantidade")).toBeInTheDocument();
    await usuario.selectOptions(screen.getByLabelText("Tipo de ativo"), "fundo");
    expect(screen.getByLabelText("CNPJ do fundo")).toBeInTheDocument();
    expect(screen.getByLabelText("Preço da cota (R$)")).toBeInTheDocument();
  });

  it("erro por campo: resumo com foco, link ao campo, aria-invalid e valores preservados (H-05.8)", async () => {
    const usuario = userEvent.setup();
    const acao = vi.fn(async (): Promise<EstadoCarteira> => ({
      ok: false,
      campos: { quantidade: "Você não tem essa quantidade para vender. Confira os seus lançamentos deste ativo." },
      valores: { classe: "acao", tipo: "venda", codigo: "PETR4", data: "01/02/2026", quantidade: "500", preco_unitario: "10" },
    }));
    render(<FormLancamento acao={acao} />);
    await usuario.type(screen.getByLabelText("Código (ticker)"), "PETR4");
    await usuario.click(screen.getByRole("button", { name: "Salvar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Corrija 1 campo para continuar.");
    expect(within(alerta).getByRole("link", { name: /Você não tem essa quantidade/ })).toHaveAttribute("href", "#l-quantidade");
    const qtd = screen.getByLabelText("Quantidade");
    expect(qtd).toHaveAttribute("aria-invalid", "true");
    expect(qtd).toHaveAccessibleDescription(/Você não tem essa quantidade/);
    expect(qtd).toHaveValue("500");
    expect(screen.getByLabelText("Código (ticker)")).toHaveValue("PETR4");
    expect(screen.getByRole("radio", { name: "Venda" })).toBeChecked();
  });

  it("'Salvar e adicionar outro' envia depois=outro", async () => {
    const usuario = userEvent.setup();
    const acao = vi.fn<(a: EstadoCarteira, d: FormData) => Promise<EstadoCarteira>>(async () => null);
    render(<FormLancamento acao={acao} />);
    await usuario.click(screen.getByRole("button", { name: "Salvar e adicionar outro" }));
    const dados = acao.mock.calls[0]?.[1];
    expect(dados?.get("depois")).toBe("outro");
    expect(dados?.get("classe")).toBe("acao");
  });
});

describe("FormPrecoManual e ConfirmarExclusao", () => {
  it("mostra erros nos campos e a confirmacao de preco salvo", async () => {
    const usuario = userEvent.setup();
    const acao = vi.fn(async (): Promise<EstadoCarteira> => ({ ok: false, campos: { data: "A data não pode ser futura." }, valores: { data: "01/01/2099", preco: "10" } }));
    render(<FormPrecoManual acao={acao} instrumentoId={ID} unidade="por unidade" />);
    await usuario.click(screen.getByRole("button", { name: "Salvar preço" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Corrija 1 campo");
    expect(screen.getByLabelText("Data do preço")).toHaveValue("01/01/2099");
    expect(acao.mock.calls[0]).toBeDefined();
  });

  it("apagar exige confirmacao e envia o id", async () => {
    const usuario = userEvent.setup();
    const acao = vi.fn<(a: EstadoCarteira, d: FormData) => Promise<EstadoCarteira>>(async () => ({ ok: false, erro: "Este lançamento sustenta vendas posteriores. Apague as vendas antes e tente de novo." }));
    render(<ConfirmarExclusao acao={acao} id={ID} rotulo="Apagar" contexto="lançamento de compra de 02/01/2026" pergunta="Apagar este lançamento?" />);
    expect(acao).not.toHaveBeenCalled();
    await usuario.click(screen.getByRole("button", { name: "Apagar: lançamento de compra de 02/01/2026" }));
    expect(screen.getByText("Apagar este lançamento?")).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Apagar" }));
    expect(acao.mock.calls[0]?.[1].get("id")).toBe(ID);
    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("sustenta vendas posteriores");
  });
});

describe("Detalhe: lancamentos e renda fixa (H-10)", () => {
  it("renda fixa mostra o rotulo obrigatorio, premissas, dados_ate e a curva", () => {
    const instrumento = instrumentoSchema.parse({ id: ID, classe: "cdb", codigo: "CDB Banco X", nome: null, emissor: "Banco X", indexador: "cdi", percentual_indexador_pct: 110, taxa_aa_pct: null, vencimento: "2028-01-01" });
    const v = (valor: number, data: string, extra: Record<string, unknown> = {}) =>
      valorRendaFixaSchema.parse({ valor_bruto: valor, principal_liquido: 10000, data_calculo: data, vencido: false, estimativa: false, dados_ate: data, indexador: "cdi", percentual_indexador_pct: 110, taxa_aa_pct: null, vencimento: "2028-01-01", ...extra });
    render(
      <BlocoRendaFixa
        instrumento={instrumento}
        atual={v(10027.53, "2026-03-09", { estimativa: true })}
        curva={[{ data: "2026-03-02", valor: v(10000, "2026-03-02") }, { data: "2026-03-09", valor: v(10027.53, "2026-03-09", { estimativa: true }) }]}
      />,
    );
    expect(screen.getByText(/Estimativa bruta, antes de impostos, pela curva contratada; o valor de resgate antecipado não é público\./)).toBeInTheDocument();
    expect(screen.getByText(/Faltam taxas do índice/)).toBeInTheDocument();
    expect(screen.getByText("Percentual do CDI")).toBeInTheDocument();
    expect(screen.getByText("110%")).toBeInTheDocument();
    expect(screen.getByText("Dados do índice até")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: /Valor bruto estimado/ })).toBeInTheDocument();
    expect(screen.getByText("estimativa")).toBeInTheDocument();
  });

  it("titulo vencido avisa para conferir na corretora", () => {
    const instrumento = instrumentoSchema.parse({ id: ID, classe: "cdb", codigo: "CDB", nome: null, emissor: null, indexador: "pre", percentual_indexador_pct: null, taxa_aa_pct: 10, vencimento: "2026-03-02" });
    const atual = valorRendaFixaSchema.parse({ valor_bruto: 10148.6, principal_liquido: 10000, data_calculo: "2026-03-02", vencido: true, estimativa: false, dados_ate: null, indexador: "pre", percentual_indexador_pct: null, taxa_aa_pct: 10, vencimento: "2026-03-02" });
    render(<BlocoRendaFixa instrumento={instrumento} atual={atual} curva={[]} />);
    expect(screen.getByText(/confira na sua corretora/)).toBeInTheDocument();
    expect(nbsp(document.body.textContent)).toContain("R$ 10.148,60");
    expect(screen.getByText("sem dados carregados")).toBeInTheDocument();
  });

  it("tabela de lancamentos tem legenda, cabecalhos e botao Apagar com nome acessivel", () => {
    const op = operacaoSchema.parse({ id: ID, tipo: "compra", data_operacao: "2026-01-02", quantidade: 100, preco_unitario: 10, valor: null, taxas: 4.9, corretora: null, origem: "csv", importacao_id: null });
    render(<TabelaLancamentos operacoes={[op]} codigo="PETR4" />);
    expect(screen.getByRole("table", { name: /Lançamentos de PETR4/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apagar: lançamento de compra de 02/01/2026" })).toBeInTheDocument();
    expect(screen.getByText("Planilha")).toBeInTheDocument();
  });

  it("D-03: o conteiner de rolagem da tabela e 'relative', para o texto sr-only nao estender a pagina", () => {
    const op = operacaoSchema.parse({ id: ID, tipo: "compra", data_operacao: "2026-01-02", quantidade: 100, preco_unitario: 10, valor: null, taxas: 0, corretora: null, origem: "manual", importacao_id: null });
    render(<TabelaLancamentos operacoes={[op]} codigo="PETR4" />);
    const rolagem = screen.getByRole("table", { name: /Lançamentos de PETR4/ }).parentElement;
    expect(rolagem).toHaveClass("overflow-x-auto", "relative");
  });

  it("D-03: toda tabela com rolagem tem 'relative' (posicoes do painel e previa do importador)", () => {
    render(<TabelaPosicoes posicoes={[posicao()]} resumo={[resumo({ classe: "acao", total: false, valor_atual: 1800 }), resumo({ valor_atual: 1800 })]} ordem="valor" dir="desc" />);
    const rolagem = screen.getByRole("table", { name: /Posições da carteira/ }).parentElement;
    expect(rolagem).toHaveClass("overflow-x-auto", "relative");
  });

  it("SEC-008: avisa quando a lista foi cortada pelo limite do servidor; sem aviso quando completa", () => {
    const op = operacaoSchema.parse({ id: ID, tipo: "compra", data_operacao: "2026-01-02", quantidade: 100, preco_unitario: 10, valor: null, taxas: 0, corretora: null, origem: "manual", importacao_id: null });
    const { rerender } = render(<TabelaLancamentos operacoes={[op]} codigo="PETR4" total={1500} />);
    expect(screen.getByRole("status")).toHaveTextContent("Mostrando os 1 lançamentos mais antigos de 1500");
    rerender(<TabelaLancamentos operacoes={[op]} codigo="PETR4" total={1} />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("D-02: o nome acessivel dos botoes e links contem o texto visivel (WCAG 2.5.3)", () => {
  const visivelNoNome = (el: HTMLElement) => {
    const nome = (el.getAttribute("aria-label") ?? "").toLowerCase();
    const texto = (el.textContent ?? "").replace(/[▲▼]/g, "").trim().toLowerCase();
    return nome === "" || nome.includes(texto);
  };

  it("excluir ativo: 'Excluir ativo da carteira: PETR4'", () => {
    render(<ConfirmarExclusao acao={acaoNula} id={ID} rotulo="Excluir ativo da carteira" contexto="PETR4" pergunta="?" />);
    const botao = screen.getByRole("button", { name: "Excluir ativo da carteira: PETR4" });
    expect(botao).toHaveTextContent("Excluir ativo da carteira");
    expect(visivelNoNome(botao)).toBe(true);
  });

  it("sem contexto o botao usa so o texto visivel (sem aria-label)", () => {
    render(<ConfirmarExclusao acao={acaoNula} id={ID} rotulo="Desfazer importação" pergunta="?" />);
    expect(screen.getByRole("button", { name: "Desfazer importação" })).not.toHaveAttribute("aria-label");
  });

  it("botoes de lancamento, links de ordenacao e de detalhe do painel", () => {
    const op = operacaoSchema.parse({ id: ID, tipo: "venda", data_operacao: "2026-01-02", quantidade: 1, preco_unitario: 1, valor: null, taxas: 0, corretora: null, origem: "manual", importacao_id: null });
    render(
      <>
        <TabelaLancamentos operacoes={[op]} codigo="PETR4" />
        <TabelaPosicoes posicoes={[posicao()]} resumo={[resumo({ classe: "acao", total: false, valor_atual: 1800 }), resumo({ valor_atual: 1800 })]} ordem="valor" dir="desc" />
      </>,
    );
    const comRotulo = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")].filter((el) => el.hasAttribute("aria-label"));
    expect(comRotulo.length).toBeGreaterThanOrEqual(4);
    for (const el of comRotulo) expect(visivelNoNome(el), el.outerHTML).toBe(true);
  });
});
