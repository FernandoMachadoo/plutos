-- pgTAP: importacao em lote (H-06) e painel (H-08): previa sem gravar, tudo ou nada, erros por linha,
-- idempotencia (H-06.4), ordem do arquivo irrelevante, desfazer (H-06.7), lancamento manual atomico,
-- colunas proibidas (H-06.3) e totais do painel.
begin;
select plan(60);
-- Hermetico: ignora series carregadas no banco local (scripts/carregar-series-bcb.mjs); o rollback final as restaura.
delete from public.serie_indice;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values ('a1000000-0000-0000-0000-00000000000a', '1');

create function pg_temp.h(p text) returns text language sql immutable as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;
grant execute on function pg_temp.h(text) to public;
-- linhas do modelo (H-07): hash obrigatorio, numeros com ponto, data aaaa-mm-dd
create function pg_temp.l(p_n int, p_extra jsonb default '{}') returns jsonb language sql immutable as $$
  select (case p_n
    when 1 then jsonb_build_object('linha', 2, 'classe', 'acao', 'codigo', 'petr4', 'tipo', 'compra', 'data', '2026-03-02', 'quantidade', '100', 'preco_unitario', '10.00', 'taxas', '1.50', 'corretora', 'Corretora X')
    when 2 then jsonb_build_object('linha', 3, 'classe', 'tesouro', 'codigo', 'Tesouro Prefixado 2029', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '5000.00', 'indexador', 'pre', 'taxa', '11.5', 'vencimento', '2029-01-01')
    when 3 then jsonb_build_object('linha', 4, 'classe', 'cdb', 'codigo', 'CDB-BANCO-110', 'tipo', 'aplicacao', 'data', '2026-03-02', 'valor', '10000.00', 'emissor', 'Banco Exemplo', 'indexador', 'cdi', 'percentual_indexador', '110', 'vencimento', '2028-03-02')
    when 4 then jsonb_build_object('linha', 5, 'classe', 'fundo', 'codigo', '11.222.333/0001-81', 'nome', 'Fundo Exemplo', 'tipo', 'compra', 'data', '2026-03-02', 'quantidade', '100', 'preco_unitario', '2.50')
    when 5 then jsonb_build_object('linha', 6, 'classe', 'acao', 'codigo', 'PETR4', 'tipo', 'venda', 'data', '2026-03-10', 'quantidade', '40', 'preco_unitario', '12.00')
    when 6 then jsonb_build_object('linha', 7, 'classe', 'acao', 'codigo', 'VALE3', 'tipo', 'compra', 'data', '2026-03-03', 'quantidade', '10', 'preco_unitario', '60.00')
  end || p_extra) || jsonb_build_object('hash_linha', pg_temp.h('linha' || p_n || p_extra::text))
$$;
grant execute on function pg_temp.l(int, jsonb) to public;

create temp table _r (n int, j jsonb);
grant all on _r to public;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ===== Previa (nada e gravado) =====
insert into _r select 1, public.importar_operacoes(pg_temp.h('arquivo1'), jsonb_build_array(pg_temp.l(1), pg_temp.l(2), pg_temp.l(3), pg_temp.l(4)), false);
select is((select j ->> 'confirmada' from _r where n = 1), 'false', 'previa: confirmada = false');
select is((select (j ->> 'novas')::int from _r where n = 1), 4, 'previa: 4 linhas novas');
select is((select j -> 'erros' from _r where n = 1), '[]'::jsonb, 'previa: sem erros');
select is((select count(*) from public.operacao), 0::bigint, 'H-06.1: a previa nao grava operacoes');
select is((select count(*) from public.instrumento), 0::bigint, 'H-06.1: a previa nao cria instrumentos');
select is((select count(*) from public.importacao), 0::bigint, 'H-06.1: a previa nao cria lote');

-- ===== Confirmacao =====
insert into _r select 2, public.importar_operacoes(pg_temp.h('arquivo1'), jsonb_build_array(pg_temp.l(1), pg_temp.l(2), pg_temp.l(3), pg_temp.l(4)), true, 1);
select is((select j ->> 'confirmada' from _r where n = 2), 'true', 'confirmacao: confirmada = true');
select is((select (j ->> 'novas')::int from _r where n = 2), 4, 'confirmacao: 4 novas');
select isnt((select j ->> 'importacao_id' from _r where n = 2), null, 'confirmacao: devolve o id do lote');
select is((select count(*) from public.operacao), 4::bigint, 'confirmacao: 4 operacoes gravadas');
select is((select array_agg(codigo order by codigo) from public.instrumento),
          array['11222333000181', 'CDB-BANCO-110', 'PETR4', 'Tesouro Prefixado 2029'],
          'instrumentos criados com codigos normalizados (ticker em maiusculas, CNPJ so com digitos)');
select results_eq($$select linhas_total, linhas_novas, linhas_existentes, linhas_ignoradas, status from public.importacao$$,
                  $$values (4, 4, 0, 1, 'confirmada')$$, 'lote guarda so contagens e hash (sem o arquivo)');
select is((select count(*) from public.operacao where importacao_id is not null and origem = 'csv'), 4::bigint, 'operacoes ligadas ao lote, origem csv');

-- ===== H-06.4: o mesmo arquivo duas vezes =====
insert into _r select 3, public.importar_operacoes(pg_temp.h('arquivo1'), jsonb_build_array(pg_temp.l(1), pg_temp.l(2), pg_temp.l(3), pg_temp.l(4)), true);
select results_eq($$select (j ->> 'novas')::int, (j ->> 'existentes')::int, j ->> 'confirmada', j ->> 'importacao_id' from _r where n = 3$$,
                  $$values (0, 4, 'true', null::text)$$, 'H-06.4: 0 novas, 4 ja existentes, sem novo lote');
select is((select count(*) from public.operacao), 4::bigint, 'H-06.4: sem operacoes duplicadas');
select is((select count(*) from public.importacao), 1::bigint, 'H-06.4: sem lote vazio');
-- linha repetida DENTRO do arquivo (mesmo hash) conta como existente
insert into _r select 4, public.importar_operacoes(pg_temp.h('arquivo2'), jsonb_build_array(pg_temp.l(6), pg_temp.l(6)), true);
select results_eq($$select (j ->> 'novas')::int, (j ->> 'existentes')::int from _r where n = 4$$, $$values (1, 1)$$,
                  'mesmo hash duas vezes no arquivo: 1 nova, 1 existente');
-- duas compras identicas legitimas no mesmo arquivo (hash com indice de ocorrencia) entram as duas
insert into _r select 5, public.importar_operacoes(pg_temp.h('arquivo3'), jsonb_build_array(
  pg_temp.l(6, '{"data":"2026-03-04","quantidade":"1"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('x#1')),
  pg_temp.l(6, '{"data":"2026-03-04","quantidade":"1"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('x#2'))), true);
select is((select (j ->> 'novas')::int from _r where n = 5), 2, 'ocorrencias distintas da mesma linha entram as duas');

-- ===== Ordem do arquivo e saldo: venda antes da compra no arquivo =====
insert into _r select 6, public.importar_operacoes(pg_temp.h('arquivo4'), jsonb_build_array(
  jsonb_build_object('classe', 'acao', 'codigo', 'ITUB4', 'tipo', 'venda', 'data', '2026-03-10', 'quantidade', '5', 'preco_unitario', '30', 'hash_linha', pg_temp.h('i1')),
  jsonb_build_object('classe', 'acao', 'codigo', 'ITUB4', 'tipo', 'compra', 'data', '2026-03-02', 'quantidade', '10', 'preco_unitario', '25', 'hash_linha', pg_temp.h('i2'))), true);
select results_eq($$select j ->> 'confirmada', (j ->> 'novas')::int from _r where n = 6$$, $$values ('true', 2)$$,
                  'venda listada antes da compra no arquivo: aceita (saldo validado no fim)');

-- ===== Erros por linha: tudo ou nada =====
insert into _r select 7, public.importar_operacoes(pg_temp.h('arquivo5'), jsonb_build_array(
  pg_temp.l(6, '{"codigo":"ABEV3"}'::jsonb) || jsonb_build_object('hash_linha', 'x'),
  pg_temp.l(6, '{"codigo":"BBAS3","cpf":"123"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e2')),
  pg_temp.l(6, '{"codigo":"BBDC4","data":"07/11/2026"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e3')),
  pg_temp.l(6, '{"codigo":"WEGE3","preco_unitario":"10,50"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e4')),
  pg_temp.l(6, '{"codigo":"RENT3","quantidade":"NaN"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e5')),
  pg_temp.l(6, '{"codigo":"SUZB3","quantidade":"-5"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e6')),
  pg_temp.l(6, '{"codigo":"RADL3","data":"2099-01-01"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e7')),
  pg_temp.l(6, '{"codigo":"EQTL3","tipo":"aplicacao","quantidade":null}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e8')),
  pg_temp.l(6, '{"codigo":"PETZ3","classe":"cripto"}'::jsonb) || jsonb_build_object('hash_linha', pg_temp.h('e9'))), true);
select is((select j ->> 'confirmada' from _r where n = 7), 'false', 'erros: nada e confirmado');
select is((select jsonb_array_length(j -> 'erros') from _r where n = 7), 9, 'erros: uma entrada por linha invalida (9)');
select is((select j -> 'erros' -> 0 ->> 'codigo' from _r where n = 7), 'formato_invalido', 'erro 1: hash_linha fora do formato');
select is((select j -> 'erros' -> 1 ->> 'codigo' || ':' || (j -> 'erros' -> 1 ->> 'campo') from _r where n = 7), 'campo_desconhecido:cpf',
          'H-06.3: coluna cpf nunca e gravada: a linha e rejeitada, citando a coluna');
select is((select j -> 'erros' -> 2 ->> 'campo' from _r where n = 7), 'data', 'erro: data fora de aaaa-mm-dd');
select is((select j -> 'erros' -> 3 ->> 'campo' from _r where n = 7), 'preco_unitario', 'erro: virgula decimal recusada (o servidor normaliza)');
select is((select j -> 'erros' -> 4 ->> 'campo' from _r where n = 7), 'quantidade', 'erro: NaN recusado');
select is((select j -> 'erros' -> 5 ->> 'campo' from _r where n = 7), 'quantidade', 'erro: quantidade negativa recusada');
select is((select j -> 'erros' -> 6 ->> 'codigo' from _r where n = 7), 'regra_negocio', 'erro: data futura recusada');
select is((select j -> 'erros' -> 7 ->> 'codigo' from _r where n = 7), 'regra_negocio', 'erro: aplicacao em acao e recusada pela regra de negocio');
select is((select j -> 'erros' -> 8 ->> 'codigo' from _r where n = 7), 'violacao_regra', 'erro: classe cripto nao existe no modelo');
select is((select (j -> 'erros' -> 3 ->> 'linha')::int from _r where n = 7), 7, 'erro devolve o numero da linha informado pelo servidor');
select is((select count(*) from public.instrumento where codigo in ('ABEV3', 'BBAS3', 'BBDC4', 'WEGE3', 'RENT3', 'SUZB3', 'RADL3', 'EQTL3', 'PETZ3')), 0::bigint,
          'lote com erros nao deixa instrumento orfao');
-- saldo
insert into _r select 8, public.importar_operacoes(pg_temp.h('arquivo6'), jsonb_build_array(
  jsonb_build_object('classe', 'acao', 'codigo', 'PETR4', 'tipo', 'venda', 'data', '2026-04-01', 'quantidade', '500', 'preco_unitario', '30', 'hash_linha', pg_temp.h('s1'))), true);
select results_eq($$select j ->> 'confirmada', j -> 'erros' -> 0 ->> 'codigo', (j -> 'erros' -> 0 ->> 'indice')::int from _r where n = 8$$,
                  $$values ('false', 'venda_acima_da_quantidade', 1)$$, 'venda acima da quantidade: erro por instrumento, nada gravado');
-- termos divergentes
insert into _r select 9, public.importar_operacoes(pg_temp.h('arquivo7'), jsonb_build_array(
  pg_temp.l(3, '{"percentual_indexador":"120","data":"2026-03-05"}'::jsonb)), true);
select is((select j -> 'erros' -> 0 ->> 'codigo' from _r where n = 9), 'termos_divergentes', 'CDB existente com outro percentual: termos_divergentes');
-- limites do lote
select throws_ok($$select public.importar_operacoes('xyz', '[{}]'::jsonb)$$, 'RB003', null, 'hash do arquivo invalido: RB003');
select throws_ok($$select public.importar_operacoes(repeat('1', 64), '{}'::jsonb)$$, 'RB003', null, 'linhas que nao sao lista: RB003');
select throws_ok($$select public.importar_operacoes(repeat('1', 64), '[]'::jsonb)$$, 'RB003', null, 'lote vazio: RB003');
select throws_ok($$select public.importar_operacoes(repeat('1', 64), (select jsonb_agg('{}'::jsonb) from generate_series(1, 2001)))$$, 'RB003', null,
                 'H-06.1: mais de 2.000 linhas: RB003');

-- ===== Desfazer (H-06.7) =====
select is(public.desfazer_importacao((select (j ->> 'importacao_id')::uuid from _r where n = 4)), 1, 'desfazer o lote de 1 linha apaga 1 operacao');
select is(public.desfazer_importacao((select (j ->> 'importacao_id')::uuid from _r where n = 4)), 0, 'desfazer de novo e idempotente (0)');
select is((select status from public.importacao where id = (select (j ->> 'importacao_id')::uuid from _r where n = 4)), 'desfeita', 'lote marcado como desfeito');
-- o lote 1 sustenta a venda que entrou depois? venda manual de PETR4 no lote 1 em 10/03? (nao ha): registra uma e tenta desfazer
select lives_ok($$select public.registrar_operacao('{"classe":"acao","codigo":"PETR4","tipo":"venda","data":"2026-03-10","quantidade":"90","preco_unitario":"15"}'::jsonb)$$,
                'venda manual de 90 das 100 do lote 1');
select throws_ok(format($$select public.desfazer_importacao(%L)$$, (select j ->> 'importacao_id' from _r where n = 2)), 'RB001', null,
                 'desfazer o lote que sustenta a venda manual: RB001 e nada muda');
select is((select count(*) from public.operacao where importacao_id = (select (j ->> 'importacao_id')::uuid from _r where n = 2)), 4::bigint,
          'apos o RB001 as operacoes do lote continuam la');
select throws_ok($$select public.desfazer_importacao(gen_random_uuid())$$, 'RB004', null, 'lote inexistente: RB004');

-- ===== Lancamento manual atomico =====
select isnt(public.registrar_operacao('{"classe":"fii","codigo":"knri11","tipo":"compra","data":"2026-03-05","quantidade":"10","preco_unitario":"150.25","taxas":"0.50"}'::jsonb), null,
            'registrar_operacao devolve o id');
select is((select codigo from public.instrumento where classe = 'fii'), 'KNRI11', 'ticker normalizado em maiusculas');
select throws_ok($$select public.registrar_operacao('{"classe":"fii","codigo":"HGLG11","tipo":"venda","data":"2026-03-05","quantidade":"1","preco_unitario":"1"}'::jsonb)$$,
                 'RB001', null, 'venda sem saldo no lancamento manual: RB001');
select throws_ok($$select public.registrar_operacao('{"classe":"fundo","codigo":"11222333000182","tipo":"compra","data":"2026-03-05","quantidade":"1","preco_unitario":"1"}'::jsonb)$$,
                 'RB002', null, 'H-05.5: fundo com CNPJ invalido: RB002');
select is((select count(*) from public.instrumento where codigo in ('HGLG11', '11222333000182')), 0::bigint, 'lancamento recusado nao deixa instrumento');
select throws_ok($$select public.registrar_operacao('{"classe":"acao","codigo":"VALE3","tipo":"compra","data":"2026-03-05","quantidade":"1","preco_unitario":"1","cpf":"1"}'::jsonb)$$,
                 'RB002', null, 'coluna proibida no lancamento manual: RB002');

-- ===== Painel (H-08) =====
-- precos: PETR4 (restam 10 de 100 apos venda manual de 90) e fundo
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  select 'a1000000-0000-0000-0000-00000000000a', id, '2026-03-20', 12 from public.instrumento where codigo = 'PETR4'$$, 'preco manual de PETR4');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  select 'a1000000-0000-0000-0000-00000000000a', id, '2026-03-02', 2.60 from public.instrumento where classe = 'fundo'$$, 'cota manual do fundo (antiga)');
select results_eq($$select quantidade, custo, valor_atual, resultado, desatualizada from public.posicoes_carteira('2026-03-25') where codigo = 'PETR4'$$,
                  $$values (10::numeric, 100.15::numeric, 120::numeric, 19.85::numeric, false)$$,
                  'painel: PETR4 10 un, custo 100,15 (1.001,50 x 10/100), valor 120,00 a R$ 12,00, resultado 19,85');
select results_eq($$select valor_atual, fonte_valor, desatualizada from public.posicoes_carteira('2026-03-25') where classe = 'fundo'$$,
                  $$values (260::numeric, 'preco_manual', true)$$, 'painel: fundo 100 cotas x 2,60 = 260,00, preco antigo = desatualizada');
select results_eq($$select valor_atual, fonte_valor, desatualizada from public.posicoes_carteira('2026-03-25') where codigo = 'KNRI11'$$,
                  $$values (null::numeric, 'sem_preco', true)$$, 'painel: posicao sem preco: valor nulo, fonte sem_preco, desatualizada');
select results_eq($$select fonte_valor, estimativa, desatualizada from public.posicoes_carteira('2026-03-25') where codigo = 'CDB-BANCO-110'$$,
                  $$values ('curva', true, false)$$, 'painel: CDB sem serie de CDI publicada fica marcado como estimativa, mas NAO como desatualizado');
-- totais: soma exata das linhas
select is((select valor_atual from public.resumo_carteira('2026-03-25') where total),
          (select sum(valor_atual) from public.posicoes_carteira('2026-03-25')), 'resumo: total = soma exata das linhas');
select is((select n_sem_valor from public.resumo_carteira('2026-03-25') where total), 3, 'resumo: 3 posicoes sem valor (KNRI11, VALE3 e ITUB4 sem preco)');
select is((select n_desatualizadas from public.resumo_carteira('2026-03-25') where total), 4,
          'resumo: 4 desatualizadas (fundo antigo e KNRI11, VALE3 e ITUB4 sem preco); as estimativas de renda fixa nao entram');

reset role;
select * from finish();
rollback;
