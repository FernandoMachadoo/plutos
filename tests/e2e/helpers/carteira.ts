import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Apoio dos E2E da carteira. Tudo contra o app e o banco LOCAIS. */

export interface Lancamento {
  classe: "acao" | "fii" | "etf" | "bdr" | "tesouro" | "cdb" | "lci" | "lca" | "fundo" | "outro";
  codigo: string;
  data: string;
  /** Renda variavel e fundo: quantidade e preco unitario. */
  quantidade?: string;
  preco?: string;
  /** Renda fixa (e Tesouro por valor): valor total. */
  valor?: string;
  indexador?: "pre" | "cdi" | "selic" | "ipca";
  percentual?: string;
  taxa?: string;
  vencimento?: string;
  /** Marca "Salvar e adicionar outro" em vez de "Salvar". */
  adicionarOutro?: boolean;
}

const ROTULO_CODIGO: Record<Lancamento["classe"], string> = {
  acao: "Código (ticker)",
  fii: "Código (ticker)",
  etf: "Código (ticker)",
  bdr: "Código (ticker)",
  tesouro: "Título",
  cdb: "Identificação do título",
  lci: "Identificação do título",
  lca: "Identificação do título",
  fundo: "CNPJ do fundo",
  outro: "Identificação do ativo",
};

/** Preenche /carteira/novo e salva. Nao confere o resultado (cada teste confere o que lhe interessa). */
export async function preencherLancamento(page: Page, l: Lancamento): Promise<void> {
  await page.goto("/carteira/novo");
  await expect(page.getByRole("heading", { level: 1, name: "Adicionar ativo" })).toBeVisible();
  await page.getByLabel("Tipo de ativo", { exact: true }).selectOption(l.classe);

  await page.getByLabel(ROTULO_CODIGO[l.classe], { exact: true }).fill(l.codigo);
  await page.getByLabel("Data da operação", { exact: true }).fill(l.data);

  if (l.classe === "tesouro") {
    if (l.valor === undefined) {
      await page.getByRole("radio", { name: "Quantidade e preço unitário" }).check();
    }
  }
  if (l.valor !== undefined) {
    await page.getByLabel("Valor total (R$)", { exact: true }).fill(l.valor);
  } else {
    await page.getByLabel(l.classe === "fundo" ? "Quantidade de cotas" : "Quantidade", { exact: true }).fill(l.quantidade ?? "");
    await page.getByLabel(l.classe === "fundo" ? "Preço da cota (R$)" : "Preço por unidade (R$)", { exact: true }).fill(l.preco ?? "");
  }

  if (l.indexador) {
    await page.getByLabel("Indexador", { exact: true }).selectOption(l.indexador);
    if (l.percentual) await page.getByLabel(/^Percentual d[oa] (CDI|Selic) \(%\)$/).fill(l.percentual);
    if (l.taxa) await page.getByLabel(/^Taxa ao ano/).fill(l.taxa);
    if (l.vencimento) await page.getByLabel("Vencimento", { exact: true }).fill(l.vencimento);
  }

  await page.getByRole("button", { name: l.adicionarOutro ? "Salvar e adicionar outro" : "Salvar", exact: true }).click();
}

/** Lanca e espera o redirecionamento de sucesso. */
export async function lancar(page: Page, l: Lancamento): Promise<void> {
  await preencherLancamento(page, l);
  await expect(page).toHaveURL(l.adicionarOutro ? /\/carteira\/novo\?salvo=1$/ : /\/carteira\?salvo=1$/);
}

/** Abre o detalhe de um ativo pelo link do painel. */
export async function abrirDetalhe(page: Page, codigo: string): Promise<void> {
  await page.goto("/carteira");
  await page.getByRole("link", { name: `Ver detalhes de ${codigo}` }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: codigo })).toBeVisible();
}

export async function informarPreco(page: Page, data: string, preco: string): Promise<void> {
  await page.getByLabel("Data do preço", { exact: true }).fill(data);
  await page.getByLabel(/^Preço (por unidade|da cota) \(R\$\)$/).fill(preco);
  await page.getByRole("button", { name: "Salvar preço" }).click();
  await expect(page.getByText("Preço salvo.")).toBeVisible();
}

/** Texto de um valor em reais como o Intl pt-BR o escreve (aceita espaco comum ou nao separavel). */
export function reais(valor: string): RegExp {
  return new RegExp(`R\\$\\s*${valor.replace(/\./g, "\\.")}`);
}

export const CSV_VALIDO = [
  "data;tipo;classe;codigo;quantidade;preco_unitario;valor;taxas",
  "2025-03-10;compra;acao;VALE3;10;60,00;;",
  "2025-03-11;compra;acao;ITUB4;5;30,00;;",
  "",
].join("\r\n");

export const CSV_COM_ERRO = [
  "data;tipo;classe;codigo;quantidade;preco_unitario;valor;taxas",
  "2025-03-10;compra;acao;VALE3;10;60,00;;",
  "2025-03-11;compra;acao;ITUB4;abc;30,00;;",
  "2099-01-01;compra;acao;WEGE3;1;40,00;;",
  "",
].join("\r\n");

export function arquivoCsv(nome: string, conteudo: string) {
  return { name: nome, mimeType: "text/csv", buffer: Buffer.from(conteudo, "utf8") };
}

/**
 * Escolhe o arquivo e clica em "Ler arquivo". Espera a hidratacao do importador antes (o React marca o
 * no do input com __reactProps$...): sem isso, o evento de troca do arquivo se perde e o app avisa
 * "Escolha um arquivo CSV".
 */
export async function lerCsv(page: Page, arquivo: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.getElementById("arquivo-csv");
    return el !== null && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  });
  await page.getByLabel("Arquivo CSV").setInputFiles(arquivo);
  await page.getByRole("button", { name: "Ler arquivo" }).click();
}

export const VIEWPORTS = [
  { largura: 360, altura: 800 },
  { largura: 768, altura: 1024 },
  { largura: 1280, altura: 900 },
] as const;

export async function semViolacoesAxe(page: Page, contexto: string): Promise<void> {
  const resultado = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const resumo = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.length} no(s) - ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`,
  );
  expect.soft(resumo, `violacoes de acessibilidade em ${contexto}`).toEqual([]);
}

/** Espera a hidratacao do React no elemento (o React marca o no com __reactProps$...). */
export async function aguardarHidratacao(page: Page, idDoElemento: string): Promise<void> {
  await page.waitForFunction((id) => {
    const el = document.getElementById(id);
    return el !== null && Object.keys(el).some((k) => k.startsWith("__reactProps"));
  }, idDoElemento);
}
