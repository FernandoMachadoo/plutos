-- pgTAP: revogacao condicional de EXECUTE de public.rls_auto_enable() (achado do db advisors no hospedado).
-- Caso 1: a funcao nao existe (banco local) -> nada acontece. Caso 2: a funcao existe (hospedado) com o
-- EXECUTE padrao de PUBLIC -> anon, authenticated e PUBLIC perdem o acesso; a segunda chamada e inocua.
begin;
select plan(12);

select is(to_regprocedure('public.rls_auto_enable()') is null, true, 'local: a funcao nao existe antes do teste');
select is(private.revogar_execucao_rls_auto_enable(), false, 'caso 1: sem a funcao, devolve false e nao falha');

-- Simula a funcao do Supabase como esta no hospedado: executavel por PUBLIC, anon e authenticated
-- (os privilegios padrao locais ja negam isso a funcoes novas, entao o GRANT e explicito).
create function public.rls_auto_enable() returns event_trigger language plpgsql as $$ begin null; end; $$;
grant execute on function public.rls_auto_enable() to public, anon, authenticated;

select is(has_function_privilege('anon', 'public.rls_auto_enable()', 'execute'), true, 'antes: anon executa');
select is(has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute'), true, 'antes: authenticated executa');

select is(private.revogar_execucao_rls_auto_enable(), true, 'caso 2: com a funcao, devolve true');
select is(has_function_privilege('anon', 'public.rls_auto_enable()', 'execute'), false, 'depois: anon nao executa');
select is(has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute'), false, 'depois: authenticated nao executa');
select is(
  (select count(*)::integer from pg_proc p, lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where p.oid = 'public.rls_auto_enable()'::regprocedure and a.grantee = 0),
  0, 'depois: PUBLIC (grantee 0) nao tem EXECUTE');
select is(has_function_privilege('postgres', 'public.rls_auto_enable()', 'execute'), true, 'o dono continua executando');

select is(private.revogar_execucao_rls_auto_enable(), true, 'idempotente: segunda chamada nao falha');
select is(has_function_privilege('anon', 'public.rls_auto_enable()', 'execute'), false, 'idempotente: anon segue sem acesso');

select is(
  (select bool_or(has_function_privilege(r, 'private.revogar_execucao_rls_auto_enable()', 'execute'))
     from unnest(array['anon', 'authenticated']) r),
  false, 'o auxiliar nao e executavel por anon nem authenticated');

select * from finish();
rollback;
