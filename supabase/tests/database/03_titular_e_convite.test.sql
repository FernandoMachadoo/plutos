-- pgTAP: R-03/A-04 (unico titular ativo nao exclui a propria conta) e
-- R-04 (gatilho de auth.users: so convidado nasce ativo).
begin;
select plan(16);

-- Claims de um login feito agora: iat e amr[].timestamp (F-04 exige autenticacao recente).
create function pg_temp.claims(p_sub uuid, p_idade int default 0) returns text language sql as $$
  select json_build_object('sub', p_sub, 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint - p_idade,
    'amr', json_build_array(json_build_object('method', 'password',
             'timestamp', extract(epoch from clock_timestamp())::bigint - p_idade)))::text
$$;

-- Fixtures (como postgres). T1, T2 e F foram convidados (invited_at); N se cadastrou
-- sozinho (invited_at nulo), como no autocadastro ou no admin createUser.
insert into auth.users (id, aud, role, email, invited_at) values
  ('11111111-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 't1@teste.local', now()),
  ('22222222-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 't2@teste.local', now()),
  ('ffffffff-0000-0000-0000-00000000000f', 'authenticated', 'authenticated', 'f@teste.local', now());
insert into auth.users (id, aud, role, email) values
  ('99999999-0000-0000-0000-000000000009', 'authenticated', 'authenticated', 'n@teste.local');
insert into public.consentimento (membro_id, versao_termo) values
  ('11111111-0000-0000-0000-000000000001', '1'),
  ('ffffffff-0000-0000-0000-00000000000f', '1'),
  ('99999999-0000-0000-0000-000000000009', '1');

-- Titular so por SQL do operador (como o papel e promovido no painel).
update public.membro set papel = 'titular' where id = '11111111-0000-0000-0000-000000000001';

-- ===== R-04: gatilho =====
-- 1-3
select is((select ativo from public.membro where id = '99999999-0000-0000-0000-000000000009'),
          false, 'R-04: usuario sem convite (invited_at nulo) nasce ativo=false');
select is((select ativo from public.membro where id = 'ffffffff-0000-0000-0000-00000000000f'),
          true, 'R-04: usuario convidado (invited_at) nasce ativo=true');
select is((select papel from public.membro where id = '99999999-0000-0000-0000-000000000009'),
          'familiar', 'R-04: usuario sem convite nasce familiar');

set local role authenticated;
set local request.jwt.claims = '{"sub":"99999999-0000-0000-0000-000000000009","role":"authenticated"}';
-- 4
select results_eq($$select ativo, consentiu from public.meu_estado()$$, $$values (false, true)$$,
                  'R-04: meu_estado do usuario sem convite mostra ativo=false');
-- 5
select is((select count(*) from public.membro), 0::bigint, 'R-04: usuario sem convite nao le membro');
-- 6
select throws_ok($$update public.membro set ativo = true where id = '99999999-0000-0000-0000-000000000009'$$,
                 '42501', null, 'R-04: usuario sem convite nao se ativa sozinho');
reset role;

-- ===== R-03: unico titular ativo =====
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('11111111-0000-0000-0000-000000000001'), true); end $$;
set local role authenticated;
-- 7
select throws_ok($$select public.excluir_minha_conta()$$, '55000',
                 'unico titular ativo: transfira o papel de titular antes de excluir a conta',
                 'R-03: unico titular ativo nao exclui a propria conta');
reset role;
-- 8
select is((select count(*) from auth.users where id = '11111111-0000-0000-0000-000000000001'),
          1::bigint, 'R-03: conta do titular permanece apos a tentativa bloqueada');

-- 9 familiar exclui normalmente mesmo havendo um unico titular
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('ffffffff-0000-0000-0000-00000000000f'), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'R-03: familiar exclui a propria conta');
reset role;

-- 10 outro titular SUSPENSO nao conta como substituto
update public.membro set papel = 'titular', ativo = false where id = '22222222-0000-0000-0000-000000000002';
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('11111111-0000-0000-0000-000000000001'), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, '55000', null,
                 'R-03: titular suspenso nao conta como substituto');
reset role;

-- 11 com outro titular ATIVO, o primeiro pode excluir
update public.membro set ativo = true where id = '22222222-0000-0000-0000-000000000002';
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('11111111-0000-0000-0000-000000000001'), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'R-03: com outro titular ativo, o titular pode excluir a conta');
reset role;
-- 12
select results_eq(
  $$select (select count(*) from auth.users where id = '11111111-0000-0000-0000-000000000001'),
           (select count(*) from public.membro where id = '11111111-0000-0000-0000-000000000001'),
           (select count(*) from public.membro where id = '22222222-0000-0000-0000-000000000002')$$,
  $$values (0::bigint, 0::bigint, 1::bigint)$$,
  'R-03: T1 removido em cascata e T2 intacto');

-- 13 T2 agora e o unico titular ativo
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('22222222-0000-0000-0000-000000000002'), true); end $$;
set local role authenticated;
select throws_ok($$select public.excluir_minha_conta()$$, '55000', null,
                 'R-03: o novo unico titular tambem e bloqueado');
reset role;

-- 14 titular suspenso (nao e titular ativo) pode exercer o direito de exclusao
update public.membro set ativo = false where id = '22222222-0000-0000-0000-000000000002';
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('22222222-0000-0000-0000-000000000002'), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'R-03: titular suspenso (nao ativo) pode excluir a conta');
reset role;

-- ===== R-04: o Auth grava invited_at DEPOIS do insert (transicao nulo -> preenchido) =====
-- 15
update auth.users set invited_at = now() where id = '99999999-0000-0000-0000-000000000009';
select is((select ativo from public.membro where id = '99999999-0000-0000-0000-000000000009'),
          true, 'R-04: invited_at gravado depois do insert ativa o membro');
-- 16 suspensao posterior nao e desfeita por nova gravacao de invited_at
update public.membro set ativo = false where id = '99999999-0000-0000-0000-000000000009';
update auth.users set invited_at = now() + interval '1 minute' where id = '99999999-0000-0000-0000-000000000009';
select is((select ativo from public.membro where id = '99999999-0000-0000-0000-000000000009'),
          false, 'R-04: novo invited_at nao reativa membro suspenso');

select * from finish();
rollback;
