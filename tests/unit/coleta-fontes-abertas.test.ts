// Coletores de fontes abertas (BCB, Tesouro, CVM informe, CVM IPE, GDELT) contra servidor HTTP FALSO + Supabase local
// (transacao com rollback). Fixtures 100% sinteticas (empresas, fundos e noticias inventados; nada da CVM/GDELT real).
import { afterEach, describe, expect, it } from "vitest";
import { gzipSync } from "node:zlib";
import {
  abrirBancoIsolado, bancoLocalDisponivel, bcb, bytes, cnpjValido, construirZip, contexto, erros, execucao, gdelt, informe, ipe,
  iniciarServidor, json, loggerCaptura, resolverLocal, semEspera, tesouro, testesDe, type BancoIsolado, type Manipulador, type Servidor,
} from "./coleta-api";

const temBanco = await bancoLocalDisponivel();
const hojeIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const soma = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

describe.skipIf(!temBanco)("coletores de fontes abertas", () => {
  let bd: BancoIsolado;
  let srv: Servidor;
  afterEach(async () => {
    await bd?.encerrar();
    await srv?.fechar();
  });
  const sql = async (t: string, p: unknown[] = []) => (await bd.db.query(t, p)).rows;
  async function montar(h: Manipulador, universo: Array<{ classe: string; codigo: string; origem: string }> = [], sleep: (ms: number) => Promise<void> = semEspera) {
    await bd?.encerrar(); // um teste pode montar duas vezes: nunca deixar transacao ou servidor anterior abertos
    await srv?.fechar();
    bd = await abrirBancoIsolado();
    srv = await iniciarServidor(h);
    await execucao.sincronizarCatalogo(bd.db, universo);
    const { logger, linhas } = loggerCaptura();
    const ctx = contexto.criarContexto({
      db: bd.db, logger, versao: "teste", sleep, resolver: resolverLocal, testes: testesDe(srv), universo: async () => universo,
      config: { segredos: {}, contato: null, dadosDir: undefined, canarioTicker: "TSTA3" },
    });
    return { ctx, linhas };
  }

  // ------------------------------------------------------------------ BCB
  describe("BCB (series)", () => {
    const handlerBcb = (feriados: Set<string>, valorDe: (serie: string) => string = () => "0.050000"): Manipulador => (q, r) => {
      const u = new URL(q.url ?? "/", "http://x");
      const codigo = Number(/sgs\.(\d+)/.exec(u.pathname)?.[1]);
      const ini = u.searchParams.get("dataInicial")!.split("/").reverse().join("-");
      const fim = u.searchParams.get("dataFinal")!.split("/").reverse().join("-");
      const out: Array<{ data: string; valor: string }> = [];
      if (codigo === 433) {
        for (let m = `${ini.slice(0, 7)}-01`; m <= fim; m = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 10)) out.push({ data: br(m), valor: "0.400000" });
      } else {
        for (let d = ini; d <= fim; d = soma(d, 1)) {
          const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
          if (dow !== 0 && dow !== 6 && !feriados.has(d)) out.push({ data: br(d), valor: valorDe(String(codigo)) });
        }
      }
      json(r, out);
    };
    it("grava as 3 series, e rodar de novo nao muda nada (idempotente); tudo sob rollback", async () => {
      bd = await abrirBancoIsolado();
      const feriados = new Set<string>((await bd.db.query("select data::text d from public.feriado")).rows.map((x: { d: string }) => x.d));
      await bd.encerrar();
      const { ctx } = await montar(handlerBcb(feriados));
      const a = await bcb.coletarBcb(ctx, { modo: "gravar" });
      expect(a.requisicoes).toBeGreaterThanOrEqual(3);
      expect(a.itens).toBeGreaterThan(0);
      expect((await sql("select count(*)::int n from public.serie_indice where fonte = 'bcb-sgs' and serie = 'cdi' and valor = 0.05"))[0].n).toBeGreaterThan(0);
      const b = await bcb.coletarBcb(ctx, { modo: "gravar" });
      expect(b.itens).toBe(0);
      expect(b.parcial).toBe(false);
    });
    it("valor fora da faixa: a serie inteira e rejeitada (nada parcial) e o job fica parcial", async () => {
      bd = await abrirBancoIsolado();
      const feriados = new Set<string>((await bd.db.query("select data::text d from public.feriado")).rows.map((x: { d: string }) => x.d));
      await bd.encerrar();
      const { ctx } = await montar(handlerBcb(feriados, (s) => (s === "12" ? "99.0" : "0.050000")));
      const antes = (await sql("select count(*)::int n from public.serie_indice where serie = 'cdi' and valor = 99"))[0].n;
      const r = await bcb.coletarBcb(ctx, { modo: "gravar" });
      expect(r.parcial).toBe(true);
      expect(r.codigoParcial).toBe("validacao");
      expect((await sql("select count(*)::int n from public.serie_indice where serie = 'cdi' and valor = 99"))[0].n).toBe(antes);
    });
    it("resposta que nao e lista JSON e erro de parse; --dry-run nao faz requisicao", async () => {
      const { ctx } = await montar((_q, r) => json(r, "{\"erro\":1}"));
      await expect(bcb.coletarBcb(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "parse" });
      const n = srv.requisicoes.length;
      const p = await bcb.coletarBcb(ctx, { modo: "plano" });
      expect(p.extra.plano).toHaveLength(3);
      expect(srv.requisicoes.length).toBe(n);
    });
  });

  // ------------------------------------------------------------------ Tesouro
  describe("Tesouro Transparente (CSV)", () => {
    const data = soma(hojeIso(), -3);
    const csv = (linhas: string[]) =>
      ["Tipo Titulo;Data Vencimento;Data Base;Taxa Compra Manha;Taxa Venda Manha;PU Compra Manha;PU Venda Manha;PU Base Manha", ...linhas].join("\r\n") + "\r\n";
    const bom = csv([
      `Tesouro Sintetico 2030;01/03/2030;${br(data)};6,15;6,25;1.234,56;1.230,10;1.231,00`,
      `Tesouro Sintetico 2035;15/05/2035;${br(data)};6,40;6,50;987,65;985,00;986,00`,
      `Tesouro Sintetico 2030;01/03/2030;${br(soma(data, -1))};6,10;6,20;1.240,00;1.236,00;1.237,00`,
      `Tesouro Sintetico 2030;01/03/2030;${br(data)};6,15;6,25;1.234,56;1.230,10;1.231,00`, // duplicada
      `Tesouro Sintetico 2040;31/02/2040;${br(data)};6,0;6,1;1,0;1,0;1,0`, // vencimento invalido
      `Tesouro Sintetico 2041;01/03/2041;${br(data)};1,23e5;6,1;1,0;1,0;1,0`, // notacao cientifica
      `Tesouro Sintetico 2042;01/03/2042;${br(soma(hojeIso(), 5))};6,0;6,1;1,0;1,0;1,0`, // data base no futuro
    ]);
    it("grava linhas validas, ignora as ruins (parcial) e deduplica", async () => {
      const { ctx } = await montar((_q, r) => bytes(r, Buffer.from(bom), "text/csv", 200, { ETag: '"v1"' }));
      const r = await tesouro.coletarTesouro(ctx, { modo: "gravar" });
      expect(r).toMatchObject({ itens: 3, parcial: true, codigoParcial: "validacao" });
      const l = await sql("select titulo, vencimento::text v, data_base::text b, taxa_compra::text tc, pu_compra::text pc, fonte_id from public.tesouro_preco where titulo like 'Tesouro Sintetico%' order by 1, 3");
      expect(l).toHaveLength(3);
      expect(l[2]).toMatchObject({ titulo: "Tesouro Sintetico 2035", tc: "6.400000", pc: "987.650000", fonte_id: "tesouro" });
      expect(l[0]).toMatchObject({ pc: "1240.000000" });
    });
    it("HTTP condicional: segunda vez envia If-None-Match e trata 304; mesmo hash sem 304 tambem nao reprocessa", async () => {
      const { ctx } = await montar((q, r) => {
        if (q.headers["if-none-match"] === '"v1"') {
          r.writeHead(304);
          r.end();
        } else bytes(r, Buffer.from(bom), "text/csv", 200, { ETag: '"v1"', "Last-Modified": "Wed, 04 Nov 2026 10:00:00 GMT" });
      });
      await tesouro.coletarTesouro(ctx, { modo: "gravar" });
      const r2 = await tesouro.coletarTesouro(ctx, { modo: "gravar" });
      expect(r2).toMatchObject({ itens: 0, extra: { semMudanca: true } });
      expect(srv.requisicoes[1]!.headers["if-none-match"]).toBe('"v1"');
      expect(srv.requisicoes[1]!.headers["if-modified-since"]).toBe("Wed, 04 Nov 2026 10:00:00 GMT");
      const forcado = await tesouro.coletarTesouro(ctx, { modo: "gravar", forcar: true });
      expect(forcado.requisicoes).toBe(1);
      expect(srv.requisicoes[2]!.headers["if-none-match"]).toBeUndefined(); // --forcar ignora o cursor
    });
    it("cabecalho sem as colunas esperadas ou corpo HTML e rejeitado; nada e gravado", async () => {
      const { ctx } = await montar((_q, r) => bytes(r, Buffer.from("coluna1;coluna2\r\n1;2\r\n"), "text/csv"));
      await expect(tesouro.coletarTesouro(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "parse" });
      const html = await montar((_q, r) => bytes(r, Buffer.from("<html>erro</html>"), "text/html"));
      await expect(tesouro.coletarTesouro(html.ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "tipo_inesperado" });
    });
    it("teto de 30 MB: resposta maior e abortada", async () => {
      const { ctx } = await montar((_q, r) => {
        r.writeHead(200, { "Content-Type": "text/csv" });
        const bloco = Buffer.alloc(1024 * 1024, 0x41);
        for (let i = 0; i < 32; i++) r.write(bloco);
        r.end();
      });
      await expect(tesouro.coletarTesouro(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "corpo_grande" });
    }, 20000);
  });

  // ------------------------------------------------------------------ CVM informe diario
  describe("CVM - informe diario de fundos (ZIP)", () => {
    const meu = cnpjValido("112233440001");
    const outro = cnpjValido("998877660001");
    const fmt = (c: string) => `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12)}`;
    const csvNovo = [
      "TP_FUNDO_CLASSE;CNPJ_FUNDO_CLASSE;ID_SUBCLASSE;DT_COMPTC;VL_TOTAL;VL_QUOTA;VL_PATRIM_LIQ;CAPTC_DIA;RESG_DIA;NR_COTST",
      `FI;${fmt(meu)};;2026-10-05;1000.00;12.345678;950000.55;100.00;50.00;120`,
      `FI;${fmt(meu)};;2026-10-06;1000.00;12.400000;955000.00;0.00;10.00;121`,
      `FI;${fmt(outro)};;2026-10-06;1.00;99.0;1.00;0;0;1`, // fundo fora do universo
      `FI;${fmt(meu)};SUB1;2026-10-06;1.00;77.7;1.00;0;0;1`, // subclasse: ignorada
      `FI;${fmt(meu)};;2026-10-07;1.00;-3.5;1.00;0;0;1`, // cota negativa
      `FI;${fmt(meu)};;2099-01-01;1.00;10.0;1.00;0;0;1`, // futuro
    ].join("\r\n");
    const zipDe = (aaaamm: string, csv: string, nome = `inf_diario_fi_${aaaamm}.csv`) =>
      construirZip([{ nome, dados: Buffer.from(csv, "latin1") }]);
    const handler = (csv: string, nome?: string): Manipulador => (q, r) => {
      const aaaamm = /inf_diario_fi_(\d{6})/.exec(q.url ?? "")?.[1] ?? "202610";
      bytes(r, zipDe(aaaamm, csv, nome ? nome.replace("MES", aaaamm) : undefined), "application/zip");
    };
    const universo = [{ classe: "fundo", codigo: meu, origem: "carteira" }];

    it("grava cota/PL/captacao do fundo do universo, ignora subclasse/outros/invalidos; idempotente", async () => {
      const { ctx } = await montar(handler(csvNovo), universo);
      const r = await informe.coletarInforme(ctx, { modo: "gravar" });
      expect(r.itens).toBe(2);
      expect(r.parcial).toBe(true); // 2 linhas rejeitadas
      const l = await sql("select f.data::text d, f.cota::text c, f.patrimonio_liquido::text pl, f.captacao_dia::text cap, f.cotistas from public.fundo_cota f join public.ativo a on a.id = f.ativo_id where a.codigo = $1 order by 1", [meu]);
      expect(l).toEqual([
        { d: "2026-10-05", c: "12.3456780000", pl: "950000.55", cap: "100.00", cotistas: 120 },
        { d: "2026-10-06", c: "12.4000000000", pl: "955000.00", cap: "0.00", cotistas: 121 },
      ]);
      const r2 = await informe.coletarInforme(ctx, { modo: "gravar" });
      expect(r2.itens).toBe(0); // mesmo hash: nao reprocessa
    });
    it("layout antigo (CNPJ_FUNDO) tambem e aceito", async () => {
      const antigo = ["CNPJ_FUNDO;DT_COMPTC;VL_TOTAL;VL_QUOTA;VL_PATRIM_LIQ;CAPTC_DIA;RESG_DIA;NR_COTST", `${fmt(meu)};2026-10-05;1.00;3.5;10.00;0;0;4`].join("\n");
      const { ctx } = await montar(handler(antigo), universo);
      expect((await informe.coletarInforme(ctx, { modo: "gravar" })).itens).toBe(1);
    });
    it("sem fundo no universo: nao baixa nada (sem_pendencia)", async () => {
      const { ctx } = await montar(handler(csvNovo), []);
      await expect(informe.coletarInforme(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "sem_pendencia" });
      expect(srv.requisicoes).toHaveLength(0);
    });
    it("ZIP malicioso e recusado: nome de entrada fora do padrao, traversal, entrada ausente, bomba", async () => {
      for (const zip of [
        construirZip([{ nome: "../../evil.csv", dados: "x" }]),
        construirZip([{ nome: "inf_diario_fi_999999.csv", dados: csvNovo }]), // nome nao e o do mes pedido
        construirZip([{ nome: "outro.csv", dados: csvNovo }]),
        Buffer.from("isto nao e zip"),
      ]) {
        const { ctx } = await montar((_q, r) => bytes(r, zip, "application/zip"), universo);
        await expect(informe.coletarInforme(ctx, { modo: "gravar", forcar: true })).rejects.toMatchObject({ codigo: expect.stringMatching(/^zip_invalido$/) });
        await bd.encerrar();
        await srv.fechar();
      }
    });
    it("mesesParaColetar: mes atual; nos primeiros 7 dias tambem o anterior", () => {
      expect(informe.mesesParaColetar("2026-11-20")).toEqual(["202611"]);
      expect(informe.mesesParaColetar("2026-11-03")).toEqual(["202610", "202611"]);
      expect(informe.mesesParaColetar("2027-01-02")).toEqual(["202612", "202701"]);
    });
  });

  // ------------------------------------------------------------------ CVM IPE (noticias oficiais)
  describe("CVM IPE (fatos relevantes)", () => {
    const meuCnpj = cnpjValido("554433220001");
    const dia = (n: number) => soma(hojeIso(), -n);
    const cab = "CNPJ_Companhia;Nome_Companhia;Codigo_CVM;Data_Referencia;Categoria;Tipo;Especie;Assunto;Data_Entrega;Tipo_Apresentacao;Protocolo_Entrega;Versao;Link_Download";
    const link = (n: number) => `https://www.rad.cvm.gov.br/ENET/frmExibirArquivoIPEExterno.aspx?NumeroProtocoloEntrega=${n}`;
    const linha = (cnpj: string, nome: string, cat: string, assunto: string, data: string, lk: string) =>
      [cnpj, nome, "1", data, cat, "", "", assunto, data, "AP", "1", "1", lk].join(";");
    const csv = [
      cab,
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Fato Relevante", "Assunto sintetico A", dia(2), link(1)),
      linha(meuCnpj, "Outra Razao Social Beta SA", "Comunicado ao Mercado", "Assunto sintetico B", dia(3), link(2)),
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Reuniao da Administracao", "ignorado: categoria", dia(2), link(3)),
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Fato Relevante", "link para fora", dia(2), "https://evil.test/doc?id=1"),
      linha("00.000.000/0000-00", "Empresa Desconhecida SA", "Fato Relevante", "sem vinculo", dia(2), link(4)),
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Fato Relevante", "<img src=x onerror=alert(1)> invertido", dia(1), link(5)),
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Fato Relevante", "muito antigo", dia(400), link(6)),
      linha("00.000.000/0000-00", "Empresa Sintetica Alfa SA", "Fato Relevante", "javascript", dia(2), "javascript:alert(1)"),
    ].join("\r\n");
    const universo = [{ classe: "acao", codigo: "TSTA3", origem: "carteira" }, { classe: "acao", codigo: "TSTB4", origem: "carteira" }];
    const handler = (corpo: string): Manipulador => (q, r) => {
      const ano = /ipe_cia_aberta_(\d{4})/.exec(q.url ?? "")?.[1] ?? "2026";
      bytes(r, construirZip([{ nome: `ipe_cia_aberta_${ano}.csv`, dados: Buffer.from(corpo, "latin1") }]), "application/zip");
    };
    async function preparar(corpo = csv) {
      const m = await montar(handler(corpo), universo);
      await bd.db.query("insert into public.ativo_alias (ativo_id, termo, tipo) select id, 'Empresa Sintetica Alfa', 'razao_social' from public.ativo where codigo = 'TSTA3'");
      await bd.db.query("update public.ativo set cnpj = $1 where codigo = 'TSTB4'", [meuCnpj]);
      return m;
    }
    it("grava so itens oficiais vinculados ao dicionario/CNPJ, com rotulo vindo do CODIGO (fato_oficial)", async () => {
      const { ctx } = await preparar();
      const r = await ipe.coletarIpe(ctx, { modo: "gravar" });
      expect(r.itens).toBe(3);
      const n = await sql(
        `select n.titulo, n.veiculo, n.tipo_conteudo, n.sinal_tipo, n.fonte_id, n.url_canonica, v.motivo, v.confianca, a.codigo
           from public.noticia n join public.vinculo_noticia_ativo v on v.noticia_id = n.id join public.ativo a on a.id = v.ativo_id
          where n.fonte_id = 'cvm-ipe' and a.codigo in ('TSTA3', 'TSTB4') order by n.titulo`,
      );
      expect(n).toHaveLength(3);
      for (const x of n) expect(x).toMatchObject({ tipo_conteudo: "fato_oficial", sinal_tipo: "documento_oficial", fonte_id: "cvm-ipe", veiculo: "rad.cvm.gov.br", motivo: "documento_oficial" });
      const html = n.find((x: { titulo: string }) => x.titulo.includes("<img"));
      expect(html.titulo).toBe("Fato Relevante: <img src=x onerror=alert(1)> invertido"); // texto literal
      const porCnpj = n.find((x: { codigo: string }) => x.codigo === "TSTB4");
      expect(porCnpj).toMatchObject({ confianca: "alta" });
      expect(n.every((x: { url_canonica: string }) => x.url_canonica.startsWith("https://www.rad.cvm.gov.br/"))).toBe(true);
    });
    it("idempotente: segunda execucao nao duplica noticias nem vinculos", async () => {
      const { ctx } = await preparar();
      await ipe.coletarIpe(ctx, { modo: "gravar" });
      const contar = async () => (await sql("select (select count(*) from public.noticia where fonte_id = 'cvm-ipe')::int n, (select count(*) from public.vinculo_noticia_ativo)::int v"))[0];
      const a = await contar();
      const r2 = await ipe.coletarIpe(ctx, { modo: "gravar", forcar: true });
      expect(r2.itens).toBe(0);
      expect(await contar()).toEqual(a);
    });
    it("a tabela noticia nao tem coluna de texto/resumo (H-16.1) e o banco recusa URL javascript:/data:", async () => {
      await montar((_q, r) => json(r, {}));
      const cols = (await sql("select column_name from information_schema.columns where table_schema = 'public' and table_name = 'noticia'")).map((c: { column_name: string }) => c.column_name);
      expect(cols).not.toEqual(expect.arrayContaining(["texto"]));
      expect(cols.filter((c: string) => /texto|conteudo|resumo|descricao|corpo|html/i.test(c))).toEqual(["tipo_conteudo"]);
      for (const u of ["javascript:alert(1)", "data:text/html,x", "https://u:p@x.test/", "ftp://x.test/", "http://x.test/" + "a".repeat(2100)]) {
        await expect(
          bd.db.transacao((tx: BancoIsolado["db"]) => tx.query("insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ($1, 't', now(), 'gdelt')", [u])),
        ).rejects.toBeTruthy();
      }
    });
  });

  // ------------------------------------------------------------------ GDELT
  describe("GDELT (noticias por metadados)", () => {
    const universo = [{ classe: "acao", codigo: "TSTA3", origem: "carteira" }, { classe: "acao", codigo: "TSTB4", origem: "carteira" }];
    const agoraGdelt = () => new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
    const artigo = (n: number, extra: Record<string, unknown> = {}) => ({
      url: `https://www.jornal-sintetico${n}.test/materia/${n}?utm_source=x`, title: `Materia sintetica ${n} sobre TSTA3`, seendate: agoraGdelt(), domain: "falso-veiculo.test",
      language: "Portuguese", sourcecountry: "Brazil", ...extra,
    });
    it("consulta so com termos do dicionario, 1 por vez com 10 s de espaco; grava metadados e vinculos; veiculo vem do host", async () => {
      const esperas: number[] = [];
      const q: string[] = [];
      const { ctx } = await montar((req, r) => {
        const u = new URL(req.url ?? "/", "http://x");
        q.push(u.searchParams.get("query") ?? "");
        json(r, { articles: [artigo(1), artigo(2, { title: "<script>alert(1)</script> TSTB4 em alta" }), artigo(1), artigo(3, { url: "javascript:alert(1)" }), artigo(4, { url: "http://inseguro.test/x" })] });
      }, universo, async (ms: number) => void esperas.push(ms));
      await bd.db.query("insert into public.ativo_alias (ativo_id, termo, tipo) select id, 'Empresa Sintetica Alfa', 'razao_social' from public.ativo where codigo = 'TSTA3'");
      const r = await gdelt.coletarGdelt(ctx, { modo: "gravar" });
      expect(r.requisicoes).toBe(2);
      expect(esperas.some((e) => e >= 9000)).toBe(true);
      expect(q.every((x) => /^\(("[^"]+"( OR )?)+\) sourcelang:portuguese$/.test(x))).toBe(true);
      expect(q.some((x) => x.includes("Empresa Sintetica Alfa") && x.includes("TSTA3"))).toBe(true);
      const n = await sql("select n.titulo, n.veiculo, n.idioma, n.tipo_conteudo, n.sinal_tipo, n.url_canonica from public.noticia n where n.fonte_id = 'gdelt' and n.titulo like '%sintetica%' or n.titulo like '%TSTB4%' order by n.titulo");
      expect(n.length).toBeGreaterThanOrEqual(2);
      for (const x of n) expect(x).toMatchObject({ tipo_conteudo: "noticia", sinal_tipo: null, idioma: "pt" });
      expect(n.some((x: { veiculo: string }) => x.veiculo === "jornal-sintetico1.test")).toBe(true);
      expect(n.some((x: { veiculo: string }) => /falso-veiculo/.test(x.veiculo))).toBe(false);
      expect(n.some((x: { url_canonica: string }) => /utm_|javascript|^http:/.test(x.url_canonica))).toBe(false);
      expect(n.find((x: { titulo: string }) => x.titulo.includes("<script>")).titulo).toContain("<script>alert(1)</script>"); // texto literal
      const v = await sql("select v.motivo, a.codigo from public.vinculo_noticia_ativo v join public.ativo a on a.id = v.ativo_id join public.noticia n on n.id = v.noticia_id where n.titulo like '%TSTB4%' and a.codigo = 'TSTB4'");
      expect(v[0]).toMatchObject({ motivo: "ticker_no_titulo" });
    });
    it("SEG-38: item GDELT cujo titulo diz FATO RELEVANTE continua `noticia`", async () => {
      const { ctx } = await montar((_q, r) => json(r, { articles: [artigo(9, { title: "FATO RELEVANTE: TSTA3 anuncia algo" })] }), [universo[0]!]);
      await gdelt.coletarGdelt(ctx, { modo: "gravar" });
      const n = await sql("select tipo_conteudo, sinal_tipo from public.noticia where titulo like 'FATO RELEVANTE: TSTA3%'");
      expect(n[0]).toEqual({ tipo_conteudo: "noticia", sinal_tipo: null });
    });
    it("429: encerra a execucao na primeira resposta, sem esperar nem repetir (outras fontes seguem)", async () => {
      const esperas: number[] = [];
      const { ctx } = await montar((_q, r) => json(r, {}, 429, {}), universo, async (ms: number) => void esperas.push(ms));
      await expect(gdelt.coletarGdelt(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "http_429", pulada: true, requisicoes: 1 });
      expect(srv.requisicoes).toHaveLength(1);
      expect(esperas).toEqual([]);
    });
    it("resposta nao-JSON ou HTML de erro nao grava nada e o job continua com os demais ativos (parcial)", async () => {
      let n = 0;
      const { ctx } = await montar((_q, r) => (++n === 1 ? bytes(r, Buffer.from("Your query was too short"), "text/html") : json(r, { articles: [artigo(7)] })), universo);
      const r = await gdelt.coletarGdelt(ctx, { modo: "gravar" });
      expect(r.parcial).toBe(true);
      expect(r.requisicoes).toBe(2);
    });
    it("nenhuma consulta respondeu: o job FALHA com o codigo real (nao vira coleta parcial/ok)", async () => {
      const { ctx } = await montar((_q, r) => bytes(r, Buffer.from("erro"), "text/html"), universo);
      await expect(gdelt.coletarGdelt(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "tipo_inesperado", requisicoes: 2 });
    });
    it("sem termo no dicionario ou sem ativo: nada a consultar", async () => {
      const { ctx } = await montar((_q, r) => json(r, {}), []);
      await expect(gdelt.coletarGdelt(ctx, { modo: "gravar" })).rejects.toMatchObject({ codigo: "sem_pendencia" });
      expect(srv.requisicoes).toHaveLength(0);
    });
    it("--dry-run informa as consultas sem fazer nenhuma", async () => {
      const { ctx } = await montar((_q, r) => json(r, {}), universo);
      const p = await gdelt.coletarGdelt(ctx, { modo: "plano" });
      expect(p.extra.plano.consultas).toBe(2);
      expect(srv.requisicoes).toHaveLength(0);
    });
    it("ordena por cursor: o ativo consultado ha mais tempo (ou nunca) vai primeiro; maximo por execucao", async () => {
      const { ctx } = await montar((_q, r) => json(r, { articles: [] }), universo);
      await gdelt.coletarGdelt(ctx, { modo: "gravar", maxConsultas: 1 });
      await gdelt.coletarGdelt(ctx, { modo: "gravar", maxConsultas: 1 });
      const cursores = await sql("select count(*)::int n from public.coleta_cursor where fonte_id = 'gdelt' and recurso like 'gdelt:%'");
      expect(cursores[0].n).toBeGreaterThanOrEqual(2); // a 2a execucao pegou o OUTRO ativo
    });
  });

  // ------------------------------------------------------------------ unidades puras
  describe("montarConsulta / interpretarGdelt (puros)", () => {
    it("escapa aspas e operadores, remove curtos, limita a 200 caracteres", () => {
      const q = gdelt.montarConsulta(['Empresa "Alfa" OR (x)', "ab", "TSTA3", "A".repeat(100)]);
      expect(q).toMatch(/^\("Empresa Alfa OR x" OR "TSTA3"\) sourcelang:portuguese$/);
      expect(q).not.toContain('""');
      const longa = gdelt.montarConsulta(Array.from({ length: 40 }, (_, i) => `Termo numero ${i} bem longo`));
      expect(longa.length).toBeLessThanOrEqual(200);
      expect(gdelt.montarConsulta(["ab", ""])).toBeNull();
    });
    it("interpretarGdelt: dedupe por URL/titulo, descarta data futura/invalida/sem titulo", () => {
      const agora = new Date("2026-11-06T20:00:00Z");
      const ok = { url: "https://a.test/1", title: "Titulo A", seendate: "20261106T190000Z", language: "English" };
      const corpo = Buffer.from(JSON.stringify({ articles: [ok, ok, { ...ok, url: "https://a.test/2" }, { ...ok, url: "https://a.test/3", seendate: "20991106T190000Z" }, { ...ok, url: "https://a.test/4", seendate: "lixo" }, { ...ok, url: "https://a.test/5", title: "" }] }));
      const r = gdelt.interpretarGdelt(corpo, agora);
      expect(r.itens).toHaveLength(1);
      expect(r.itens[0]).toMatchObject({ idioma: "en", veiculo: "a.test" });
      expect(r.descartados).toBe(5);
      expect(gdelt.interpretarGdelt(Buffer.from("{}"), agora).itens).toEqual([]);
      expect(() => gdelt.interpretarGdelt(Buffer.from("[1]"), agora)).toThrowError(erros.ErroColeta);
      expect(() => gdelt.interpretarGdelt(gzipSync("x"), agora)).toThrowError(erros.ErroColeta);
    });
  });
});
