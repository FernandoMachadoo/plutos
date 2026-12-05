// Dados de MERCADO 100% SINTETICOS da demonstracao (offline): fontes ficticias, ativos, cotacoes, historico,
// noticias de veiculos ficticios (URLs em example.com), execucoes/consumo para o status, lista de acompanhamento
// do usuario demo e, a pedido, series CDI/Selic/IPCA sinteticas. Nenhum dado vem da brapi, da B3, da CVM, do BCB
// ou de qualquer veiculo real, e nada acessa a internet.
//
// Este modulo so monta SQL. Quem executa (com as travas "somente local") e scripts/seed-demo.mjs.
// Tudo e idempotente e se limita ao que pertence a demonstracao (fontes "demo-*" e o que depende delas).
// As noticias e as cotacoes ficam apenas em ativos FICTICIOS: nada e atribuido a empresa real.

export const FONTE_DEMO = "demo-sintetica";
export const FONTE_DEMO_INSTAVEL = "demo-instavel";
export const NOME_FONTE_DEMO = "Demonstração (dados sintéticos)";
export const URL_BASE_DEMO = ".example.com/demo/";

/** Ativos ficticios acompanhados na demonstracao. `preco` nulo = sem cotacao (mostra os estados sem dado). */
export const ATIVOS_DEMO = Object.freeze([
  { classe: "acao", codigo: "EXMP3", nome: "Exemplo Energia ON", situacao: "ativo", preco: "24.86", variacao: "1.42", coberto: true, historico: true },
  { classe: "acao", codigo: "MODL4", nome: "Modelo Logística PN", situacao: "ativo", preco: "11.37", variacao: "-0.88", coberto: true, historico: true },
  { classe: "fii", codigo: "FICT11", nome: "Fundo Imobiliário Fictício", situacao: "ativo", preco: "98.20", variacao: "0.15", coberto: true, historico: true },
  { classe: "acao", codigo: "NADA3", nome: "Amostra Sem Dado ON", situacao: "sem_dado", preco: null, variacao: null, coberto: true, historico: false },
  { classe: "acao", codigo: "FORA3", nome: "Amostra Fora da Cobertura ON", situacao: "pendente", preco: null, variacao: null, coberto: false, historico: false },
]);

/** Noticias inventadas. `horas` = idade em relacao ao momento do seed. */
export const NOTICIAS_DEMO = Object.freeze([
  { slug: "exemplo-energia-plano", veiculo: "diario-ficticio", titulo: "Exemplo Energia apresenta plano de investimentos fictício para o próximo ano", horas: 1, ativos: ["EXMP3"], tom: "positivo" },
  { slug: "modelo-logistica-centro", veiculo: "jornal-modelo", titulo: "Modelo Logística anuncia centro de distribuição imaginário no interior", horas: 3, ativos: ["MODL4"], tom: "neutro" },
  { slug: "coluna-energia", veiculo: "coluna-exemplo", titulo: "Coluna: o que observar no setor de energia, segundo um autor inventado", horas: 7, ativos: ["EXMP3"], tipo: "opiniao" },
  { slug: "fundo-ficticio-relatorio", veiculo: "diario-ficticio", titulo: "Fundo Imobiliário Fictício publica relatório mensal de demonstração", horas: 20, ativos: ["FICT11"] },
  { slug: "english-logistics", veiculo: "sample-wire", titulo: "Sample headline: made-up logistics company reports made-up volumes", idioma: "en", horas: 27, ativos: ["MODL4"] },
  { slug: "energia-logistica-parceria", veiculo: "jornal-modelo", titulo: "Empresas fictícias de energia e logística estudam parceria de exemplo", horas: 44, ativos: ["EXMP3", "MODL4"], tom: "neutro" },
  { slug: "mercado-geral", veiculo: "diario-ficticio", titulo: "Panorama inventado do dia: índices de demonstração terminam sem direção única", horas: 55, ativos: [] },
  { slug: "energia-resultado", veiculo: "jornal-modelo", titulo: "Exemplo Energia adia divulgação de resultado fictício", horas: 140, ativos: ["EXMP3"], tom: "negativo" },
  { slug: "fundo-ficticio-imovel", veiculo: "coluna-exemplo", titulo: "Fundo Imobiliário Fictício avalia imóvel que não existe", horas: 300, ativos: ["FICT11"] },
]);

const aspas = (s) => `'${String(s).replaceAll("'", "''")}'`;

export const urlDaNoticia = (n) => `https://${n.veiculo}${URL_BASE_DEMO}${n.slug}`;

const FONTES_SQL = `${aspas(FONTE_DEMO)}, ${aspas(FONTE_DEMO_INSTAVEL)}`;

/** Remove somente o que e da demonstracao de mercado. Os ativos ficticios saem se ninguem mais os usa. */
export function montarSqlLimpezaMercado() {
  const codigos = ATIVOS_DEMO.map((a) => aspas(a.codigo)).join(", ");
  return `
delete from public.noticia where fonte_id in (${FONTES_SQL});
delete from public.cotacao_atual where fonte_id in (${FONTES_SQL});
delete from public.cotacao_historico where fonte_id in (${FONTES_SQL});
delete from public.coleta_rejeicao where fonte_id in (${FONTES_SQL});
delete from public.execucao_coleta where fonte_id in (${FONTES_SQL});
delete from public.fonte_consumo where fonte_id in (${FONTES_SQL});
delete from public.lista_acompanhamento where ativo_id in (select id from public.ativo where codigo in (${codigos}));
delete from public.ativo where codigo in (${codigos});
delete from public.fonte where id in (${FONTES_SQL});
`;
}

function sqlFontes() {
  const cobertos = ATIVOS_DEMO.filter((a) => a.coberto).map((a) => aspas(a.codigo)).join(", ");
  return `
insert into public.fonte
  (id, nome, funcao, url_termos, licenca, atribuicao, atraso_nominal_min, requer_chave, automatica, classes_cobertas,
   cobertura, ativos_cobertos, cota_limite, cota_periodo, prioridade, termos_revisados, termos_revisados_em, habilitada)
values
  (${aspas(FONTE_DEMO)}, ${aspas(NOME_FONTE_DEMO)}, 'Cotações e notícias fictícias', 'https://example.com/demo/termos',
   'Dados inventados para demonstração', 'Dados fictícios gerados pelo script de demonstração do PLUTOS', 15, false, true,
   array['acao','fii'], 'restrita', array[${cobertos}], 1000, 'mes', 900, true, now(), true),
  (${aspas(FONTE_DEMO_INSTAVEL)}, 'Fonte instável (demonstração)', 'Exemplo de falha de coleta', 'https://example.com/demo/termos',
   'Dados inventados para demonstração', 'Fonte fictícia usada para mostrar o estado de falha', 60, false, true,
   null, 'ampla', null, 100, 'mes', 890, true, now(), true);
`;
}

function sqlAtivos() {
  const valores = ATIVOS_DEMO.map((a) => `(${aspas(a.classe)}, ${aspas(a.codigo)}, ${aspas(a.nome)}, ${aspas(a.situacao)})`).join(",\n  ");
  return `
insert into public.ativo (classe, codigo, nome, situacao) values
  ${valores}
on conflict (classe, codigo) do update set nome = excluded.nome, situacao = excluded.situacao;
`;
}

/**
 * Referencia temporal das cotacoes ficticias: hoje, se ha pregao e ele ja abriu; senao o ultimo pregao anterior.
 * Cotacao e historico partem do mesmo dia, para o grafico e a cotacao contarem a mesma historia.
 */
const SQL_REFERENCIA = `(select r.hoje, r.agora_local,
               case when private.pregao_aberto(r.hoje) and r.agora_local::time >= time '10:15' then r.hoje
                    else private.ultimo_pregao(r.hoje - 1) end as dia
          from (select now() at time zone 'America/Sao_Paulo' as agora_local, (now() at time zone 'America/Sao_Paulo')::date as hoje) r)`;

function sqlCotacoes() {
  return ATIVOS_DEMO.filter((a) => a.preco !== null)
    .map(
      (a) => `
insert into public.cotacao_atual (ativo_id, preco, variacao_pct, volume, referencia_em, coletado_em, fonte_id)
select a.id, ${aspas(a.preco)}::numeric, ${aspas(a.variacao)}::numeric, 1250000,
       case when h.dia = h.hoje and h.agora_local::time <= time '17:30' then now() - interval '20 minutes'
            else (h.dia + time '17:00') at time zone 'America/Sao_Paulo'
       end,
       now() - interval '5 minutes', ${aspas(FONTE_DEMO)}
  from public.ativo a, ${SQL_REFERENCIA} h
 where a.classe = ${aspas(a.classe)} and a.codigo = ${aspas(a.codigo)};`,
    )
    .join("\n");
}

/**
 * Historico de cerca de seis meses, so dias de pregao. O fechamento anterior ao dia da cotacao e o preco dividido
 * pela variacao do dia; dali para tras, uma formula fixa. Se o dia da cotacao ja passou, ele fecha no proprio preco.
 * Todo o calculo fica em numeric no banco.
 */
function sqlHistorico() {
  const colunas = "(ativo_id, data, fonte_id, abertura, maxima, minima, fechamento, volume, ajustado, origem, coletado_em)";
  const linha = (c) => `round(${c} * 0.996, 2), round(${c} * 1.012, 2), round(${c} * 0.987, 2), ${c}`;
  return ATIVOS_DEMO.filter((a) => a.historico)
    .map((a, i) => {
      const base = `(${aspas(a.preco)}::numeric / (1 + ${aspas(a.variacao)}::numeric / 100))`;
      const onde = `where a.classe = ${aspas(a.classe)} and a.codigo = ${aspas(a.codigo)}`;
      return `
insert into public.cotacao_historico ${colunas}
select a.id, s.d, ${aspas(FONTE_DEMO)}, ${linha("s.c")},
       800000 + (s.k * 37 % 90) * 10000, false, 'carga_inicial', least(now(), (s.d + time '21:00') at time zone 'UTC')
  from public.ativo a,
       (select x.d, x.k,
               round(${base} * (1 + 0.065 * sin((x.k - 1) / ${(11 + i * 3).toFixed(1)})::numeric
                                 + 0.018 * sin((x.k - 1) / ${(2.3 + i * 0.4).toFixed(1)})::numeric - 0.0008 * (x.k - 1)), 2) as c
          from (select g.d::date as d, row_number() over (order by g.d desc) as k
                  from ${SQL_REFERENCIA} h, generate_series(h.hoje - 190, h.dia - 1, interval '1 day') g(d)
                 where private.pregao_aberto(g.d::date)) x) s
 ${onde};

insert into public.cotacao_historico ${colunas}
select a.id, h.dia, ${aspas(FONTE_DEMO)}, ${linha(`${aspas(a.preco)}::numeric`)},
       1250000, false, 'coleta_diaria', least(now(), (h.dia + time '21:00') at time zone 'UTC')
  from public.ativo a, ${SQL_REFERENCIA} h
 ${onde} and h.dia < h.hoje;`;
    })
    .join("\n");
}

function sqlNoticias() {
  return NOTICIAS_DEMO.map((n) => {
    const url = aspas(urlDaNoticia(n));
    const tipo = n.tipo ?? "noticia";
    const sinal = tipo === "opiniao" ? "'caminho_url'" : "null";
    const idade = `now() - interval '${Number(n.horas)} hours'`;
    const vinculos = n.ativos
      .map(
        (codigo) => `insert into public.vinculo_noticia_ativo (noticia_id, ativo_id, motivo, confianca, versao_dicionario)
  select n.id, a.id, 'razao_social_no_titulo', 'alta', 'demo-1' from public.noticia n, public.ativo a
   where n.url_canonica = ${url} and a.codigo = ${aspas(codigo)};`,
      )
      .join("\n");
    const analise = n.tom
      ? `insert into public.noticia_analise (noticia_id, analisador, versao, tom, score)
  select id, 'demo', '1', ${aspas(n.tom)}, 0.8 from public.noticia where url_canonica = ${url};`
      : "";
    return `
insert into public.noticia (url_canonica, titulo, veiculo, idioma, publicado_em, coletado_em, fonte_id, tipo_conteudo, sinal_tipo)
values (${url}, ${aspas(n.titulo)}, ${aspas(`${n.veiculo} (fictício)`)}, ${aspas(n.idioma ?? "pt")}, ${idade}, now() - interval '5 minutes',
        ${aspas(FONTE_DEMO)}, ${aspas(tipo)}, ${sinal});
insert into public.noticia_fonte (noticia_id, fonte_id, url_original, coletado_em)
  select id, fonte_id, url_canonica, coletado_em from public.noticia where url_canonica = ${url};
${vinculos}
${analise}`;
  }).join("\n");
}

function sqlExecucoes() {
  const linha = (job, fonte, atras, status, itens, requisicoes, erro = null) =>
    `(${aspas(job)}, ${aspas(fonte)}, now() - interval '${atras} minutes', now() - interval '${atras - 1} minutes', ` +
    `${aspas(status)}, ${itens}, ${requisicoes}, ${erro ? aspas(erro[0]) : "null"}, ${erro ? aspas(erro[1]) : "null"}, 'agendador')`;
  const linhas = [
    linha("demo:cotacoes", FONTE_DEMO, 6, "ok", 3, 3),
    linha("demo:cotacoes", FONTE_DEMO, 21, "ok", 3, 3),
    linha("demo:noticias", FONTE_DEMO, 36, "ok", NOTICIAS_DEMO.length, 1),
    linha("demo:cotacoes", FONTE_DEMO, 1480, "parcial", 2, 3),
    linha("demo:instavel", FONTE_DEMO_INSTAVEL, 12, "falha", 0, 1, ["formato", "Resposta fictícia fora do formato esperado"]),
    linha("demo:instavel", FONTE_DEMO_INSTAVEL, 4320, "ok", 5, 1),
  ];
  return `
insert into public.execucao_coleta (job, fonte_id, inicio, fim, status, itens, requisicoes, erro_codigo, erro_resumo, gatilho)
values
  ${linhas.join(",\n  ")};
insert into public.fonte_consumo (fonte_id, periodo_inicio, requisicoes) values
  (${aspas(FONTE_DEMO)}, date_trunc('month', now() at time zone 'America/Sao_Paulo')::date, 214),
  (${aspas(FONTE_DEMO_INSTAVEL)}, date_trunc('month', now() at time zone 'America/Sao_Paulo')::date, 74);
`;
}

/** Poe os ativos ficticios (e so eles) na lista do usuario demo. */
function sqlLista(emailDemo) {
  const codigos = ATIVOS_DEMO.map((a) => aspas(a.codigo)).join(", ");
  return `
insert into public.lista_acompanhamento (membro_id, ativo_id)
  select u.id, a.id from auth.users u, public.ativo a
   where u.email = ${aspas(emailDemo)} and a.codigo in (${codigos})
on conflict do nothing;
`;
}

/** Transacao unica com todo o mercado sintetico. Exige o usuario demo ja criado. */
export function montarSqlMercado(emailDemo) {
  return `
begin;
${montarSqlLimpezaMercado()}
${sqlFontes()}
${sqlAtivos()}
${sqlCotacoes()}
${sqlHistorico()}
${sqlNoticias()}
${sqlExecucoes()}
${sqlLista(emailDemo)}
commit;
`;
}

/**
 * Series CDI/Selic/IPCA INVENTADAS (taxas constantes) para a demonstracao funcionar sem internet. Imita o atraso
 * de publicacao: o CDI/Selic param antes do ultimo dia util e o IPCA, dois meses antes, de modo que os titulos
 * vigentes aparecem como "estimativa". Nunca sobrescreve uma linha existente (on conflict do nothing).
 */
export function montarSqlSeriesSinteticas() {
  return `
begin;
with uteis as (
  select g.d::date as d
    from generate_series(date '2024-01-01', (now() at time zone 'America/Sao_Paulo')::date - 1, interval '1 day') g(d)
   where extract(isodow from g.d) < 6 and not exists (select 1 from public.feriado f where f.data = g.d::date)
)
insert into public.serie_indice (serie, data_ref, valor, fonte)
select s.serie, u.d, s.valor, ${aspas(FONTE_DEMO)}
  from uteis u, (values ('cdi', 0.04100000::numeric), ('selic', 0.04120000::numeric)) s(serie, valor)
 where u.d < (select max(d) from uteis)
on conflict (serie, data_ref) do nothing;

insert into public.serie_indice (serie, data_ref, valor, fonte)
select 'ipca', g.d::date, 0.38, ${aspas(FONTE_DEMO)}
  from generate_series(date '2024-01-01',
                       (date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '2 months')::date,
                       interval '1 month') g(d)
on conflict (serie, data_ref) do nothing;
commit;
`;
}

/** Torna o usuario demo titular, para a demonstracao incluir a tela "Status das fontes". */
export function montarSqlTitular(emailDemo) {
  return `update public.membro set papel = 'titular' where id = (select u.id from auth.users u where u.email = ${aspas(emailDemo)});`;
}
