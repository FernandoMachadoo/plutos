import { expect, type BrowserContext, type Page } from "@playwright/test";
import { sql } from "./ambiente";

/**
 * Dados de mercado SINTETICOS para os E2E do M2 (nada real). Tudo e inserido no banco LOCAL pelo
 * container do Supabase (psql como postgres) e removido so o que foi criado aqui:
 *   - ativos FEAA3, FEBB4, FECC11, FEDD3, FEEE3 e FEXX3 (FE = fixture do frontend; o codigo de acao da B3
 *     nao aceita hifen, entao "FE-" vira "FE" sem hifen) e FEL001..FEL030 (so no teste do limite da lista);
 *   - fontes fe-teste, fe-teste-b, fe-teste-c e fe-teste-d;
 *   - noticias com URL em https://fe-teste.example/ e execucoes com job "fe-teste:*".
 * Nao usa db reset e nao altera fonte real (brapi, gdelt...): so le o catalogo.
 */
export const ATIVOS_FE = ["FEAA3", "FEBB4", "FECC11", "FEDD3", "FEEE3", "FEXX3"] as const;
export const FONTE_TESTE = "FonteTeste";
export const URL_BASE_NOTICIAS = "https://fe-teste.example/";

/** Relogios fixos dos cenarios (cookie de teste; o servidor so o aceita fora de producao). */
export const RELOGIO = {
  /** Sexta 06/11/2026, 14:40 em Brasilia: pregao aberto; FEAA3 coletado 14:35 (atualizado). */
  aberto: "2026-11-06T17:40:00Z",
  /** Domingo 08/11/2026, 12:00: mercado fechado; ultimo fechamento 06/11. */
  fechado: "2026-11-08T15:00:00Z",
  /** Sexta 06/11/2026, 21:00: as noticias do GDELT foram coletadas as 12:10 (mais de 6 h antes): fonte fora do ar. */
  noticiasAtrasadas: "2026-11-07T00:00:00Z",
} as const;

export async function fixarRelogio(context: BrowserContext, instante: string): Promise<void> {
  await context.addCookies([{ name: "plutos_agora_teste", value: instante, domain: "127.0.0.1", path: "/" }]);
}

const LISTA_CODIGOS = ATIVOS_FE.map((c) => `'${c}'`).join(",");

export function limparMercadoFe(): void {
  sql(`
    delete from public.noticia where url_canonica like '${URL_BASE_NOTICIAS}%';
    delete from public.lista_acompanhamento where ativo_id in (
      select id from public.ativo where codigo in (${LISTA_CODIGOS}) or codigo ~ '^FEL[0-9]{3}$');
    delete from public.execucao_coleta where job like 'fe-teste:%';
    delete from public.fonte_consumo where fonte_id like 'fe-teste%';
    delete from public.ativo where codigo in (${LISTA_CODIGOS}) or codigo ~ '^FEL[0-9]{3}$';
    delete from public.fonte where id like 'fe-teste%';
  `);
}

/** Fontes sinteticas: fe-teste cobre so os ativos FE (restrita), para nao mudar a cobertura dos ativos reais. */
function criarFontes(): void {
  sql(`
    insert into public.fonte
      (id, nome, funcao, url_termos, licenca, atribuicao, atraso_nominal_min, requer_chave, automatica, classes_cobertas,
       cobertura, ativos_cobertos, cota_limite, cota_periodo, prioridade, termos_revisados, termos_revisados_em, habilitada)
    values
      ('fe-teste', '${FONTE_TESTE}', 'Cotações sintéticas', 'https://example.com/termos', 'Dados sintéticos de teste',
       'Cotações: ${FONTE_TESTE} (dados sintéticos; sem garantia de precisão)', 30, false, true, array['acao','fii'],
       'restrita', array['FEAA3','FEBB4','FECC11','FEDD3','FEEE3'], 15000, 'mes', 10, true, now(), true),
      ('fe-teste-b', 'FonteTesteB', 'Fonte que falha', 'https://example.com/termos-b', 'Sintética', 'Dados: FonteTesteB',
       15, false, true, null, 'ampla', null, null, null, 10, true, now(), true),
      ('fe-teste-c', 'FonteTesteC', 'Fonte desligada', null, 'Sintética', 'Dados: FonteTesteC',
       15, false, true, null, 'ampla', null, null, null, 10, false, null, false),
      ('fe-teste-d', 'FonteTesteD', 'Fonte atrasada com cota alta', 'https://example.com/termos-d', 'Sintética', 'Dados: FonteTesteD',
       1440, false, true, null, 'ampla', null, 1000, 'mes', 10, true, now(), true)
    on conflict (id) do nothing;
  `);
}

function criarAtivos(): void {
  sql(`
    insert into public.ativo (classe, codigo, nome, situacao) values
      ('acao', 'FEAA3', 'Empresa Teste Alfa ON', 'ativo'),
      ('acao', 'FEBB4', 'Empresa Teste Beta PN', 'ativo'),
      ('fii',  'FECC11', 'Fundo Teste Gama', 'ativo'),
      ('acao', 'FEDD3', 'Empresa Teste Delta ON', 'sem_dado'),
      ('acao', 'FEEE3', 'Empresa Teste Epsilon ON', 'pendente'),
      ('acao', 'FEXX3', 'Empresa Teste Sem Cobertura ON', 'pendente')
    on conflict (classe, codigo) do nothing;
  `);
}

/**
 * Cotacoes (coletado_em sempre no passado do banco):
 *  - FEAA3 37,80 coletada 06/11 14:35 (ref. 14:30): "atualizado" no relogio `aberto`, "fechado" no `fechado`;
 *  - FEBB4 12,34 coletada 06/11 11:00: "atrasado" no `aberto`;
 *  - FECC11 100,50 coletada 03/11 17:50: dois pregoes sem coleta -> "desatualizado".
 */
function criarCotacoes(): void {
  sql(`
    insert into public.cotacao_atual (ativo_id, preco, variacao_pct, referencia_em, coletado_em, fonte_id)
    select a.id, v.preco, v.variacao, v.ref::timestamptz, v.col::timestamptz, 'fe-teste'
      from (values
        ('FEAA3', 37.80, 1.23, '2026-11-06T17:30:00Z', '2026-11-06T17:35:00Z'),
        ('FEBB4', 12.34, -0.56, '2026-11-06T13:55:00Z', '2026-11-06T14:00:00Z'),
        ('FECC11', 100.50, 0.00, '2026-11-03T20:45:00Z', '2026-11-03T20:50:00Z')
      ) as v(codigo, preco, variacao, ref, col)
      join public.ativo a on a.codigo = v.codigo;
  `);
}

/** Historico de FEAA3 (pregoes de 10/08 a 06/11 com lacuna de 21 a 23/10), FEBB4 (1 ponto) e FECC11 (5 pontos). */
function criarHistorico(): void {
  sql(`
    insert into public.cotacao_historico (ativo_id, data, fonte_id, abertura, maxima, minima, fechamento, volume, ajustado, origem, coletado_em)
    select a.id, s.d, 'fe-teste', s.p, s.p + 0.30, s.p - 0.30, s.p, 1000000 + s.n * 100, false,
           case when s.d > date '2026-10-25' then 'coleta_diaria' else 'carga_inicial' end,
           (s.d + time '21:00') at time zone 'UTC'
      from public.ativo a,
           (select g.d::date as d, row_number() over (order by g.d) as n,
                   30 + ((row_number() over (order by g.d)) * 7 % 23) / 10.0 as p
              from generate_series(date '2026-08-10', date '2026-11-06', interval '1 day') g(d)
             where private.pregao_aberto(g.d::date)
               and g.d::date not between date '2026-10-21' and date '2026-10-23') s
     where a.codigo = 'FEAA3';

    insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, ajustado, origem, coletado_em)
    select a.id, date '2026-11-06', 'fe-teste', 12.34, false, 'coleta_diaria', timestamptz '2026-11-06 21:00:00+00'
      from public.ativo a where a.codigo = 'FEBB4';

    insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, ajustado, origem, coletado_em)
    select a.id, g.d::date, 'fe-teste', 100 + extract(day from g.d), false, 'carga_inicial', (g.d::date + time '21:00') at time zone 'UTC'
      from public.ativo a, generate_series(date '2026-10-27', date '2026-11-03', interval '1 day') g(d)
     where a.codigo = 'FECC11' and private.pregao_aberto(g.d::date);
  `);
}

interface NoticiaFe {
  chave: string;
  titulo: string;
  fonte: "gdelt" | "cvm-ipe";
  tipo?: "noticia" | "fato_oficial" | "opiniao";
  idioma?: string;
  publicado: string;
  coletado: string;
  vinculos: { codigo: string; motivo: "ticker_no_titulo" | "razao_social_no_titulo" | "documento_oficial" | "sugerido"; confianca: "alta" | "media" | "baixa" }[];
  tom?: "positivo" | "neutro" | "negativo";
}

/** Titulos sinteticos (nenhum trecho de materia real). O quinto traz HTML de proposito, para provar que sai como texto. */
export const NOTICIAS_FE: NoticiaFe[] = [
  {
    chave: "n1",
    titulo: "FE Empresa Alfa anuncia plano de investimentos para 2027",
    fonte: "gdelt",
    publicado: "2026-11-06T16:40:00Z",
    coletado: "2026-11-06T15:10:00Z",
    vinculos: [
      { codigo: "FEAA3", motivo: "ticker_no_titulo", confianca: "alta" },
      { codigo: "FEBB4", motivo: "sugerido", confianca: "baixa" },
    ],
    tom: "negativo",
  },
  {
    chave: "n2",
    titulo: "FE English headline about the sector",
    fonte: "gdelt",
    idioma: "en",
    publicado: "2026-11-05T12:00:00Z",
    coletado: "2026-11-06T15:10:00Z",
    vinculos: [{ codigo: "FEAA3", motivo: "razao_social_no_titulo", confianca: "media" }],
  },
  {
    chave: "n3",
    titulo: "FE Fato relevante da Empresa Gama",
    fonte: "cvm-ipe",
    tipo: "fato_oficial",
    publicado: "2026-11-04T13:00:00Z",
    coletado: "2026-11-06T15:00:00Z",
    vinculos: [{ codigo: "FECC11", motivo: "documento_oficial", confianca: "alta" }],
  },
  {
    chave: "n4",
    titulo: "FE Coluna: o que esperar do semestre",
    fonte: "gdelt",
    tipo: "opiniao",
    publicado: "2026-11-06T10:00:00Z",
    coletado: "2026-11-06T15:10:00Z",
    vinculos: [{ codigo: "FEAA3", motivo: "ticker_no_titulo", confianca: "alta" }],
  },
  {
    chave: "n5",
    titulo: "FE <img src=x onerror=alert(1)> título com marcação",
    fonte: "gdelt",
    publicado: "2026-11-06T09:00:00Z",
    coletado: "2026-11-06T15:10:00Z",
    vinculos: [],
  },
  {
    // "FATO RELEVANTE" no titulo, mas a fonte e o GDELT: o rotulo continua "Notícia" (SEG-38).
    chave: "n6",
    titulo: "FE FATO RELEVANTE: texto de titulo que imita um documento oficial",
    fonte: "gdelt",
    publicado: "2026-11-06T08:00:00Z",
    coletado: "2026-11-06T15:10:00Z",
    vinculos: [{ codigo: "FEAA3", motivo: "ticker_no_titulo", confianca: "alta" }],
  },
];

const aspas = (t: string) => t.replaceAll("'", "''");

function criarNoticias(): void {
  for (const n of NOTICIAS_FE) {
    const url = `${URL_BASE_NOTICIAS}${n.chave}`;
    const tipo = n.tipo ?? "noticia";
    const sinal = tipo === "fato_oficial" ? "'documento_oficial'" : tipo === "opiniao" ? "'caminho_url'" : "null";
    const vinculos = n.vinculos
      .map(
        (v) => `insert into public.vinculo_noticia_ativo (noticia_id, ativo_id, motivo, confianca, versao_dicionario)
        select n.id, a.id, '${v.motivo}', '${v.confianca}', 'fe-1' from public.noticia n, public.ativo a
         where n.url_canonica = '${url}' and a.codigo = '${v.codigo}';`,
      )
      .join("\n");
    const analise = n.tom
      ? `insert into public.noticia_analise (noticia_id, analisador, versao, tom, score)
        select id, 'finbert-fe', '1', '${n.tom}', 0.8 from public.noticia where url_canonica = '${url}';`
      : "";
    sql(`
      insert into public.noticia (url_canonica, titulo, veiculo, idioma, publicado_em, coletado_em, fonte_id, tipo_conteudo, sinal_tipo)
      values ('${url}', '${aspas(n.titulo)}', 'Veiculo Falso', '${n.idioma ?? "pt"}', '${n.publicado}', '${n.coletado}', '${n.fonte}', '${tipo}', ${sinal});
      insert into public.noticia_fonte (noticia_id, fonte_id, url_original, coletado_em)
        select id, '${n.fonte}', url_canonica, coletado_em from public.noticia where url_canonica = '${url}';
      ${vinculos}
      ${analise}
    `);
  }
}

/** Execucoes e consumo para /status: fe-teste em dia (20,8% da cota), fe-teste-b falhou, fe-teste-d atrasada (95%). */
function criarExecucoes(): void {
  sql(`
    insert into public.execucao_coleta (job, fonte_id, inicio, fim, status, itens, requisicoes, erro_codigo, erro_resumo, gatilho)
    values
      ('fe-teste:cotacoes', 'fe-teste', '2026-11-06 17:34:00+00', '2026-11-06 17:35:00+00', 'ok', 4, 4, null, null, 'agendador'),
      ('fe-teste:cotacoes', 'fe-teste', '2026-11-06 17:04:00+00', '2026-11-06 17:05:00+00', 'ok', 4, 4, null, null, 'agendador'),
      ('fe-teste:b', 'fe-teste-b', '2026-11-05 12:00:00+00', '2026-11-05 12:01:00+00', 'ok', 10, 1, null, null, 'agendador'),
      ('fe-teste:b', 'fe-teste-b', '2026-11-06 17:00:00+00', '2026-11-06 17:01:00+00', 'falha', 0, 1, 'formato',
         'Resposta fora do formato esperado <script>alert(1)</script>', 'agendador'),
      ('fe-teste:d', 'fe-teste-d', '2026-10-28 09:00:00+00', '2026-10-28 09:01:00+00', 'ok', 3, 3, null, null, 'agendador');

    insert into public.fonte_consumo (fonte_id, periodo_inicio, requisicoes) values
      ('fe-teste', date '2026-11-01', 3120),
      ('fe-teste-d', date '2026-11-01', 950);
  `);
}

/** Cria tudo (e limpa antes, para repetir o teste sem sobras). */
export function prepararMercadoFe(opcoes: { historico?: boolean; noticias?: boolean; execucoes?: boolean } = {}): void {
  limparMercadoFe();
  criarFontes();
  criarAtivos();
  criarCotacoes();
  if (opcoes.historico !== false) criarHistorico();
  if (opcoes.noticias !== false) criarNoticias();
  if (opcoes.execucoes !== false) criarExecucoes();
}

/** Cria FEL001..FELnnn (cobertos) e poe `quantos` deles na lista do membro, direto no banco (so para o teste do limite). */
export function encherLista(membroId: string, quantos: number): void {
  sql(`
    insert into public.ativo (classe, codigo, nome, situacao)
      select 'acao', 'FEL' || lpad(g::text, 3, '0'), 'Empresa Lote ' || g, 'ativo' from generate_series(1, ${quantos}) g
    on conflict (classe, codigo) do nothing;
    insert into public.lista_acompanhamento (membro_id, ativo_id)
      select '${membroId}', a.id from public.ativo a where a.codigo ~ '^FEL[0-9]{3}$'
    on conflict do nothing;
  `);
}

/** Torna o membro titular (o papel so muda por SQL, como o banco exige). */
export function tornarTitular(membroId: string): void {
  sql(`update public.membro set papel = 'titular' where id = '${membroId}'`);
}

/** Abre uma pagina e confere o h1. */
export async function abrirTela(page: Page, url: string, titulo: string): Promise<void> {
  await page.goto(url);
  await expect(page.getByRole("heading", { level: 1, name: titulo })).toBeVisible();
}
