-- pgTAP: R-05 - a versao vigente do termo e imposta no banco: meu_estado() e membro_apto()
-- so consideram o aceite da versao vigente e o INSERT em consentimento so aceita essa versao.
begin;
select plan(19);

insert into auth.users (id, aud, role, email, invited_at) values
  ('b1000000-0000-0000-0000-000000000001', 'authenticated', 'authenticated', 'p@teste.local', now()),
  ('b2000000-0000-0000-0000-000000000002', 'authenticated', 'authenticated', 'q@teste.local', now()),
  ('b3000000-0000-0000-0000-000000000003', 'authenticated', 'authenticated', 'r@teste.local', now());
-- P aceitou a versao vigente; Q so aceitou uma versao ANTIGA; R nada. (postgres ignora o RLS.)
insert into public.consentimento (membro_id, versao_termo) values
  ('b1000000-0000-0000-0000-000000000001', '1'),
  ('b2000000-0000-0000-0000-000000000002', '0');

-- 1 contrato retrocompativel: ativo e consentiu na mesma ordem e tipo; termo_vigente e acrescimo
select is(
  (select p.proargnames::text || '|' || p.proallargtypes::regtype[]::text from pg_proc p
    where p.oid = 'public.meu_estado()'::regprocedure),
  '{ativo,consentiu,termo_vigente}|{boolean,boolean,text}',
  'R-05: meu_estado devolve (ativo boolean, consentiu boolean, termo_vigente text)');

-- 2
select is(private.versao_termo_vigente(), '1', 'R-05: versao vigente do termo e "1" (igual a VERSAO_TERMO do frontend)');

-- ===== P: versao vigente =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-000000000001","role":"authenticated"}';
-- 3
select results_eq($$select ativo, consentiu, termo_vigente from public.meu_estado()$$, $$values (true, true, '1')$$,
                  'R-05: P com a versao vigente: consentiu=true e termo_vigente=1');
-- 4
select is((select count(*) from public.membro), 1::bigint, 'R-05: P (versao vigente) e apto e le o proprio membro');
reset role;

-- ===== Q: aceitou so versao antiga =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"b2000000-0000-0000-0000-000000000002","role":"authenticated"}';
-- 5
select results_eq($$select ativo, consentiu, termo_vigente from public.meu_estado()$$, $$values (true, false, '1')$$,
                  'R-05: Q com versao antiga: consentiu=false e termo_vigente=1');
-- 6-7
select is((select count(*) from public.membro), 0::bigint, 'R-05: Q (versao antiga) nao e apto: nao le membro');
select is((select count(*) from public.consentimento), 0::bigint, 'R-05: Q (versao antiga) nao le consentimento');
-- 8 versao antiga e versao inexistente nao entram
select throws_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b2000000-0000-0000-0000-000000000002', '0')$$,
                 '42501', null, 'R-05: INSERT de versao nao vigente (antiga) e recusado');
select throws_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b2000000-0000-0000-0000-000000000002', '2')$$,
                 '42501', null, 'R-05: INSERT de versao futura e recusado');
select throws_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b2000000-0000-0000-0000-000000000002', '1 ')$$,
                 '42501', null, 'R-05: INSERT de versao com espaco/variacao e recusado');
-- 11 aceite da vigente
select lives_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b2000000-0000-0000-0000-000000000002', '1')$$,
                'R-05: INSERT da versao vigente e aceito');
select results_eq($$select ativo, consentiu, termo_vigente from public.meu_estado()$$, $$values (true, true, '1')$$,
                  'R-05: apos aceitar a vigente, Q passa a consentiu=true');
select is((select count(*) from public.membro), 1::bigint, 'R-05: apos aceitar a vigente, Q le o proprio membro');
reset role;

-- ===== R: sem aceite, nao pode registrar versao errada em nome de outro =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"b3000000-0000-0000-0000-000000000003","role":"authenticated"}';
select throws_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b1000000-0000-0000-0000-000000000001', '1')$$,
                 '42501', null, 'R-05: R nao registra a versao vigente em nome de P');
reset role;

-- ===== anon =====
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$select private.versao_termo_vigente()$$, '42501', null, 'R-05: anon nao executa versao_termo_vigente');
reset role;

-- ===== Troca de versao (migracao futura): quem aceitou a anterior volta a "sem consentimento" =====
create or replace function private.versao_termo_vigente() returns text language sql immutable set search_path = '' as $$ select '2'::text $$;
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-000000000001","role":"authenticated"}';
select results_eq($$select ativo, consentiu, termo_vigente from public.meu_estado()$$, $$values (true, false, '2')$$,
                  'R-05: com a versao 2 vigente, P (aceitou a 1) volta a consentiu=false');
select is((select count(*) from public.membro), 0::bigint, 'R-05: com a versao 2 vigente, P deixa de ser apto');
select lives_ok($$insert into public.consentimento (membro_id, versao_termo) values ('b1000000-0000-0000-0000-000000000001', '2')$$,
                'R-05: P aceita a versao 2 (a antiga nao e apagada)');
select results_eq($$select count(*) from public.consentimento where membro_id = 'b1000000-0000-0000-0000-000000000001'$$,
                  $$values (2::bigint)$$, 'R-05: depois de aceitar a 2, P e apto e le os proprios aceites (historico preservado)');
reset role;

select * from finish();
rollback;
