import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { alvoLocal } from "../../scripts/alvo-local.mjs";
import {
  apagarUsuario,
  consentir,
  convidarEAbrir,
  criarMembroPronto,
  definirSenha,
  entrarComSenha,
  sql,
  usuarioExiste,
  type Membro,
} from "./helpers/ambiente";

/** Usuarios criados pelo teste em andamento; removidos ao final de cada teste. */
let criados: Membro[] = [];

test.afterEach(async () => {
  for (const membro of criados) await apagarUsuario(membro.id);
  criados = [];
});

async function novoMembroPronto(page: Page, prefixo: string): Promise<Membro> {
  const membro = await criarMembroPronto(page, prefixo);
  criados.push(membro);
  return membro;
}

async function semViolacoesAxe(page: Page) {
  const resultado = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  const resumo = resultado.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} no(s)`);
  expect(resumo, "violacoes de acessibilidade").toEqual([]);
}

test.describe("acesso e identidade", () => {
  test("convite leva a criar senha, consentimento e area inicial", async ({ page }) => {
    const membro = await convidarEAbrir(page, "convite");
    criados.push(membro);

    await definirSenha(page, membro.senha);
    await expect(page).toHaveURL(/\/consentimento$/);

    await consentir(page);
    await expect(page).toHaveURL(`${alvoLocal().urlApp}/`);
    await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
    await expect(page.getByText("Você está dentro.")).toBeVisible();
  });

  test("login com senha errada mostra mensagem generica e com senha certa entra", async ({ page }) => {
    const membro = await novoMembroPronto(page, "login");
    await page.getByRole("button", { name: "Sair" }).click();
    await expect(page).toHaveURL(/\/entrar$/);

    await entrarComSenha(page, membro.email, `${membro.senha}-errada`);
    await expect(page.getByRole("alert").filter({ hasText: "E-mail ou senha incorretos." })).toBeVisible();
    await expect(page).toHaveURL(/\/entrar$/);

    // Usuario inexistente recebe exatamente a mesma mensagem (nao revela cadastro).
    await entrarComSenha(page, `nao-existe-${membro.email}`, membro.senha);
    await expect(page.getByRole("alert").filter({ hasText: "E-mail ou senha incorretos." })).toBeVisible();

    await entrarComSenha(page, membro.email, membro.senha);
    await expect(page.getByText("Você está dentro.")).toBeVisible();
  });

  test("acessar a raiz sem sessao redireciona para /entrar", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/entrar$/);
    await expect(page.getByRole("heading", { level: 1, name: "Entrar" })).toBeVisible();
  });

  test("membro com ativo=false ve a tela de acesso suspenso", async ({ page }) => {
    const membro = await novoMembroPronto(page, "suspenso");

    expect(sql(`update public.membro set ativo = false where id = '${membro.id}' returning ativo`)).toContain("f");

    await page.goto("/");
    await expect(page).toHaveURL(/\/acesso-suspenso$/);
    await expect(page.getByRole("heading", { level: 1, name: "Acesso suspenso" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Seu acesso foi encerrado pelo titular." })).toBeVisible();
  });

  test("exclusao de conta com confirmacao por senha remove a conta", async ({ page }) => {
    const membro = await novoMembroPronto(page, "exclusao");

    await page.getByRole("button", { name: "Excluir minha conta e meus dados" }).click();
    await page.getByLabel("Digite sua senha para confirmar").fill(membro.senha);
    await page.getByRole("checkbox", { name: /Entendo que, depois da exclusão/ }).check();
    await page.getByRole("button", { name: "Excluir meus dados" }).click();

    await expect(page).toHaveURL(/\/entrar\?aviso=conta-excluida$/);
    await expect(page.getByRole("status").filter({ hasText: "Seus dados foram excluídos." })).toBeVisible();
    expect(await usuarioExiste(membro.id)).toBe(false);
    expect(sql(`select count(*) from public.membro where id = '${membro.id}'`)).toBe("0");

    // A conta nao existe mais: entrar com as mesmas credenciais falha.
    await entrarComSenha(page, membro.email, membro.senha);
    await expect(page.getByRole("alert").filter({ hasText: "E-mail ou senha incorretos." })).toBeVisible();
  });

  test("senha errada na exclusao nao apaga a conta", async ({ page }) => {
    const membro = await novoMembroPronto(page, "exclusao-senha");

    await page.getByRole("button", { name: "Excluir minha conta e meus dados" }).click();
    await page.getByLabel("Digite sua senha para confirmar").fill(`${membro.senha}-errada`);
    await page.getByRole("checkbox", { name: /Entendo que, depois da exclusão/ }).check();
    await page.getByRole("button", { name: "Excluir meus dados" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "Senha incorreta." })).toBeVisible();
    expect(await usuarioExiste(membro.id)).toBe(true);
  });

  test("titular unico recebe a mensagem de bloqueio ao excluir", async ({ page }) => {
    const membro = await novoMembroPronto(page, "titular");
    // O cenario exige um UNICO titular: outros titulares do banco local (o usuario demo) saem do papel e voltam depois.
    const outros = sql(`select id from public.membro where papel = 'titular' and id <> '${membro.id}'`).split(/\r?\n/).filter(Boolean);
    const lista = outros.map((id) => `'${id}'`).join(",");
    sql(`update public.membro set papel = 'titular' where id = '${membro.id}'`);
    if (lista) sql(`update public.membro set papel = 'familiar' where id in (${lista})`);

    try {
      await page.getByRole("button", { name: "Excluir minha conta e meus dados" }).click();
      await page.getByLabel("Digite sua senha para confirmar").fill(membro.senha);
      await page.getByRole("checkbox", { name: /Entendo que, depois da exclusão/ }).check();
      await page.getByRole("button", { name: "Excluir meus dados" }).click();

      await expect(
        page.getByRole("alert").filter({ hasText: "Você é o único titular ativo do grupo" }),
      ).toBeVisible();
      await expect(page).not.toHaveURL(/aviso=conta-excluida/);
      expect(await usuarioExiste(membro.id)).toBe(true);
    } finally {
      if (lista) sql(`update public.membro set papel = 'titular' where id in (${lista})`);
    }
  });
});

test.describe("seguranca no navegador", () => {
  test("respostas trazem os cabecalhos de seguranca esperados", async ({ page }) => {
    const resposta = await page.goto("/entrar");
    expect(resposta).not.toBeNull();
    const h = resposta!.headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["permissions-policy"]).toContain("camera=()");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("cookie de sessao e HttpOnly e invisivel ao JavaScript da pagina", async ({ page, context }) => {
    await novoMembroPronto(page, "cookie");

    const cookies = (await context.cookies()).filter((c) => c.name.startsWith("sb-"));
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) {
      expect(cookie.httpOnly, `cookie ${cookie.name}`).toBe(true);
      expect(cookie.sameSite, `cookie ${cookie.name}`).not.toBe("None");
    }
    const visivel = await page.evaluate(() => document.cookie);
    expect(visivel).not.toContain("sb-");
  });
});

test.describe("acessibilidade basica (axe, WCAG 2.2 AA)", () => {
  test("paginas publicas: entrar e fontes-e-avisos", async ({ page }) => {
    await page.goto("/entrar");
    await expect(page.getByRole("heading", { level: 1, name: "Entrar" })).toBeVisible();
    await semViolacoesAxe(page);

    await page.goto("/fontes-e-avisos");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await semViolacoesAxe(page);
  });

  test("paginas autenticadas: criar senha, consentimento e inicio", async ({ page }) => {
    const membro = await convidarEAbrir(page, "axe");
    criados.push(membro);
    await semViolacoesAxe(page);

    await definirSenha(page, membro.senha);
    await expect(page.getByRole("heading", { name: "Como o PLUTOS trata os seus dados" })).toBeVisible();
    await semViolacoesAxe(page);

    await consentir(page);
    await expect(page.getByText("Você está dentro.")).toBeVisible();
    await semViolacoesAxe(page);
  });
});
