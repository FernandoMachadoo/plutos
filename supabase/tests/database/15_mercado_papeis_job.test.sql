-- pgTAP (M2 / BE-1): papeis de job com privilegio minimo (SEG-23, 27, 50 a 53, 59; AMC-04, AMC-07).
-- job_coleta: so escreve dado de mercado, execucao, consumo, cursor e quarentena; nunca carteira/membro; sem DELETE,
-- TRUNCATE, DDL nem UPDATE em fonte; idempotente; barreiras de plausibilidade no BANCO. job_ml e job_manutencao: minimo.
-- SET ROLE exige que o executor seja membro com SET: concedido so dentro desta transacao (desfeito no rollback).
begin;
select plan(101);

grant job_coleta to postgres with set true;
grant job_ml to postgres with set true;
grant job_manutencao to postgres with set true;
grant job_analise to postgres with set true;
-- os papeis precisam enxergar o schema do pgTAP para rodar as assercoes como eles (somente nesta transacao)
do $$ begin
  execute format('grant usage on schema %I to job_coleta, job_ml, job_manutencao',
                 (select n.nspname from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pgtap'));
end $$;

-- Tenta ler uma relacao como o papel atual; true = conseguiu (o esperado e false)
create function pg_temp.consegue_ler(p text) returns boolean language plpgsql as $$
begin
  execute format('select 1 from %s limit 1', p);
  return true;
exception when insufficient_privilege then
  return false;
end $$;
grant execute on function pg_temp.consegue_ler(text) to public;

create function pg_temp.up_atual(p_preco numeric, p_min integer) returns void language sql as $$
  insert into public.cotacao_atual (ativo_id, preco, variacao_pct, referencia_em, coletado_em, fonte_id)
  values ('c1000000-0000-0000-0000-000000000001', p_preco, 1, now() - make_interval(mins => p_min + 5), now() - make_interval(mins => p_min), 'brapi')
  on conflict (ativo_id) do update set preco = excluded.preco, variacao_pct = excluded.variacao_pct,
    referencia_em = excluded.referencia_em, coletado_em = excluded.coletado_em, fonte_id = excluded.fonte_id
$$;
grant execute on function pg_temp.up_atual(numeric, integer) to public;
create function pg_temp.up_hist(p_data date, p_fech numeric, p_coletado timestamptz) returns void language sql as $$
  insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem, coletado_em)
  values ('c1000000-0000-0000-0000-000000000001', p_data, 'brapi', p_fech, 'coleta_diaria', p_coletado)
  on conflict (ativo_id, data, fonte_id) do update set fechamento = excluded.fechamento, coletado_em = excluded.coletado_em
$$;
grant execute on function pg_temp.up_hist(date, numeric, timestamptz) to public;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');
insert into public.ativo (id, classe, codigo, situacao) values
  ('c1000000-0000-0000-0000-000000000001', 'acao', 'PETR4', 'ativo'),
  ('c1000000-0000-0000-0000-000000000003', 'acao', 'WEGE3', 'pendente');
-- carteiras: A e B tem VALE3; B tinha PETR4 mas vendeu tudo; B acompanha WEGE3
insert into public.instrumento (membro_id, classe, codigo) values
  ('a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3'), ('b1000000-0000-0000-0000-00000000000b', 'acao', 'VALE3'),
  ('b1000000-0000-0000-0000-00000000000b', 'acao', 'PETR4');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select membro_id, id, 'compra', '2026-03-02', 10, 50 from public.instrumento;
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select membro_id, id, 'venda', '2026-03-10', 10, 55 from public.instrumento where codigo = 'PETR4';
insert into public.lista_acompanhamento (membro_id, ativo_id) values ('b1000000-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000003');

-- ===========================================================================
-- Catalogo
-- ===========================================================================
-- 1 SEC-052
select is(
  (select count(*) from pg_roles where rolname = 'job_coleta' and not rolcanlogin and not rolsuper and not rolcreatedb and not rolcreaterole
      and not rolreplication and not rolbypassrls and not rolinherit and rolconnlimit = 3),
  1::bigint, 'SEG-52: job_coleta sem superuser/createdb/createrole/replication/bypassrls/heranca e com connection limit 3');
-- 2
select is(
  (select array_agg(s order by s) from pg_db_role_setting d join pg_roles r on r.oid = d.setrole, unnest(d.setconfig) s
    where r.rolname = 'job_coleta' and d.setdatabase = 0),
  array['idle_in_transaction_session_timeout=30s', 'lock_timeout=5s', 'statement_timeout=30s'],
  'SEG-52: job_coleta com statement_timeout 30s, lock_timeout 5s e idle_in_transaction 30s');
-- 3
select is((select count(*) from unnest(array['pg_read_server_files', 'pg_write_server_files', 'pg_execute_server_program', 'pg_monitor',
        'pg_read_all_data', 'pg_write_all_data', 'pg_signal_backend']) g(nome) where pg_has_role('job_coleta', g.nome, 'MEMBER')),
  0::bigint, 'SEG-52: job_coleta sem papeis predefinidos perigosos');
-- 4
select is((select count(*) from pg_class where relowner = 'job_coleta'::regrole) + (select count(*) from pg_proc where proowner = 'job_coleta'::regrole)
        + (select count(*) from pg_namespace where nspowner = 'job_coleta'::regrole), 0::bigint, 'SEG-50: job_coleta nao e dono de objeto algum');
-- 5
select is((select count(*) from pg_namespace n where n.nspname in ('public', 'private') and has_schema_privilege('job_coleta', n.oid, 'CREATE'))
        + (case when has_database_privilege('job_coleta', current_database(), 'CREATE') then 1 else 0 end), 0::bigint,
  'SEG-52: job_coleta sem CREATE em public, private e no banco');
-- 6 sem DELETE nem TRUNCATE em nenhuma tabela (retencao e do job_manutencao)
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
              and has_table_privilege('job_coleta', c.oid, 'DELETE,TRUNCATE')), 0::bigint, 'SEG-50: job_coleta sem DELETE e sem TRUNCATE em nenhuma tabela');
-- 7 fonte: so SELECT
select is((select count(*) from unnest(array['INSERT', 'UPDATE', 'REFERENCES']) p(nome)
            where has_any_column_privilege('job_coleta', 'public.fonte'::regclass, p.nome)), 0::bigint, 'AMC-04: job_coleta sem INSERT/UPDATE em fonte');
-- 8 nada de carteira/membro
select is((select count(*) from unnest(array['public.membro', 'public.consentimento', 'public.instrumento', 'public.operacao', 'public.importacao',
        'public.preco_manual', 'public.mapeamento_csv', 'public.lista_acompanhamento', 'private.evento_seguranca']) t(nome)
    where has_any_column_privilege('job_coleta', t.nome::regclass, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege('job_coleta', t.nome::regclass, 'DELETE,TRUNCATE,TRIGGER')), 0::bigint,
  'SEG-59/C-05: job_coleta sem nenhum privilegio em carteira, membro, consentimento, lista e evento_seguranca');
-- 9 colunas atualizaveis em tabelas sensiveis
select is((select array_agg(a.attname::text order by a.attname::text) from pg_attribute a
            where a.attrelid = 'public.fonte_consumo'::regclass and a.attnum > 0 and not a.attisdropped
              and has_column_privilege('job_coleta', a.attrelid, a.attnum, 'UPDATE')), array['requisicoes'],
  'AMC-04: job_coleta so atualiza a coluna requisicoes de fonte_consumo');
-- 10 EXECUTE exato
select is((select coalesce(array_agg(p.proname::text order by p.proname::text), '{}') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
              and has_function_privilege('job_coleta', p.oid, 'EXECUTE')),
  array['cnpj_valido', 'dias_pregao', 'pregao_aberto', 'ultimo_pregao', 'universo_coleta'],
  'SEG-53: job_coleta executa somente universo_coleta, o calendario e cnpj_valido (CHECK de ativo)');
-- 11 forma do retorno de universo_coleta
select is(pg_get_function_result('private.universo_coleta()'::regprocedure), 'TABLE(classe text, codigo text, origem text)',
  'SEG-53: universo_coleta devolve so (classe, codigo, origem): sem membro_id, quantidade, preco ou data');
-- 12 job_ml
select is((select array_agg(c.relname::text order by c.relname::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
              and (has_any_column_privilege('job_ml', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('job_ml', c.oid, 'DELETE,TRUNCATE'))),
  array['noticia', 'noticia_analise'], 'job_ml: privilegios so em noticia e noticia_analise');
-- 13
select is((select array_agg(a.attname::text order by a.attname::text) from pg_attribute a
            where a.attrelid = 'public.noticia'::regclass and a.attnum > 0 and not a.attisdropped and has_column_privilege('job_ml', a.attrelid, a.attnum, 'SELECT')),
  array['id', 'idioma', 'titulo'], 'job_ml: ve apenas id, titulo e idioma da noticia (nunca URL)');
-- 14 job_manutencao
select is((select array_agg(c.relname::text order by c.relname::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
              and (has_any_column_privilege('job_manutencao', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('job_manutencao', c.oid, 'DELETE,TRUNCATE'))),
  array['ativo', 'coleta_rejeicao', 'execucao_coleta'], 'job_manutencao: privilegios so em execucao_coleta, coleta_rejeicao e ativo (retencao)');
-- 15 job_analise nada
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
              and (has_any_column_privilege('job_analise', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege('job_analise', c.oid, 'DELETE,TRUNCATE'))),
  0::bigint, 'job_analise: nenhum privilegio em tabelas');
-- 16 job_ml/manutencao/analise sem EXECUTE
select is((select count(*) from unnest(array['job_ml', 'job_manutencao', 'job_analise']) j(r), pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
              and has_function_privilege(j.r, p.oid, 'EXECUTE')), 0::bigint, 'job_ml, job_manutencao e job_analise sem EXECUTE em funcoes');
-- 17 nenhuma tabela nova sem politica para quem tem grant (cobertura de RLS)
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)),
  0::bigint, 'SEG-51: toda tabela de public tem politica');

-- ===========================================================================
-- job_coleta em acao
-- ===========================================================================
set local role job_coleta;
-- 18 negado: leitura da carteira e de membro
select is((select count(*) from unnest(array['public.membro', 'public.consentimento', 'public.instrumento', 'public.operacao', 'public.importacao',
        'public.preco_manual', 'public.mapeamento_csv', 'public.lista_acompanhamento', 'private.evento_seguranca']) t(nome) where pg_temp.consegue_ler(t.nome)),
  0::bigint, 'C-05: job_coleta nao le nenhuma tabela de carteira, membro, consentimento, lista ou evento_seguranca');
-- 19-27 negado: DDL, escalada, DELETE, TRUNCATE, fonte
select throws_ok($$create table public.zz (x int)$$, '42501', null, 'job_coleta nao cria tabela');
select throws_ok($$create function public.zz() returns int language sql as 'select 1'$$, '42501', null, 'job_coleta nao cria funcao');
select throws_ok($$alter role job_coleta superuser$$, '42501', null, 'job_coleta nao altera o proprio papel');
select throws_ok($$copy (select 1) to program 'echo x'$$, '42501', null, 'job_coleta nao executa programa no servidor');
select throws_ok($$delete from public.cotacao_atual$$, '42501', null, 'job_coleta nao apaga cotacao_atual');
select throws_ok($$truncate public.cotacao_historico$$, '42501', null, 'job_coleta nao faz TRUNCATE');
select throws_ok($$update public.fonte set habilitada = true$$, '42501', null, 'AMC-04: job_coleta nao altera fonte');
select throws_ok($$insert into public.fonte (id, nome) values ('falsa', 'Falsa')$$, '42501', null, 'AMC-04: job_coleta nao cria fonte');
-- 28 noticia nao e reescrita
select throws_ok($$update public.noticia set titulo = 'x'$$, '42501', null, 'job_coleta nao altera noticia ja gravada');
select throws_ok($$update public.execucao_coleta set job = 'outro'$$, '42501', null, 'job_coleta nao altera o job de uma execucao');
-- SEC-M2-01: nenhum coletor grava evento_capital/provento; sem a permissao, a quarentena nao e contornada por um evento forjado
select throws_ok($$insert into public.evento_capital (ativo_id, tipo, data_com, fator, fonte_id)
  values ('c1000000-0000-0000-0000-000000000001', 'desdobramento', '2026-11-04', 2.5, 'brapi')$$, '42501', null, 'SEC-M2-01: job_coleta nao insere evento_capital');
select throws_ok($$update public.evento_capital set fator = 9$$, '42501', null, 'SEC-M2-01: job_coleta nao altera evento_capital');
select lives_ok($$select 1 from public.evento_capital$$, 'SEC-M2-01: job_coleta ainda le evento_capital (usado pelo gatilho de salto)');
select throws_ok($$select 1 from public.provento$$, '42501', null, 'SEC-M2-01: job_coleta nao le provento');
select throws_ok($$insert into public.provento default values$$, '42501', null, 'SEC-M2-01: job_coleta nao insere provento');
select throws_ok($$update public.provento set coletado_em = now()$$, '42501', null, 'SEC-M2-01: job_coleta nao altera provento');
-- 30 universo_coleta: so tickers distintos com posicao > 0 e das listas
select results_eq($$select classe, codigo, origem from private.universo_coleta()$$,
  $$values ('acao'::text, 'VALE3'::text, 'carteira'::text), ('acao', 'WEGE3', 'lista')$$,
  'SEG-53: universo_coleta = VALE3 (2 membros, 1 linha) e WEGE3 (lista); PETR4 vendido fica de fora');

-- idempotencia: ativo / cotacao_atual
select lives_ok($$insert into public.ativo (classe, codigo, nome, situacao) values ('acao', 'ITUB4', 'Itau PN', 'ativo')
  on conflict (classe, codigo) do update set nome = excluded.nome, situacao = excluded.situacao$$, 'job_coleta cadastra ativo (upsert)');
select lives_ok($$insert into public.ativo (classe, codigo, nome, situacao) values ('acao', 'ITUB4', 'Itau PN', 'ativo')
  on conflict (classe, codigo) do update set nome = excluded.nome, situacao = excluded.situacao$$, 'upsert de ativo repetido nao duplica');
-- ---------------------------------------------------------------------------
-- cotacao_atual: idempotente, nunca regride, barreiras de plausibilidade (SEG-23, SEG-27, AMC-07)
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.up_atual(40, 30)$$, 'cotacao_atual: primeira gravacao');
select lives_ok($$select pg_temp.up_atual(40, 30)$$, 'cotacao_atual: repetir a mesma coleta e no-op');
select is((select count(*) from public.cotacao_atual), 1::bigint, 'cotacao_atual: duas execucoes = uma linha (idempotencia)');
select lives_ok($$select pg_temp.up_atual(41, 10)$$, 'cotacao_atual: coleta mais nova atualiza');
select is((select preco from public.cotacao_atual), 41.0::numeric, 'cotacao_atual: preco da coleta mais nova');
select lives_ok($$select pg_temp.up_atual(39, 60)$$, 'cotacao_atual: coleta mais velha nao falha');
select is((select preco from public.cotacao_atual), 41.0::numeric, 'SEG-27: coletado_em nunca regride (preco da coleta velha ignorado)');
select lives_ok($$select pg_temp.up_atual(100, 5)$$, 'cotacao_atual: salto de +144% nao falha');
select is((select preco from public.cotacao_atual), 41.0::numeric, 'AMC-07: salto > 30% sem evento_capital nao entra (vai para a quarentena)');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id) select id, -1, 'brapi' from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-23: preco negativo recusado pelo banco');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id) select id, 0, 'brapi' from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-23: preco zero recusado');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id) select id, 'NaN'::numeric, 'brapi' from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-23: NaN recusado');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id) select id, 1e12, 'brapi' from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-23: preco acima de 10.000.000 recusado');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id, coletado_em) select id, 10, 'brapi', now() + interval '1 hour' from public.ativo where codigo = 'ITUB4'$$,
  'RB002', null, 'SEG-23: coletado_em no futuro recusado');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id, referencia_em) select id, 10, 'brapi', now() + interval '2 days' from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-28: referencia_em depois da coleta recusada');
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id, variacao_pct) select id, 10, 'brapi', -100 from public.ativo where codigo = 'ITUB4'$$,
  '23514', null, 'SEG-23: variacao de -100% recusada');

-- ---------------------------------------------------------------------------
-- cotacao_historico
-- ---------------------------------------------------------------------------
select lives_ok($$select pg_temp.up_hist('2026-11-03', 40, now())$$, 'historico: grava o fechamento de 03/11');
select lives_ok($$select pg_temp.up_hist('2026-11-03', 40, now())$$, 'historico: repetir e idempotente');
select is((select count(*) from public.cotacao_historico), 1::bigint, 'historico: duas execucoes = uma linha');
select lives_ok($$select pg_temp.up_hist('2026-11-03', 40.5, now() + interval '1 minute')$$, 'historico: correcao mais nova atualiza');
select is((select fechamento from public.cotacao_historico), 40.5::numeric, 'historico: valor corrigido');
select lives_ok($$select pg_temp.up_hist('2026-11-04', 100, now())$$, 'historico: salto de +147% nao falha');
select is((select count(*) from public.cotacao_historico), 1::bigint, 'AMC-07: salto > 50% no fechamento nao entra');
select throws_ok($$select pg_temp.up_hist('2026-11-07', 41, now())$$, 'RB002', null, 'SEG-23: sabado nao e dia de pregao');
select throws_ok($$select pg_temp.up_hist('2026-11-20', 41, now())$$, 'RB002', null, 'SEG-23: feriado nacional nao e dia de pregao');
select throws_ok($$select pg_temp.up_hist('2027-02-02', 41, now())$$, 'RB002', null, 'SEG-23: data futura recusada');
select throws_ok($$select pg_temp.up_hist('2026-11-05', 0, now())$$, '23514', null, 'SEG-23: fechamento zero recusado');
select throws_ok($$insert into public.cotacao_historico (ativo_id, data, fonte_id, minima, maxima, fechamento, origem)
  values ('c1000000-0000-0000-0000-000000000001', '2026-11-05', 'brapi', 45, 40, 42, 'coleta_diaria')$$, '23514', null, 'SEG-23: minima > maxima recusada');
select throws_ok($$insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, volume, origem)
  values ('c1000000-0000-0000-0000-000000000001', '2026-11-05', 'brapi', 40, 1.5, 'coleta_diaria')$$, '23514', null, 'SEG-23: volume fracionado recusado');
select throws_ok($$insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem)
  values ('c1000000-0000-0000-0000-000000000001', '1985-12-31', 'brapi', 40, 'coleta_diaria')$$, '23514', null, 'SEG-23: data anterior a 1986 recusada');

-- ---------------------------------------------------------------------------
-- execucao_coleta, fonte_consumo, noticia, vinculo
-- ---------------------------------------------------------------------------
select lives_ok($$insert into public.execucao_coleta (job, fonte_id) values ('tst:cotacoes', 'brapi')$$, 'execucao_coleta: abre uma execucao em_andamento');
select lives_ok($$update public.execucao_coleta set status = 'ok', fim = now(), itens = 3, requisicoes = 3 where job = 'tst:cotacoes' and status = 'em_andamento'$$,
  'execucao_coleta: fecha a execucao');
select is((select status from public.execucao_coleta where job = 'tst:cotacoes'), 'ok', 'execucao_coleta: status ok registrado');
select results_eq($$with u as (update public.execucao_coleta set status = 'falha', erro_codigo = 'orfa' where job = 'tst:cotacoes' returning 1) select count(*)::int from u$$,
  $$values (0)$$, 'SEC-M2-08: job_coleta nao reescreve execucao ja concluida');
select is((select status from public.execucao_coleta where job = 'tst:cotacoes'), 'ok', 'SEC-M2-08: o historico concluido continua igual');
select lives_ok($$insert into public.fonte_consumo (fonte_id, periodo_inicio, requisicoes) values ('brapi', '2026-11-01', 10)
  on conflict (fonte_id, periodo_inicio) do update set requisicoes = excluded.requisicoes$$, 'fonte_consumo: grava o contador');
select lives_ok($$update public.fonte_consumo set requisicoes = 20$$, 'fonte_consumo: contador sobe');
select throws_ok($$update public.fonte_consumo set requisicoes = 5$$, 'RB002', null, 'AMC-04: o contador de cota nunca diminui');
select throws_ok($$update public.fonte_consumo set periodo_inicio = '2026-12-01'$$, '42501', null, 'AMC-04: o periodo nao e alteravel');
select lives_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://exemplo.test/n1', 'Titulo', now(), 'gdelt')
  on conflict (url_canonica) do nothing$$, 'noticia: insere');
select lives_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://exemplo.test/n1', 'Titulo', now(), 'gdelt')
  on conflict (url_canonica) do nothing$$, 'noticia: reinserir e idempotente');
select is((select count(*) from public.noticia), 1::bigint, 'noticia: uma linha por URL canonica');
select lives_ok($$insert into public.noticia_fonte (noticia_id, fonte_id, url_original) select id, 'gdelt', 'https://exemplo.test/n1?x=1' from public.noticia
  on conflict do nothing$$, 'noticia_fonte: registra a fonte da noticia');
select lives_ok($$insert into public.vinculo_noticia_ativo (noticia_id, ativo_id, motivo, confianca, versao_dicionario)
  select n.id, 'c1000000-0000-0000-0000-000000000001', 'ticker_no_titulo', 'baixa', 'v1' from public.noticia n
  on conflict (noticia_id, ativo_id) do update set confianca = excluded.confianca, versao_dicionario = excluded.versao_dicionario$$,
  'vinculo: insere');
select lives_ok($$insert into public.vinculo_noticia_ativo (noticia_id, ativo_id, motivo, confianca, versao_dicionario)
  select n.id, 'c1000000-0000-0000-0000-000000000001', 'ticker_no_titulo', 'alta', 'v2' from public.noticia n
  on conflict (noticia_id, ativo_id) do update set confianca = excluded.confianca, versao_dicionario = excluded.versao_dicionario$$,
  'vinculo: recalculo por upsert (sem DELETE)');
select is((select confianca || versao_dicionario from public.vinculo_noticia_ativo), 'altav2', 'vinculo: valor recalculado');
select is((select private.pregao_aberto(date '2026-11-09')), true, 'job_coleta usa o calendario');
select lives_ok($$insert into public.coleta_rejeicao (fonte_id, ativo_id, tabela, valor_proposto, valor_anterior, motivo)
  values ('brapi', 'c1000000-0000-0000-0000-000000000001', 'cotacao_atual', 9999, 41, 'salto')$$, 'job_coleta grava na quarentena');
select throws_ok($$select * from public.coleta_rejeicao$$, '42501', null, 'job_coleta nao le a quarentena (so insere)');
reset role;

-- quarentena registrou os 2 saltos (cotacao_atual: o do coletor + o insert manual acima)
select is((select count(*) from public.coleta_rejeicao where tabela = 'cotacao_atual'), 2::bigint, 'AMC-07: salto de cotacao_atual foi para a quarentena');
select is((select count(*) from public.coleta_rejeicao where tabela = 'cotacao_historico'), 1::bigint, 'AMC-07: salto de fechamento foi para a quarentena');

-- com evento_capital que explica o fator, o salto e aceito
insert into public.evento_capital (ativo_id, tipo, data_com, fator, fonte_id)
  values ('c1000000-0000-0000-0000-000000000001', 'desdobramento', '2026-11-04', 2.5, 'manual');
set local role job_coleta;
select lives_ok($$select pg_temp.up_hist('2026-11-04', 100, now())$$, 'historico: salto com evento_capital');
select is((select fechamento from public.cotacao_historico where data = '2026-11-04'), 100.0::numeric, 'AMC-07: salto explicado por evento_capital e aceito');
reset role;
-- o titular (postgres) corrige por SQL sem a barreira do coletor
select lives_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id, coletado_em)
  values ('c1000000-0000-0000-0000-000000000001', 100, 'manual', now() + interval '1 minute')
  on conflict (ativo_id) do update set preco = excluded.preco, coletado_em = excluded.coletado_em$$, 'titular corrige cotacao_atual por SQL');
select is((select preco from public.cotacao_atual), 100.0::numeric, 'a barreira de salto vale so para o papel job_coleta');

-- ===========================================================================
-- job_ml
-- ===========================================================================
set local role job_ml;
select is((select titulo from public.noticia limit 1), 'Titulo', 'job_ml le o titulo');
select throws_ok($$select url_canonica from public.noticia$$, '42501', null, 'job_ml nao le a URL');
select lives_ok($$insert into public.noticia_analise (noticia_id, analisador, versao, tom, score) select id, 'finbert-ptbr', '1', 'neutro', 0.5 from public.noticia$$,
  'job_ml grava a analise');
select throws_ok($$select * from public.noticia_analise$$, '42501', null, 'job_ml nao le noticia_analise');
select throws_ok($$select * from public.cotacao_atual$$, '42501', null, 'job_ml nao le cotacao');
select throws_ok($$select * from public.instrumento$$, '42501', null, 'job_ml nao le carteira');
reset role;

-- ===========================================================================
-- job_manutencao: unico que apaga, com janela de retencao
-- ===========================================================================
insert into public.execucao_coleta (job, fonte_id, inicio, fim, status) values
  ('tst:antiga', 'brapi', now() - interval '100 days', now() - interval '100 days', 'ok'),
  ('tst:recente', 'brapi', now() - interval '1 day', now() - interval '1 day', 'ok');
set local role job_manutencao;
select results_eq($$with d as (delete from public.execucao_coleta returning 1) select count(*)::int from d$$, $$values (1)$$,
  'job_manutencao apaga so execucoes com mais de 90 dias');
select throws_ok($$insert into public.execucao_coleta (job) values ('x1')$$, '42501', null, 'job_manutencao nao insere');
select throws_ok($$select * from public.operacao$$, '42501', null, 'job_manutencao nao le carteira');
reset role;

select * from finish();
rollback;
