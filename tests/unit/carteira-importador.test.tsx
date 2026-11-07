// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportadorCsv, type AcoesImportacao } from "@/components/carteira/importador-csv";
import type { Previa, ResultadoAnalise, ResultadoPrevia } from "@/modules/carteira/importacao";

afterEach(cleanup);

const LOTE = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const MODELO = { data: "data", tipo: "tipo", classe: "classe", codigo: "codigo" };

const analiseOk = (extra: Partial<Extract<ResultadoAnalise, { ok: true }>> = {}): ResultadoAnalise => ({
  ok: true, colunas: [{ normalizado: "data", original: "Data", amostra: ["02/01/2026"] }], privadas: [], mapeamento: MODELO,
  faltando: [], origemMapeamento: "automatico", totalLinhas: 2, codificacao: "utf-8", separador: ";", ...extra,
});

const previa = (extra: Partial<Previa> = {}): Previa => ({
  hashArquivo: "a".repeat(64),
  linhas: [
    { numero: 2, situacao: "pronta", resumo: { data: "2026-01-02", tipo: "compra", classe: "acao", codigo: "PETR4", quantidade: "10", preco: "5" }, mensagens: [] },
    { numero: 3, situacao: "erro", mensagens: [{ campo: "quantidade", mensagem: "Preencha este campo." }] },
    { numero: 4, situacao: "ignorada", mensagens: [{ campo: "tipo", mensagem: "Tipo não suportado nesta versão." }] },
  ],
  contagem: { lidas: 3, prontas: 1, comErro: 1, ignoradas: 1 },
  banco: { novas: 1, existentes: 0 },
  confirmada: false, importacaoId: null, privadas: ["CPF"], errosGerais: [], ...extra,
});

function montar(sobrescrever: Partial<AcoesImportacao> = {}) {
  const acoes: AcoesImportacao = {
    analisar: vi.fn<(d: FormData) => Promise<ResultadoAnalise>>(async () => analiseOk()),
    previa: vi.fn<(d: FormData) => Promise<ResultadoPrevia>>(async () => ({ ok: true, ...previa() })),
    confirmar: vi.fn<(d: FormData) => Promise<ResultadoPrevia>>(async () => ({ ok: true, ...previa({ confirmada: true, importacaoId: LOTE, banco: { novas: 1, existentes: 0 } }) })),
    desfazer: vi.fn(async () => ({ ok: true, mensagem: "Importação desfeita: 1 lançamentos removidos." })),
    ...sobrescrever,
  };
  render(<ImportadorCsv acoes={acoes} />);
  return acoes;
}

const csv = (conteudo = "data;tipo\n", nome = "a.csv") => new File([conteudo], nome, { type: "text/csv" });

describe("ImportadorCsv", () => {
  it("passo 1: orienta sobre privacidade, formato e modelo; recusa arquivo vazio e acima de 1 MB no navegador", async () => {
    const usuario = userEvent.setup();
    const acoes = montar();
    expect(screen.getByText(/Não inclua CPF, número de conta nem senha/)).toBeInTheDocument();
    expect(screen.getByText(/O arquivo não é guardado/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Baixar modelo de planilha" })).toHaveAttribute("href", "/carteira/importar/modelo");

    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Escolha um arquivo CSV.");

    const grande = csv("x", "grande.csv");
    Object.defineProperty(grande, "size", { value: 1024 * 1024 + 1 });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), grande);
    expect(screen.getByRole("alert")).toHaveTextContent("passa de 1 MB");
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(acoes.analisar).not.toHaveBeenCalled();
  });

  it("modelo reconhecido vai direto a previa; nada e salvo ate confirmar (H-06.1)", async () => {
    const usuario = userEvent.setup();
    const acoes = montar();
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(await screen.findByRole("heading", { name: "2. Revisar" })).toBeInTheDocument();
    expect(acoes.previa).toHaveBeenCalledTimes(1);
    expect(acoes.confirmar).not.toHaveBeenCalled();
    expect(screen.getByText("3 linhas lidas: 1 prontas, 1 com erro e 1 ignoradas.")).toBeInTheDocument();
    expect(screen.getByText(/Se você confirmar: 1 novas, 0 já existentes\. Nada foi salvo ainda\./)).toBeInTheDocument();
    expect(screen.getByText("Colunas ignoradas por privacidade: CPF.")).toBeInTheDocument();
    const dados = vi.mocked(acoes.previa).mock.calls[0]?.[0];
    expect(dados?.get("arquivo")).toBeInstanceOf(File);
    expect(JSON.parse(String(dados?.get("mapeamento")))).toEqual(MODELO);
  });

  it("confirmar so com zero erros (H-06.5): bloqueia ate a linha com erro ser deixada de fora", async () => {
    const usuario = userEvent.setup();
    const acoes = montar();
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    const salvar = await screen.findByRole("button", { name: "Salvar 1 lançamento" });
    expect(salvar).toBeDisabled();
    expect(screen.getByText(/1 linha com erro precisa ser corrigida no arquivo/)).toBeInTheDocument();

    const tabela = screen.getByRole("table", { name: "Prévia das linhas do arquivo" });
    expect(within(tabela).getAllByRole("columnheader").length).toBe(9);
    expect(within(tabela).getByText("quantidade: Preencha este campo.")).toBeInTheDocument();

    await usuario.click(screen.getByRole("checkbox", { name: "Deixar a linha 3 de fora" }));
    expect(salvar).toBeEnabled();
    await usuario.click(salvar);

    expect(await screen.findByRole("status")).toHaveTextContent("Importação concluída: 1 novas, 0 já existentes");
    const dados = vi.mocked(acoes.confirmar).mock.calls[0]?.[0];
    expect(JSON.parse(String(dados?.get("excluidas")))).toEqual([3]);
    expect(screen.getByRole("link", { name: "Ver carteira" })).toHaveAttribute("href", "/carteira");
    expect(screen.getByRole("button", { name: "Desfazer importação" })).toBeInTheDocument();
  });

  it("'deixar todas as linhas com erro de fora' libera a confirmacao", async () => {
    const usuario = userEvent.setup();
    montar();
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    await usuario.click(await screen.findByRole("button", { name: "Deixar de fora todas as linhas com erro" }));
    expect(screen.getByRole("button", { name: "Salvar 1 lançamento" })).toBeEnabled();
  });

  it("reimportacao mostra '0 novas, N já existentes' e nao oferece desfazer", async () => {
    const usuario = userEvent.setup();
    montar({
      previa: vi.fn(async () => ({ ok: true as const, ...previa({ linhas: [previa().linhas[0]!], contagem: { lidas: 1, prontas: 1, comErro: 0, ignoradas: 0 }, banco: { novas: 0, existentes: 1 } }) })),
      confirmar: vi.fn(async () => ({ ok: true as const, ...previa({ confirmada: true, importacaoId: null, banco: { novas: 0, existentes: 1 } }) })),
    });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    await usuario.click(await screen.findByRole("button", { name: "Salvar 1 lançamento" }));
    expect(await screen.findByRole("status")).toHaveTextContent("0 novas, 1 já existentes");
    expect(screen.queryByRole("button", { name: /Desfazer/ })).toBeNull();
  });

  it("erro do banco ao confirmar mantem o estado e mostra a mensagem", async () => {
    const usuario = userEvent.setup();
    montar({
      confirmar: vi.fn(async (): Promise<ResultadoPrevia> => ({ ok: false, erro: "Nada foi salvo: o cadastro recusou parte das linhas. Veja os erros abaixo.", previa: previa() })),
    });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    await usuario.click(await screen.findByRole("button", { name: "Deixar de fora todas as linhas com erro" }));
    await usuario.click(screen.getByRole("button", { name: "Salvar 1 lançamento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nada foi salvo");
    expect(screen.getByRole("heading", { name: "2. Revisar" })).toBeInTheDocument();
  });

  it("layout desconhecido pede o mapeamento e salva a escolha ao continuar (H-06.2)", async () => {
    const usuario = userEvent.setup();
    const acoes = montar({
      analisar: vi.fn(async () => analiseOk({
        colunas: [{ normalizado: "dia", original: "Dia", amostra: ["02/01/2026"] }, { normalizado: "papel", original: "Papel", amostra: ["acao"] }],
        mapeamento: {}, faltando: ["data", "tipo", "classe", "codigo"], privadas: ["CPF"],
      })),
    });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv("Dia;Papel\n"));
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(await screen.findByRole("heading", { name: "Mapear colunas" })).toBeInTheDocument();
    expect(screen.getByText("Colunas ignoradas por privacidade: CPF.")).toBeInTheDocument();

    await usuario.click(screen.getByRole("button", { name: "Continuar para a prévia" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Indique a coluna de: data, tipo, classe, codigo.");

    await usuario.selectOptions(screen.getByLabelText(/^data \(obrigatório\)/), "dia");
    await usuario.selectOptions(screen.getByLabelText(/^tipo \(obrigatório\)/), "papel");
    await usuario.selectOptions(screen.getByLabelText(/^classe \(obrigatório\)/), "papel");
    await usuario.selectOptions(screen.getByLabelText(/^codigo \(obrigatório\)/), "papel");
    await usuario.click(screen.getByRole("button", { name: "Continuar para a prévia" }));
    expect(await screen.findByRole("heading", { name: "2. Revisar" })).toBeInTheDocument();
    const dados = vi.mocked(acoes.previa).mock.calls[0]?.[0];
    expect(dados?.get("salvar_mapeamento")).toBe("1");
    expect(JSON.parse(String(dados?.get("mapeamento")))).toEqual({ data: "dia", tipo: "papel", classe: "papel", codigo: "papel" });
  });

  it("D-04: concordancia do aviso de erros no singular e no plural", async () => {
    const usuario = userEvent.setup();
    const duasComErro = previa({
      linhas: [
        { numero: 2, situacao: "erro", mensagens: [{ mensagem: "Preencha." }] },
        { numero: 3, situacao: "erro", mensagens: [{ mensagem: "Preencha." }] },
        { numero: 4, situacao: "pronta", resumo: { data: "2026-01-02", tipo: "compra", classe: "acao", codigo: "PETR4" }, mensagens: [] },
      ],
      contagem: { lidas: 3, prontas: 1, comErro: 2, ignoradas: 0 },
    });
    montar({ previa: vi.fn(async () => ({ ok: true as const, ...duasComErro })) });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(await screen.findByText(/2 linhas com erro precisam ser corrigidas no arquivo/)).toBeInTheDocument();
    await usuario.click(screen.getByRole("checkbox", { name: "Deixar a linha 2 de fora" }));
    expect(screen.getByText(/1 linha com erro precisa ser corrigida no arquivo/)).toBeInTheDocument();
  });

  it("D-03: a tabela da previa tem conteiner de rolagem 'relative'", async () => {
    const usuario = userEvent.setup();
    montar();
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    const tabela = await screen.findByRole("table", { name: "Prévia das linhas do arquivo" });
    expect(tabela.parentElement).toHaveClass("overflow-auto", "relative");
  });

  it("D-06: antes da hidratacao o campo de arquivo e o botao ficam desabilitados; depois, habilitados", () => {
    const acoes: AcoesImportacao = {
      analisar: vi.fn(async () => analiseOk()),
      previa: vi.fn(async () => ({ ok: true as const, ...previa() })),
      confirmar: vi.fn(async () => ({ ok: true as const, ...previa() })),
      desfazer: vi.fn(async () => ({ ok: true })),
    };
    // HTML do servidor (e da hidratacao): o usuario ainda nao consegue escolher o arquivo, entao nada se perde.
    const html = renderToString(<ImportadorCsv acoes={acoes} />);
    document.body.innerHTML = html;
    expect(screen.getByLabelText("Arquivo CSV")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Ler arquivo" })).toBeDisabled();
    cleanup();
    document.body.innerHTML = "";

    // Renderizado no navegador (ja hidratado): habilitados.
    render(<ImportadorCsv acoes={acoes} />);
    expect(screen.getByLabelText("Arquivo CSV")).toBeEnabled();
    expect(screen.getByRole("button", { name: "Ler arquivo" })).toBeEnabled();
  });

  it("D-02: 'Desfazer importacao' tem nome acessivel igual ao texto visivel", async () => {
    const usuario = userEvent.setup();
    montar({ previa: vi.fn(async () => ({ ok: true as const, ...previa({ linhas: [previa().linhas[0]!], contagem: { lidas: 1, prontas: 1, comErro: 0, ignoradas: 0 } }) })) });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    await usuario.click(await screen.findByRole("button", { name: "Salvar 1 lançamento" }));
    await screen.findByRole("status");
    expect(screen.getByRole("button", { name: "Desfazer importação" })).toBeInTheDocument();
  });

  it("erro de leitura do arquivo e anunciado", async () => {
    const usuario = userEvent.setup();
    montar({ analisar: vi.fn(async (): Promise<ResultadoAnalise> => ({ ok: false, erro: "Não foi possível ler o arquivo. Confira se é um CSV e tente de novo." })) });
    await usuario.upload(screen.getByLabelText("Arquivo CSV"), csv());
    await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível ler o arquivo");
  });
});
