-- pgTAP (D-01): DELETE em auth.users COMO O PAPEL supabase_auth_admin (o papel que a API Admin do Auth e o painel usam).
-- NAO roda em `supabase test db`: o postgres nao pode assumir esse papel (o Supabase reserva as associacoes a
-- superusuarios). Executado como superusuario LOCAL por scripts/verificar-exclusao-admin-auth.mjs
-- (docker exec ... psql -U supabase_admin). Tudo termina em ROLLBACK.
set search_path = public, extensions;
begin;
-- pgTAP so existe no banco enquanto `supabase test db` roda; aqui entra e sai na mesma transacao.
create extension if not exists pgtap with schema extensions;
select plan(8);

-- O resultado da exclusao e gravado numa tabela temporaria acessivel ao papel (pgTAP fica fora do SET ROLE).
create temp table res_exclusao (alvo text, ok boolean, erro text);
grant all on res_exclusao to public;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now()),
  ('e1000000-0000-0000-0000-00000000000e', 'authenticated', 'authenticated', 'e@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');

-- Carteira completa: lote com a compra, venda fora do lote, CDB, preco manual e mapeamento.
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

select is(has_schema_privilege('supabase_auth_admin', 'private', 'USAGE'), false,
  'premissa: supabase_auth_admin NAO tem USAGE em private');
select is((select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 3::bigint,
  'antes: A tem compra (em lote), CDB e venda');

set local role supabase_auth_admin;
select current_user as papel_efetivo \gset
do $$
begin
  begin
    delete from auth.users where id = 'a1000000-0000-0000-0000-00000000000a';
    insert into res_exclusao values ('a_com_carteira', true, null);
  exception when others then
    insert into res_exclusao values ('a_com_carteira', false, sqlstate || ': ' || sqlerrm);
  end;
  begin
    delete from auth.users where id = 'e1000000-0000-0000-0000-00000000000e';
    insert into res_exclusao values ('e_sem_carteira', true, null);
  exception when others then
    insert into res_exclusao values ('e_sem_carteira', false, sqlstate || ': ' || sqlerrm);
  end;
end $$;
reset role;

select is(:'papel_efetivo'::text, 'supabase_auth_admin'::text, 'o DELETE rodou como supabase_auth_admin (SET ROLE)');
select is((select ok from res_exclusao where alvo = 'a_com_carteira'), true,
  'D-01: DELETE em auth.users como supabase_auth_admin funciona com carteira completa (erro: ' ||
  coalesce((select erro from res_exclusao where alvo = 'a_com_carteira'), 'nenhum') || ')');
select is((select ok from res_exclusao where alvo = 'e_sem_carteira'), true,
  'D-01: DELETE de usuario sem carteira como supabase_auth_admin funciona');
select is((select count(*) from auth.users where id in ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-00000000000e')),
  0::bigint, 'os usuarios sairam de auth.users');
select is((select count(*) from public.operacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.instrumento where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.preco_manual where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.importacao where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.mapeamento_csv where membro_id = 'a1000000-0000-0000-0000-00000000000a')
        + (select count(*) from public.membro where id = 'a1000000-0000-0000-0000-00000000000a'),
  0::bigint, 'nada sobra de A (carteira e membro)');
select is((select count(*) from public.operacao where membro_id = 'b1000000-0000-0000-0000-00000000000b'), 3::bigint,
  'B permanece intacto');

select * from finish();
rollback;
