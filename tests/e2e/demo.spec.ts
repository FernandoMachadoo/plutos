import { expect, test, type Page } from "@playwright/test";
import {
  apagarUsuario,
  convidarEAbrir,
  criarMembroPronto,
  definirSenha,
  entrarComSenha,
  sql,
  type Membro,
} from "./helpers/ambiente";
import { reais, semViolacoesAxe, VIEWPORTS } from "./helpers/carteira";
import { EMAIL_DEMO, haMercadoDemo, SENHA_DEMO } from "./helpers/demo";

/**
 * Jornadas sobre a demonstracao offline (npm run seed:demo:completo; dados 100% ficticios), estados de vazio,
 * erro e nao encontrado, movimento reduzido, e acessibilidade/rolagem nos dois temas em 360, 768 e 1280 px.
 * Nao cria nem apaga o usuario demo; os membros criados aqui sao removidos no fim.
 */
const criados: Membro[] = [];

test.beforeAll(() => {
  expect(haMercadoDemo(), "mercado ficticio ausente: rode npm run seed:demo:completo antes dos E2E").toBe(true);
});

test.afterAll(async () => {
  for (const m of criados) await apagarUsuario(m.id);
});

const h1 = (page: Page, nome: string) => expect(page.getByRole("heading", { level: 1, name: nome })).toBeVisible();

async function entrarNaDemo(page: Page): Promise<void> {
  await entrarComSenha(page, EMAIL_DEMO, SENHA_DEMO);
  await h1(page, "Início");
}

async function semRolagemHorizontal(page: Page, contexto: string): Promise<void> {
  const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(estouro, `rolagem horizontal em ${contexto}`).toBeLessThanOrEqual(0);
}

test.describe("jornadas na demonstracao", () => {
  test("entrar, ver a carteira, acompanhar, abrir o detalhe, ler noticias e conferir o status", async ({ page }) => {
    await entrarNaDemo(page);
    const faixa = page.getByRole("note").filter({ hasText: "Demonstração com dados fictícios." });
    await expect(faixa).toBeVisible();
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toBeVisible();

    await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Carteira", exact: true }).click();
    await h1(page, "Carteira");
    await expect(page.getByRole("link", { name: "Ver detalhes de PETR4" }).first()).toBeVisible();
    await expect(faixa).toBeVisible();

    await page.goto("/acompanhar");
    await h1(page, "Lista de acompanhamento");
    const tabela = page.getByRole("table", { name: /Ativos que você acompanha/ });
    const linha = (codigo: string) => tabela.getByRole("row").filter({ has: page.getByRole("link", { name: codigo, exact: true }) });
    await expect(linha("EXMP3")).toContainText(reais("24,86"));
    await expect(linha("NADA3").locator("[data-estado='sem_cotacao']")).toBeVisible();
    await expect(linha("FORA3").locator("[data-estado='sem_cobertura']")).toBeVisible();

    await linha("EXMP3").getByRole("link", { name: "EXMP3", exact: true }).click();
    await h1(page, "EXMP3");
    await expect(page.getByRole("region", { name: "Cotação" })).toContainText(reais("24,86"));
    await expect(page.getByRole("img", { name: /Fechamento de EXMP3/ })).toBeVisible();
    const noticiasDoAtivo = page.getByRole("list", { name: "Notícias" }).getByRole("article");
    expect(await noticiasDoAtivo.count()).toBeGreaterThan(1);

    await page.goto("/noticias");
    await h1(page, "Notícias");
    const artigos = page.getByRole("article");
    expect(await artigos.count()).toBeGreaterThan(3);
    // Todo link externo da demonstracao aponta para example.com.
    const externos = await page.locator("article a[target='_blank']").evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).hostname));
    expect(externos.length).toBeGreaterThan(3);
    for (const host of externos) expect(host).toMatch(/\.example\.com$/);
    await expect(page.getByText("Fato oficial", { exact: true }).locator("xpath=ancestor::article")).toHaveCount(0);

    await page.goto("/status");
    await h1(page, "Status das fontes");
    await expect(page.getByRole("meter", { name: "Uso da cota da Demonstração (dados sintéticos)" }).first()).toBeAttached();
    await expect(page.getByText("“Resposta fictícia fora do formato esperado”").locator("visible=true").first()).toBeVisible();
    await expect(page.locator("[data-estado='falhou']").locator("visible=true").first()).toBeVisible();

    await page.getByRole("button", { name: "Sair" }).click();
    await expect(page).toHaveURL(/\/entrar/);
  });
});

test.describe("vazio, erro e nao encontrado", () => {
  test("membro novo ve os estados vazios com o proximo passo", async ({ page }) => {
    criados.push(await criarMembroPronto(page, "demo-vazio"));
    await expect(page.getByRole("heading", { name: "Comece por aqui" })).toBeVisible();

    await page.goto("/carteira");
    await expect(page.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();

    await page.goto("/acompanhar");
    await expect(page.getByRole("heading", { name: "Você ainda não acompanha nenhum ativo" })).toBeVisible();

    await page.goto("/noticias?escopo=todas&ativo=FORA3");
    await expect(page.getByRole("heading", { name: "Nenhuma notícia encontrada" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ampliar para 30 dias" })).toBeVisible();

    await page.goto("/ativos/NADA3");
    await expect(page.getByText("O histórico deste ativo ainda não foi coletado.")).toBeVisible();
    await expect(page.getByText(/Nenhuma notícia de NADA3 nos últimos 30 dias/)).toBeVisible();

    await page.goto("/status");
    await h1(page, "Esta área é do titular.");

    const resposta = await page.goto("/ativos/NAOEXISTE9");
    expect(resposta?.status()).toBe(404);
    await h1(page, "Página não encontrada");
    await expect(page.getByRole("link", { name: "Ir para a lista de acompanhamento" })).toBeVisible();

    const geral = await page.goto("/nao-existe");
    expect(geral?.status()).toBe(404);
    await h1(page, "Página não encontrada");
  });

  test("falha de leitura no banco vira mensagem de erro com nova tentativa, e a tela volta", async ({ page }) => {
    await entrarNaDemo(page);
    sql("revoke select on public.noticia from authenticated");
    try {
      await page.goto("/noticias");
      await expect(page.getByRole("alert").filter({ hasText: "Não foi possível carregar as notícias." })).toBeVisible();
      await expect(page.getByRole("link", { name: "Tentar de novo" })).toBeVisible();
      await semViolacoesAxe(page, "noticias com erro");
    } finally {
      sql("grant select on public.noticia to authenticated");
    }
    await page.getByRole("link", { name: "Tentar de novo" }).click();
    await expect(page.getByRole("article").first()).toBeVisible();
  });
});

test.describe("movimento reduzido", () => {
  /** Cria no documento os dois elementos animados do design system e le o estilo calculado. */
  const animacoes = (page: Page) =>
    page.evaluate(() =>
      ["esqueleto", "barra-seg"].map((classe) => {
        const el = document.createElement("div");
        el.className = classe;
        // A barra de composicao anima os segmentos (> i); o esqueleto anima o proprio bloco.
        const alvo = classe === "barra-seg" ? el.appendChild(document.createElement("i")) : el;
        document.body.append(el);
        const nome = getComputedStyle(alvo).animationName;
        el.remove();
        return nome;
      }),
    );

  test("sem preferencia ha animacao; com reducao nenhuma animacao roda e as transicoes ficam instantaneas", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await entrarNaDemo(page);
    expect((await animacoes(page)).every((n) => n !== "none")).toBe(true);

    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const url of ["/", "/carteira", "/acompanhar", "/ativos/EXMP3", "/noticias", "/status"]) {
      await page.goto(url);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await animacoes(page), url).toEqual(["none", "none"]);
      const emMovimento = await page.evaluate(() =>
        [...document.querySelectorAll("body *")].filter((el) => {
          const s = getComputedStyle(el);
          return s.animationName !== "none" || s.transitionDuration.split(",").some((d) => Number.parseFloat(d) > 0.001);
        }).length,
      );
      expect(emMovimento, `elementos em movimento em ${url}`).toBe(0);
    }
  });
});

test.describe("acessibilidade e responsividade nos dois temas", () => {
  async function varrer(page: Page, telas: readonly { nome: string; url: string }[], tema: string): Promise<void> {
    for (const { largura, altura } of VIEWPORTS) {
      await page.setViewportSize({ width: largura, height: altura });
      for (const t of telas) {
        await page.goto(t.url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.locator("[aria-busy='true']")).toHaveCount(0);
        await expect(page.locator(".esqueleto")).toHaveCount(0);
        await semViolacoesAxe(page, `${t.nome} ${tema} @${largura}px`);
        await semRolagemHorizontal(page, `${t.nome} ${tema} @${largura}px`);
      }
    }
  }

  for (const tema of ["light", "dark"] as const) {
    test(`telas de mercado e publicas no tema ${tema}`, async ({ page }) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: tema });
      await varrer(
        page,
        [
          { nome: "entrar", url: "/entrar" },
          { nome: "definir-senha sem convite", url: "/definir-senha" },
          { nome: "fontes (publica)", url: "/fontes-e-avisos" },
          { nome: "404 publico", url: "/nao-existe" },
        ],
        tema,
      );
      await entrarNaDemo(page);
      await varrer(
        page,
        [
          { nome: "inicio", url: "/" },
          { nome: "acompanhar", url: "/acompanhar" },
          { nome: "ativo com historico", url: "/ativos/EXMP3" },
          { nome: "ativo sem dado", url: "/ativos/NADA3" },
          { nome: "noticias", url: "/noticias" },
          { nome: "status", url: "/status" },
          { nome: "404 de ativo", url: "/ativos/NAOEXISTE9" },
        ],
        tema,
      );
    });

    test(`consentimento e acesso suspenso no tema ${tema}`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.emulateMedia({ colorScheme: tema });
      const membro = await convidarEAbrir(page, `demo-axe-${tema}`);
      criados.push(membro);
      await definirSenha(page, membro.senha);
      await h1(page, "Como o PLUTOS trata os seus dados");
      await varrer(page, [{ nome: "consentimento", url: "/consentimento" }], tema);
      sql(`update public.membro set ativo = false where id = '${membro.id}'`);
      await varrer(page, [{ nome: "acesso suspenso", url: "/acesso-suspenso" }], tema);
    });
  }
});
