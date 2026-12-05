import { statSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { entrarComSenha } from "../e2e/helpers/ambiente";
import { EMAIL_DEMO, haMercadoDemo, SENHA_DEMO } from "../e2e/helpers/demo";

/** Capturas reais da demonstracao (dados 100% ficticios), nos dois temas e num celular. Cada PNG < 500 KB. */
const PASTA = "docs/capturas";
const LIMITE_BYTES = 500 * 1024;
const ALTURA_MAXIMA = 1500;

const TELAS = [
  { nome: "painel", url: "/carteira", h1: "Carteira" },
  { nome: "ativo", url: "/ativos/EXMP3?de=acompanhar", h1: "EXMP3" },
  { nome: "noticias", url: "/noticias", h1: "Notícias" },
  { nome: "acompanhar", url: "/acompanhar", h1: "Lista de acompanhamento" },
  { nome: "status", url: "/status", h1: "Status das fontes" },
] as const;

async function abrir(page: Page, url: string, titulo: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible();
  await expect(page.locator(".esqueleto")).toHaveCount(0);
  // O indicador do servidor de desenvolvimento nao faz parte do produto.
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.evaluate(() => document.fonts.ready);
}

async function salvar(page: Page, arquivo: string): Promise<void> {
  const caminho = `${PASTA}/${arquivo}.png`;
  await page.screenshot({ path: caminho, animations: "disabled", caret: "hide" });
  expect(statSync(caminho).size, `${caminho} acima de 500 KB`).toBeLessThan(LIMITE_BYTES);
}

test.beforeAll(() => {
  expect(haMercadoDemo(), "rode npm run seed:demo:completo antes das capturas").toBe(true);
});

for (const tema of ["claro", "escuro"] as const) {
  test(`desktop, tema ${tema}`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ colorScheme: tema === "claro" ? "light" : "dark", reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrarComSenha(page, EMAIL_DEMO, SENHA_DEMO);
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    for (const t of TELAS) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await abrir(page, t.url, t.h1);
      // A janela cresce ate a altura do conteudo (com teto), para o menu lateral acompanhar a captura.
      const altura = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: 1280, height: Math.min(Math.max(altura, 800), ALTURA_MAXIMA) });
      await salvar(page, `${t.nome}-${tema}`);
    }
  });
}

test("celular", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await entrarComSenha(page, EMAIL_DEMO, SENHA_DEMO);
  await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
  await abrir(page, "/carteira", "Carteira");
  await salvar(page, "painel-celular");
  await abrir(page, "/ativos/EXMP3?de=acompanhar", "EXMP3");
  await salvar(page, "ativo-celular");
});
