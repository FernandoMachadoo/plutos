import { expect, test, type Page } from "@playwright/test";
import { alvoLocal } from "../../scripts/alvo-local.mjs";
import { apagarUsuario, criarMembroPronto, entrarComSenha, type Membro } from "./helpers/ambiente";
import { lancar, semViolacoesAxe, VIEWPORTS } from "./helpers/carteira";
import { haMercadoDemo, restaurarMercadoDemo, retirarMercadoDemo } from "./helpers/demo";
import {
  encherLista,
  fixarRelogio,
  limparMercadoFe,
  prepararMercadoFe,
  RELOGIO,
  tornarTitular,
} from "./helpers/mercado";

/**
 * M2: telas de mercado (T-0006, ondas A a E) com dados SINTETICOS (prefixo FE) e relogio injetado por cookie.
 * Dois membros criados pelo fluxo real: um titular (com carteira em ativos FE) e um familiar.
 */
test.describe.configure({ mode: "serial" });

let titular: Membro;
let familiar: Membro;

const nb = (t: string) => t.replaceAll("R$ ", "R$ ");

async function entrar(page: Page, m: Membro, relogio: string = RELOGIO.aberto): Promise<void> {
  await fixarRelogio(page.context(), relogio);
  await entrarComSenha(page, m.email, m.senha);
  await expect(page.getByRole("heading", { level: 1, name: "Início" })).toBeVisible();
}

/** Linha da tabela do ativo. Na carteira o link se chama "Ver detalhes de X"; na lista, so "X". */
const linhaDe = (page: Page, codigo: string, nomeLink: string = codigo) =>
  page.getByRole("row").filter({ has: page.getByRole("link", { name: nomeLink, exact: true }) });
const linhaCarteira = (page: Page, codigo: string) => linhaDe(page, codigo, `Ver detalhes de ${codigo}`);

/** Este spec controla todo o mercado: o mercado ficticio da demonstracao, se semeado, sai e volta no fim. */
let tinhaDemo = false;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  tinhaDemo = haMercadoDemo();
  if (tinhaDemo) retirarMercadoDemo();
  limparMercadoFe();
  const ctxA = await browser.newContext({ baseURL: alvoLocal().urlApp, locale: "pt-BR" });
  const a = await ctxA.newPage();
  titular = await criarMembroPronto(a, "fe-titular");
  tornarTitular(titular.id);
  prepararMercadoFe();
  await lancar(a, { classe: "acao", codigo: "FEAA3", data: "10/03/2026", quantidade: "10", preco: "30,00" });
  await lancar(a, { classe: "acao", codigo: "FEBB4", data: "10/03/2026", quantidade: "5", preco: "10,00" });
  await lancar(a, { classe: "fii", codigo: "FECC11", data: "10/03/2026", quantidade: "3", preco: "90,00" });
  await lancar(a, { classe: "acao", codigo: "FEXX3", data: "10/03/2026", quantidade: "2", preco: "20,00" });
  await ctxA.close();

  const ctxB = await browser.newContext({ baseURL: alvoLocal().urlApp, locale: "pt-BR" });
  familiar = await criarMembroPronto(await ctxB.newPage(), "fe-familiar");
  await ctxB.close();
});

test.afterAll(async () => {
  limparMercadoFe();
  for (const m of [titular, familiar]) if (m) await apagarUsuario(m.id);
  if (tinhaDemo) restaurarMercadoDemo();
});

test.describe("menu (onda A)", () => {
  test("desktop: 8 itens para o titular, 7 para o familiar; Status das fontes so do titular", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, titular);
    const menu = page.getByRole("navigation", { name: "Principal" });
    await expect(menu.getByRole("link")).toHaveCount(8);
    for (const nome of ["Início", "Carteira", "Lista de acompanhamento", "Notícias", "Adicionar ativo", "Importar planilha (CSV)", "Status das fontes", "Fontes e avisos"]) {
      await expect(menu.getByRole("link", { name: nome, exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Sair" }).click();

    await entrar(page, familiar);
    await expect(menu.getByRole("link")).toHaveCount(7);
    await expect(menu.getByRole("link", { name: "Status das fontes" })).toHaveCount(0);
  });

  test("celular: 5 itens na barra, sem Adicionar/Importar/Status, e Fontes e avisos unico", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await entrar(page, titular);
    const menu = page.getByRole("navigation", { name: "Principal" });
    await expect(menu.getByRole("link")).toHaveCount(5);
    await expect(menu.getByRole("link", { name: "Acompanhar", exact: false })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Adicionar ativo" })).toBeHidden();
    await expect(page.getByRole("link", { name: "Fontes e avisos", exact: true })).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // O Inicio ganhou os atalhos de mercado.
    const mercado = page.getByRole("navigation", { name: "Mercado" });
    await expect(mercado.getByRole("link", { name: "Lista de acompanhamento" })).toBeVisible();
    await expect(mercado.getByRole("link", { name: "Notícias" })).toBeVisible();
  });
});

test.describe("carteira com cotacao automatica (onda A)", () => {
  test("pregao aberto: selos atualizado, atrasado e desatualizado, nota do resumo e link do titular", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, titular);
    await page.goto("/carteira");
    await expect(page.getByRole("heading", { level: 1, name: "Carteira" })).toBeVisible();
    await expect(page.getByText(/^Dados de mercado (atualizados|atrasados)/)).toBeVisible();

    const aa = linhaCarteira(page, "FEAA3").locator('[data-estado="atualizado"]');
    await expect(aa).toHaveText("FonteTeste · 14:30 · atraso até 30 min");
    await expect(linhaCarteira(page, "FEBB4").locator('[data-estado="atrasado"]')).toHaveText("Atrasado: última atualização às 11:00 (há 3 h 40 min) · FonteTeste");
    await expect(linhaCarteira(page, "FECC11").locator('[data-estado="desatualizado"]')).toContainText("Desatualizado desde 03/11 às 17:50 · FonteTeste");
    await expect(linhaCarteira(page, "FECC11")).toContainText("O valor mostrado é o último coletado.");
    // Sem cotacao automatica para o ativo: o selo do M1 continua.
    await expect(linhaCarteira(page, "FEXX3")).toContainText("Sem preço");

    const resumo = page.getByRole("region", { name: "Resumo da carteira" });
    await expect(resumo).toContainText("Inclui 2 posições com cotação atrasada.");
    await expect(resumo.getByRole("link", { name: "Ver status das fontes" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Status das fontes", exact: true })).toHaveCount(1); // so o do menu: o da linha tem outro nome
    await expect(page.getByRole("link", { name: /^Status das fontes: ver as coletas$/ })).toBeVisible();
  });

  test("pregao fechado: Fechamento de 06/11 e linha de mercado fechado", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, titular, RELOGIO.fechado);
    await page.goto("/carteira");
    await expect(page.getByText("Mercado fechado. Último fechamento: 06/11/2026.")).toBeVisible();
    await expect(linhaCarteira(page, "FEAA3").locator('[data-estado="fechado"]')).toHaveText("FonteTeste · Fechamento de 06/11");
  });

  test("detalhe da posicao: selo, link para o mercado e texto de apoio condicional", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, titular);
    await page.goto("/carteira");
    await page.getByRole("link", { name: "Ver detalhes de FEAA3" }).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "FEAA3" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Posição" }).locator('[data-estado="atualizado"]')).toBeVisible();
    await expect(page.getByText("Este ativo tem cotação automática. Vale o valor mais recente entre a cotação e o preço que você informar.")).toBeVisible();
    const link = page.getByRole("link", { name: "Cotação, histórico e notícias de FEAA3" });
    await expect(link).toHaveAttribute("href", "/ativos/FEAA3?de=carteira");

    // Sem cobertura: o texto antigo fica como estava.
    await page.goto("/carteira");
    await page.getByRole("link", { name: "Ver detalhes de FEXX3" }).first().click();
    await expect(page.getByText("O PLUTOS ainda não tem cotações automáticas.")).toBeVisible();
    await expect(page.getByText("Este ativo tem cotação automática.")).toHaveCount(0);
  });
});

test.describe("lista de acompanhamento (onda B)", () => {
  test("vazia para o familiar, com carteira para o titular; adicionar, repetir, nao encontrado, remover e desfazer", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, familiar);
    await page.goto("/acompanhar");
    await expect(page.getByRole("heading", { level: 1, name: "Lista de acompanhamento" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Você ainda não acompanha nenhum ativo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Status das fontes" })).toHaveCount(0);
    await page.getByRole("button", { name: "Sair" }).click();

    await entrar(page, titular);
    await page.goto("/acompanhar");
    await expect(page.getByRole("heading", { level: 1, name: "Lista de acompanhamento" })).toBeVisible();
    // So carteira: o grupo "Adicionados" mostra a linha unica.
    await expect(page.getByRole("rowgroup").getByText("Da sua carteira (4)")).toBeVisible();
    await expect(page.getByText("Você ainda não adicionou nenhum ativo. Use o campo acima.").filter({ visible: true })).toBeVisible();
    await expect(linhaDe(page, "FEAA3")).toContainText(nb("R$ 37,80"));
    await expect(linhaDe(page, "FEAA3")).toContainText("Automática");
    await expect(linhaDe(page, "FEBB4").locator('[data-estado="atrasado"]')).toBeVisible();
    await expect(page.getByText("Neste computador, a cotação automática cobre 5 ativos")).toBeVisible();
    await expect(page.getByText("Consultas da FonteTeste neste mês: 3.120 de 15.000 (20,8%)")).toBeVisible();

    const campo = page.getByRole("textbox", { name: "Código do ativo" });
    const acompanhar = page.getByRole("button", { name: "Acompanhar", exact: true });
    await page.waitForFunction(() => {
      const el = document.getElementById("ac-codigo");
      return el !== null && Object.keys(el).some((k) => k.startsWith("__reactProps"));
    });

    // codigo inexistente
    await campo.fill("zzzz9");
    await acompanhar.click();
    await expect(page.getByRole("alert").filter({ hasText: 'O PLUTOS não encontrou "ZZZZ9" no cadastro.' })).toBeVisible();
    await expect(campo).toHaveValue("zzzz9");

    // ativo ja na carteira
    await campo.fill("feaa3");
    await acompanhar.click();
    await expect(page.getByRole("status").filter({ hasText: "FEAA3 já está na lista porque está na sua carteira." })).toBeVisible();

    // adicionado, coberto, ainda sem coleta
    await campo.fill("feee3");
    await acompanhar.click();
    await expect(page.getByRole("status").filter({ hasText: "FEEE3 foi adicionado. O histórico de até 3 meses é carregado na próxima coleta." })).toBeVisible();
    await expect(linhaDe(page, "FEEE3").locator('[data-estado="aguardando"]')).toHaveText("Aguardando a primeira coleta");
    await expect(page.getByRole("meter", { name: "Ativos adicionados por você" })).toHaveAttribute("aria-valuetext", "1 de 30 ativos adicionados por você");

    // repetido
    await campo.fill("FEEE3");
    await acompanhar.click();
    await expect(page.getByRole("status").filter({ hasText: "Você já acompanha FEEE3." })).toBeVisible();

    // o mesmo ativo "sem dado" na fonte
    await campo.fill("FEDD3");
    await acompanhar.click();
    await expect(linhaDe(page, "FEDD3").locator('[data-estado="sem_cotacao"]')).toBeVisible();

    // remover e desfazer
    await linhaDe(page, "FEEE3").getByRole("button", { name: "Parar de acompanhar: FEEE3" }).click();
    await expect(page.getByRole("status").filter({ hasText: "FEEE3 saiu da sua lista." })).toBeVisible();
    await expect(linhaDe(page, "FEEE3")).toHaveCount(0);
    await page.getByRole("button", { name: "Desfazer" }).click();
    await expect(page.getByRole("status").filter({ hasText: "FEEE3 voltou para a sua lista." })).toBeVisible();
    await expect(linhaDe(page, "FEEE3")).toHaveCount(1);
  });

  test("o outro membro nao ve a lista do titular (AC-14) e o limite de 30 trava o formulario", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await entrar(page, familiar);
    await page.goto("/acompanhar");
    await expect(page.getByRole("heading", { name: "Você ainda não acompanha nenhum ativo" })).toBeVisible();
    await expect(page.getByRole("link", { name: "FEEE3", exact: true })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "FEAA3", exact: true })).toHaveCount(0);
    await expect(page.getByRole("meter", { name: "Ativos adicionados por você" })).toHaveAttribute("aria-valuetext", "0 de 30 ativos adicionados por você");
    await page.getByRole("button", { name: "Sair" }).click();

    // 2 ja adicionados + 28 = 30
    encherLista(titular.id, 28);
    await entrar(page, titular);
    await page.goto("/acompanhar");
    await expect(page.getByRole("meter", { name: "Ativos adicionados por você" })).toHaveAttribute("aria-valuetext", "30 de 30 ativos adicionados por você");
    await expect(
      page.getByText("Você chegou ao limite de 30 ativos adicionados. Pare de acompanhar um deles para abrir uma vaga. Os ativos da sua carteira não entram na conta."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Acompanhar", exact: true })).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Código do ativo" })).toBeDisabled();
  });
});

test.describe("detalhe do ativo e grafico (onda C)", () => {
  test("cotacao, procedencia, periodo sem recarregar, descricao, tabela e lacuna", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await entrar(page, titular);
    await page.goto("/ativos/FEAA3?de=acompanhar");
    await expect(page.getByRole("heading", { level: 1, name: "FEAA3" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Lista de acompanhamento", exact: true }).first()).toBeVisible();

    const cotacao = page.getByRole("region", { name: "Cotação" });
    await expect(cotacao).toContainText(nb("R$ 37,80"));
    await expect(cotacao.locator('[data-estado="atualizado"]')).toHaveText("FonteTeste · 14:30 · atraso até 30 min");
    const proc = cotacao.locator("details", { hasText: "Procedência da cotação" });
    await expect(proc).toHaveAttribute("open", "");
    await expect(proc).toContainText("FonteTeste (Cotações sintéticas)");
    await expect(proc).toContainText("06/11/2026 às 14:30 (horário de Brasília)");
    await expect(proc).toContainText("A fonte atualiza a cada 30 minutos. O valor pode estar defasado e pode diferir do que a sua corretora mostra.");
    await expect(proc).toContainText("dados sintéticos; sem garantia de precisão");
    await expect(cotacao.getByText("Está na sua carteira (acompanhado automaticamente).")).toBeVisible();
    await expect(cotacao.getByRole("link", { name: "Ver na carteira" })).toBeVisible();

    // periodo: padrao 3 meses; seta troca sem recarregar e o foco continua no radio
    const grupo = page.getByRole("radiogroup", { name: "Período do gráfico" });
    await expect(grupo.getByRole("radio")).toHaveCount(3);
    await expect(grupo.getByRole("radio", { name: "3 meses" })).toBeChecked();
    const img3 = page.getByRole("img", { name: "Fechamento de FEAA3 em 3 meses" });
    await expect(img3).toBeVisible();
    await expect(img3).toHaveAccessibleDescription(/variação de .*Mínimo de .* e máximo de .*Os mesmos pontos estão na tabela abaixo\./);
    const d3 = await page.locator(".painel-3m path.grafico-linha").getAttribute("d");
    expect((d3 ?? "").match(/M/g)).toHaveLength(2); // a lacuna de 21 a 23/10 interrompe a linha

    const urlAntes = page.url();
    await grupo.getByRole("radio", { name: "3 meses" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(grupo.getByRole("radio", { name: "Desde o início" })).toBeChecked();
    await expect(grupo.getByRole("radio", { name: "Desde o início" })).toBeFocused();
    expect(page.url()).toBe(urlAntes);
    await expect(page.getByRole("img", { name: "Fechamento de FEAA3 em todo o histórico" })).toBeVisible();
    await expect(img3).toBeHidden();
    await expect(grupo.getByRole("radio", { name: "Desde o início" })).toHaveAccessibleDescription(/Fechamento de FEAA3 em todo o histórico/);

    // tabela alternativa: mesma contagem do resumo
    const resumo = page.locator("summary", { hasText: "Ver os pontos em tabela" });
    await expect(resumo).toHaveText(/^Ver os pontos em tabela \(\d+ pregões\)$/, { useInnerText: true });
    const n = Number(/\((\d+) pregões\)/.exec(await resumo.innerText())?.[1]);
    expect(n).toBeGreaterThan(20);
    await resumo.click();
    const tabela = page.getByRole("table", { name: "Fechamentos de FEAA3 em todo o histórico" });
    await expect(tabela).toBeVisible();
    await expect(tabela.locator("tbody tr").filter({ hasNot: page.locator("td[colspan]") })).toHaveCount(n);
    await expect(tabela.getByText("21/10 a 23/10/2026: sem dado. O PLUTOS não preenche dias sem coleta.")).toBeVisible();
    await expect(page.getByText("3 pregões sem dado (21/10 a 23/10). Ficam em branco, não são preenchidos.").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("Preços de fechamento sem ajuste por proventos nem desdobramentos.").filter({ visible: true })).toBeVisible();

    // acompanhar / parar pelo detalhe
    await page.goto("/ativos/FEDD3?de=noticias");
    await page.getByRole("button", { name: "Acompanhar FEDD3" }).click();
    await expect(page.getByRole("button", { name: "Parar de acompanhar FEDD3" })).toBeVisible();
  });

  test("estados do historico: 1 ponto, poucos pontos, sem historico e sem cobertura", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await entrar(page, titular);

    await page.goto("/ativos/FEBB4");
    await expect(page.getByText(nb("Há 1 fechamento: R$ 12,34 em 06/11/2026. O gráfico aparece a partir de 2 pontos.")).filter({ visible: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Cotação" }).locator('[data-estado="atrasado"]')).toBeVisible();

    await page.goto("/ativos/FECC11");
    await expect(page.getByRole("region", { name: "Cotação" }).locator('[data-estado="desatualizado"]')).toBeVisible();
    await expect(page.getByText("Histórico disponível desde 27/10/2026.").filter({ visible: true })).toBeVisible();
    await expect(page.getByText("O último fechamento é de 03/11. Há 2 pregões sem dado.")).toBeVisible();

    await page.goto("/ativos/FEDD3");
    await expect(page.getByText("O histórico deste ativo ainda não foi coletado.")).toBeVisible();
    await expect(page.getByText("A carga inicial de até 3 meses roda na próxima coleta, com o computador ligado.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Cotação" }).locator('[data-estado="sem_cotacao"]')).toHaveText("Sem cotação na fonte · FonteTeste não tem dado deste ativo");

    await page.goto("/ativos/FEXX3");
    await expect(page.getByText("Não há fonte automática de histórico para este ativo nesta etapa. O histórico começa quando houver cotação automática.")).toBeVisible();
    await expect(page.getByRole("region", { name: "Cotação" }).locator('[data-estado="sem_cobertura"]')).toHaveText("Sem cotação automática nesta etapa");

    // codigo que nao existe no catalogo: 404 de verdade
    const resposta = await page.goto("/ativos/NAOEXISTE9");
    expect(resposta?.status()).toBe(404);
  });
});

test.describe("noticias (onda D)", () => {
  test("cartoes, rotulos, atribuicao, links externos seguros e texto escapado", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    let dialogos = 0;
    page.on("dialog", async (d) => {
      dialogos += 1;
      await d.dismiss();
    });
    const requisicoesExternas: string[] = [];
    page.on("request", (r) => {
      if (!r.url().startsWith("http://127.0.0.1")) requisicoesExternas.push(r.url());
    });
    await entrar(page, titular);
    await page.goto("/noticias?escopo=todas");
    await expect(page.getByRole("heading", { level: 1, name: "Notícias" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Aviso" })).toHaveCount(1);
    await expect(page.getByText("A ligação das notícias a ativos é automática e pode errar.")).toBeVisible();

    const lista = page.getByRole("list", { name: "Notícias de Hoje" });
    await expect(lista).toBeVisible();
    const n1 = page.getByRole("article", { name: "FE Empresa Alfa anuncia plano de investimentos para 2027 (abre em nova aba)" });
    await expect(n1).toBeVisible();
    await expect(n1.getByText("Notícia", { exact: true })).toBeVisible();
    await expect(n1.getByText("fe-teste.example")).toBeVisible();
    await expect(n1.getByText("Publicada em 06/11/2026 às 13:40")).toBeVisible();
    await expect(n1.getByRole("link", { name: "FEAA3", exact: true })).toHaveAttribute("href", "/ativos/FEAA3?de=noticias");
    await expect(n1.getByRole("link", { name: /^FEBB4,? sugerido$/ })).toBeVisible();
    await expect(n1.getByText("Leitura do PLUTOS · gerada por regras automáticas")).toBeVisible();
    await expect(n1.getByText("Ligada a FEAA3 porque o título cita o código. Confiança da ligação: alta.")).toBeVisible();
    await expect(n1.getByText("Ligação sugerida pelo PLUTOS; pode estar errada. Confira na fonte. Confiança da ligação: baixa. Esta ligação tem baixa confiança.")).toBeVisible();
    await expect(n1.getByText("Tom do texto: negativo (indicativo), segundo um modelo automático. O tom não indica o efeito sobre o preço.")).toBeVisible();
    await expect(n1.getByText(/^Coletada há 2 h 30 min via GDELT/)).toBeVisible();

    // item em ingles
    const n2 = page.locator("article", { has: page.locator('h3[lang="en"]') });
    await expect(n2).toHaveCount(1);
    await expect(n2.getByText("Inglês", { exact: true })).toBeVisible();
    await expect(n2.getByText("Tom não avaliado.")).toBeVisible();

    // rotulos: fato oficial so da CVM; "FATO RELEVANTE" no titulo de um item GDELT continua Noticia
    await expect(page.getByText("Fato oficial", { exact: true })).toHaveCount(2); // 1 cartao + 1 item da legenda
    await expect(page.locator("article", { hasText: "Fato relevante da Empresa Gama" }).getByText("Fato oficial", { exact: true })).toBeVisible();
    await expect(page.locator("article", { hasText: "FATO RELEVANTE: texto de titulo" }).getByText("Notícia", { exact: true })).toBeVisible();
    await expect(page.locator("article", { hasText: "Coluna: o que esperar" }).getByText("Opinião", { exact: true })).toBeVisible();
    await expect(page.locator("article", { hasText: "Fato relevante da Empresa Gama" }).getByText("Fonte: CVM, dados abertos (ODbL)")).toBeVisible();
    await expect(page.locator("article", { hasText: "Fato relevante da Empresa Gama" }).getByText("Documento oficial desta empresa na CVM.")).toBeVisible();

    // titulo com HTML: aparece como texto, sem elemento
    await expect(page.getByText("FE <img src=x onerror=alert(1)> título com marcação")).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);

    // item sem vinculo: resumo indisponivel (NO-10)
    await expect(page.locator("article", { hasText: "título com marcação" }).getByText("Resumo indisponível. Abra a matéria na fonte.")).toBeVisible();

    // SEG-32: todo link externo abre em nova aba com rel seguro
    // todos os links externos do APP; ficam de fora so os do painel de desenvolvimento do Next (classe nextjs-*)
    const externos = page.locator('a[href^="http"]:not([class^="nextjs-"])');
    const total = await externos.count();
    expect(total).toBeGreaterThanOrEqual(6);
    for (let i = 0; i < total; i++) {
      const a = externos.nth(i);
      await expect(a).toHaveAttribute("target", "_blank");
      await expect(a).toHaveAttribute("rel", /noopener/);
      await expect(a).toHaveAttribute("rel", /noreferrer/);
      await expect(a).toHaveAttribute("rel", /nofollow/);
      await expect(a).toHaveAttribute("referrerpolicy", "no-referrer");
    }
    // atribuicao do GDELT (AT-02), com link
    await expect(page.getByText("Notícias localizadas com o apoio do")).toBeVisible();
    await expect(page.getByRole("link", { name: /GDELT Project/ })).toBeVisible();

    expect(dialogos).toBe(0);
    expect(requisicoesExternas).toEqual([]);
  });

  test("filtros por escopo, periodo, fonte e ativo; vazio e limpar", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await entrar(page, titular);
    await page.goto("/noticias");
    // padrao: meus ativos, 72 horas
    await expect(page.getByRole("radio", { name: "Meus ativos" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Período" })).toHaveValue("72h");
    await expect(page.getByRole("article")).toHaveCount(5); // n1, n2, n3, n4, n6 (n5 nao tem ativo)

    await page.getByRole("radio", { name: "Todas" }).check();
    await page.getByRole("combobox", { name: "Período" }).selectOption("24h");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page).toHaveURL(/periodo=24h/);
    await expect(page.getByRole("article", { name: /English headline/ })).toHaveCount(0); // n2 e de ha ~29 h
    await expect(page.getByRole("article", { name: /Empresa Alfa anuncia/ })).toBeVisible();

    await page.getByRole("combobox", { name: "Período" }).selectOption("72h");
    await page.getByRole("combobox", { name: "Fonte" }).selectOption("cvm");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByRole("article")).toHaveCount(1);
    await expect(page.getByRole("article", { name: /Fato relevante da Empresa Gama/ })).toBeVisible();

    // ativo sem noticias
    await page.goto("/noticias?escopo=todas&ativo=FEDD3");
    await expect(page.getByRole("heading", { name: "Nenhuma notícia encontrada" })).toBeVisible();
    await expect(page.getByText("Nenhuma notícia nos últimos 3 dias para os filtros escolhidos.")).toBeVisible();
    await page.getByRole("link", { name: "Ampliar para 30 dias" }).click();
    await expect(page).toHaveURL(/periodo=30d/);
    await expect(page.getByRole("heading", { name: "Nenhuma notícia encontrada" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Ampliar para 30 dias" })).toHaveCount(0);
    await page.getByRole("link", { name: "Limpar filtros" }).first().click();
    await expect(page).toHaveURL(/\/noticias$/);
    await expect(page.getByRole("combobox", { name: "Período" })).toHaveValue("72h");
    await expect(page.getByRole("article")).toHaveCount(5);

    // noticias por ativo, no detalhe
    await page.goto("/ativos/FEAA3");
    const bloco = page.getByRole("region", { name: "Notícias de FEAA3" });
    await expect(bloco.getByRole("article")).toHaveCount(4);
    await expect(bloco.getByRole("link", { name: "Ver todas as notícias de FEAA3" })).toBeVisible();
    await page.goto("/ativos/FEDD3");
    await expect(page.getByText("Nenhuma notícia de FEDD3 nos últimos 30 dias. Isso não significa que nada aconteceu")).toBeVisible();
  });

  test("fonte fora do ar: aviso no topo, sem botao de tentar de novo; familiar sem link do titular", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await entrar(page, titular, RELOGIO.noticiasAtrasadas);
    await page.goto("/noticias?escopo=todas");
    await expect(page.getByText("O PLUTOS não conseguiu atualizar as notícias do GDELT. Mostrando as coletadas até as 12:10.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Tentar de novo" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Tentar de novo" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Ver o status das fontes" })).toBeVisible();
    await page.getByRole("button", { name: "Sair" }).click();

    await entrar(page, familiar, RELOGIO.noticiasAtrasadas);
    await page.goto("/noticias");
    await expect(page.getByText("Você ainda não tem ativos na carteira nem na lista. Mostrando notícias gerais do mercado.")).toBeVisible();
    await expect(page.getByText("O PLUTOS não conseguiu atualizar as notícias do GDELT.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver o status das fontes" })).toHaveCount(0);
  });
});

test.describe("status das fontes (onda E)", () => {
  test("titular ve estados, cota e erro como texto; familiar nao recebe nenhum dado operacional", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1200 });
    await entrar(page, titular);
    await page.goto("/status");
    await expect(page.getByRole("heading", { level: 1, name: "Status das fontes" })).toBeVisible();
    const tabela = page.getByRole("table", { name: "Estado de cada fonte de dados" });
    await expect(tabela).toBeVisible();
    const linha = (nome: string) => tabela.getByRole("row").filter({ hasText: nome });

    await expect(linha("FonteTeste: Cotações sintéticas").locator('[data-estado="em_dia"]')).toHaveText("Em dia");
    await expect(linha("FonteTeste: Cotações sintéticas").getByRole("meter", { name: "Uso da cota da FonteTeste" })).toHaveAttribute(
      "aria-valuetext",
      "3.120 de 15.000 consultas neste mês (20,8%)",
    );
    await expect(linha("FonteTesteB: Fonte que falha").locator('[data-estado="falhou"]')).toHaveText("Falhou");
    await expect(linha("FonteTesteB: Fonte que falha")).toContainText("Resposta fora do formato esperado <script>alert(1)</script>");
    await expect(linha("FonteTesteC: Fonte desligada").locator('[data-estado="desligada"]')).toHaveText("Desligada");
    await expect(linha("FonteTesteC: Fonte desligada")).toContainText("Desligada: os termos de uso ainda não foram revisados.");
    await expect(linha("FonteTesteD: Fonte atrasada").locator('[data-estado="atrasada"]')).toHaveText("Atrasada");
    await expect(linha("FonteTesteD: Fonte atrasada")).toContainText("Sem falha registrada: o coletor não rodou");
    await expect(linha("FonteTesteD: Fonte atrasada")).toContainText("Acima de 90% da cota: a lista de acompanhamento passa a ser atualizada uma vez por dia.");
    await expect(linha("FonteTesteD: Fonte atrasada").getByRole("meter", { name: "Uso da cota da FonteTesteD" })).toHaveAttribute(
      "aria-valuetext",
      /^950 de 1\.000 consultas neste mês \(95,0%\)$/,
    );
    await expect(linha("FonteTeste: Cotações sintéticas").getByRole("link", { name: "Termos e atribuição: FonteTeste" })).toHaveAttribute("href", "/fontes-e-avisos#fonte-fe-teste");
    await expect(page.getByText(/fontes pedem atenção|fonte pede atenção/)).toBeVisible();
    await expect(page.locator("script", { hasText: "alert(1)" })).toHaveCount(0);

    // ultimas execucoes
    // a lista existe nos dois layouts (cartoes no celular, blocos no desktop); so a visivel no viewport atual
    await page.getByText("Últimas execuções de FonteTesteB: Fonte que falha").filter({ visible: true }).click();
    await expect(page.getByRole("table", { name: /^Últimas 2 execuções de FonteTesteB/ })).toBeVisible();

    await page.getByRole("button", { name: "Sair" }).click();
    await entrar(page, familiar);
    const resposta = await page.goto("/status");
    expect(resposta?.ok()).toBe(true);
    await expect(page.getByRole("heading", { level: 1, name: "Esta área é do titular." })).toBeVisible();
    const html = await page.content();
    for (const proibido of ["FonteTeste", "3.120", "alert(1)", "execucao_coleta", "fe-teste", "Resposta fora do formato"]) {
      expect(html, `o HTML do familiar nao deve conter "${proibido}"`).not.toContain(proibido);
    }
  });

  test("Fontes e avisos: linha de cotacao conforme a fonte, ancoras e cartao do titular", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await entrar(page, titular);
    await page.goto("/fontes-e-avisos");
    await expect(page.getByRole("heading", { level: 1, name: "Fontes e avisos" })).toBeVisible();
    // o texto existe na tabela (desktop) e na lista (celular); so a visivel no viewport atual
    await expect(page.getByText("Cotação automática (FonteTeste, atraso de até 30 minutos) para os ativos cobertos; os demais usam o preço informado por você.").filter({ visible: true })).toBeVisible();
    await expect(page.locator("#fonte-fe-teste")).toBeVisible();
    await expect(page.locator("#fonte-gdelt")).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver o status das fontes" })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Aviso" })).toHaveCount(1);
    await page.getByRole("button", { name: "Sair" }).click();

    await entrar(page, familiar);
    await page.goto("/fontes-e-avisos");
    await expect(page.getByRole("link", { name: "Ver o status das fontes" })).toHaveCount(0);

    // sem fonte de cotacao ligada (nenhum dado FE): o texto do M1 volta
    limparMercadoFe();
    await page.goto("/fontes-e-avisos");
    await expect(page.getByText("O PLUTOS não tem cotações automáticas nesta etapa.").first()).toBeVisible();
    prepararMercadoFe();
  });
});

const TELAS = [
  { nome: "acompanhar", url: "/acompanhar", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Lista de acompanhamento" })).toBeVisible() },
  { nome: "ativo", url: "/ativos/FEAA3?de=acompanhar", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "FEAA3" })).toBeVisible() },
  { nome: "ativo-desatualizado", url: "/ativos/FECC11", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "FECC11" })).toBeVisible() },
  { nome: "noticias", url: "/noticias?escopo=todas", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Notícias" })).toBeVisible() },
  { nome: "status", url: "/status", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Status das fontes" })).toBeVisible() },
  { nome: "carteira", url: "/carteira", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Carteira" })).toBeVisible() },
  { nome: "fontes", url: "/fontes-e-avisos", pronta: (p: Page) => expect(p.getByRole("heading", { level: 1, name: "Fontes e avisos" })).toBeVisible() },
] as const;

test.describe("acessibilidade, rolagem e capturas (claro e escuro)", () => {
  for (const tema of ["light", "dark"] as const) {
    test(`axe, sem rolagem horizontal e capturas no tema ${tema} (360, 768 e 1280 px)`, async ({ page }) => {
      test.setTimeout(300_000);
      await page.emulateMedia({ colorScheme: tema });
      await entrar(page, titular);
      for (const { largura, altura } of VIEWPORTS) {
        await page.setViewportSize({ width: largura, height: altura });
        for (const tela of TELAS) {
          await page.goto(tela.url);
          await tela.pronta(page);
          await semViolacoesAxe(page, `${tela.nome} ${tema} @${largura}px`);
          const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect.soft(estouro, `rolagem horizontal em ${tela.nome} ${tema} @${largura}px`).toBeLessThanOrEqual(0);
          await page.screenshot({ path: `tests/e2e/capturas/m2-${tela.nome}-${tema}-${largura}.png`, fullPage: true });
        }
      }
    });
  }
});

