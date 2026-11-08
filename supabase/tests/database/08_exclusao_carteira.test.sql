-- pgTAP: CA4 / H-03.3 / H-03.5. excluir_minha_conta() remove TODA a carteira do membro e nada sobra
-- em nenhuma tabela com a coluna do membro; dados de outros membros e de mercado permanecem. O teste
-- enumera as tabelas pelo catalogo e FALHA se surgir tabela nova com membro_id sem rotina de exclusao.
begin;
select plan(12);
-- Hermetico: ignora series carregadas no banco local (scripts/carregar-series-bcb.mjs); o rollback final as restaura.
delete from public.serie_indice;

create function pg_temp.claims(p_sub uuid) returns text language sql as $$
  select json_build_object('sub', p_sub, 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from clock_timestamp())::bigint)))::text
$$;

-- Linhas do membro em todas as tabelas com a coluna membro_id (mais o proprio registro em membro).
create function pg_temp.linhas_do_membro(p uuid) returns bigint language plpgsql as $$
declare t text; k bigint; n bigint := 0;
begin
  for t in select c.table_name from information_schema.columns c
            join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
           where c.table_schema = 'public' and c.column_name = 'membro_id' loop
    execute format('select count(*) from public.%I where membro_id = $1', t) into k using p;
    n := n + k;
  end loop;
  select count(*) into k from public.membro where id = p;
  return n + k;
end $$;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');

-- Dado de mercado (nao pessoal) e carteira completa de A e B (todas as tabelas).
insert into public.serie_indice (serie, data_ref, valor) values ('cdi', '2026-03-02', 0.05);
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

-- ===== Catalogo: nenhuma tabela nova escapa da exclusao =====
-- 1 lista conhecida das tabelas com membro_id (se mudar, o autor da tabela nova revisa a exclusao e este teste)
select is(
  (select array_agg(c.table_name::text order by c.table_name::text) from information_schema.columns c
     join information_schema.tables x on x.table_schema = c.table_schema and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'membro_id'),
  array['consentimento', 'importacao', 'instrumento', 'lista_acompanhamento', 'mapeamento_csv', 'operacao', 'preco_manual'],
  'H-03.3: tabelas com membro_id = lista conhecida (tabela nova exige rotina de exclusao e atualizar este teste)');
-- 2 cada uma tem FK para membro com ON DELETE CASCADE
select is(
  (select count(*) from information_schema.columns c
    where c.table_schema = 'public' and c.column_name = 'membro_id'
      and c.table_name in ('consentimento', 'importacao', 'instrumento', 'lista_acompanhamento', 'mapeamento_csv', 'operacao', 'preco_manual')
      and not exists (select 1 from pg_constraint k
                       where k.conrelid = ('public.' || c.table_name)::regclass and k.contype = 'f'
                         and k.confrelid = 'public.membro'::regclass and k.confdeltype = 'c')),
  0::bigint, 'H-03.3: toda tabela com membro_id tem FK para membro com ON DELETE CASCADE');
-- 3 membro em cascata a partir de auth.users
select is(
  (select count(*) from pg_constraint k where k.conrelid = 'public.membro'::regclass and k.contype = 'f'
      and k.confrelid = 'auth.users'::regclass and k.confdeltype = 'c'),
  1::bigint, 'membro.id referencia auth.users com ON DELETE CASCADE');

-- ===== Antes =====
select cmp_ok(pg_temp.linhas_do_membro('a1000000-0000-0000-0000-00000000000a'), '>=', 10::bigint, 'antes: A tem dados em todas as tabelas');

-- ===== Exclusao =====
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('a1000000-0000-0000-0000-00000000000a'), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'CA4: A exclui a propria conta (carteira com compra, venda, CDB, lote e mapeamento)');
reset role;

-- ===== Depois =====
select is(pg_temp.linhas_do_membro('a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'CA4/H-03.3: nenhuma tabela mantem linhas de A');
select is((select count(*) from auth.users where id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'A saiu de auth.users');
select is((select count(*) from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.preco_manual where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.importacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.mapeamento_csv where membro_id = 'a1000000-0000-0000-0000-00000000000a'),
          0::bigint, 'nada sobra de carteira, preco, lote e mapeamento de A');
select is(pg_temp.linhas_do_membro('b1000000-0000-0000-0000-00000000000b'), 10::bigint, 'B permanece intacto (consentimento + membro + carteira)');
select is((select count(*) from public.serie_indice), 1::bigint, 'H-03.5: dados de mercado permanecem');
select cmp_ok((select count(*) from public.feriado), '>', 40::bigint, 'H-03.5: calendario permanece');
select is((select count(*) from private.evento_seguranca where tipo = 'conta_excluida'), 1::bigint, 'a exclusao deixou apenas o evento sem dados pessoais');

select * from finish();
rollback;
