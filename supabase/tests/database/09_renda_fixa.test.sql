-- pgTAP: curva da renda fixa (CA3, H-10.1 a H-10.5). 5 casos numericos conferidos a mao e por um
-- oraculo independente (scripts/oraculo-renda-fixa.py, decimal de 60 digitos); tolerancia exigida
-- de 0,01%, aqui igualdade em centavos. Detalhes dos calculos em
-- TASKS/T-0005-plutos-m1-carteira/outputs/backend-engineer-contrato-carteira.md.
begin;
select plan(37);
-- Hermetico: ignora series carregadas no banco local (scripts/carregar-series-bcb.mjs); o rollback final as restaura.
delete from public.serie_indice;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');

-- Series de teste: CDI constante de 0,05% a.d. em todo dia util de 2026 e IPCA de marco/2026 = 0,50%.
insert into public.serie_indice (serie, data_ref, valor)
  select 'cdi', g::date, 0.05 from generate_series('2026-01-01'::timestamp, '2026-12-31'::timestamp, interval '1 day') g
   where extract(isodow from g) < 6 and not exists (select 1 from public.feriado f where f.data = g::date);
insert into public.serie_indice (serie, data_ref, valor)
  select 'selic', data_ref, valor from public.serie_indice where serie = 'cdi';
insert into public.serie_indice (serie, data_ref, valor) values ('ipca', '2026-03-01', 0.50);

-- ===== Calendario de dias uteis (convencao [inicio, fim)) =====
select is(private.dias_uteis('2026-03-02', '2026-03-09'), 5, 'du: semana de 02 a 09/03/2026 = 5');
select is(private.dias_uteis('2026-03-02', '2026-03-30'), 20, 'du: 02/03 a 30/03/2026 = 20 (4 semanas, sem feriado)');
select is(private.dias_uteis('2026-03-30', '2026-04-06'), 4, 'du: Sexta-feira Santa (03/04/2026) nao conta = 4');
select is(private.dias_uteis('2026-01-02', '2026-03-02'), 39, 'du: 02/01 a 02/03/2026 = 39 (Carnaval 16 e 17/02 nao contam)');
select is(private.dias_uteis('2026-03-09', '2026-03-02'), 0, 'du: fim antes do inicio = 0');
select is(private.dias_uteis('2026-03-07', '2026-03-09'), 0, 'du: sabado e domingo = 0');

-- ===== Fatores (oraculo, 10 casas) =====
select is((select round(fator, 10) from private.fator_renda_fixa('cdi', 110, null, '2026-03-02', '2026-03-09')), 1.0027530267,
          'fator C1 (110% CDI, 5 du) = 1,0027530267');
select is((select round(fator, 10) from private.fator_renda_fixa('pre', null, 12, '2026-03-02', '2026-03-30')), 1.0090349107,
          'fator C2 (12% a.a., 20 du) = 1,0090349107');
select is((select round(fator, 10) from private.fator_renda_fixa('ipca', null, 6, '2026-03-02', '2026-04-01')), 1.0101254284,
          'fator C3 (IPCA 0,50% + 6% a.a., 22 du) = 1,0101254284');
select is((select round(fator, 10) from private.fator_renda_fixa('pre', null, 10, '2026-03-30', '2026-04-06')), 1.0015140049,
          'fator C4 (10% a.a., 4 du com feriado) = 1,0015140049');
select is((select round(fator, 10) from private.fator_renda_fixa('pre', null, 10, '2026-01-02', '2026-03-02')), 1.0148597088,
          'fator C5 (10% a.a., 39 du) = 1,0148597088');
select is((select fator from private.fator_renda_fixa('pre', null, 10, '2026-03-02', '2026-03-02')), 1::numeric, 'periodo vazio: fator 1');

-- ===== Instrumentos e aplicacoes (como o membro A) =====
insert into public.instrumento (membro_id, classe, codigo, emissor, indexador, percentual_indexador_pct, taxa_aa_pct, vencimento) values
  ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'C1-CDB-110CDI', 'Banco A', 'cdi', 110, null, '2030-01-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'C2-CDB-PRE12', 'Banco A', 'pre', null, 12, '2030-01-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'tesouro', 'C3-IPCA6', null, 'ipca', null, 6, '2035-05-15'),
  ('a1000000-0000-0000-0000-00000000000a', 'lci', 'C4-LCI-PRE10', 'Banco B', 'pre', null, 10, '2030-01-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'C5-CDB-VENCIDO', 'Banco C', 'pre', null, 10, '2026-03-02'),
  ('a1000000-0000-0000-0000-00000000000a', 'tesouro', 'T-SELIC', null, 'selic', 100, null, '2030-01-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'acao', 'PETR4', null, null, null, null, null);
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  select 'a1000000-0000-0000-0000-00000000000a', i.id, 'aplicacao', d.dt::date, d.v
    from (values ('C1-CDB-110CDI', '2026-03-02', 10000), ('C2-CDB-PRE12', '2026-03-02', 10000), ('C3-IPCA6', '2026-03-02', 10000),
                 ('C4-LCI-PRE10', '2026-03-30', 20000), ('C5-CDB-VENCIDO', '2026-01-02', 10000), ('T-SELIC', '2026-03-02', 10000)) d(cod, dt, v)
    join public.instrumento i on i.codigo = d.cod;
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select 'a1000000-0000-0000-0000-00000000000a', id, 'compra', '2026-03-02', 10, 10 from public.instrumento where codigo = 'PETR4';

create function pg_temp.vrf(p_codigo text, p_data date) returns table (v numeric, p numeric, venc boolean, est boolean, ate date, calc date)
language sql as $$
  select r.valor_bruto, r.principal_liquido, r.vencido, r.estimativa, r.dados_ate, r.data_calculo
    from public.valor_renda_fixa((select id from public.instrumento where codigo = p_codigo), p_data) r
$$;
grant execute on function pg_temp.vrf(text, date) to public;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ===== Caso 1: CDB pos-fixado 110% do CDI (H-10.1) =====
select results_eq($$select v, p, venc, est from pg_temp.vrf('C1-CDB-110CDI', '2026-03-09')$$,
                  $$values (10027.53::numeric, 10000::numeric, false, false)$$,
                  'C1: R$ 10.000 a 110% do CDI (0,05% a.d.), 5 du = 10.000 x 1,00055^5 = 10.027,53');
-- ===== Caso 2: prefixado =====
select results_eq($$select v, p, venc, est from pg_temp.vrf('C2-CDB-PRE12', '2026-03-30')$$,
                  $$values (10090.35::numeric, 10000::numeric, false, false)$$,
                  'C2: R$ 10.000 a 12% a.a., 20 du = 10.000 x 1,12^(20/252) = 10.090,35');
-- ===== Caso 3: hibrido IPCA + taxa (H-10.2) =====
select results_eq($$select v, est, ate from pg_temp.vrf('C3-IPCA6', '2026-04-01')$$,
                  $$values (10101.25::numeric, false, date '2026-04-01')$$,
                  'C3: R$ 10.000 a IPCA (0,50% em marco, 22/22 du) + 6% a.a. = 10.000 x 1,005 x 1,06^(22/252) = 10.101,25');
-- ===== Caso 4: periodo com feriado (H-10.3) =====
select results_eq($$select v from pg_temp.vrf('C4-LCI-PRE10', '2026-04-06')$$, $$values (20030.28::numeric)$$,
                  'C4: R$ 20.000 a 10% a.a. de 30/03 a 06/04/2026 (4 du; Sexta-feira Santa fora) = 20.030,28');
select isnt((select v from pg_temp.vrf('C4-LCI-PRE10', '2026-04-06')), round(20000 * power(1.10::numeric, 5.0 / 252), 2),
            'C4: o resultado difere do calculo que ignora o feriado (5 du = 20.037,86)');
-- ===== Caso 5: titulo vencido congela no vencimento (H-10.5) =====
select results_eq($$select v, venc, calc from pg_temp.vrf('C5-CDB-VENCIDO', '2026-06-01')$$,
                  $$values (10148.60::numeric, true, date '2026-03-02')$$,
                  'C5: vencido em 02/03/2026, consultado em 01/06: valor congela em 10.148,60 e vencido = true');
select is((select v from pg_temp.vrf('C5-CDB-VENCIDO', '2026-06-01')), (select v from pg_temp.vrf('C5-CDB-VENCIDO', '2026-03-02')),
          'C5: valor em 01/06 igual ao do dia do vencimento');
select is((select venc from pg_temp.vrf('C5-CDB-VENCIDO', '2026-03-01')), false, 'C5: um dia antes do vencimento ainda nao esta vencido');
select cmp_ok((select v from pg_temp.vrf('C5-CDB-VENCIDO', '2026-02-02')), '<', (select v from pg_temp.vrf('C5-CDB-VENCIDO', '2026-03-01')),
              'valor cresce com o tempo ate o vencimento');

-- ===== Casos adicionais =====
-- IPCA: abril sem publicacao usa a ultima variacao conhecida (0,50%) e marca estimativa (H-10.2); 9/20 du de abril
select results_eq($$select v, est, ate from pg_temp.vrf('C3-IPCA6', '2026-04-15')$$,
                  $$values (10145.04::numeric, true, date '2026-04-01')$$,
                  'IPCA: abril estimado pelo ultimo valor (9/20 do mes) = 10.145,04, estimativa = true');
-- IPCA publicado de abril substitui a estimativa
reset role;
insert into public.serie_indice (serie, data_ref, valor) values ('ipca', '2026-04-01', 0.30);
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select is((select est from pg_temp.vrf('C3-IPCA6', '2026-04-15')), false, 'IPCA de abril publicado: deixa de ser estimativa');
select cmp_ok((select v from pg_temp.vrf('C3-IPCA6', '2026-04-15')), '<', 10145.04::numeric, 'IPCA de abril de 0,30% rende menos que a estimativa de 0,50%');
-- CDI sem taxa publicada para todos os dias: estimativa
select is((select est from pg_temp.vrf('C1-CDB-110CDI', '2027-01-15')), true, 'CDI: dias sem taxa publicada marcam estimativa');
select is((select ate from pg_temp.vrf('C1-CDB-110CDI', '2027-01-15')), date '2027-01-01', 'CDI: dados_ate = dia seguinte ao ultimo publicado');
-- SELIC a 100%: mesma matematica do CDI
-- Tesouro Selic a 100% da serie selic (0,05% a.d.), 6 du: 10.000 x 1,0005^6 = 10.030,04
select results_eq($$select v, est from pg_temp.vrf('T-SELIC', '2026-03-10')$$, $$values (10030.04::numeric, false)$$,
                  'Tesouro Selic 100%: 10.000 x 1,0005^6 = 10.030,04');
-- calendario: fim alem da cobertura marca estimativa
select is((select est from pg_temp.vrf('C2-CDB-PRE12', '2028-06-01')), true, 'fim alem do calendario carregado (2027) marca estimativa');
-- Resgate parcial: aplicacao negativa a partir da data do resgate
reset role;
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  select 'a1000000-0000-0000-0000-00000000000a', id, 'resgate', '2026-03-09', 5000 from public.instrumento where codigo = 'C2-CDB-PRE12';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select results_eq($$select v, p from pg_temp.vrf('C2-CDB-PRE12', '2026-03-30')$$,
                  $$values (round(10000 * power(1.12::numeric, 20 / 252.0) - 5000 * power(1.12::numeric, 15 / 252.0), 2), 5000::numeric)$$,
                  'resgate de 5.000 em 09/03: valor = 10.000 x f(20 du) - 5.000 x f(15 du); principal liquido 5.000');
-- Fora do alcance
select is((select count(*) from public.valor_renda_fixa((select id from public.instrumento where codigo = 'PETR4'))), 0::bigint,
          'acao nao tem curva: 0 linhas');
select is((select count(*) from public.valor_renda_fixa(gen_random_uuid())), 0::bigint, 'id inexistente: 0 linhas');
select is((select pg_typeof(valor_bruto)::text from public.valor_renda_fixa((select id from public.instrumento where codigo = 'C1-CDB-110CDI'), '2026-03-09')),
          'numeric', 'valor da curva em numeric');
-- Painel: renda fixa entra com custo = principal e fonte = curva
select results_eq($$select custo, valor_atual, fonte_valor, estimativa from public.posicoes_carteira('2026-03-09') where codigo = 'C1-CDB-110CDI'$$,
                  $$values (10000::numeric, 10027.53::numeric, 'curva', false)$$, 'painel: CDB na curva com custo, valor e fonte');
select is((select resultado from public.posicoes_carteira('2026-03-09') where codigo = 'C1-CDB-110CDI'), 27.53::numeric, 'painel: resultado = 27,53');
select is((select resultado_pct from public.posicoes_carteira('2026-03-09') where codigo = 'C1-CDB-110CDI'), 0.2753::numeric, 'painel: resultado % = 0,2753');
-- Outro membro nao calcula
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*) from public.valor_renda_fixa((select id from public.instrumento where codigo = 'C1-CDB-110CDI' limit 1), '2026-03-09')), 0::bigint,
          'outro membro nao calcula a curva do CDB de A');
reset role;
-- Indexador desconhecido e rejeitado pela funcao
select throws_ok($$select * from private.fator_renda_fixa('xyz', 1, 1, '2026-03-02', '2026-03-09')$$, 'RB002', null, 'indexador desconhecido e recusado');

select * from finish();
rollback;
