// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportadorCsv, type AcoesImportacao } from "@/components/carteira/importador-csv";
import { gerarPrevia, type OpcoesPrevia, type Previa, type ResultadoAnalise, type ResultadoPrevia } from "@/modules/carteira/importacao";
import { MSG_CARTEIRA, falhaDeRegistro, mensagemApagar, mensagemDesfazer, mensagemErroLinhaBanco, mensagemImportacao } from "@/modules/carteira/mensagens";
import { criarSupabaseCarteiraFalso } from "./helpers/supabase-carteira-falso";

afterEach(cleanup);

const CAB = "data;tipo;classe;codigo;quantidade;preco_unitario;valor;taxas";
const MODELO = { data: "data", tipo: "tipo", classe: "classe", codigo: "codigo", quantidade: "quantidade", preco_unitario: "preco_unitario", valor: "valor", taxas: "taxas" };
const CSV = `${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n`;
const bytes = (t: string) => new TextEncoder().encode(t);
const opcoes = (extra: Partial<OpcoesPrevia> = {}): OpcoesPrevia => ({ confirmar: false, excluidas: [], salvarMapeamento: false, userId: "u1", hoje: "2026-11-07", ...extra });

describe("RB005: limite de lancamentos", () => {
  it("lancamento manual: erro geral, orientando a apagar lancamentos antigos ou encerrados", () => {
    const geral = falhaDeRegistro({ code: "RB005", message: "Limite de 5000 lancamentos por membro excedido; apague lancamentos antigos ou encerrados" });
    expect(geral).toEqual({ erro: MSG_CARTEIRA.limiteLancamentos });
    expect(MSG_CARTEIRA.limiteLancamentos).toMatch(/5\.000.*Apague lançamentos antigos ou encerrados/);
  });

  it("a variante de renda fixa so muda a frase; a decisao e pelo code", () => {
    expect(falhaDeRegistro({ code: "RB005", message: "Limite de 1500 lancamentos de renda fixa por membro excedido" })).toEqual({ erro: MSG_CARTEIRA.limiteRendaFixa });
    expect(MSG_CARTEIRA.limiteRendaFixa).toMatch(/1\.500.*renda fixa/);
    // Mesmo texto, outro code: nao e tratado como limite.
    expect(falhaDeRegistro({ code: "XX000", message: "Limite de 5000 lancamentos" })).not.toEqual({ erro: MSG_CARTEIRA.limiteLancamentos });
    expect(falhaDeRegistro({ code: "RB005" })).toEqual({ erro: MSG_CARTEIRA.limiteLancamentos });
  });

  it("falha da importacao como um todo tambem orienta", () => {
    expect(mensagemImportacao({ code: "RB005", message: "... de renda fixa ..." })).toBe(MSG_CARTEIRA.limiteRendaFixa);
    expect(mensagemImportacao({ code: "RB005" })).toBe(MSG_CARTEIRA.limiteLancamentos);
  });
});

describe("40P01: deadlock", () => {
  it("vira 'tente novamente' em todas as operacoes", () => {
    expect(falhaDeRegistro({ code: "40P01" })).toEqual({ erro: MSG_CARTEIRA.tenteNovamente });
    expect(mensagemApagar({ code: "40P01" })).toBe(MSG_CARTEIRA.tenteNovamente);
    expect(mensagemDesfazer({ code: "40P01" })).toBe(MSG_CARTEIRA.tenteNovamente);
    expect(mensagemImportacao({ code: "40P01" })).toBe(MSG_CARTEIRA.tenteNovamente);
    expect(MSG_CARTEIRA.tenteNovamente).toContain("Tente novamente");
  });
});

describe("importacao: limite_de_lancamentos", () => {
  it("mensagem por codigo, sem campo", () => {
    expect(mensagemErroLinhaBanco({ codigo: "limite_de_lancamentos", campo: null })).toEqual({ campo: null, mensagem: MSG_CARTEIRA.limiteImportacao });
  });

  const comLimite = () =>
    criarSupabaseCarteiraFalso({
      rpc: {
        importar_operacoes: () => ({
          data: { confirmada: false, importacao_id: null, novas: 0, existentes: 0, erros: [{ indice: 1, linha: null, codigo: "limite_de_lancamentos", campo: null, mensagem: "x" }] },
        }),
      },
    });

  it("vira erro geral do lote e nao marca nenhuma linha", async () => {
    const r = await gerarPrevia(comLimite().cliente, bytes(CSV), "a.csv", MODELO, opcoes());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.errosGerais).toEqual([MSG_CARTEIRA.limiteImportacao]);
    expect(r.linhas[0]?.situacao).toBe("pronta");
    expect(r.linhas[0]?.mensagens).toEqual([]);
  });

  it("ao confirmar, nada e salvo e o erro geral e devolvido com a previa", async () => {
    const r = await gerarPrevia(comLimite().cliente, bytes(CSV), "a.csv", MODELO, opcoes({ confirmar: true }));
    expect(r).toMatchObject({ ok: false, erro: MSG_CARTEIRA.limiteImportacao });
    if (!r.ok) expect(r.previa?.errosGerais).toEqual([MSG_CARTEIRA.limiteImportacao]);
  });

  it("deadlock no banco: pede para repetir e devolve a previa", async () => {
    const f = criarSupabaseCarteiraFalso({ rpc: { importar_operacoes: () => ({ error: { code: "40P01", message: "deadlock detected" } }) } });
    const r = await gerarPrevia(f.cliente, bytes(CSV), "a.csv", MODELO, opcoes({ confirmar: true }));
    expect(r).toMatchObject({ ok: false, erro: MSG_CARTEIRA.tenteNovamente, repetir: true });
  });
});

const LOTE = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const previaBase = (extra: Partial<Previa> = {}): Previa => ({
  hashArquivo: "a".repeat(64),
  linhas: [{ numero: 2, situacao: "pronta", resumo: { data: "2026-01-02", tipo: "compra", classe: "acao", codigo: "PETR4", quantidade: "10", preco: "5" }, mensagens: [] }],
  contagem: { lidas: 1, prontas: 1, comErro: 0, ignoradas: 0 },
  banco: { novas: 0, existentes: 0 },
  confirmada: false, importacaoId: null, privadas: [], errosGerais: [], ...extra,
});

function montar(sobrescrever: Partial<AcoesImportacao>) {
  const acoes: AcoesImportacao = {
    analisar: vi.fn<(d: FormData) => Promise<ResultadoAnalise>>(async () => ({
      ok: true, colunas: [{ normalizado: "data", original: "Data", amostra: [] }], privadas: [], mapeamento: { data: "data", tipo: "tipo", classe: "classe", codigo: "codigo" },
      faltando: [], origemMapeamento: "automatico", totalLinhas: 1, codificacao: "utf-8", separador: ";",
    })),
    previa: vi.fn<(d: FormData) => Promise<ResultadoPrevia>>(async () => ({ ok: true, ...previaBase() })),
    confirmar: vi.fn<(d: FormData) => Promise<ResultadoPrevia>>(async () => ({ ok: true, ...previaBase({ confirmada: true, importacaoId: LOTE }) })),
    desfazer: vi.fn(async () => ({ ok: true, mensagem: "ok" })),
    ...sobrescrever,
  };
  render(<ImportadorCsv acoes={acoes} />);
  return acoes;
}

async function ateRevisar() {
  const usuario = userEvent.setup();
  await usuario.upload(screen.getByLabelText("Arquivo CSV"), new File(["data;tipo\n"], "a.csv", { type: "text/csv" }));
  await usuario.click(screen.getByRole("button", { name: "Ler arquivo" }));
  return usuario;
}

describe("ImportadorCsv: erro geral do lote e repeticao", () => {
  it("erro geral aparece na previa, bloqueia o botao de salvar e nao quebra a tabela", async () => {
    montar({ previa: vi.fn(async () => ({ ok: true as const, ...previaBase({ errosGerais: [MSG_CARTEIRA.limiteImportacao] }) })) });
    await ateRevisar();
    const salvar = await screen.findByRole("button", { name: "Salvar 1 lançamento" });
    expect(salvar).toBeDisabled();
    expect(screen.getByText(MSG_CARTEIRA.limiteImportacao)).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Prévia das linhas do arquivo" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2);
  });

  it("deadlock ao confirmar: 'Tentar novamente' repete com o mesmo arquivo, sem voltar ao passo 1", async () => {
    const confirmar = vi
      .fn<(d: FormData) => Promise<ResultadoPrevia>>()
      .mockResolvedValueOnce({ ok: false, erro: MSG_CARTEIRA.tenteNovamente, previa: previaBase(), repetir: true })
      .mockResolvedValueOnce({ ok: true, ...previaBase({ confirmada: true, importacaoId: LOTE }) });
    const acoes = montar({ confirmar });
    const usuario = await ateRevisar();
    await usuario.click(await screen.findByRole("button", { name: "Salvar 1 lançamento" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tente novamente");
    expect(acoes.analisar).toHaveBeenCalledTimes(1);

    await usuario.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Importação concluída");
    expect(confirmar).toHaveBeenCalledTimes(2);
    const arquivos = confirmar.mock.calls.map((c) => c[0].get("arquivo"));
    expect(arquivos[0]).toBeInstanceOf(File);
    expect(arquivos[1]).toBeInstanceOf(File);
    expect(acoes.analisar).toHaveBeenCalledTimes(1);
  });

  it("deadlock na previa: repete a previa sem reler o arquivo", async () => {
    const previa = vi
      .fn<(d: FormData) => Promise<ResultadoPrevia>>()
      .mockResolvedValueOnce({ ok: false, erro: MSG_CARTEIRA.tenteNovamente, repetir: true })
      .mockResolvedValueOnce({ ok: true, ...previaBase() });
    const acoes = montar({ previa });
    const usuario = await ateRevisar();
    await usuario.click(await screen.findByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("heading", { name: "2. Revisar" })).toBeInTheDocument();
    expect(previa).toHaveBeenCalledTimes(2);
    expect(acoes.analisar).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Tentar novamente" })).not.toBeInTheDocument();
  });
});
