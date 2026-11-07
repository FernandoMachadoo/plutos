-- pgTAP: correcoes da rodada T-0005.
--   D-01    exclusao de usuario pelo papel supabase_auth_admin (API Admin do Auth / painel) funciona, com carteira
--           completa, e nenhum gatilho de exclusao em cascata roda como invoker chamando o schema private.
--   SEC-003 o gatilho de saldo segura a trava consultiva do instrumento (a concorrencia real entre duas
--           sessoes e provada por scripts/verificar-concorrencia-saldo.mjs).
--   SEC-001 teto de lancamentos por membro (5000 no total, 1500 de renda fixa), em INSERT direto,
--           registrar_operacao e importar_operacoes.
begin;
select plan(37);

create function pg_temp.claims(p_sub uuid) returns text language sql as $$
  select json_build_object('sub', p_sub, 'role', 'authenticated')::text
$$;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now()),
  ('e1000000-0000-0000-0000-00000000000e', 'authenticated', 'authenticated', 'e@teste.local', now()),
  ('d1000000-0000-0000-0000-0000000000d1', 'authenticated', 'authenticated', 'd1@teste.local', now()),
  ('d2000000-0000-0000-0000-0000000000d2', 'authenticated', 'authenticated', 'd2@teste.local', now()),
  ('d3000000-0000-0000-0000-0000000000d3', 'authenticated', 'authenticated', 'd3@teste.local', now()),
  ('f1000000-0000-0000-0000-0000000000f1', 'authenticated', 'authenticated', 'f1@teste.local', now());
insert into public.consentimento (membro_id, versao_termo)
  select id, '1' from auth.users where email like '%@teste.local';

-- Carteira completa (lote com compra, venda fora do lote, CDB, preco e mapeamento), como no teste 08.
create function pg_temp.semear(p_membro uuid, p_sufixo text) returns void language plpgsql as $$
declare v_inst uuid; v_cdb uuid; v_imp uuid;
begin
  insert into public.importacao (membro_id, hash_arquivo, linhas_total, linhas_novas, linhas_existentes)
    values (p_membro, repeat(p_sufixo, 64), 2, 2, 0) returning id into v_imp;
  insert into public.instrumento (membro_id, classe, codigo) values (p_membro, 'acao', 'PETR4') returning id into v_inst;
  insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, vencimento)
    values (p_membro, 'cdb', 'CDB-X', 'cdi', 110, '2030-01-01') returning id into v_cdb;
  insert into public.operacao (membro_id, instrumento_id, importacao_id, tipo, data_operacao, quantidade, preco_unitario, origem, hash_linha)
    values (p_membro, v_inst, v_imp, 'compra', '2026-03-02', 100, 10, 'csv', repeat(p_sufixo, 64));
  insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
    values (p_membro, v_cdb, 'aplicacao', '2026-03-02', 1000);
  insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
    values (p_membro, v_inst, 'venda', '2026-03-10', 40, 12);
  insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco) values (p_membro, v_inst, '2026-03-03', 11);
  insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento) values (p_membro, repeat(p_sufixo, 64), '{"data":"Data"}');
end $$;
select pg_temp.semear('a1000000-0000-0000-0000-00000000000a', 'a');
select pg_temp.semear('b1000000-0000-0000-0000-00000000000b', 'b');

-- ===== D-01: premissa e propriedades do gatilho =====
select is(has_schema_privilege('supabase_auth_admin', 'private', 'USAGE'), false,
  'premissa de D-01: supabase_auth_admin NAO tem USAGE em private (o gatilho nao pode depender disso)');
select is((select prosecdef from pg_proc where oid = 'private.trg_operacao_saldo()'::regprocedure), true,
  'D-01: trg_operacao_saldo e SECURITY DEFINER');
select is((select prosecdef from pg_proc where oid = 'private.trg_operacao_teto()'::regprocedure), true,
  'trg_operacao_teto e SECURITY DEFINER');
select ok((select bool_and(p.proconfig @> array['search_path=""'])
             from pg_proc p where p.oid in ('private.trg_operacao_saldo()'::regprocedure, 'private.trg_operacao_teto()'::regprocedure)),
  'os dois gatilhos tem search_path vazio');
select is((select count(*) from pg_proc p, aclexplode(p.proacl) a
            where p.oid in ('private.trg_operacao_saldo()'::regprocedure, 'private.trg_operacao_teto()'::regprocedure)
              and a.grantee <> p.proowner),
  0::bigint, 'nenhum EXECUTE concedido nos gatilhos (nem PUBLIC, anon, authenticated ou supabase_auth_admin)');

-- Guarda de catalogo: toda tabela alcancada por cascata (ON DELETE CASCADE) a partir de auth.users cujo
-- gatilho dispara em DELETE e cuja funcao esta em public/private precisa ser SECURITY DEFINER.
select is(
  (with recursive alcance(rel) as (
     select 'auth.users'::regclass
     union
     select k.conrelid from pg_constraint k join alcance a on k.confrelid = a.rel
      where k.contype = 'f' and k.confdeltype = 'c')
   select count(*) from pg_trigger t
     join alcance a on a.rel = t.tgrelid
     join pg_proc p on p.oid = t.tgfoid
    where not t.tgisinternal
      and (t.tgtype & 8) = 8
      and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and not p.prosecdef),
  0::bigint, 'D-01: nenhum gatilho de DELETE alcancado pela cascata de auth.users e SECURITY INVOKER em public/private');
select cmp_ok(
  (with recursive alcance(rel) as (
     select 'auth.users'::regclass
     union
     select k.conrelid from pg_constraint k join alcance a on k.confrelid = a.rel
      where k.contype = 'f' and k.confdeltype = 'c')
   select count(*) from pg_trigger t join alcance a on a.rel = t.tgrelid join pg_proc p on p.oid = t.tgfoid
    where not t.tgisinternal and (t.tgtype & 8) = 8 and p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)),
  '>=', 1::bigint, 'a guarda de catalogo enxerga o gatilho de saldo (nao e vazia)');

-- ===== D-01: exclusao em cascata a partir de auth.users =====
-- O papel supabase_auth_admin nao pode ser assumido por SET ROLE a partir do postgres (o Supabase reserva as
-- associacoes dele a superusuarios). A exclusao COMO supabase_auth_admin e provada em
-- scripts/sql/exclusao-admin-auth.test.sql (executado como superusuario local por
-- scripts/verificar-exclusao-admin-auth.mjs, junto com o DELETE HTTP real na API Admin do Auth).
-- Aqui: a cascata completa, com lote e venda fora do lote, nao e bloqueada pelo gatilho de saldo.
select cmp_ok((select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a'), '=', 3::bigint,
  'antes: A tem compra (em lote), CDB e venda');
select lives_ok($$delete from auth.users where id = 'a1000000-0000-0000-0000-00000000000a'$$,
  'D-01: DELETE em auth.users funciona com carteira completa (lote, venda, CDB, preco, mapeamento)');
select lives_ok($$delete from auth.users where id = 'e1000000-0000-0000-0000-00000000000e'$$,
  'D-01: DELETE de usuario sem carteira funciona');
select is((select count(*) from auth.users where id in ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-00000000000e')),
  0::bigint, 'os dois usuarios sairam de auth.users');
select is((select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.preco_manual where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.importacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.mapeamento_csv where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.membro where id = 'a1000000-0000-0000-0000-00000000000a'),
  0::bigint, 'nada sobra de A (carteira e membro)');
select is((select count(*) from public.operacao where membro_id = 'b1000000-0000-0000-0000-00000000000b'), 3::bigint,
  'B permanece intacto');

-- A regra de saldo continua valendo para o membro apos a correcao.
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('b1000000-0000-0000-0000-00000000000b'), true); end $$;
set local role authenticated;
select throws_ok($$delete from public.operacao where membro_id = 'b1000000-0000-0000-0000-00000000000b' and tipo = 'compra'$$,
  'RB001', null, 'regressao: apagar a compra que sustenta a venda continua recusado (RB001)');
select lives_ok($$delete from public.operacao where membro_id = 'b1000000-0000-0000-0000-00000000000b' and tipo = 'venda'$$,
  'regressao: apagar a venda continua permitido');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select 'b1000000-0000-0000-0000-00000000000b', i.id, 'venda', '2026-03-20', 1000, 1 from public.instrumento i
   where i.membro_id = 'b1000000-0000-0000-0000-00000000000b' and i.codigo = 'PETR4'$$,
  'RB001', null, 'regressao: venda acima da quantidade continua recusada (RB001)');
reset role;

-- ===== SEC-003: o gatilho segura a trava consultiva do instrumento =====
insert into public.instrumento (id, membro_id, classe, codigo) values
  ('f2000000-0000-0000-0000-0000000000f2', 'f1000000-0000-0000-0000-0000000000f1', 'acao', 'VALE3');
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('f1000000-0000-0000-0000-0000000000f1'), true); end $$;
set local role authenticated;
select is((select count(*) from pg_locks
            where locktype = 'advisory' and pid = pg_backend_pid() and objsubid = 1
              and ((classid::text::bigint << 32) | objid::text::bigint) =
                  hashtextextended('plutos:instrumento:f2000000-0000-0000-0000-0000000000f2', 0)),
  0::bigint, 'SEC-003: antes de operar no instrumento, a sessao nao segura a trava dele');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('f1000000-0000-0000-0000-0000000000f1', 'f2000000-0000-0000-0000-0000000000f2', 'compra', '2026-03-02', 10, 5)$$,
  'compra de 10');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('f1000000-0000-0000-0000-0000000000f1', 'f2000000-0000-0000-0000-0000000000f2', 'venda', '2026-03-03', 10, 6)$$,
  'venda de 10 (zera o saldo)');
select is((select count(*) from pg_locks
            where locktype = 'advisory' and pid = pg_backend_pid() and granted and objsubid = 1
              and ((classid::text::bigint << 32) | objid::text::bigint) =
                  hashtextextended('plutos:instrumento:f2000000-0000-0000-0000-0000000000f2', 0)),
  1::bigint, 'SEC-003: apos a venda a sessao segura a trava do instrumento (outra venda concorrente espera o COMMIT)');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('f1000000-0000-0000-0000-0000000000f1', 'f2000000-0000-0000-0000-0000000000f2', 'venda', '2026-03-04', 1, 6)$$,
  'RB001', null, 'SEC-003: a segunda venda, ja enxergando a primeira, e recusada (saldo zero)');
reset role;

-- ===== SEC-001: teto de lancamentos =====
select is((select total from private.limites_carteira()), 5000, 'SEC-001: teto total = 5000 lancamentos por membro');
select is((select renda_fixa from private.limites_carteira()), 1500, 'SEC-001: teto de renda fixa = 1500 lancamentos por membro');

-- T1: total
insert into public.instrumento (id, membro_id, classe, codigo) values
  ('d1000000-0000-0000-0000-0000000000a1', 'd1000000-0000-0000-0000-0000000000d1', 'acao', 'PETR4');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select 'd1000000-0000-0000-0000-0000000000d1', 'd1000000-0000-0000-0000-0000000000a1', 'compra', '2026-01-02', 1, 10
    from generate_series(1, 5000)$$, 'exatamente 5000 lancamentos num comando e aceito');
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('d1000000-0000-0000-0000-0000000000d1'), true); end $$;
set local role authenticated;
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('d1000000-0000-0000-0000-0000000000d1', 'd1000000-0000-0000-0000-0000000000a1', 'compra', '2026-01-03', 1, 10)$$,
  'RB005', 'Limite de 5000 lancamentos por membro excedido; apague lancamentos antigos ou encerrados',
  'SEC-001: o lancamento 5001 (INSERT direto) e recusado com RB005 e mensagem clara');
select throws_ok($$select public.registrar_operacao('{"classe":"acao","codigo":"PETR4","tipo":"compra","data":"2026-01-03","quantidade":"1","preco_unitario":"10"}'::jsonb)$$,
  'RB005', null, 'SEC-001: registrar_operacao tambem recusa (RB005)');
select lives_ok($$delete from public.operacao where id = (select id from public.operacao where membro_id = 'd1000000-0000-0000-0000-0000000000d1' limit 1)$$,
  'apagar um lancamento libera uma vaga');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('d1000000-0000-0000-0000-0000000000d1', 'd1000000-0000-0000-0000-0000000000a1', 'compra', '2026-01-03', 1, 10)$$,
  'com a vaga liberada o lancamento e aceito');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('d1000000-0000-0000-0000-0000000000d1', 'd1000000-0000-0000-0000-0000000000a1', 'compra', '2026-01-04', 1, 10)$$,
  'RB005', null, 'e o proximo volta a ser recusado');
reset role;

-- T2: renda fixa
insert into public.instrumento (id, membro_id, classe, codigo, indexador, taxa_aa_pct, vencimento) values
  ('d2000000-0000-0000-0000-0000000000a2', 'd2000000-0000-0000-0000-0000000000d2', 'cdb', 'CDB-T', 'pre', 10, '2030-01-01');
insert into public.instrumento (id, membro_id, classe, codigo) values
  ('d2000000-0000-0000-0000-0000000000b2', 'd2000000-0000-0000-0000-0000000000d2', 'acao', 'VALE3');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  select 'd2000000-0000-0000-0000-0000000000d2', 'd2000000-0000-0000-0000-0000000000a2', 'aplicacao', '2026-01-02', 100
    from generate_series(1, 1500)$$, 'exatamente 1500 lancamentos de renda fixa e aceito');
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('d2000000-0000-0000-0000-0000000000d2'), true); end $$;
set local role authenticated;
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  values ('d2000000-0000-0000-0000-0000000000d2', 'd2000000-0000-0000-0000-0000000000a2', 'aplicacao', '2026-01-03', 100)$$,
  'RB005', 'Limite de 1500 lancamentos de renda fixa por membro excedido; apague lancamentos antigos ou encerrados',
  'SEC-001: o lancamento de renda fixa 1501 e recusado com RB005');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('d2000000-0000-0000-0000-0000000000d2', 'd2000000-0000-0000-0000-0000000000b2', 'compra', '2026-01-03', 1, 10)$$,
  'o teto de renda fixa nao impede renda variavel (total 1501 de 5000)');
reset role;

-- T3: importacao em lote
insert into public.instrumento (id, membro_id, classe, codigo) values
  ('d3000000-0000-0000-0000-0000000000a3', 'd3000000-0000-0000-0000-0000000000d3', 'acao', 'PETR4');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select 'd3000000-0000-0000-0000-0000000000d3', 'd3000000-0000-0000-0000-0000000000a3', 'compra', '2026-01-02', 1, 10
    from generate_series(1, 4900);
create function pg_temp.linhas(p_n integer, p_sal text) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('linha', g, 'classe', 'acao', 'codigo', 'PETR4', 'tipo', 'compra',
           'data', '2026-01-05', 'quantidade', '1', 'preco_unitario', '10',
           'hash_linha', encode(sha256((p_sal || g::text)::bytea), 'hex')))
    from generate_series(1, p_n) g
$$;
grant execute on function pg_temp.linhas(integer, text) to public;
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('d3000000-0000-0000-0000-0000000000d3'), true); end $$;
set local role authenticated;
create temp table res_imp (r jsonb);
grant all on res_imp to public;
insert into res_imp select public.importar_operacoes(repeat('a', 64), pg_temp.linhas(200, 'x'), true, 0);
select is((select r ->> 'confirmada' from res_imp), 'false', 'SEC-001: importacao que passaria de 5000 nao e confirmada');
select is((select r -> 'erros' -> 0 ->> 'codigo' from res_imp), 'limite_de_lancamentos', 'o erro do lote tem codigo limite_de_lancamentos');
select is((select count(*) from public.operacao where membro_id = 'd3000000-0000-0000-0000-0000000000d3'), 4900::bigint,
  'nada foi gravado pelo lote recusado');
delete from res_imp;
insert into res_imp select public.importar_operacoes(repeat('b', 64), pg_temp.linhas(100, 'y'), true, 0);
select is((select r ->> 'confirmada' from res_imp), 'true', 'importacao que chega exatamente a 5000 e confirmada');
select is((select count(*) from public.operacao where membro_id = 'd3000000-0000-0000-0000-0000000000d3'), 5000::bigint,
  'o membro fica com 5000 lancamentos');
reset role;

select * from finish();
rollback;
