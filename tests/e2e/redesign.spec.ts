import { expect, test, type Page } from "@playwright/test";
import { entrarComSenha } from "./helpers/ambiente";
import { semViolacoesAxe, VIEWPORTS } from "./helpers/carteira";

/**
 * Redesign (T-0005): acessibilidade (axe), capturas e rolagem horizontal nos dois temas, nas telas
 * principais, e o controle de tema. Usa o usuario demo ja semeado (npm run seed:demo); nao cria nem apaga nada.
 */
const EMAIL = "demo@plutos.local";
const SENHA = ["Demo", "Plutos", "2026"].join("-") + "!";

interface Tela {
  nome: string;
  url: string;
  pronta: (p: Page) => Promise<void>;
}

const h1 = (nome: string) => (p: Page) => expect(p.getByRole("heading", { level: 1, name: nome })).toBeVisible();

test.describe("redesign: claro e escuro", () => {
  for (const tema of ["light", "dark"] as const) {
    test(`axe, capturas e sem rolagem horizontal no tema ${tema} (360, 768 e 1280 px)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: tema });
      await entrarComSenha(page, EMAIL, SENHA);
      await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();

      await page.goto("/carteira");
      const href = async (codigo: string) =>
        (await page.getByRole("link", { name: `Ver detalhes de ${codigo}` }).first().getAttribute("href")) ?? "";
      const petr4 = await href("PETR4");
      const cdb = await href("CDB Banco Exemplo 110% CDI");
      expect(petr4).toMatch(/^\/carteira\//);

      const telas: Tela[] = [
        { nome: "inicio", url: "/", pronta: h1("Início") },
        { nome: "carteira", url: "/carteira", pronta: h1("Carteira") },
        { nome: "detalhe", url: petr4, pronta: h1("PETR4") },
        { nome: "detalhe-cdb", url: cdb, pronta: (p) => expect(p.getByRole("heading", { name: "Valor na curva" })).toBeVisible() },
        { nome: "novo", url: "/carteira/novo", pronta: h1("Adicionar ativo") },
        { nome: "importar", url: "/carteira/importar", pronta: h1("Importar planilha (CSV)") },
        { nome: "fontes", url: "/fontes-e-avisos", pronta: h1("Fontes e avisos") },
      ];

      for (const { largura, altura } of VIEWPORTS) {
        await page.setViewportSize({ width: largura, height: altura });
        for (const tela of telas) {
          await page.goto(tela.url);
          await tela.pronta(page);
          // Cada tela logada tem um unico "Sair" e o link "Fontes e avisos" no menu.
          await expect(page.getByRole("button", { name: "Sair" })).toHaveCount(1);
          await expect(page.getByRole("link", { name: "Fontes e avisos", exact: true })).toBeVisible();
          await semViolacoesAxe(page, `${tela.nome} ${tema} @${largura}px`);
          const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect.soft(estouro, `rolagem horizontal em ${tela.nome} ${tema} @${largura}px`).toBeLessThanOrEqual(0);
          if (largura !== 768) {
            await page.screenshot({ path: `tests/e2e/capturas/redesign-${tela.nome}-${tema}-${largura}.png`, fullPage: true });
          }
        }
      }
    });
  }

  test("detalhe a 360 px: lancamentos em cartoes legiveis, sem rolagem interna; em 1280 px segue tabela", async ({ page }) => {
    await entrarComSenha(page, EMAIL, SENHA);
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    await page.goto("/carteira");
    await page.getByRole("link", { name: "Ver detalhes de PETR4" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "PETR4" })).toBeVisible();
    const regiao = page.getByRole("region", { name: "Lançamentos" });
    const tabela = regiao.getByRole("table", { name: /^Lançamentos de PETR4/ });
    const rolagem = tabela.locator("xpath=..");

    await page.setViewportSize({ width: 360, height: 800 });
    await expect(tabela).toBeVisible();
    const medidas = await rolagem.evaluate((el) => ({ rolagem: el.scrollWidth, visivel: el.clientWidth }));
    expect(medidas.rolagem, "a lista de lancamentos nao deve rolar na horizontal no celular").toBeLessThanOrEqual(medidas.visivel);
    const linhas = tabela.getByRole("row");
    expect(await linhas.count()).toBeGreaterThan(1);
    const primeira = tabela.locator("tbody tr").first();
    for (const rotulo of ["Quantidade", "Preço unitário", "Valor", "Taxas", "Origem"]) {
      const exibido = await primeira.locator(`td[data-rotulo="${rotulo}"]`).evaluate((el) => getComputedStyle(el, "::before").content);
      expect(exibido).toBe(`"${rotulo}"`);
    }
    const apagar = primeira.getByRole("button", { name: /^Apagar: lançamento de/ });
    await expect(apagar).toBeVisible();
    const caixa = await apagar.boundingBox();
    expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect((caixa?.x ?? 0) + (caixa?.width ?? 0)).toBeLessThanOrEqual(360);
    await semViolacoesAxe(page, "detalhe PETR4 em cartoes @360px");

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(tabela.getByRole("columnheader", { name: "Preço unitário" })).toBeVisible();
    expect(await primeira.locator("td").first().evaluate((el) => getComputedStyle(el).display)).toBe("table-cell");
  });

  test("adicionar ativo a 1280 px: Tipo de ativo e Operacao comecam na mesma linha", async ({ page }) => {
    await entrarComSenha(page, EMAIL, SENHA);
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/carteira/novo");
    await expect(page.getByRole("heading", { level: 1, name: "Adicionar ativo" })).toBeVisible();
    const topo = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())?.y ?? Number.NaN;
    const rotulo = page.locator("label[for='l-classe']");
    const legenda = page.locator("fieldset", { has: page.locator("input[name='tipo']") }).locator("legend");
    expect(Math.abs((await topo(rotulo)) - (await topo(legenda)))).toBeLessThanOrEqual(1);
    const select = page.locator("#l-classe");
    const segmentado = page.locator("#l-tipo");
    expect(Math.abs((await topo(select)) - (await topo(segmentado)))).toBeLessThanOrEqual(1);
  });

  test("controle de tema: Automatico, Claro e Escuro, salvo em cookie e aplicado no servidor", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await entrarComSenha(page, EMAIL, SENHA);
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    const html = page.locator("html");
    const fundo = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await expect(html).not.toHaveAttribute("data-theme", /.*/);
    expect(await fundo()).toBe("rgb(244, 246, 249)");

    const botao = page.getByRole("button", { name: /Alternar tema/ });
    await expect(botao).toBeEnabled();
    await botao.click(); // automatico -> claro
    await expect(html).toHaveAttribute("data-theme", "light");
    await botao.click(); // claro -> escuro
    await expect(html).toHaveAttribute("data-theme", "dark");
    expect(await fundo()).toBe("rgb(9, 18, 30)");

    // Recarregar: o servidor ja entrega o tema escolhido (sem piscar).
    const resposta = await page.reload();
    expect(await resposta?.text()).toMatch(/<html[^>]*data-theme="dark"/);
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.getByRole("button", { name: /Alternar tema/ }).click(); // escuro -> automatico
    await expect(html).not.toHaveAttribute("data-theme", /.*/);
  });
});
