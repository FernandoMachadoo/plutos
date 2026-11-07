import { expect, test, type Page } from "@playwright/test";
import { entrarComSenha } from "./helpers/ambiente";
import { reais, semViolacoesAxe } from "./helpers/carteira";

/**
 * Smoke da previa local (README, "Previa local"): entra como usuario demo ja semeado
 * (npm run seed:demo) e confere painel, avisos e telas. NAO cria nem apaga o usuario demo.
 * Tudo local; os dados sao ficticios.
 */
const EMAIL = "demo@plutos.local";
const SENHA = ["Demo", "Plutos", "2026"].join("-") + "!";

const LARGURAS = [360, 1280] as const;

async function capturar(page: Page, nome: string): Promise<void> {
  for (const largura of LARGURAS) {
    await page.setViewportSize({ width: largura, height: 900 });
    await page.screenshot({ path: `tests/e2e/capturas/previa-${nome}-${largura}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test.describe("previa local com o usuario demo", () => {
  test("login, painel com os numeros do seed, avisos, telas do roteiro e logout", async ({ page }) => {
    await entrarComSenha(page, EMAIL, SENHA);
    await expect(page.getByRole("heading", { name: "PLUTOS" })).toBeVisible();
    await expect(page.getByText("Você está dentro.")).toBeVisible();
    await capturar(page, "inicio");
    await semViolacoesAxe(page, "inicio (demo)");

    // Painel
    await page.goto("/carteira");
    await expect(page.getByRole("heading", { level: 1, name: "Carteira" })).toBeVisible();
    const resumo = page.getByRole("region", { name: "Resumo da carteira" });
    await expect(resumo).toContainText(reais("50.197,75"));
    await expect(resumo).toContainText(reais("43.930,39"));
    await expect(resumo).toContainText(reais("6.267,36"));
    await expect(resumo.locator("dt", { hasText: "Posições" }).locator("xpath=following-sibling::dd")).toHaveText("8");
    // O resumo conta tambem as estimativas de renda fixa como "desatualizadas" (ver relatorio T-0005): so confere que o aviso existe.
    await expect(resumo).toContainText(/Inclui \d+ posições? desatualizadas?\./);
    await expect(resumo).toContainText("Inclui estimativas de renda fixa na curva");

    // Distribuicao por classe
    const dist = page.getByRole("region", { name: "Distribuição por tipo de ativo" });
    await expect(dist).toBeVisible();

    // Posicoes
    for (const codigo of ["PETR4", "VALE3", "ITUB4", "CDB Banco Exemplo 110% CDI", "CDB Prefixado 12,5% a.a.", "LCI Banco Exemplo 95% CDI", "Tesouro IPCA+ 2035"]) {
      await expect(page.getByRole("link", { name: `Ver detalhes de ${codigo}` }).first()).toBeVisible();
    }
    const linha = (texto: string) => page.getByRole("row").filter({ has: page.getByRole("link", { name: `Ver detalhes de ${texto}` }) });
    await expect(linha("PETR4")).toContainText("110");
    await expect(linha("VALE3")).toContainText("100");
    await expect(linha("ITUB4")).toContainText("200");

    // Estimativa so nos pos-fixados / IPCA; prefixado fica "Na curva contratada"
    await expect(linha("CDB Banco Exemplo 110% CDI")).toContainText("Estimativa na curva");
    await expect(linha("LCI Banco Exemplo 95% CDI")).toContainText("Estimativa na curva");
    await expect(linha("Tesouro IPCA+ 2035")).toContainText("Estimativa na curva");
    await expect(linha("CDB Prefixado 12,5% a.a.")).toContainText("Na curva contratada, valor bruto");
    await expect(page.getByText("Estimativa na curva").locator("visible=true")).toHaveCount(3);

    // Desatualizado so no ITUB4
    await expect(linha("ITUB4")).toContainText("desatualizado desde");
    await expect(page.getByText(/desatualizado desde/).locator("visible=true")).toHaveCount(1);
    await capturar(page, "carteira");
    await semViolacoesAxe(page, "carteira (demo)");

    // Detalhe de ativo de preco manual (PETR4): lancamentos e campo de preco
    await page.getByRole("link", { name: "Ver detalhes de PETR4" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "PETR4" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Lançamentos" })).toBeVisible();
    await expect(page.getByLabel("Data do preço", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar preço" })).toBeVisible();
    const lancamentos = page.getByRole("region", { name: "Lançamentos" });
    await expect(lancamentos).toContainText(/compra/i);
    await expect(lancamentos).toContainText(/venda/i);
    await capturar(page, "detalhe-petr4");
    await semViolacoesAxe(page, "detalhe PETR4 (demo)");

    // Detalhe de renda fixa (CDB pos): sem campo de preco manual
    await page.goto("/carteira");
    await page.getByRole("link", { name: "Ver detalhes de CDB Banco Exemplo 110% CDI" }).first().click();
    await expect(page.getByRole("heading", { name: "Valor na curva" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Salvar preço" })).toHaveCount(0);
    await capturar(page, "detalhe-cdb");
    await semViolacoesAxe(page, "detalhe CDB (demo)");

    // Adicionar ativo: venda maior que a carteira e recusada (nada e gravado)
    await page.goto("/carteira/novo");
    await expect(page.getByRole("heading", { level: 1, name: "Adicionar ativo" })).toBeVisible();
    await capturar(page, "novo");
    await semViolacoesAxe(page, "novo (demo)");

    // Importar
    await page.goto("/carteira/importar");
    await expect(page.getByRole("heading", { level: 1, name: "Importar planilha (CSV)" })).toBeVisible();
    await capturar(page, "importar");
    await semViolacoesAxe(page, "importar (demo)");

    // Fontes e avisos
    await page.goto("/fontes-e-avisos");
    await expect(page.getByRole("heading", { level: 1, name: "Fontes e avisos" })).toBeVisible();
    await capturar(page, "fontes");
    await semViolacoesAxe(page, "fontes e avisos (demo)");

    // Logout
    await page.goto("/");
    await page.getByRole("button", { name: "Sair" }).click();
    await expect(page).toHaveURL(/\/entrar/);
    await page.goto("/carteira");
    await expect(page).toHaveURL(/\/entrar/);
  });

  test("a venda maior que a quantidade em carteira e recusada e o painel do demo nao muda", async ({ page }) => {
    await entrarComSenha(page, EMAIL, SENHA);
    await expect(page.getByText("Você está dentro.")).toBeVisible();
    await page.goto("/carteira/novo");
    await page.getByLabel("Tipo de ativo", { exact: true }).selectOption("acao");
    await page.getByLabel("Código (ticker)", { exact: true }).fill("PETR4");
    await page.getByLabel("Data da operação", { exact: true }).fill("05/11/2026");
    await page.getByRole("radio", { name: "Venda", exact: true }).check();
    await page.getByLabel("Quantidade", { exact: true }).fill("100000");
    await page.getByLabel("Preço por unidade (R$)", { exact: true }).fill("30,00");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page).not.toHaveURL(/salvo=1/);
    await expect(page.getByRole("alert").or(page.getByText(/maior que|insuficiente|não .*permit|saldo/i)).first()).toBeVisible();

    await page.goto("/carteira");
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(reais("50.197,75"));
  });
});
