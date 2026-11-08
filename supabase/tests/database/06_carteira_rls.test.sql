-- pgTAP: isolamento da carteira entre membros (CA2). Membro so le e altera o que e seu, exigindo
-- membro_apto(); o titular NAO le carteira de familiar; anon e job_* sem acesso; escrita so nas
-- colunas concedidas; vinculos cruzados entre membros sao impossiveis.
begin;
select plan(52);

-- Fixtures (como postgres). A e B familiares, T titular, N sem consentimento, X inativo.
insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now()),
  ('c1000000-0000-0000-0000-00000000000c', 'authenticated', 'authenticated', 't@teste.local', now()),
  ('d1000000-0000-0000-0000-00000000000d', 'authenticated', 'authenticated', 'n@teste.local', now()),
  ('e1000000-0000-0000-0000-00000000000e', 'authenticated', 'authenticated', 'x@teste.local', null);
update public.membro set papel = 'titular' where id = 'c1000000-0000-0000-0000-00000000000c';
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'),
  ('b1000000-0000-0000-0000-00000000000b', '1'),
  ('c1000000-0000-0000-0000-00000000000c', '1'),
  ('e1000000-0000-0000-0000-00000000000e', '1');

-- Dados de A, B, N e X (cada um com uma linha em cada tabela da carteira).
create function pg_temp.semear(p_membro uuid, p_sufixo text) returns void language plpgsql as $$
declare
  v_inst uuid; v_cdb uuid; v_imp uuid;
begin
  insert into public.importacao (membro_id, hash_arquivo, linhas_total, linhas_novas, linhas_existentes)
    values (p_membro, repeat(p_sufixo, 64), 1, 1, 0) returning id into v_imp;
  insert into public.instrumento (membro_id, classe, codigo, nome) values (p_membro, 'acao', 'PETR4', 'Petrobras PN')
    returning id into v_inst;
  insert into public.instrumento (membro_id, classe, codigo, emissor, indexador, percentual_indexador_pct, vencimento)
    values (p_membro, 'cdb', 'CDB-X', 'Banco X', 'cdi', 110, '2030-01-01') returning id into v_cdb;
  insert into public.operacao (membro_id, instrumento_id, importacao_id, tipo, data_operacao, quantidade, preco_unitario, origem, hash_linha)
    values (p_membro, v_inst, v_imp, 'compra', '2026-03-02', 100, 10, 'csv', repeat(p_sufixo, 64));
  insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
    values (p_membro, v_cdb, 'aplicacao', '2026-03-02', 1000);
  insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco) values (p_membro, v_inst, '2026-03-03', 11);
  insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento)
    values (p_membro, repeat(p_sufixo, 64), '{"data":"Data"}');
end $$;
select pg_temp.semear('a1000000-0000-0000-0000-00000000000a', 'a');
select pg_temp.semear('b1000000-0000-0000-0000-00000000000b', 'b');
select pg_temp.semear('d1000000-0000-0000-0000-00000000000d', 'd');
select pg_temp.semear('e1000000-0000-0000-0000-00000000000e', 'e');

-- Total de linhas visiveis (5 tabelas de membro).
create function pg_temp.visiveis() returns bigint language sql as $$
  select (select count(*) from public.instrumento) + (select count(*) from public.operacao)
       + (select count(*) from public.preco_manual) + (select count(*) from public.importacao)
       + (select count(*) from public.mapeamento_csv)
$$;
grant execute on function pg_temp.visiveis() to public;
-- linhas afetadas por um comando de escrita (executa como quem chama; respeita a RLS)
create function pg_temp.afetadas(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin execute p_sql; get diagnostics n = row_count; return n; end $$;
grant execute on function pg_temp.afetadas(text) to public;

-- ===== Politicas (catalogo) =====
-- 1 toda politica das tabelas de carteira exige membro_apto() e o dono
select is(
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename in ('instrumento', 'operacao', 'preco_manual', 'importacao', 'mapeamento_csv')
      and (coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%membro_apto%'
           or coalesce(p.qual, '') || coalesce(p.with_check, '') not like '%auth.uid()%')),
  0::bigint, 'carteira: toda politica exige membro_apto() e auth.uid()');
-- 2 nenhuma politica abre excecao para titular
select is(
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename in ('instrumento', 'operacao', 'preco_manual', 'importacao', 'mapeamento_csv')
      and (coalesce(p.qual, '') || coalesce(p.with_check, '')) ~* 'titular|papel'),
  0::bigint, 'carteira: nenhuma politica menciona titular ou papel');
-- 3 politicas so para authenticated
select is(
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.tablename in ('instrumento', 'operacao', 'preco_manual', 'importacao', 'mapeamento_csv')
      and p.roles <> array['authenticated']::name[]),
  0::bigint, 'carteira: politicas somente para authenticated');

-- ===== A: ve o que e seu =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
-- 4
select is(pg_temp.visiveis(), 7::bigint, 'A ve exatamente as 7 linhas dela (2 instrumentos, 2 operacoes, 1 preco, 1 lote, 1 mapeamento)');
select is((select count(*) from public.operacao where membro_id <> 'a1000000-0000-0000-0000-00000000000a'), 0::bigint,
          'A nao ve operacao de outro membro');
-- 6 funcoes de leitura devolvem so o dela
select is((select count(*) from public.posicoes_carteira('2026-04-01')), 2::bigint, 'A: posicoes_carteira devolve so as dela');
select is((select count(*) from public.valor_renda_fixa(
            (select id from public.instrumento where classe = 'cdb'), '2026-04-01')), 1::bigint, 'A calcula o proprio CDB');

-- ===== Colunas e tabelas fora do grant =====
-- 8 classe/codigo do instrumento nao mudam
select throws_ok($$update public.instrumento set classe = 'fii' where classe = 'acao'$$, '42501', null, 'A nao altera a classe do instrumento');
select throws_ok($$update public.instrumento set membro_id = 'b1000000-0000-0000-0000-00000000000b' where classe = 'acao'$$,
                 '42501', null, 'A nao transfere instrumento a B (membro_id fora do grant de UPDATE)');
select throws_ok($$update public.operacao set quantidade = 1$$, '42501', null, 'operacao nao tem UPDATE (apague e relance)');
select throws_ok($$update public.preco_manual set data_preco = '2026-03-04'$$, '42501', null, 'preco_manual: so a coluna preco e atualizavel');
select lives_ok($$update public.preco_manual set preco = 12$$, 'A atualiza o proprio preco manual');
select throws_ok($$update public.importacao set linhas_novas = 99$$, '42501', null, 'importacao: contagens nao sao editaveis');
select throws_ok($$delete from public.importacao$$, '42501', null, 'importacao: sem DELETE pela API (so cascata)');
select throws_ok($$truncate public.operacao$$, '42501', null, 'sem TRUNCATE');
reset role;

-- ===== B: nao ve nada de A =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 16
select is((select count(*) from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao le instrumento de A');
select is((select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao le operacao de A');
select is((select count(*) from public.preco_manual where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao le preco de A');
select is((select count(*) from public.importacao where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao le importacao de A');
select is((select count(*) from public.mapeamento_csv where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao le mapeamento de A');
-- 21 IDOR: pelas RPCs, o id de A nao devolve nada para B
select is((select count(*) from public.valor_renda_fixa(
            (select id from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a' limit 1))), 0::bigint,
          'B nao calcula o CDB de A (RPC invoker + RLS)');
reset role;
-- id real do CDB de A para os testes de IDOR (lido como postgres)
create temp table _ids on commit drop as
  select (select id from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a' and classe = 'cdb') as cdb_a,
         (select id from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a' and classe = 'acao') as acao_a,
         (select id from public.importacao where membro_id = 'a1000000-0000-0000-0000-00000000000a') as imp_a;
grant select on _ids to public;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select is((select count(*) from public.valor_renda_fixa((select cdb_a from _ids))), 0::bigint, 'B nao calcula o CDB de A por id conhecido');
-- 23 escrita em nome de A
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3')$$,
                 '42501', null, 'B nao cria instrumento em nome de A');
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
                    select 'a1000000-0000-0000-0000-00000000000a', acao_a, '2026-03-05', 1 from _ids$$,
                 'RB002', null, 'B nao grava preco em nome de A (instrumento de A invisivel)');
select throws_ok($$insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento)
                    values ('a1000000-0000-0000-0000-00000000000a', repeat('f', 64), '{}')$$,
                 '42501', null, 'B nao grava mapeamento em nome de A');
-- 26 vinculo cruzado: operacao de B apontando para instrumento de A
set constraints operacao_importacao_fk immediate;
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
                    select 'b1000000-0000-0000-0000-00000000000b', acao_a, 'compra', '2026-03-05', 1, 1 from _ids$$,
                 'RB002', null, 'B nao vincula operacao propria ao instrumento de A');
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
                    select 'b1000000-0000-0000-0000-00000000000b', acao_a, '2026-03-05', 1 from _ids$$,
                 'RB002', null, 'B nao vincula preco proprio ao instrumento de A');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, importacao_id, tipo, data_operacao, valor)
                    select 'b1000000-0000-0000-0000-00000000000b', (select id from public.instrumento where classe = 'cdb'), imp_a, 'aplicacao', '2026-03-05', 5 from _ids$$,
                 '23503', null, 'B nao vincula operacao ao lote de importacao de A (FK composta, valida no commit)')
  ;
-- 29 atualizar/apagar linhas de A: 0 linhas afetadas (RLS filtra)
select is(pg_temp.afetadas($$update public.instrumento set nome = 'x' where membro_id = 'a1000000-0000-0000-0000-00000000000a'$$),
          0::bigint, 'B atualiza 0 instrumentos de A');
select is(pg_temp.afetadas($$delete from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a'$$),
          0::bigint, 'B apaga 0 operacoes de A');
select is(pg_temp.afetadas($$delete from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a'$$),
          0::bigint, 'B apaga 0 instrumentos de A');
select throws_ok(format($$select public.desfazer_importacao(%L)$$, (select imp_a from _ids)), 'RB004', null, 'B nao desfaz a importacao de A (nao encontrada)');
reset role;

-- ===== Titular nao le a carteira de familiar =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-0000-0000-00000000000c","role":"authenticated"}';
-- 33
select is(pg_temp.visiveis(), 0::bigint, 'titular: 0 linhas de carteira de familiares nas 5 tabelas');
select is((select count(*) from public.posicoes_carteira('2026-04-01')), 0::bigint, 'titular: posicoes_carteira nao mostra familiares');
select is((select total from public.resumo_carteira('2026-04-01') where total), true, 'titular: resumo_carteira devolve so a linha de total (vazia)');
select is((select n_posicoes from public.resumo_carteira('2026-04-01') where total), 0, 'titular: o total de familiares e zero');
select is(pg_temp.afetadas($$update public.instrumento set nome = 'x'$$), 0::bigint, 'titular atualiza 0 instrumentos de familiares');
select is(pg_temp.afetadas($$delete from public.operacao$$), 0::bigint, 'titular apaga 0 operacoes de familiares');
reset role;

-- ===== Sem consentimento (N) e inativo (X): nada, nem o proprio =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-0000-0000-00000000000d","role":"authenticated"}';
-- 39
select is(pg_temp.visiveis(), 0::bigint, 'sem consentimento: nao le nem a propria carteira');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('d1000000-0000-0000-0000-00000000000d', 'acao', 'ITUB4')$$,
                 '42501', null, 'sem consentimento: nao cadastra instrumento');
select throws_ok($$select public.registrar_operacao('{"classe":"acao","codigo":"ITUB4","tipo":"compra","data":"2026-03-02","quantidade":"1","preco_unitario":"1"}'::jsonb)$$,
                 '42501', null, 'sem consentimento: registrar_operacao recusa');
select throws_ok($$select public.importar_operacoes(repeat('1', 64), '[{}]'::jsonb)$$, '42501', null, 'sem consentimento: importar_operacoes recusa');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"e1000000-0000-0000-0000-00000000000e","role":"authenticated"}';
-- 43
select is(pg_temp.visiveis(), 0::bigint, 'membro inativo: nao le a propria carteira');
select throws_ok($$select public.registrar_operacao('{"classe":"acao","codigo":"ITUB4","tipo":"compra","data":"2026-03-02","quantidade":"1","preco_unitario":"1"}'::jsonb)$$,
                 '42501', null, 'membro inativo: registrar_operacao recusa');
reset role;

-- ===== anon e jobs =====
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
-- 45
select throws_ok($$select count(*) from public.operacao$$, '42501', null, 'anon nao le operacao');
select throws_ok($$select * from public.posicoes_carteira()$$, '42501', null, 'anon nao executa posicoes_carteira');
reset role;
-- 47 jobs: sem privilegio em NENHUMA tabela nova nem EXECUTE nas RPCs
select is(
  (select count(*) from (values ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) j(r),
        (values ('public.instrumento'), ('public.operacao'), ('public.preco_manual'), ('public.importacao'),
                ('public.mapeamento_csv')) t(nome)
    where has_any_column_privilege(j.r, t.nome, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege(j.r, t.nome, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')),
  0::bigint, 'job_*: sem nenhum privilegio nas tabelas de carteira (serie_indice e feriado passaram a ter leitura/escrita do job_coleta na migracao 8, por desenho: ver 15_mercado_papeis_job)');
select is(
  (select count(*) from (values ('anon'), ('public'), ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) r(nome),
        (values ('public.valor_renda_fixa(uuid,date)'), ('public.posicoes_carteira(date,integer)'),
                ('public.resumo_carteira(date,integer)'), ('public.registrar_operacao(jsonb)'),
                ('public.importar_operacoes(text,jsonb,boolean,integer)'), ('public.desfazer_importacao(uuid)'),
                ('private.dias_uteis(date,date)'),
                ('private.fator_renda_fixa(text,numeric,numeric,date,date)'), ('private.saldo_negativo(uuid[])'),
                ('private.inserir_linha_operacao(jsonb,uuid,text)')) f(nome)
    where has_function_privilege(r.nome, f.nome, 'EXECUTE')),
  0::bigint, 'anon, PUBLIC e job_*: sem EXECUTE nas funcoes novas');
-- 49 nada executavel por PUBLIC nas funcoes de gatilho e de validacao
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname in ('validar_operacao', 'validar_preco_manual', 'trg_operacao_saldo')
      and (has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))),
  0::bigint, 'funcoes de gatilho sem EXECUTE para PUBLIC e authenticated');
-- 50 tabelas de mercado: authenticated so le
select is(
  (select count(*) from (values ('public.serie_indice'), ('public.feriado')) t(nome)
    where has_table_privilege('authenticated', t.nome, 'INSERT,UPDATE,DELETE,TRUNCATE')
       or has_any_column_privilege('authenticated', t.nome, 'INSERT,UPDATE')),
  0::bigint, 'serie_indice e feriado: authenticated nao escreve');
-- 51 membro sem consentimento nao le dados de mercado
set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-0000-0000-00000000000d","role":"authenticated"}';
select is((select count(*) from public.feriado), 0::bigint, 'sem consentimento: nao le o calendario');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
select cmp_ok((select count(*) from public.feriado), '>', 40::bigint, 'membro apto le o calendario de feriados');
reset role;

select * from finish();
rollback;
