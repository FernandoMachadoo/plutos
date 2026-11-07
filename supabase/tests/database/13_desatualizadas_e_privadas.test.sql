-- pgTAP: contagem de posicoes desatualizadas (T-0005) e EXECUTE das funcoes privadas (M-03/SEC-010).
--  * desatualizada = preco manual velho ou sem preco; estimativa de renda fixa NAO entra na contagem.
--  * private.teto_excedido e private.travar_instrumentos mantem EXECUTE para authenticated porque
--    importar_operacoes (SECURITY INVOKER) as chama; as funcoes de gatilho continuam sem EXECUTE.
begin;
select plan(13);
-- Hermetico: sem series de indices, a renda fixa pos-fixada e IPCA+ fica como estimativa.
delete from public.serie_indice;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'),
  ('b1000000-0000-0000-0000-00000000000b', '1');

-- ===== Funcoes privadas: grants =====
select ok(has_function_privilege('authenticated', 'private.teto_excedido(uuid)', 'execute'),
          'M-03: authenticated mantem EXECUTE em teto_excedido (importar_operacoes e SECURITY INVOKER e a chama)');
select ok(has_function_privilege('authenticated', 'private.travar_instrumentos(uuid[])', 'execute'),
          'M-03: authenticated mantem EXECUTE em travar_instrumentos (idem)');
select ok(not has_function_privilege('anon', 'private.teto_excedido(uuid)', 'execute')
          and not has_function_privilege('anon', 'private.travar_instrumentos(uuid[])', 'execute'),
          'anon nao executa as funcoes privadas');
select ok(not has_function_privilege('authenticated', 'private.trg_operacao_teto()', 'execute')
          and not has_function_privilege('authenticated', 'private.trg_operacao_saldo()', 'execute'),
          'funcoes de gatilho (SECURITY DEFINER) sem EXECUTE para authenticated');
select ok((select p.prosecdef from pg_proc p where p.oid = 'private.trg_operacao_teto()'::regprocedure)
          and (select p.prosecdef from pg_proc p where p.oid = 'private.trg_operacao_saldo()'::regprocedure),
          'gatilhos de teto e saldo continuam SECURITY DEFINER');
select ok(not (select p.prosecdef from pg_proc p where p.oid = 'public.importar_operacoes(text, jsonb, boolean, integer)'::regprocedure),
          'importar_operacoes continua SECURITY INVOKER (por isso precisa do EXECUTE acima)');

create function pg_temp.h(p text) returns text language sql immutable as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
grant execute on function pg_temp.h(text) to public;

-- ===== Caso A (demo-like): 1 acao com preco velho + renda fixa estimada + uma acao com preco recente =====
set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';

select lives_ok($$select public.importar_operacoes(pg_temp.h('a1'), jsonb_build_array(
  jsonb_build_object('classe', 'acao', 'codigo', 'PETR4', 'tipo', 'compra', 'data', '2026-03-02', 'quantidade', '100', 'preco_unitario', '10', 'hash_linha', pg_temp.h('a-petr')),
  jsonb_build_object('classe', 'acao', 'codigo', 'ITUB4', 'tipo', 'compra', 'data', '2026-03-02', 'quantidade', '100', 'preco_unitario', '30', 'hash_linha', pg_temp.h('a-itub')),
  jsonb_build_object('classe', 'cdb', 'codigo', 'CDB-POS', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '10000', 'emissor', 'Banco Exemplo', 'indexador', 'cdi', 'percentual_indexador', '110', 'vencimento', '2028-03-02', 'hash_linha', pg_temp.h('a-cdb')),
  jsonb_build_object('classe', 'lci', 'codigo', 'LCI-POS', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '5000', 'emissor', 'Banco Exemplo', 'indexador', 'cdi', 'percentual_indexador', '95', 'vencimento', '2028-03-02', 'hash_linha', pg_temp.h('a-lci')),
  jsonb_build_object('classe', 'tesouro', 'codigo', 'Tesouro IPCA+ 2035', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '3000', 'indexador', 'ipca', 'taxa', '6', 'vencimento', '2035-05-15', 'hash_linha', pg_temp.h('a-tes'))
), true)$$, 'caso A: carteira demo-like importada');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  select 'a1000000-0000-0000-0000-00000000000a', id, '2026-03-24', 11 from public.instrumento where codigo = 'PETR4'$$, 'caso A: PETR4 com preco de ontem');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  select 'a1000000-0000-0000-0000-00000000000a', id, '2026-02-23', 31 from public.instrumento where codigo = 'ITUB4'$$, 'caso A: ITUB4 com preco de 30 dias atras');

select results_eq($$select count(*)::int from public.posicoes_carteira('2026-03-25') where estimativa$$, $$values (3)$$,
                  'caso A: as 3 posicoes de renda fixa sao estimativa');
select results_eq($$select n_desatualizadas, n_posicoes from public.resumo_carteira('2026-03-25') where total$$, $$values (1, 5)$$,
                  'caso A: desatualizadas = 1 (so o ITUB4); as 3 estimativas nao entram; 5 posicoes');

-- ===== Caso B: so estimativas de renda fixa =====
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select lives_ok($$select public.importar_operacoes(pg_temp.h('b1'), jsonb_build_array(
  jsonb_build_object('classe', 'cdb', 'codigo', 'CDB-POS', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '10000', 'emissor', 'Banco Exemplo', 'indexador', 'cdi', 'percentual_indexador', '110', 'vencimento', '2028-03-02', 'hash_linha', pg_temp.h('b-cdb')),
  jsonb_build_object('classe', 'tesouro', 'codigo', 'Tesouro IPCA+ 2035', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '3000', 'indexador', 'ipca', 'taxa', '6', 'vencimento', '2035-05-15', 'hash_linha', pg_temp.h('b-tes'))
), true)$$, 'caso B: carteira so de renda fixa importada');
select results_eq($$select n_desatualizadas, n_posicoes from public.resumo_carteira('2026-03-25') where total$$, $$values (0, 2)$$,
                  'caso B: so estimativas => desatualizadas = 0');

reset role;
select * from finish();
rollback;
