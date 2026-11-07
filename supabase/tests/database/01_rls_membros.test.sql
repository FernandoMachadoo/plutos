-- pgTAP: isolamento entre membros, papel protegido, ativo, consentimento e exclusao.
begin;
select plan(33);

-- Claims de um login feito agora (ou ha p_idade segundos): iat e amr[].timestamp, como o Auth emite.
create function pg_temp.claims(p_sub uuid, p_idade int default 0) returns text language sql as $$
  select json_build_object('sub', p_sub, 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint - p_idade,
    'amr', json_build_array(json_build_object('method', 'password',
             'timestamp', extract(epoch from clock_timestamp())::bigint - p_idade)))::text
$$;

-- Fixtures (como postgres): 4 usuarios de Auth CONVIDADOS (invited_at preenchido,
-- como faz o invite do Auth); o gatilho cria os membros ativos (R-04).
insert into auth.users (id, aud, role, email, invited_at) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('bbbbbbbb-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now()),
  ('cccccccc-0000-0000-0000-00000000000c', 'authenticated', 'authenticated', 'c@teste.local', now()),
  ('dddddddd-0000-0000-0000-00000000000d', 'authenticated', 'authenticated', 'd@teste.local', now());

-- A, B e C consentiram; D (sem consentimento) nao.
insert into public.consentimento (membro_id, versao_termo) values
  ('aaaaaaaa-0000-0000-0000-00000000000a', '1'),
  ('bbbbbbbb-0000-0000-0000-00000000000b', '1'),
  ('cccccccc-0000-0000-0000-00000000000c', '1');

-- 1-3. Gatilho de criacao do membro
select is((select papel from public.membro where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
          'familiar', 'gatilho: novo usuario vira membro familiar');
select is((select ativo from public.membro where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
          true, 'gatilho: usuario convidado nasce ativo');
select is((select count(*) from public.membro), 4::bigint, 'gatilho: um membro por usuario de Auth');

-- ===== Sessao de A =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}';

-- 4-6. A le somente o proprio
select is((select count(*) from public.membro), 1::bigint, 'A ve exatamente 1 linha em membro');
select is((select count(*) from public.membro where id = 'bbbbbbbb-0000-0000-0000-00000000000b'),
          0::bigint, 'A nao le o membro B');
select is((select count(*) from public.consentimento where membro_id = 'bbbbbbbb-0000-0000-0000-00000000000b'),
          0::bigint, 'A nao le o consentimento de B');

-- 7-9. A nao altera dados de B nem o proprio papel/ativo (sem privilegio de escrita)
select throws_ok(
  $$update public.membro set ativo = false where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$$,
  '42501', null, 'A nao altera membro B (sem privilegio de UPDATE)');
select throws_ok(
  $$update public.membro set papel = 'titular' where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'A nao muda o proprio papel');
select throws_ok(
  $$delete from public.membro where id = 'bbbbbbbb-0000-0000-0000-00000000000b'$$,
  '42501', null, 'A nao apaga membro B');

-- 10-12. A nao escreve consentimento de B, nem altera/apaga consentimentos
select throws_ok(
  $$insert into public.consentimento (membro_id, versao_termo) values ('bbbbbbbb-0000-0000-0000-00000000000b', 'v2')$$,
  '42501', null, 'A nao registra consentimento em nome de B');
select throws_ok(
  $$update public.consentimento set versao_termo = 'x' where membro_id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'consentimento nao e atualizavel pelo app');
select throws_ok(
  $$delete from public.consentimento where membro_id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', null, 'consentimento nao e apagavel pelo app');

-- 13. A nao fixa aceito_em (coluna fora do grant de insert)
select throws_ok(
  $$insert into public.consentimento (membro_id, versao_termo, aceito_em) values ('aaaaaaaa-0000-0000-0000-00000000000a', 'v9', '2000-01-01')$$,
  '42501', null, 'A nao escolhe aceito_em');

-- 14. meu_estado retorna so o proprio
select results_eq($$select ativo, consentiu from public.meu_estado()$$,
                  $$values (true, true)$$, 'meu_estado: A ativo e com consentimento');

-- ===== anon =====
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
-- 15-16
select throws_ok($$select * from public.membro$$, '42501', null, 'anon nao le membro');
select throws_ok($$select * from public.consentimento$$, '42501', null, 'anon nao le consentimento');
-- 17
select throws_ok($$select public.excluir_minha_conta()$$, '42501', null, 'anon nao executa excluir_minha_conta');
-- 17b (R-07 / A-05)
select throws_ok($$select * from public.meu_estado()$$, '42501', null, 'anon nao executa meu_estado');

-- ===== Defesa em profundidade: gatilho protege papel mesmo com grant e politica de UPDATE =====
reset role;
grant update (papel) on public.membro to authenticated;
create policy temp_update_membro on public.membro for update to authenticated using (true) with check (true);
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-00000000000a","role":"authenticated"}';
-- 18
select throws_ok(
  $$update public.membro set papel = 'titular' where id = 'aaaaaaaa-0000-0000-0000-00000000000a'$$,
  '42501', 'papel e id do membro nao podem ser alterados pela API',
  'gatilho barra mudanca de papel mesmo com grant e politica permissivos');
reset role;
revoke update (papel) on public.membro from authenticated;
drop policy temp_update_membro on public.membro;
-- 19
select is((select papel from public.membro where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
          'familiar', 'papel de A continua familiar');

-- ===== ativo = false: C nao le nada =====
update public.membro set ativo = false where id = 'cccccccc-0000-0000-0000-00000000000c';
set local role authenticated;
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-00000000000c","role":"authenticated"}';
-- 20-21
select is((select count(*) from public.membro), 0::bigint, 'ativo=false: nao le membro');
select is((select count(*) from public.consentimento), 0::bigint, 'ativo=false: nao le consentimento');
-- 22
select throws_ok(
  $$insert into public.consentimento (membro_id, versao_termo) values ('cccccccc-0000-0000-0000-00000000000c', 'v2')$$,
  '42501', null, 'ativo=false: nao grava consentimento');
-- 23
select results_eq($$select ativo, consentiu from public.meu_estado()$$,
                  $$values (false, true)$$, 'meu_estado: C suspenso');
reset role;

-- ===== Sem consentimento: D nao le nada, mas pode aceitar o termo =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"dddddddd-0000-0000-0000-00000000000d","role":"authenticated"}';
-- 24-25
select is((select count(*) from public.membro), 0::bigint, 'sem consentimento: nao le membro');
select is((select count(*) from public.consentimento), 0::bigint, 'sem consentimento: nao le consentimento');
-- 26
select results_eq($$select ativo, consentiu from public.meu_estado()$$,
                  $$values (true, false)$$, 'meu_estado: D ativo, sem consentimento');
-- 27
select lives_ok(
  $$insert into public.consentimento (membro_id, versao_termo) values ('dddddddd-0000-0000-0000-00000000000d', '1')$$,
  'D registra o proprio consentimento');
-- 28
select is((select count(*) from public.membro), 1::bigint, 'apos consentir: le o proprio membro');
reset role;

-- ===== excluir_minha_conta apaga so o chamador =====
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated"}';
-- 29 (sem sub: nao autenticado)
select throws_ok($$select public.excluir_minha_conta()$$, '28000', 'nao autenticado',
                 'excluir_minha_conta sem sessao falha');
-- F-04: a exclusao exige autenticacao recente (iat e amr de agora)
reset role;
do $$ begin perform set_config('request.jwt.claims', pg_temp.claims('aaaaaaaa-0000-0000-0000-00000000000a'), true); end $$;
set local role authenticated;
select lives_ok($$select public.excluir_minha_conta()$$, 'A exclui a propria conta');
reset role;
-- 30
select results_eq(
  $$select (select count(*) from auth.users where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
           (select count(*) from public.membro where id = 'aaaaaaaa-0000-0000-0000-00000000000a'),
           (select count(*) from public.consentimento where membro_id = 'aaaaaaaa-0000-0000-0000-00000000000a')$$,
  $$values (0::bigint, 0::bigint, 0::bigint)$$,
  'dados de A removidos (auth.users, membro, consentimento em cascata)');
-- 31
select results_eq(
  $$select (select count(*) from auth.users where id in ('bbbbbbbb-0000-0000-0000-00000000000b','cccccccc-0000-0000-0000-00000000000c','dddddddd-0000-0000-0000-00000000000d')),
           (select count(*) from public.membro),
           (select count(*) from public.consentimento)$$,
  $$values (3::bigint, 3::bigint, 3::bigint)$$,
  'B, C e D permanecem intactos');

select * from finish();
rollback;
