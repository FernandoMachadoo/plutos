-- pgTAP: C-01 (toda tabela de public com RLS, anon sem acesso) e SEC-001 (papeis de jobs).
begin;
select plan(11);

-- C-01: nenhuma tabela de public sem RLS
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0::bigint, 'C-01: toda tabela de public tem RLS habilitado');

-- C-01: toda tabela de public tem pelo menos uma politica
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)),
  0::bigint, 'C-01: toda tabela de public tem politica');

-- C-01: anon sem privilegio em nenhuma tabela de public
select is(
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0::bigint, 'C-01: anon sem privilegios em tabelas de public');

-- C-01: views de public precisam ser security_invoker
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not coalesce('security_invoker=true' = any (c.reloptions), false)),
  0::bigint, 'C-01: views de public sao security_invoker');

-- SEC-002: nenhuma politica de escrita em membro
select is(
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'membro' and cmd <> 'SELECT'),
  0::bigint, 'SEC-002: membro sem politica de escrita');

-- SEC-002: authenticated sem privilegio de escrita em membro
select is(
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'membro' and grantee = 'authenticated'
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  0::bigint, 'SEC-002: authenticated sem INSERT/UPDATE/DELETE em membro');

-- SEC-001: papeis de jobs existem, sem login, sem superuser, sem bypassrls, sem heranca
select is(
  (select count(*) from pg_roles
    where rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml')
      and not rolcanlogin and not rolsuper and not rolbypassrls and not rolinherit
      and not rolcreaterole and not rolcreatedb),
  4::bigint, 'SEC-001: 4 papeis de jobs, sem login/superuser/bypassrls/heranca');

-- SEC-001: papeis de jobs nao sao membros de outro papel
select is(
  (select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member
    where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml')),
  0::bigint, 'SEC-001: papeis de jobs nao herdam de outros papeis');

-- SEC-001: papeis de jobs sem acesso a membro/consentimento
select is(
  (select count(*) from (values ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) j(r),
                        (values ('public.membro'), ('public.consentimento')) t(tb)
    where has_table_privilege(j.r, t.tb, 'SELECT,INSERT,UPDATE,DELETE')),
  0::bigint, 'SEC-001: papeis de jobs sem privilegio em membro/consentimento');

-- SEC-001: papeis de jobs sem CREATE em public, sem acesso a private e sem
-- nenhum privilegio em qualquer tabela de public (USAGE em public vem do PUBLIC
-- padrao do Postgres e e inofensivo sem grants de tabela).
select is(
  (select count(*) from (values ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) j(r)
    where has_schema_privilege(j.r, 'public', 'CREATE')
       or has_schema_privilege(j.r, 'private', 'USAGE,CREATE')
       or exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
                     and has_table_privilege(j.r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))),
  0::bigint, 'SEC-001: papeis de jobs sem CREATE em public, sem private e sem privilegio em tabelas de public');

-- Funcoes SECURITY DEFINER do app fixam search_path vazio
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not coalesce('search_path=""' = any (p.proconfig), false)),
  0::bigint, 'toda funcao SECURITY DEFINER tem search_path vazio');

select * from finish();
rollback;
