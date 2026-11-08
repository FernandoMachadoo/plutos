-- pgTAP (M2 / BE-1 + BE-3): posicoes_carteira com a cotacao mais recente entre cotacao_atual e preco_manual
-- (fonte_valor = 'cotacao'), isolamento da carteira, e serie_grafico (pontos normalizados no banco).
begin;
select plan(35);
delete from public.serie_indice;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');

insert into public.ativo (id, classe, codigo, situacao) values
  ('c1000000-0000-0000-0000-000000000001', 'acao', 'PETR4', 'ativo'),
  ('c1000000-0000-0000-0000-000000000002', 'acao', 'VALE3', 'ativo'),
  ('c1000000-0000-0000-0000-000000000004', 'acao', 'WEGE3', 'ativo'),
  ('c1000000-0000-0000-0000-000000000005', 'acao', 'ITUB4', 'ativo');
-- carteira de A: PETR4 (100) e VALE3 (10); de B: PETR4 (5)
insert into public.instrumento (id, membro_id, classe, codigo) values
  ('e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-00000000000a', 'acao', 'PETR4'),
  ('e1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3'),
  ('e1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-00000000000b', 'acao', 'PETR4');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select membro_id, id, 'compra', '2026-03-02', case id when 'e1000000-0000-0000-0000-000000000001' then 100 when 'e1000000-0000-0000-0000-000000000002' then 10 else 5 end, 10
    from public.instrumento;
insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '2026-11-05', 36),
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000002', '2026-11-03', 55);
-- cotacoes: PETR4 de 06/11 (mais nova que o manual); VALE3 de 03/11 (MESMA data do manual = empate)
insert into public.cotacao_atual (ativo_id, preco, variacao_pct, referencia_em, coletado_em, fonte_id) values
  ('c1000000-0000-0000-0000-000000000001', 37.80, 1.23, timestamptz '2026-11-06 17:00:00-03', timestamptz '2026-11-06 17:10:00-03', 'brapi'),
  ('c1000000-0000-0000-0000-000000000002', 50.00, -0.5, timestamptz '2026-11-03 17:00:00-03', timestamptz '2026-11-03 17:10:00-03', 'brapi');

-- ===========================================================================
-- posicoes_carteira (como A)
-- ===========================================================================
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
-- 1
select results_eq($$select fonte_valor, valor_atual, data_valor, desatualizada, cotacao_fonte_id, cotacao_variacao_pct
  from public.posicoes_carteira('2026-11-07') where codigo = 'PETR4'$$,
  $$values ('cotacao'::text, 3780.00::numeric, date '2026-11-06', false, 'brapi'::text, 1.23::numeric)$$,
  'PETR4: a cotacao (06/11) e mais recente que o preco informado (05/11)');
-- 2
select results_eq($$select cotacao_referencia_em is not null, cotacao_coletado_em is not null from public.posicoes_carteira('2026-11-07') where codigo = 'PETR4'$$,
  $$values (true, true)$$, 'PETR4: devolve referencia_em e coletado_em para o selo de frescor');
-- 3 empate de data = vale o preco informado
select results_eq($$select fonte_valor, valor_atual, data_valor, cotacao_fonte_id is null, cotacao_coletado_em is null
  from public.posicoes_carteira('2026-11-07') where codigo = 'VALE3'$$,
  $$values ('preco_manual'::text, 550.00::numeric, date '2026-11-03', true, true)$$,
  'VALE3: empate de data vale o preco informado; cotacao_* nulas');
-- 4 cotacao posterior a p_data e ignorada
select results_eq($$select fonte_valor, valor_atual, data_valor from public.posicoes_carteira('2026-11-05') where codigo = 'PETR4'$$,
  $$values ('preco_manual'::text, 3600.00::numeric, date '2026-11-05')$$, 'p_data anterior a cotacao: usa o preco informado');
-- 5 desatualizada pela data
select results_eq($$select fonte_valor, desatualizada from public.posicoes_carteira('2026-11-20') where codigo = 'PETR4'$$,
  $$values ('cotacao'::text, true)$$, 'cotacao de 14 dias atras: desatualizada');
-- 6 totais usam o valor da cotacao
select results_eq($$select valor_atual, n_posicoes, n_sem_valor, n_desatualizadas from public.resumo_carteira('2026-11-07') where total$$,
  $$values (4330.00::numeric, 2, 0, 0)$$, 'resumo_carteira: 3780 (cotacao) + 550 (informado) = 4330');
reset role;

-- 7 preco informado MAIS NOVO que a cotacao vence
insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '2026-11-07', 38);
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq($$select fonte_valor, valor_atual, data_valor from public.posicoes_carteira('2026-11-07') where codigo = 'PETR4'$$,
  $$values ('preco_manual'::text, 3800.00::numeric, date '2026-11-07')$$, 'preco informado de 07/11 vence a cotacao de 06/11');

-- 8-9 isolamento: B ve so a propria carteira, mas a cotacao e compartilhada
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select codigo, quantidade, fonte_valor, valor_atual from public.posicoes_carteira('2026-11-07')$$,
  $$values ('PETR4'::text, 5::numeric, 'cotacao'::text, 189.00::numeric)$$, 'B: so a propria posicao; usa a mesma cotacao de mercado (5 x 37,80)');
select is((select count(*) from public.preco_manual), 0::bigint, 'B nao ve o preco informado de A');
-- 10 A nao usa a cotacao de ativo que nao tem (sem cotacao e sem preco = sem_preco)
reset role;
insert into public.instrumento (id, membro_id, classe, codigo) values ('e1000000-0000-0000-0000-000000000009', 'b1000000-0000-0000-0000-00000000000b', 'acao', 'ITUB4');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('b1000000-0000-0000-0000-00000000000b', 'e1000000-0000-0000-0000-000000000009', 'compra', '2026-03-02', 1, 10);
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select fonte_valor, valor_atual, desatualizada from public.posicoes_carteira('2026-11-07') where codigo = 'ITUB4'$$,
  $$values ('sem_preco'::text, null::numeric, true)$$, 'ativo sem cotacao e sem preco informado: sem_preco');
-- 11 coluna nova nao quebra a assinatura antiga
select is((select count(*) from information_schema.parameters where specific_schema = 'public'
            and specific_name like 'posicoes_carteira%' and parameter_mode = 'OUT'), 21::bigint,
  'posicoes_carteira: 17 colunas antigas + 4 colunas cotacao_* no fim');
-- 12 anon
reset role;
set local role anon;
select throws_ok($$select * from public.posicoes_carteira()$$, '42501', null, 'anon nao executa posicoes_carteira');
reset role;

-- ===========================================================================
-- serie_grafico
-- ===========================================================================
-- WEGE3: dias de pregao de 01/10 a 06/11 (brapi), sem 21/10 (lacuna); manual so ate 30/09
insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem)
  select 'c1000000-0000-0000-0000-000000000004', g::date, 'brapi', 30 + ((g::date - date '2026-10-01') * 0.1), 'coleta_diaria'
    from generate_series(timestamp '2026-10-01', timestamp '2026-11-06', interval '1 day') g
   where private.pregao_aberto(g::date) and g::date <> date '2026-10-21';
insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem, ajustado)
  values ('c1000000-0000-0000-0000-000000000004', '2026-09-30', 'manual', 29, 'importacao_arquivo', false),
         ('c1000000-0000-0000-0000-000000000004', '2026-09-29', 'manual', 28, 'importacao_arquivo', false);
-- VALE3: serie constante de 3 pontos; ITUB4: 1 ponto
insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem) values
  ('c1000000-0000-0000-0000-000000000002', '2026-11-04', 'brapi', 50, 'coleta_diaria'),
  ('c1000000-0000-0000-0000-000000000002', '2026-11-05', 'brapi', 50, 'coleta_diaria'),
  ('c1000000-0000-0000-0000-000000000002', '2026-11-06', 'brapi', 50, 'coleta_diaria'),
  ('c1000000-0000-0000-0000-000000000005', '2026-11-06', 'brapi', 31.82, 'coleta_diaria');
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 13
select results_eq($$select count(*)::int, min(x), max(x), min(y), max(y), min(historico_desde), bool_or(truncada)::text, max(total_periodo)
    from public.serie_grafico('c1000000-0000-0000-0000-000000000004', '3m', 90)$$,
  $$select (select count(*) from public.cotacao_historico where ativo_id = 'c1000000-0000-0000-0000-000000000004' and fonte_id = 'brapi')::int,
           0, 1000, 60, 940, date '2026-10-01', 'false',
           (select count(*) from public.cotacao_historico where ativo_id = 'c1000000-0000-0000-0000-000000000004' and fonte_id = 'brapi')::int$$,
  'serie 3m: todos os pontos da fonte brapi; x de 0 a 1000; y de 60 a 940; historico desde 01/10');
-- 14 uma fonte so (a mais recente), nunca mistura
select is((select string_agg(distinct fonte_id, ',') from public.serie_grafico('c1000000-0000-0000-0000-000000000004', '3m')), 'brapi',
  'serie: uma unica fonte por serie (manual, mais antiga, nao entra)');
-- 15 topo = maior valor; primeiro ponto = menor
select results_eq($$select (select y from public.serie_grafico('c1000000-0000-0000-0000-000000000004') order by data limit 1),
                           (select y from public.serie_grafico('c1000000-0000-0000-0000-000000000004') order by data desc limit 1)$$,
  $$values (940, 60)$$, 'serie: ponto mais antigo (menor) em y=940 e o mais novo (maior) em y=60');
-- 16 lacuna: so depois do dia sem dado em dia de pregao (21/10); feriados (12/10 e 02/11) nao contam
select is((select array_agg(data order by data) from public.serie_grafico('c1000000-0000-0000-0000-000000000004') where lacuna_antes),
  array[date '2026-10-22'], 'serie: lacuna_antes so em 22/10 (21/10 sem dado); feriados e fins de semana nao sao lacuna');
-- 17 periodo de 1 mes ancorado na ultima data (06/11)
select is((select min(data) from public.serie_grafico('c1000000-0000-0000-0000-000000000004', '1m')), date '2026-10-06', 'serie 1m: de 06/10 a 06/11');
-- 18 truncamento
select results_eq($$select count(*)::int, bool_or(truncada)::text, min(data) from public.serie_grafico('c1000000-0000-0000-0000-000000000004', 'desde-inicio', 5)$$,
  $$values (5, 'true', date '2026-10-30')$$, 'serie: limite de pontos devolve os 5 mais recentes e marca truncada');
-- 19 constante
select results_eq($$select y from public.serie_grafico('c1000000-0000-0000-0000-000000000002') order by data$$, $$values (500), (500), (500)$$, 'serie constante: y = 500');
-- 20 um ponto
select results_eq($$select x, y, lacuna_antes from public.serie_grafico('c1000000-0000-0000-0000-000000000005')$$, $$values (500, 500, false)$$, 'serie de 1 ponto: x = y = 500');
-- 21 sem historico
select is((select count(*) from public.serie_grafico('c1000000-0000-0000-0000-000000000001')), 0::bigint, 'ativo sem historico: nenhum ponto');
-- 22-24 entradas invalidas
select throws_ok($$select * from public.serie_grafico('c1000000-0000-0000-0000-000000000004', '6m')$$, 'RB002', null, 'periodo invalido = RB002');
select throws_ok($$select * from public.serie_grafico('c1000000-0000-0000-0000-000000000004', '3m', 1000)$$, 'RB002', null, 'limite de pontos acima de 500 = RB002');
select throws_ok($$select * from public.serie_grafico('c1000000-0000-0000-0000-000000000004', null)$$, 'RB002', null, 'periodo nulo = RB002');
reset role;
-- 25 anon
set local role anon;
select throws_ok($$select * from public.serie_grafico('c1000000-0000-0000-0000-000000000004')$$, '42501', null, 'anon nao executa serie_grafico');
reset role;
-- 26 sem consentimento
insert into auth.users (id, aud, role, email, invited_at) values ('d1000000-0000-0000-0000-00000000000d', 'authenticated', 'authenticated', 'd@teste.local', now());
set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select throws_ok($$select * from public.serie_grafico('c1000000-0000-0000-0000-000000000004')$$, '42501', null, 'membro sem consentimento nao executa serie_grafico');
select is((select count(*) from public.minha_lista_acompanhamento()), 0::bigint, 'membro sem consentimento recebe lista vazia');
reset role;

-- ===========================================================================
-- cotacao_fechamento: prioridade da fonte
-- ===========================================================================
-- 28 duas fontes no mesmo dia: vence a de maior prioridade (manual 100 > brapi 80)
insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem)
  values ('c1000000-0000-0000-0000-000000000005', '2026-11-06', 'manual', 32.00, 'importacao_arquivo');
select results_eq($$select fonte_id, fechamento from public.cotacao_fechamento where ativo_id = 'c1000000-0000-0000-0000-000000000005'$$,
  $$values ('manual'::text, 32.00::numeric)$$, 'cotacao_fechamento: um registro por (ativo, data), da fonte de maior prioridade');
select is((select count(*) from public.cotacao_historico where ativo_id = 'c1000000-0000-0000-0000-000000000005'), 2::bigint,
  'cotacao_historico guarda uma linha por fonte (comparacao entre fontes)');

-- ===========================================================================
-- fonte e cobertura automatica
-- ===========================================================================
-- brapi desligada: sem cobertura automatica; ligada com termos revisados: so os 4 tickers do modo de testes
select is((select private.cobertura_automatica('acao', 'PETR4')), false, 'cobertura_automatica: brapi desligada = false (manual nao conta)');
update public.fonte set termos_revisados = true, termos_revisados_em = now(), habilitada = true where id = 'brapi';
select results_eq($$select private.cobertura_automatica('acao', 'PETR4'), private.cobertura_automatica('acao', 'WEGE3')$$, $$values (true, false)$$,
  'cobertura_automatica: modo de testes cobre PETR4 e nao WEGE3');
update public.fonte set cobertura = 'ampla', ativos_cobertos = null where id = 'brapi';
select is((select private.cobertura_automatica('acao', 'WEGE3')), true, 'cobertura_automatica: chave ligada (cobertura ampla) cobre WEGE3');
select is((select private.cobertura_automatica('fundo', '11222333000181')), true, 'cobertura_automatica: fundo e coberto pela CVM (informe diario), nao pela brapi');
select is((select private.cobertura_automatica('tesouro', 'Tesouro IPCA+ 2035')), true, 'cobertura_automatica: Tesouro Transparente cobre a classe tesouro');

-- ===========================================================================
-- universo_coleta e consumo de cota no mesmo cenario
-- ===========================================================================
select is((select count(*) from private.universo_coleta()), 3::bigint, 'universo_coleta: PETR4 (2 membros, 1 linha), VALE3 e ITUB4 em carteira; lista vazia');

select * from finish();
rollback;
