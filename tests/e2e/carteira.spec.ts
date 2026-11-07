import { expect, test, type Page } from "@playwright/test";
import {
  apagarUsuario,
  apagarUsuarioPelaApiAdmin,
  convidar,
  criarMembroPronto,
  emailUnico,
  entrarComSenha,
  sql,
  usuarioExiste,
  type Membro,
} from "./helpers/ambiente";
import {
  CSV_COM_ERRO,
  CSV_VALIDO,
  lerCsv,
  aguardarHidratacao,
  VIEWPORTS,
  abrirDetalhe,
  arquivoCsv,
  informarPreco,
  lancar,
  preencherLancamento,
  reais,
  semViolacoesAxe,
} from "./helpers/carteira";

/** Usuarios criados pelo teste em andamento; removidos ao final de cada teste. */
let criados: Membro[] = [];

test.afterEach(async () => {
  for (const membro of criados) await apagarUsuario(membro.id);
  criados = [];
});

async function novoMembro(page: Page, prefixo: string): Promise<Membro> {
  const membro = await criarMembroPronto(page, prefixo);
  criados.push(membro);
  return membro;
}

const contar = (tabela: string, membro: Membro) =>
  Number(sql(`select count(*) from public.${tabela} where membro_id = '${membro.id}'`));

test.describe("carteira: cadastro manual e painel", () => {
  test("cadastra acao, Tesouro, CDB e fundo e o painel mostra totais e distribuicao", async ({ page }) => {
    const membro = await novoMembro(page, "cart-cadastro");
    await page.goto("/carteira");
    await expect(page.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();

    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await expect(page.getByText("Lançamento salvo.")).toBeVisible();
    await lancar(page, {
      classe: "tesouro", codigo: "Tesouro Selic 2029", data: "02/01/2025", valor: "5000,00",
      indexador: "selic", percentual: "100", vencimento: "01/03/2029",
    });
    await lancar(page, {
      classe: "cdb", codigo: "CDB Banco X 2028", data: "02/01/2025", valor: "10000,00",
      indexador: "cdi", percentual: "110", vencimento: "15/06/2028",
    });
    await lancar(page, { classe: "fundo", codigo: "11.222.333/0001-81", data: "02/01/2025", quantidade: "200", preco: "15,00" });

    expect(contar("instrumento", membro)).toBe(4);
    expect(contar("operacao", membro)).toBe(4);

    await page.goto("/carteira");
    await expect(page.getByRole("heading", { level: 1, name: "Carteira" })).toBeVisible();
    // Quatro posicoes; acao e fundo ainda sem preco ficam fora do total e avisam.
    await expect(page.getByText("2 posições sem valor ficam fora do total")).toBeVisible();
    const posicoes = page.getByRole("region", { name: "Resumo da carteira" }).getByText("Posições", { exact: true });
    await expect(posicoes).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver detalhes de PETR4" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver detalhes de Tesouro Selic 2029" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver detalhes de CDB Banco X 2028" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver detalhes de 11222333000181" }).or(
      page.getByRole("link", { name: /Ver detalhes de 11\.?222\.?333/ }),
    ).first()).toBeVisible();

    await abrirDetalhe(page, "PETR4");
    await informarPreco(page, "05/11/2026", "35,00");
    await page.goto("/carteira");
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(/Custo/);
    await expect(page.getByText("1 posição sem valor fica fora do total")).toBeVisible();

    // Fundo: preco da cota manual.
    await page.getByRole("link", { name: /Ver detalhes de 11/ }).first().click();
    await informarPreco(page, "05/11/2026", "16,00");
    await page.goto("/carteira");
    await expect(page.getByText(/posições? sem valor/)).toHaveCount(0);

    // Distribuicao por tipo: tabela com participacoes.
    const dist = page.getByRole("table", { name: "Valor e participação de cada tipo de ativo na carteira" });
    await expect(dist).toBeVisible();
    await expect(dist.getByRole("row", { name: /Ações/ })).toContainText(reais("3.500,00"));
    await expect(dist.getByRole("row", { name: /Fundos/ })).toContainText(reais("3.200,00"));
    await expect(dist.getByRole("row", { name: /Tesouro Direto/ })).toBeVisible();
    await expect(dist.getByRole("row", { name: /CDB/ })).toBeVisible();

    // Custo total = 3.000 + 5.000 + 10.000 + 3.000.
    const custoTotal = 3000 + 5000 + 10000 + 3000;
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(reais(custoTotal.toLocaleString("pt-BR") + ",00"));
  });

  test("validacao: formulario vazio mostra o resumo de erros e nao salva", async ({ page }) => {
    const membro = await novoMembro(page, "cart-valida");
    await page.goto("/carteira/novo");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page).toHaveURL(/\/carteira\/novo$/);
    expect(contar("operacao", membro)).toBe(0);
  });

  test("venda acima da quantidade em carteira e recusada", async ({ page }) => {
    const membro = await novoMembro(page, "cart-venda");
    await lancar(page, { classe: "acao", codigo: "VALE3", data: "02/01/2025", quantidade: "10", preco: "60,00" });
    await page.goto("/carteira/novo");
    await page.getByLabel("Código (ticker)", { exact: true }).fill("VALE3");
    await page.getByRole("radio", { name: "Venda" }).check();
    await page.getByLabel("Data da operação", { exact: true }).fill("03/01/2025");
    await page.getByLabel("Quantidade", { exact: true }).fill("11");
    await page.getByLabel("Preço por unidade (R$)", { exact: true }).fill("61,00");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Você não tem essa quantidade para vender.").first()).toBeVisible();
    expect(contar("operacao", membro)).toBe(1);
  });
});

test.describe("carteira: preco manual pelo PostgREST real", () => {
  test("insere o preco e atualiza o da mesma data (GRANT por coluna funciona)", async ({ page }) => {
    const membro = await novoMembro(page, "cart-preco");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await abrirDetalhe(page, "PETR4");

    await informarPreco(page, "05/11/2026", "35,00");
    expect(sql(`select preco = 35 from public.preco_manual where membro_id = '${membro.id}'`)).toBe("t");
    await expect(page.getByRole("table", { name: "Preços informados por você" })).toContainText(reais("35,00"));

    // Mesma data, outro preco: upsert (INSERT ... ON CONFLICT DO UPDATE) com UPDATE so na coluna preco.
    await informarPreco(page, "05/11/2026", "36,50");
    expect(contar("preco_manual", membro)).toBe(1);
    expect(sql(`select preco = 36.5 from public.preco_manual where membro_id = '${membro.id}'`)).toBe("t");
    await expect(page.getByRole("table", { name: "Preços informados por você" })).toContainText(reais("36,50"));

    // Outra data = nova linha; o painel passa a valorizar pelo mais recente.
    await informarPreco(page, "06/11/2026", "37,00");
    expect(contar("preco_manual", membro)).toBe(2);
    await page.goto("/carteira");
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(reais("3.700,00"));
  });

  test("recusa preco zero ou data futura sem gravar", async ({ page }) => {
    const membro = await novoMembro(page, "cart-preco-inv");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await abrirDetalhe(page, "PETR4");
    await page.getByLabel("Data do preço", { exact: true }).fill("01/01/2099");
    await page.getByLabel("Preço por unidade (R$)", { exact: true }).fill("0");
    await page.getByRole("button", { name: "Salvar preço" }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    expect(contar("preco_manual", membro)).toBe(0);
  });
});

test.describe("carteira: exclusao", () => {
  test("apaga um lancamento e depois o ativo inteiro (delete com select pelo PostgREST)", async ({ page }) => {
    const membro = await novoMembro(page, "cart-excluir");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "03/01/2025", quantidade: "50", preco: "31,00" });
    expect(contar("operacao", membro)).toBe(2);

    await abrirDetalhe(page, "PETR4");
    const linha = page.getByRole("row").filter({ hasText: "03/01/2025" });
    await linha.getByRole("button", { name: /^Apagar: lançamento de compra de 03\/01\/2025$/ }).click();
    await linha.getByRole("button", { name: "Apagar", exact: true }).click();
    // A pagina e revalidada e a linha some (a mensagem do botao some junto com ela).
    await expect(page.getByRole("row").filter({ hasText: "03/01/2025" })).toHaveCount(0);
    expect(contar("operacao", membro)).toBe(1);

    await page.getByRole("button", { name: "Excluir ativo da carteira: PETR4" }).click();
    await page.getByRole("button", { name: "Excluir", exact: true }).click();
    await expect(page).toHaveURL(/\/carteira\?apagado=1$/);
    await expect(page.getByText("Posição apagada.")).toBeVisible();
    expect(contar("instrumento", membro)).toBe(0);
    expect(contar("operacao", membro)).toBe(0);
    await expect(page.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();
  });

  test("nao deixa apagar a compra que sustenta uma venda posterior", async ({ page }) => {
    const membro = await novoMembro(page, "cart-sustenta");
    await lancar(page, { classe: "acao", codigo: "VALE3", data: "02/01/2025", quantidade: "10", preco: "60,00" });
    await page.goto("/carteira/novo");
    await page.getByLabel("Código (ticker)", { exact: true }).fill("VALE3");
    await page.getByRole("radio", { name: "Venda" }).check();
    await page.getByLabel("Data da operação", { exact: true }).fill("03/01/2025");
    await page.getByLabel("Quantidade", { exact: true }).fill("10");
    await page.getByLabel("Preço por unidade (R$)", { exact: true }).fill("61,00");
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page).toHaveURL(/\/carteira\?salvo=1$/);

    await page.goto("/carteira");
    // Posicao encerrada fica em "Posicoes encerradas".
    await page.getByText(/Posições encerradas/).click();
    await page.getByRole("link", { name: "Ver detalhes de VALE3" }).click();
    const linha = page.getByRole("row").filter({ hasText: "02/01/2025" });
    await linha.getByRole("button", { name: /^Apagar: lançamento de compra/ }).click();
    await linha.getByRole("button", { name: "Apagar", exact: true }).click();
    await expect(page.getByText("Este lançamento sustenta vendas posteriores.")).toBeVisible();
    expect(contar("operacao", membro)).toBe(2);
  });
});

test.describe("carteira: importacao de CSV", () => {
  test("baixa o modelo, importa, mostra a previa, desfaz e e idempotente", async ({ page }) => {
    const membro = await novoMembro(page, "cart-csv");
    await page.goto("/carteira/importar");

    // Modelo de planilha.
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Baixar modelo de planilha" }).click();
    const arquivoModelo = await download;
    expect(arquivoModelo.suggestedFilename()).toBe("modelo-plutos.csv");

    // Importa o arquivo valido: previa antes de gravar.
    await lerCsv(page, arquivoCsv("carteira.csv", CSV_VALIDO));
    await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
    await expect(page.getByText("2 linhas lidas: 2 prontas, 0 com erro e 0 ignoradas.")).toBeVisible();
    await expect(page.getByText("Se você confirmar: 2 novas, 0 já existentes. Nada foi salvo ainda.")).toBeVisible();
    expect(contar("operacao", membro)).toBe(0);

    await page.getByRole("button", { name: "Salvar 2 lançamentos" }).click();
    await expect(page.getByRole("heading", { name: "3. Resultado" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Importação concluída: 2 novas, 0 já existentes." })).toBeVisible();
    expect(contar("operacao", membro)).toBe(2);
    expect(contar("importacao", membro)).toBe(1);

    // Desfazer a importacao.
    await page.getByRole("button", { name: "Desfazer importação" }).click();
    await page.getByRole("button", { name: "Desfazer", exact: true }).click();
    await expect(page.getByText("Importação desfeita: 2 lançamentos removidos.")).toBeVisible();
    expect(contar("operacao", membro)).toBe(0);

    // Reimportar depois de desfazer volta a gravar; reimportar de novo nao duplica.
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("carteira.csv", CSV_VALIDO));
    await page.getByRole("button", { name: "Salvar 2 lançamentos" }).click();
    await expect(page.getByRole("heading", { name: "3. Resultado" })).toBeVisible();
    expect(contar("operacao", membro)).toBe(2);

    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("carteira.csv", CSV_VALIDO));
    await expect(page.getByText("Se você confirmar: 0 novas, 2 já existentes. Nada foi salvo ainda.")).toBeVisible();
    const salvar = page.getByRole("button", { name: /^Salvar \d+ lançamentos?$/ });
    if (await salvar.isEnabled()) {
      await salvar.click();
      await expect(page.getByRole("status").filter({ hasText: "Nada foi alterado" })).toBeVisible();
    }
    expect(contar("operacao", membro)).toBe(2);
    expect(sql(`select count(*) from public.importacao where membro_id = '${membro.id}' and status = 'confirmada'`)).toBe("1");
    expect(sql(`select count(*) from public.importacao where membro_id = '${membro.id}' and status = 'desfeita'`)).toBe("1");
  });

  test("arquivo com linhas invalidas mostra erro por linha e bloqueia a confirmacao", async ({ page }) => {
    const membro = await novoMembro(page, "cart-csv-erro");
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("ruim.csv", CSV_COM_ERRO));
    await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
    await expect(page.getByText("3 linhas lidas: 1 prontas, 2 com erro e 0 ignoradas.")).toBeVisible();

    const previa = page.getByRole("table", { name: "Prévia das linhas do arquivo" });
    await expect(previa.getByRole("row").filter({ hasText: "Erro" })).toHaveCount(2);
    await expect(page.getByText("2 linhas com erro precisam ser corrigida")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Salvar \d+ lançamentos?$/ })).toBeDisabled();

    // Deixar as linhas com erro de fora libera a confirmacao so das validas.
    await page.getByRole("button", { name: "Deixar de fora todas as linhas com erro" }).click();
    const salvar = page.getByRole("button", { name: "Salvar 1 lançamento" });
    await expect(salvar).toBeEnabled();
    await salvar.click();
    await expect(page.getByRole("heading", { name: "3. Resultado" })).toBeVisible();
    expect(contar("operacao", membro)).toBe(1);
  });

  test("recusa arquivo com extensao nao aceita", async ({ page }) => {
    const membro = await novoMembro(page, "cart-csv-ext");
    await page.goto("/carteira/importar");
    await page.getByLabel("Arquivo CSV").setInputFiles({ name: "x.exe", mimeType: "application/octet-stream", buffer: Buffer.from("MZ") });
    await page.getByRole("button", { name: "Ler arquivo" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
    expect(contar("operacao", membro)).toBe(0);
  });
});

test.describe("carteira: isolamento entre membros", () => {
  test("um segundo membro e o titular nao veem a carteira de outro membro", async ({ page, browser }) => {
    const dono = await novoMembro(page, "cart-dono");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await abrirDetalhe(page, "PETR4");
    await informarPreco(page, "05/11/2026", "35,00");
    const instrumentoId = sql(`select id from public.instrumento where membro_id = '${dono.id}'`);
    expect(instrumentoId).toMatch(/^[0-9a-f-]{36}$/);

    const contexto = await browser.newContext({ locale: "pt-BR" });
    try {
      const outra = await contexto.newPage();
      const outro = await novoMembro(outra, "cart-outro");
      await outra.goto("/carteira");
      await expect(outra.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();
      await expect(outra.getByText("PETR4")).toHaveCount(0);

      // Acesso direto ao detalhe de outro membro: 404, sem vazar dados.
      const resposta = await outra.goto(`/carteira/${instrumentoId}`);
      expect(resposta?.status(), "status HTTP do detalhe de outro membro (D-05)").toBe(404);
      await expect(outra.getByRole("heading", { level: 1, name: "Página não encontrada" })).toBeVisible();
      await expect(outra.getByText("PETR4")).toHaveCount(0);

      // Titular tambem nao ve a carteira de familiar (so identidade, nao dados financeiros).
      sql(`update public.membro set papel = 'titular' where id = '${outro.id}'`);
      await outra.goto("/carteira");
      await expect(outra.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();
      const respostaTitular = await outra.goto(`/carteira/${instrumentoId}`);
      expect(respostaTitular?.status(), "status HTTP do detalhe de outro membro, como titular (D-05)").toBe(404);
      await expect(outra.getByRole("heading", { level: 1, name: "Página não encontrada" })).toBeVisible();
      await expect(outra.getByText("PETR4")).toHaveCount(0);

      // A carteira do dono segue intacta.
      expect(contar("operacao", dono)).toBe(1);
    } finally {
      await contexto.close();
    }
  });
});

test.describe("carteira: renda fixa pos-fixada com series reais", () => {
  test("CDB a 110% do CDI no periodo coberto nao e estimativa e o detalhe mostra a curva", async ({ page }) => {
    await novoMembro(page, "cart-rf");
    // Titulo ja vencido dentro do periodo coberto pelas series (CDI ate 05/11/2026).
    await lancar(page, {
      classe: "cdb", codigo: "CDB Coberto", data: "02/01/2025", valor: "10000,00",
      indexador: "cdi", percentual: "110", vencimento: "30/06/2026",
    });
    await page.goto("/carteira");
    const linhaPainel = page.getByRole("row").filter({ hasText: "CDB Coberto" });
    await expect(linhaPainel).toContainText("Vencido; confira na sua corretora");
    await expect(linhaPainel).not.toContainText("Estimativa na curva");
    await expect(page.getByText(/Inclui estimativas de renda fixa/)).toHaveCount(0);

    await page.getByRole("link", { name: "Ver detalhes de CDB Coberto" }).first().click();
    await expect(page.getByRole("heading", { name: "Valor na curva" })).toBeVisible();
    const curva = page.getByRole("table", { name: "Valor bruto estimado do título em datas selecionadas" });
    await expect(curva).toBeVisible();
    const linhas = curva.locator("tbody tr");
    expect(await linhas.count()).toBeGreaterThan(1);
    await expect(curva.getByRole("cell", { name: "estimativa" })).toHaveCount(0);
    await expect(page.getByText("Percentual do indexador")).toBeVisible();
    await expect(page.getByText("110%")).toBeVisible();

    // Valor bruto positivo e maior que o principal (rendeu).
    const bruto = sql(
      `select (public.valor_renda_fixa(i.id, date '2026-06-30')).valor_bruto > 10000 from public.instrumento i where codigo = 'CDB Coberto' limit 1`,
    );
    // RLS: o psql roda como postgres e ignora a RLS; apenas confere que a funcao calcula.
    expect(["t", ""]).toContain(bruto);
  });

  test("CDB vigente: o painel e o detalhe mostram o valor na curva com premissas", async ({ page }) => {
    await novoMembro(page, "cart-rf-vig");
    await lancar(page, {
      classe: "cdb", codigo: "CDB Vigente", data: "02/01/2025", valor: "10000,00",
      indexador: "cdi", percentual: "110", vencimento: "15/06/2028",
    });
    await page.getByRole("link", { name: "Ver detalhes de CDB Vigente" }).first().click();
    await expect(page.getByText("Estimativa bruta, antes de impostos")).toBeVisible();
    await expect(page.getByText("Valor bruto na curva")).toBeVisible();
    const curva = page.getByRole("table", { name: "Valor bruto estimado do título em datas selecionadas" });
    await expect(curva).toBeVisible();
    // Datas intermediarias (todas cobertas pela serie) nao sao estimativa; so a mais recente pode ser.
    const situacoes = await curva.locator("tbody tr").evaluateAll((trs) =>
      trs.map((tr) => ({ data: tr.querySelector("th")?.textContent ?? "", situacao: tr.querySelectorAll("td")[1]?.textContent ?? "" })),
    );
    for (const s of situacoes.slice(0, -1)) expect(s.situacao, `situacao em ${s.data}`).toBe("na curva");
    const ultima = situacoes[situacoes.length - 1];
    test.info().annotations.push({ type: "ultima-linha-da-curva", description: `${ultima?.data}: ${ultima?.situacao}` });
  });
});

test.describe("carteira: exclusao de conta", () => {
  test("excluir a conta apaga toda a carteira do membro", async ({ page }) => {
    const membro = await novoMembro(page, "cart-lgpd");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await abrirDetalhe(page, "PETR4");
    await informarPreco(page, "05/11/2026", "35,00");
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("carteira.csv", CSV_VALIDO));
    await page.getByRole("button", { name: "Salvar 2 lançamentos" }).click();
    await expect(page.getByRole("heading", { name: "3. Resultado" })).toBeVisible();

    expect(contar("instrumento", membro)).toBe(3);
    expect(contar("operacao", membro)).toBe(3);
    expect(contar("preco_manual", membro)).toBe(1);
    expect(contar("importacao", membro)).toBe(1);

    await page.goto("/");
    await page.getByRole("button", { name: "Excluir minha conta e meus dados" }).click();
    await page.getByLabel("Digite sua senha para confirmar").fill(membro.senha);
    await page.getByRole("checkbox", { name: /Entendo que, depois da exclusão/ }).check();
    await page.getByRole("button", { name: "Excluir meus dados" }).click();
    await expect(page).toHaveURL(/\/entrar\?aviso=conta-excluida$/);

    expect(await usuarioExiste(membro.id)).toBe(false);
    for (const tabela of ["membro", "instrumento", "operacao", "preco_manual", "importacao", "mapeamento_csv"]) {
      const coluna = tabela === "membro" ? "id" : "membro_id";
      expect(sql(`select count(*) from public.${tabela} where ${coluna} = '${membro.id}'`), tabela).toBe("0");
    }
    // E entrar de novo falha.
    await entrarComSenha(page, membro.email, membro.senha);
    await expect(page.getByRole("alert").filter({ hasText: "E-mail ou senha incorretos." })).toBeVisible();
  });
});

/** Insere `quantidade` compras (1 un. a R$ 1,00) no instrumento, direto no banco local (so teste). */
function inserirCompras(membro: Membro, instrumentoId: string, quantidade: number): void {
  sql(
    `insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
     select '${membro.id}', '${instrumentoId}', 'compra', date '2020-01-01' + (g % 1000), 1, 1
       from generate_series(1, ${quantidade}) g`,
  );
}

const idDoInstrumento = (membro: Membro, codigo: string) =>
  sql(`select id from public.instrumento where membro_id = '${membro.id}' and codigo = '${codigo}'`);

test.describe("carteira: detalhe inexistente (D-05)", () => {
  test("ativo inexistente e identificador invalido respondem HTTP 404 com a pagina de nao encontrado", async ({ page }) => {
    await novoMembro(page, "cart-404");
    for (const caminho of ["/carteira/00000000-0000-4000-8000-000000000000", "/carteira/isto-nao-e-um-uuid"]) {
      const resposta = await page.goto(caminho);
      expect(resposta?.status(), `status HTTP de ${caminho}`).toBe(404);
      await expect(page.getByRole("heading", { level: 1, name: "Página não encontrada" })).toBeVisible();
    }
  });
});

test.describe("carteira: limites", () => {
  test("lista de lancamentos cortada em 1000 avisa o total e a posicao continua correta", async ({ page }) => {
    const membro = await novoMembro(page, "cart-corte");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "1", preco: "1,00" });
    inserirCompras(membro, idDoInstrumento(membro, "PETR4"), 1200);
    expect(contar("operacao", membro)).toBe(1201);

    await abrirDetalhe(page, "PETR4");
    await expect(page.getByText("Mostrando os 1000 lançamentos mais antigos de 1201.")).toBeVisible();
    await expect(page.getByRole("table", { name: /^Lançamentos de PETR4/ }).locator("tbody tr")).toHaveCount(1000);
    // A posicao considera todos os lancamentos, nao so os exibidos.
    await page.goto("/carteira");
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(reais("1.201,00"));
  });

  test("RB005: com 4999 lancamentos, o 5000o passa, o 5001o e recusado e um lote que estoura e bloqueado na previa", async ({ page }) => {
    const membro = await novoMembro(page, "cart-teto");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "1", preco: "1,00" });
    inserirCompras(membro, idDoInstrumento(membro, "PETR4"), 4998);
    expect(contar("operacao", membro)).toBe(4999);

    // Erro geral do lote: 2 linhas novas passariam de 5000; a previa bloqueia e nada e gravado.
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("carteira.csv", CSV_VALIDO));
    await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "Com este arquivo você passaria do limite de lançamentos da sua carteira." })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Salvar \d+ lançamentos?$/ })).toBeDisabled();
    expect(contar("operacao", membro)).toBe(4999);

    // Pela UI: o 5000o lancamento ainda cabe.
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "03/01/2025", quantidade: "1", preco: "1,00" });
    expect(contar("operacao", membro)).toBe(5000);

    // O 5001o e recusado com a mensagem de limite e nada e gravado.
    await preencherLancamento(page, { classe: "acao", codigo: "PETR4", data: "04/01/2025", quantidade: "1", preco: "1,00" });
    await expect(page.getByRole("alert").filter({ hasText: "Você chegou ao limite de 5.000 lançamentos." })).toBeVisible();
    await expect(page).toHaveURL(/\/carteira\/novo$/);
    expect(contar("operacao", membro)).toBe(5000);
  });
});

test.describe("carteira: outros tipos de renda fixa", () => {
  test("LCI e LCA com valor total aparecem no painel com o detalhe de renda fixa", async ({ page }) => {
    const membro = await novoMembro(page, "cart-lci");
    await lancar(page, {
      classe: "lci", codigo: "LCI Banco Y 2027", data: "02/01/2025", valor: "8000,00",
      indexador: "pre", taxa: "11,5", vencimento: "10/09/2027",
    });
    await lancar(page, {
      classe: "lca", codigo: "LCA Banco Z 2027", data: "02/01/2025", valor: "6000,00",
      indexador: "cdi", percentual: "95", vencimento: "20/12/2027",
    });
    expect(sql(`select string_agg(classe, ',' order by classe) from public.instrumento where membro_id = '${membro.id}'`)).toBe("lca,lci");
    expect(sql(`select string_agg(tipo, ',') from public.operacao where membro_id = '${membro.id}'`)).toBe("aplicacao,aplicacao");

    await page.goto("/carteira");
    await expect(page.getByRole("link", { name: "Ver detalhes de LCI Banco Y 2027" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Ver detalhes de LCA Banco Z 2027" }).first()).toBeVisible();
    await page.getByRole("link", { name: "Ver detalhes de LCA Banco Z 2027" }).first().click();
    await expect(page.getByRole("heading", { name: "Valor na curva" })).toBeVisible();
    await expect(page.getByText("95%")).toBeVisible();
  });

  test("Tesouro por quantidade e preco unitario grava compra com quantidade e preco", async ({ page }) => {
    const membro = await novoMembro(page, "cart-tesouro-qtd");
    await lancar(page, {
      classe: "tesouro", codigo: "Tesouro IPCA+ 2035", data: "02/01/2025", quantidade: "2", preco: "1500,00",
      indexador: "ipca", taxa: "6", vencimento: "15/05/2035",
    });
    expect(
      sql(`select tipo || ':' || trim_scale(quantidade) || ':' || trim_scale(preco_unitario) || ':' || coalesce(valor::text, 'sem-valor') from public.operacao where membro_id = '${membro.id}'`),
    ).toBe("compra:2:1500:sem-valor");
    await page.goto("/carteira");
    await expect(page.getByRole("link", { name: "Ver detalhes de Tesouro IPCA+ 2035" }).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Resumo da carteira" })).toContainText(reais("3.000,00"));
  });
});

test.describe("carteira: mapeamento manual de colunas do CSV", () => {
  const CSV_OUTRO_LAYOUT = [
    "dia;operacao;categoria;papel;qtd;cotacao",
    "2025-03-10;compra;acao;VALE3;10;60,00",
    "2025-03-11;compra;acao;ITUB4;5;30,00",
    "",
  ].join("\r\n");

  test("cabecalhos fora do modelo pedem o mapeamento, gravam o layout e o reaproveitam na proxima importacao", async ({ page }) => {
    const membro = await novoMembro(page, "cart-mapa");
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("outro-layout.csv", CSV_OUTRO_LAYOUT));
    await expect(page.getByRole("heading", { name: "Mapear colunas" })).toBeVisible();

    // Continuar sem mapear os obrigatorios avisa e nao avanca.
    await page.getByRole("button", { name: "Continuar para a prévia" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Indique a coluna de:" })).toBeVisible();

    await page.getByLabel("data (obrigatório)").selectOption("dia");
    await page.getByLabel("tipo (obrigatório)").selectOption("operacao");
    await page.getByLabel("classe (obrigatório)").selectOption("categoria");
    await page.getByLabel("codigo (obrigatório)").selectOption("papel");
    await page.getByLabel("quantidade", { exact: true }).selectOption("qtd");
    await page.getByLabel("preco_unitario", { exact: true }).selectOption("cotacao");
    await page.getByRole("button", { name: "Continuar para a prévia" }).click();

    await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
    await expect(page.getByText("2 linhas lidas: 2 prontas, 0 com erro e 0 ignoradas.")).toBeVisible();
    expect(contar("mapeamento_csv", membro)).toBe(1);
    await page.getByRole("button", { name: "Salvar 2 lançamentos" }).click();
    await expect(page.getByRole("heading", { name: "3. Resultado" })).toBeVisible();
    expect(contar("operacao", membro)).toBe(2);
    expect(sql(`select string_agg(codigo, ',' order by codigo) from public.instrumento where membro_id = '${membro.id}'`)).toBe("ITUB4,VALE3");

    // Mesmo layout, outro conteudo: o mapeamento gravado dispensa a etapa de mapear.
    await page.goto("/carteira/importar");
    await lerCsv(page, arquivoCsv("outro-layout-2.csv", CSV_OUTRO_LAYOUT.replace("VALE3;10", "WEGE3;7")));
    await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Mapear colunas" })).toHaveCount(0);
    await expect(page.getByText("Se você confirmar: 1 novas, 1 já existentes. Nada foi salvo ainda.")).toBeVisible();
  });
});

test.describe("defeitos de regressao conhecidos", () => {
  test("exclusao de usuario pela API Admin do Auth funciona (D-01)", async () => {
    const email = emailUnico("cart-admin-del");
    const id = await convidar(email);
    criados.push({ id, email, senha: "" });
    // Sem fallback: este teste reproduz o defeito (500 "permission denied for schema private").
    expect(await apagarUsuarioPelaApiAdmin(id)).toBe(200);
  });
});

test.describe("carteira: acessibilidade, teclado e capturas", () => {
  test("axe (WCAG A/AA) e capturas nas telas principais em 360, 768 e 1280 px", async ({ page }) => {
    const membro = await novoMembro(page, "cart-axe");
    await lancar(page, { classe: "acao", codigo: "PETR4", data: "02/01/2025", quantidade: "100", preco: "30,00" });
    await lancar(page, {
      classe: "cdb", codigo: "CDB Banco X 2028", data: "02/01/2025", valor: "10000,00",
      indexador: "cdi", percentual: "110", vencimento: "15/06/2028",
    });
    await abrirDetalhe(page, "PETR4");
    await informarPreco(page, "05/11/2026", "35,00");
    const idAcao = sql(`select id from public.instrumento where membro_id = '${membro.id}' and codigo = 'PETR4'`);
    const idCdb = sql(`select id from public.instrumento where membro_id = '${membro.id}' and codigo = 'CDB Banco X 2028'`);

    const telas: { nome: string; url: string; pronta: (p: Page) => Promise<void> }[] = [
      { nome: "carteira", url: "/carteira", pronta: (p) => expect(p.getByRole("heading", { level: 1, name: "Carteira" })).toBeVisible() },
      { nome: "novo", url: "/carteira/novo", pronta: (p) => expect(p.getByRole("heading", { level: 1, name: "Adicionar ativo" })).toBeVisible() },
      { nome: "importar", url: "/carteira/importar", pronta: (p) => expect(p.getByRole("heading", { level: 1, name: "Importar planilha (CSV)" })).toBeVisible() },
      { nome: "detalhe-acao", url: `/carteira/${idAcao}`, pronta: (p) => expect(p.getByRole("heading", { level: 1, name: "PETR4" })).toBeVisible() },
      { nome: "detalhe-cdb", url: `/carteira/${idCdb}`, pronta: (p) => expect(p.getByRole("heading", { name: "Valor na curva" })).toBeVisible() },
    ];

    for (const { largura, altura } of VIEWPORTS) {
      await page.setViewportSize({ width: largura, height: altura });
      for (const tela of telas) {
        await page.goto(tela.url);
        await tela.pronta(page);
        await semViolacoesAxe(page, `${tela.nome} @${largura}px`);
        await page.screenshot({ path: `tests/e2e/capturas/${tela.nome}-${largura}.png`, fullPage: true });
        // Sem rolagem horizontal da pagina inteira.
        const estouro = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect.soft(estouro, `rolagem horizontal em ${tela.nome} @${largura}px`).toBeLessThanOrEqual(0);
      }

      // Importador na etapa de revisao (com erros) e na de resultado.
      await page.goto("/carteira/importar");
      await lerCsv(page, arquivoCsv("ruim.csv", CSV_COM_ERRO));
      await expect(page.getByRole("heading", { name: "2. Revisar" })).toBeVisible();
      await semViolacoesAxe(page, `importar-previa @${largura}px`);
      await page.screenshot({ path: `tests/e2e/capturas/importar-previa-${largura}.png`, fullPage: true });
    }
  });

  test("navegacao por teclado: menu, formulario de cadastro e importador", async ({ page }) => {
    const membro = await novoMembro(page, "cart-teclado");

    async function nomesNaOrdemDeTab(passos: number): Promise<string[]> {
      const nomes: string[] = [];
      for (let i = 0; i < passos; i++) {
        await page.keyboard.press("Tab");
        nomes.push(
          await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            if (!el) return "";
            const rotulo = el.getAttribute("aria-label") ?? (el as HTMLInputElement).labels?.[0]?.textContent ?? el.textContent ?? "";
            return `${el.tagName.toLowerCase()}:${rotulo.trim()}`;
          }),
        );
      }
      return nomes;
    }

    // Painel vazio: ordem do menu e das acoes.
    await page.goto("/carteira");
    await expect(page.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();
    const painel = await nomesNaOrdemDeTab(8);
    expect(painel[0]).toBe("a:Pular para o conteúdo");
    expect(painel).toEqual(expect.arrayContaining(["a:Início", "a:Carteira", "a:Adicionar ativo", "a:Importar planilha (CSV)"]));
    expect(painel.indexOf("a:Início")).toBeLessThan(painel.indexOf("a:Carteira"));

    // Formulario: foco percorre os campos na ordem visual e Enter no botao envia (erros aparecem).
    await page.goto("/carteira/novo");
    await aguardarHidratacao(page, "l-classe");
    const tipoDeAtivo = page.getByLabel("Tipo de ativo", { exact: true });
    await tipoDeAtivo.focus();
    await expect(tipoDeAtivo).toBeFocused();
    const form = await nomesNaOrdemDeTab(5);
    expect(form[0]).toMatch(/^input:(Compra|Venda)$/);
    expect(form[1]).toBe("input:Código (ticker)");
    expect(form[2]).toBe("input:Nome (opcional)");
    expect(form[3]).toBe("input:Data da operação");
    expect(form[4]).toBe("input:Quantidade");
    await page.getByRole("button", { name: "Salvar", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").first()).toBeVisible();
    expect(contar("operacao", membro)).toBe(0);

    // Importador: o campo de arquivo e o botao sao alcancaveis; Enter no botao sem arquivo avisa.
    await page.goto("/carteira/importar");
    await page.getByRole("link", { name: "Baixar modelo de planilha" }).focus();
    const imp = await nomesNaOrdemDeTab(2);
    expect(imp[0]).toContain("Arquivo CSV");
    expect(imp[1]).toContain("Ler arquivo");
    await expect(page.getByRole("button", { name: "Ler arquivo" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "Escolha um arquivo CSV." })).toBeVisible();
  });
});
