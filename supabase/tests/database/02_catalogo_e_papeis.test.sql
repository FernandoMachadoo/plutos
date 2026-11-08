-- pgTAP: C-01 (toda tabela de public com RLS, anon sem acesso), SEC-001 (papeis de
-- jobs), SEC-002 (papel nao editavel) e SEC-005 (vazamento indireto): catalogo de
-- privilegios por tabela, COLUNA, view materializada, sequencia e EXECUTE por papel.
begin;
select plan(39);

-- ---------------------------------------------------------------------------
-- Consultas de catalogo reutilizadas (funcoes temporarias; somem com a sessao).
-- Cada uma devolve a quantidade de violacoes; o esperado e 0.
-- ---------------------------------------------------------------------------
-- anon com qualquer privilegio (tabela, coluna ou sequencia) em relacao de public
create function pg_temp.n_anon_em_relacoes() returns bigint language sql as $$
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and ((c.relkind in ('r', 'p', 'v', 'm', 'f')
           and (has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                or has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
       or (c.relkind = 'S' and has_sequence_privilege('anon', c.oid, 'USAGE,SELECT,UPDATE')));
$$;
-- anon (ou PUBLIC, que anon herda) com EXECUTE em funcao de public
create function pg_temp.n_funcoes_anon() returns bigint language sql as $$
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('public', p.oid, 'EXECUTE'));
$$;
-- PUBLIC com EXECUTE em funcao de public ou private
create function pg_temp.n_funcoes_public() returns bigint language sql as $$
  select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'private')
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
     and has_function_privilege('public', p.oid, 'EXECUTE');
$$;
-- views materializadas de public acessiveis a anon/authenticated (ignoram RLS)
create function pg_temp.n_matviews_expostas() returns bigint language sql as $$
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'm'
     and (has_any_column_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
          or has_any_column_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'));
$$;
-- colunas de membro com INSERT/UPDATE para authenticated (inclui grant por coluna)
create function pg_temp.n_escrita_membro() returns bigint language sql as $$
  select count(*) from pg_attribute a
   where a.attrelid = 'public.membro'::regclass and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('authenticated', a.attrelid, a.attnum, 'INSERT,UPDATE');
$$;

-- relacoes (tabela, view, matview, sequencia) do schema private acessiveis a anon,
-- authenticated, PUBLIC ou papeis de jobs: o esperado e 0 (private nao tem API)
create function pg_temp.n_private_expostas() returns bigint language sql as $$
  select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace,
         (values ('anon'), ('authenticated'), ('public'), ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) r(nome)
   where n.nspname = 'private' and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
     and ((c.relkind <> 'S'
           and (has_any_column_privilege(r.nome, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                or has_table_privilege(r.nome, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
       or (c.relkind = 'S' and has_sequence_privilege(r.nome, c.oid, 'USAGE,SELECT,UPDATE')));
$$;
-- R-08: membros de papeis de job que nao sejam o dono das migracoes (postgres)
create function pg_temp.n_membros_de_jobs_fora_postgres() returns bigint language sql as $$
  select count(*) from pg_auth_members a join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
   where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml') and m.rolname <> 'postgres';
$$;
-- R-08: ACL padrao (pg_default_acl) com algum privilegio para papeis de job
create function pg_temp.n_default_acl_jobs() returns bigint language sql as $$
  select count(*) from pg_default_acl d, aclexplode(d.defaclacl) a join pg_roles r on r.oid = a.grantee
   where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml');
$$;

-- ---------------------------------------------------------------------------
-- C-01: RLS e politicas
-- ---------------------------------------------------------------------------
-- 1
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0::bigint, 'C-01: toda tabela de public tem RLS habilitado');

-- 2
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)),
  0::bigint, 'C-01: toda tabela de public tem politica');

-- 3
select is(
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'),
  0::bigint, 'C-01: anon sem privilegios em tabelas de public');

-- 4
select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and not coalesce('security_invoker=true' = any (c.reloptions), false)),
  0::bigint, 'C-01: views de public sao security_invoker');

-- ---------------------------------------------------------------------------
-- R-07: privilegios por coluna, matview, foreign table e sequencia
-- ---------------------------------------------------------------------------
-- 5
select is(
  (select count(*) from information_schema.column_privileges
    where table_schema = 'public' and grantee = 'anon'),
  0::bigint, 'R-07: anon sem privilegio por coluna em public (column_privileges)');

-- 6
select is(pg_temp.n_anon_em_relacoes(), 0::bigint,
  'R-07: anon sem nenhum privilegio em tabelas, views, matviews, foreign tables, colunas e sequencias de public');

-- 7
select is(pg_temp.n_matviews_expostas(), 0::bigint,
  'SEC-005: nenhuma view materializada de public acessivel a anon/authenticated (ignoram RLS)');

-- ---------------------------------------------------------------------------
-- SEC-002: papel e demais colunas de membro nao editaveis pela API
-- ---------------------------------------------------------------------------
-- 8
select is(
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'membro' and cmd <> 'SELECT'),
  0::bigint, 'SEC-002: membro sem politica de escrita');

-- 9 (tabela e COLUNA)
select is(pg_temp.n_escrita_membro(), 0::bigint,
  'SEC-002: authenticated sem INSERT/UPDATE em nenhuma coluna de membro');

-- 10
select is(
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'membro' and grantee = 'authenticated'
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  0::bigint, 'SEC-002: authenticated sem INSERT/UPDATE/DELETE/TRUNCATE em membro (tabela)');

-- 11 consentimento: sem UPDATE/DELETE/TRUNCATE (tabela e coluna)
select is(
  (select count(*) from pg_attribute a
    where a.attrelid = 'public.consentimento'::regclass and a.attnum > 0 and not a.attisdropped
      and has_column_privilege('authenticated', a.attrelid, a.attnum, 'UPDATE'))
  + (case when has_table_privilege('authenticated', 'public.consentimento', 'UPDATE,DELETE,TRUNCATE') then 1 else 0 end),
  0::bigint, 'consentimento: authenticated sem UPDATE (tabela/coluna), DELETE e TRUNCATE');

-- 12 consentimento: INSERT somente nas colunas membro_id e versao_termo
select is(
  (select array_agg(a.attname::text order by a.attname::text) from pg_attribute a
    where a.attrelid = 'public.consentimento'::regclass and a.attnum > 0 and not a.attisdropped
      and has_column_privilege('authenticated', a.attrelid, a.attnum, 'INSERT')),
  array['membro_id', 'versao_termo'],
  'consentimento: INSERT por coluna restrito a membro_id e versao_termo');

-- ---------------------------------------------------------------------------
-- R-01 / SEC-005: EXECUTE por papel em funcoes
-- ---------------------------------------------------------------------------
-- 13
select is(pg_temp.n_funcoes_anon(), 0::bigint,
  'R-01: anon (e PUBLIC) sem EXECUTE em qualquer funcao de public');

-- 14
select is(pg_temp.n_funcoes_public(), 0::bigint,
  'R-01: PUBLIC sem EXECUTE em funcoes de public e private');

-- 15 lista explicita do que authenticated pode chamar como RPC em public
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname::text), '{}') from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  array['acompanhar_ativo', 'desfazer_importacao', 'estado_mercado', 'excluir_minha_conta', 'importar_operacoes', 'meu_estado',
        'meu_papel', 'minha_lista_acompanhamento', 'posicoes_carteira', 'registrar_operacao', 'resumo_carteira', 'serie_grafico',
        'uso_cota_fontes', 'uso_lista_acompanhamento', 'valor_renda_fixa'],
  'R-01: authenticated executa em public somente a lista explicita (RPCs de conta, carteira e mercado)');

-- 16 job_* sem EXECUTE em funcoes de public/private
select is(
  (select count(*) from (values ('job_analise'), ('job_manutencao'), ('job_ml')) j(r),
        pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and has_function_privilege(j.r, p.oid, 'EXECUTE')),
  0::bigint, 'R-08: job_analise, job_manutencao e job_ml sem EXECUTE em funcoes de public/private (job_coleta: ver 15_mercado_papeis_job)');

-- 17 funcao NOVA em public (padrao seguro dos default privileges)
create function public.zz_funcao_nova() returns int language sql as $$ select 1 $$;
select is(
  (select count(*) from (values ('anon'), ('authenticated'), ('public'), ('job_ml')) r(nome)
    where has_function_privilege(r.nome, 'public.zz_funcao_nova()', 'EXECUTE')),
  0::bigint, 'R-01: funcao nova em public nasce sem EXECUTE para anon/authenticated/PUBLIC/jobs');

-- 18 funcao NOVA em private
create function private.zz_funcao_nova() returns int language sql as $$ select 1 $$;
select is(
  (select count(*) from (values ('anon'), ('authenticated'), ('public'), ('job_ml')) r(nome)
    where has_function_privilege(r.nome, 'private.zz_funcao_nova()', 'EXECUTE')),
  0::bigint, 'R-01: funcao nova em private nasce sem EXECUTE para anon/authenticated/PUBLIC/jobs');

-- 19-20 tabela e sequencia novas em public
create table public.zz_tabela_nova (id bigint generated always as identity primary key, v text);
select is(
  (select count(*) from (values ('anon'), ('authenticated')) r(nome)
    where has_any_column_privilege(r.nome, 'public.zz_tabela_nova', 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege(r.nome, 'public.zz_tabela_nova', 'DELETE,TRUNCATE,TRIGGER')),
  0::bigint, 'padrao seguro: tabela nova em public nasce sem privilegios para anon/authenticated');
select is(
  (select count(*) from (values ('anon'), ('authenticated')) r(nome)
    where has_sequence_privilege(r.nome, 'public.zz_tabela_nova_id_seq', 'USAGE,SELECT,UPDATE')),
  0::bigint, 'padrao seguro: sequencia nova em public nasce sem privilegios para anon/authenticated');

-- 21 view materializada nova em public (padrao seguro)
create materialized view public.zz_matview_nova as select 1 as x;
select is(pg_temp.n_matviews_expostas(), 0::bigint,
  'SEC-005: view materializada nova em public nasce inacessivel a anon/authenticated');

-- ---------------------------------------------------------------------------
-- Auto-teste do catalogo: cada deteccao precisa FALHAR quando a falha e introduzida
-- ---------------------------------------------------------------------------
-- 22 grant por coluna em membro (invisivel a role_table_grants)
grant update (papel) on public.membro to authenticated;
select is(pg_temp.n_escrita_membro(), 1::bigint,
  'auto-teste: grant de UPDATE por coluna em membro e detectado');
select is(
  (select count(*) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'membro' and grantee = 'authenticated'
      and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')),
  0::bigint, 'auto-teste: role_table_grants NAO enxerga o grant por coluna (por isso o teste usa has_column_privilege)');
revoke update (papel) on public.membro from authenticated;

-- 24 EXECUTE concedido a anon e detectado
grant execute on function public.zz_funcao_nova() to anon;
select is(pg_temp.n_funcoes_anon(), 1::bigint, 'auto-teste: EXECUTE de anon em funcao de public e detectado');
revoke execute on function public.zz_funcao_nova() from anon;

-- 25 EXECUTE por PUBLIC e detectado
grant execute on function public.zz_funcao_nova() to public;
select is(pg_temp.n_funcoes_anon(), 1::bigint, 'auto-teste: EXECUTE herdado de PUBLIC e detectado');
revoke execute on function public.zz_funcao_nova() from public;

-- 26 matview exposta e detectada
grant select on public.zz_matview_nova to anon;
select is(pg_temp.n_matviews_expostas(), 1::bigint, 'auto-teste: matview acessivel a anon e detectada');
revoke select on public.zz_matview_nova from anon;

-- 27 sequencia exposta e detectada
grant usage on sequence public.zz_tabela_nova_id_seq to anon;
select is(pg_temp.n_anon_em_relacoes(), 1::bigint, 'auto-teste: sequencia acessivel a anon e detectada');
revoke usage on sequence public.zz_tabela_nova_id_seq from anon;

-- ---------------------------------------------------------------------------
-- SEC-001: papeis de jobs
-- ---------------------------------------------------------------------------
-- 28
select is(
  (select count(*) from pg_roles
    where rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml')
      and not rolcanlogin and not rolsuper and not rolbypassrls and not rolinherit
      and not rolcreaterole and not rolcreatedb),
  4::bigint, 'SEC-001: 4 papeis de jobs, sem login/superuser/bypassrls/heranca');

-- 29
select is(
  (select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member
    where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml')),
  0::bigint, 'SEC-001: papeis de jobs nao herdam de outros papeis');

-- 30 (privilegios em tabelas e schemas, ja incluindo membro/consentimento)
select is(
  (select count(*) from (values ('job_coleta'), ('job_analise'), ('job_manutencao'), ('job_ml')) j(r)
    where has_schema_privilege(j.r, 'public', 'CREATE')
       or has_schema_privilege(j.r, 'private', 'CREATE')
       or (j.r <> 'job_coleta' and has_schema_privilege(j.r, 'private', 'USAGE'))
       or (j.r in ('job_analise') and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
                     and (has_any_column_privilege(j.r, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                          or has_table_privilege(j.r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))))),
  0::bigint, 'SEC-001: papeis de jobs sem CREATE; sem USAGE em private (exceto job_coleta, que precisa para executar as funcoes); job_analise sem nenhum privilegio em relacoes de public (job_coleta, job_manutencao e job_ml: matriz exata em 15_mercado_papeis_job)');

-- 31 Funcoes SECURITY DEFINER do app fixam search_path vazio
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and p.prosecdef
      and not coalesce('search_path=""' = any (p.proconfig), false)),
  0::bigint, 'toda funcao SECURITY DEFINER tem search_path vazio');

-- ---------------------------------------------------------------------------
-- F-04: trilha de eventos (private) e funcoes de private
-- ---------------------------------------------------------------------------
-- 32 RLS ligado e nenhuma politica: nega tudo a quem nao e dono/BYPASSRLS
select is(
  (select c.relrowsecurity::text || ':' || (select count(*) from pg_policies p where p.schemaname = 'private' and p.tablename = 'evento_seguranca')
     from pg_class c where c.oid = 'private.evento_seguranca'::regclass),
  'true:0', 'F-04: private.evento_seguranca com RLS ligado e sem politica');

-- 33 nada em private (tabela/sequencia) e acessivel a anon/authenticated/PUBLIC/jobs
select is(pg_temp.n_private_expostas(), 0::bigint,
  'F-04: relacoes de private sem privilegio para anon, authenticated, PUBLIC e papeis de jobs');

-- 34 (lista explicita de EXECUTE de authenticated em private; autenticacao_recente nao entra)
select is(
  (select coalesce(array_agg(p.proname::text order by p.proname::text), '{}') from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname not like 'zz\_%'
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  array['cnpj_valido', 'cobertura_automatica', 'dias_pregao', 'dias_uteis', 'fator_renda_fixa', 'horario_pregao',
        'inserir_linha_operacao', 'limites_carteira', 'limites_mercado', 'membro_apto', 'membro_ativo', 'membro_titular',
        'pregao_aberto', 'saldo_negativo', 'teto_excedido', 'travar_instrumentos', 'ultimo_pregao', 'versao_termo_vigente'],
  'F-04/R-05/M1: authenticated executa em private somente a lista explicita (auxiliares puros e de carteira; nunca gatilhos nem autenticacao_recente)');

-- ---------------------------------------------------------------------------
-- R-08: ADMIN OPTION, heranca e ACL padrao dos papeis de jobs
-- ---------------------------------------------------------------------------
-- 35 so o dono das migracoes (postgres) e membro, sem herdar privilegios nem poder fazer SET ROLE
select is(
  (select coalesce(array_agg(distinct m.rolname::text || ':' || a.inherit_option || ':' || a.set_option order by m.rolname::text || ':' || a.inherit_option || ':' || a.set_option), '{}')
     from pg_auth_members a join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
    where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml')),
  array['postgres:false:false'],
  'R-08: unico membro dos papeis de jobs e postgres, sem INHERIT e sem SET (nem anon, authenticated, authenticator, service_role)');

-- 36 ADMIN OPTION: so postgres (concedido automaticamente a quem cria o papel)
select is(
  (select coalesce(array_agg(distinct m.rolname::text order by m.rolname::text), '{}')
     from pg_auth_members a join pg_roles r on r.oid = a.roleid join pg_roles m on m.oid = a.member
    where r.rolname in ('job_coleta', 'job_analise', 'job_manutencao', 'job_ml') and a.admin_option),
  array['postgres'],
  'R-08: ADMIN OPTION sobre papeis de jobs somente com postgres');

-- 37 nenhuma ACL padrao concede algo a papeis de jobs
select is(pg_temp.n_default_acl_jobs(), 0::bigint,
  'R-08: nenhuma ACL padrao (pg_default_acl) concede privilegio a papeis de jobs');

-- 38 auto-teste: conceder um papel de job a outro papel e detectado
grant job_ml to anon;
select is(pg_temp.n_membros_de_jobs_fora_postgres(), 1::bigint, 'auto-teste: GRANT de papel de job a anon e detectado');
revoke job_ml from anon;

-- 39 auto-teste: ACL padrao concedida a papel de job e detectada
alter default privileges for role postgres in schema public grant select on tables to job_ml;
select is(pg_temp.n_default_acl_jobs(), 1::bigint, 'auto-teste: ACL padrao para papel de job e detectada');
alter default privileges for role postgres in schema public revoke select on tables from job_ml;

select * from finish();
rollback;
