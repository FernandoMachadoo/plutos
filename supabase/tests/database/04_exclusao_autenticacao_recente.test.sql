-- pgTAP: F-04 - excluir_minha_conta() exige autenticacao recente (iat e amr[].timestamp
-- dentro de 120 s) e registra evento SEM dados pessoais; a trilha e inacessivel pela API.
begin;
select plan(25);

-- iat e amr[].timestamp independentes (idades em segundos; NULL omite o claim).
create function pg_temp.claims2(p_sub uuid, p_idade_iat int, p_idade_login int) returns text language sql as $$
  select json_strip_nulls(json_build_object('sub', p_sub, 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint - p_idade_iat,
    'amr', case when p_idade_login is null then null
           else json_build_array(json_build_object('method', 'password',
                  'timestamp', extract(epoch from clock_timestamp())::bigint - p_idade_login)) end))::text
$$;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'u1@teste.local', now()),
  ('a2000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'u2@teste.local', now()),
  ('a3000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'u3@teste.local', now()),
  ('a4000000-0000-0000-0000-000000000004', 'authenticated', 'authenticated', 'u4@teste.local', now());

-- ===== Caminho feliz: login de agora =====
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a1000000-0000-0000-0000-000000000001', 0, 0), true); end $$;
set local role authenticated;
-- 1
select lives_ok($$select public.excluir_minha_conta()$$, 'F-04: token recente (iat e login de agora) exclui a propria conta');
reset role;
-- 2
select is((select count(*) from private.evento_seguranca where tipo = 'conta_excluida'), 1::bigint,
          'F-04: a exclusao registrou um evento conta_excluida');
-- 3 a trilha nao tem coluna que identifique a pessoa
select is(
  (select array_agg(a.attname::text order by a.attname::text) from pg_attribute a
    where a.attrelid = 'private.evento_seguranca'::regclass and a.attnum > 0 and not a.attisdropped),
  array['id', 'ocorrido_em', 'tipo'],
  'F-04: trilha so tem id, tipo e instante (sem uuid, e-mail ou outro dado pessoal)');
-- 4
select is((select count(*) from auth.users where id = 'a1000000-0000-0000-0000-000000000001'), 0::bigint,
          'F-04: conta excluida');

-- ===== Negativos: token antigo, refresh de token roubado, claims ausentes ou invalidos =====
-- 5 token antigo (iat e login ha 400 s)
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 400, 400), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: token com 400 s e recusado (RA001)');
reset role;
-- 6 conta e trilha intactas
select is((select count(*) from auth.users where id = 'a2000000-0000-0000-0000-000000000002'), 1::bigint,
          'F-04: conta intacta apos a recusa');
select is((select count(*) from private.evento_seguranca), 1::bigint, 'F-04: recusa nao gera evento');

-- 8 refresh de token roubado: iat novo, mas o login (amr) e antigo
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 0, 3600), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null,
                 'F-04: iat novo com login antigo (refresh) e recusado');
reset role;

-- 9 iat antigo com login novo (inconsistente)
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 3600, 0), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: iat antigo e recusado mesmo com login novo');
reset role;

-- 10 sem amr
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 0, null), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: sem amr e recusado (falha fechada)');
reset role;

-- 11 sem iat
do $$ begin perform set_config('request.jwt.claims',
  json_build_object('sub', 'a2000000-0000-0000-0000-000000000002', 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from clock_timestamp())::bigint)))::text, true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: sem iat e recusado (falha fechada)');
reset role;

-- 12 amr malformado (nao e lista)
do $$ begin perform set_config('request.jwt.claims',
  json_build_object('sub', 'a2000000-0000-0000-0000-000000000002', 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint, 'amr', 'password')::text, true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: amr malformado e recusado (falha fechada)');
reset role;

-- 13 timestamp nao numerico
do $$ begin perform set_config('request.jwt.claims',
  json_build_object('sub', 'a2000000-0000-0000-0000-000000000002', 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', 'ontem')))::text, true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: timestamp nao numerico e recusado (falha fechada)');
reset role;

-- 14 iat no futuro (alem da tolerancia de 60 s)
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', -3600, -3600), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'F-04: iat no futuro e recusado');
reset role;

-- 15 claims vazios de usuario (sem sub): continua 28000 (nao autenticado vem antes)
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($$select public.excluir_minha_conta()$$, '28000', 'nao autenticado', 'sem sub: nao autenticado (28000)');
reset role;

-- 16 CA1: a janela e de 120 s. 130 s e 250 s (antes aceitos na janela de 300 s) agora sao recusados
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 130, 130), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'CA1: login de 130 s atras (fora da janela de 120 s) e recusado');
reset role;
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 250, 250), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'CA1: login de 250 s atras (valido na janela antiga de 300 s) e recusado');
reset role;
-- iat dentro e login fora (e o inverso) continuam recusados na nova janela
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a2000000-0000-0000-0000-000000000002', 10, 130), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, 'RA001', null, 'CA1: iat de 10 s com login de 130 s e recusado');
reset role;
-- 100 s: dentro da janela de 120 s ainda vale
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a3000000-0000-0000-0000-000000000003', 100, 100), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'CA1: login de 100 s atras (dentro da janela de 120 s) exclui');
reset role;

-- 17 recusa por unico titular nao gera evento (token recente)
update public.membro set papel = 'titular' where id = 'a4000000-0000-0000-0000-000000000004';
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a4000000-0000-0000-0000-000000000004', 0, 0), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, '55000', null, 'F-04: unico titular continua bloqueado com token recente');
reset role;
select is((select count(*) from private.evento_seguranca), 2::bigint, 'F-04: so as 2 exclusoes concluidas geraram evento');

-- ===== A trilha nao e acessivel pela API =====
-- 19-20 authenticated
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims2('a4000000-0000-0000-0000-000000000004', 0, 0), true); end $$;
set local role authenticated;
select throws_ok($$select * from private.evento_seguranca$$, '42501', null, 'F-04: authenticated nao le a trilha');
select throws_ok($$insert into private.evento_seguranca (tipo) values ('conta_excluida')$$, '42501', null,
                 'F-04: authenticated nao escreve na trilha');
reset role;

-- 21-22 anon
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select * from private.evento_seguranca$$, '42501', null, 'F-04: anon nao le a trilha');
reset role;

-- 24 anon nao chama a funcao de autenticacao recente nem authenticated (so o dono, via excluir_minha_conta)
select is(
  (select count(*) from (values ('anon'), ('authenticated'), ('public'), ('job_ml')) r(nome)
    where has_function_privilege(r.nome, 'private.autenticacao_recente()', 'EXECUTE')),
  0::bigint, 'F-04: private.autenticacao_recente() sem EXECUTE para anon/authenticated/PUBLIC/jobs');

select * from finish();
rollback;
