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
