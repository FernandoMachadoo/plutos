-- pgTAP: regras de dados da carteira (CA2): restricoes CHECK, CNPJ, NaN, termos de renda fixa,
-- saldo nunca negativo, data futura, preco medio e resultado realizado (H-05.1 a H-05.7).
begin;
select plan(75);

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values ('a1000000-0000-0000-0000-00000000000a', '1');

create function pg_temp.id_de(p_codigo text) returns uuid language sql as $$
  select id from public.instrumento where codigo = p_codigo
$$;
grant execute on function pg_temp.id_de(text) to public;

set local role authenticated;
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';

-- ===== instrumento: codigo por classe =====
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'petr4')$$,
                 '23514', null, 'ticker em minusculas e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'PET')$$,
                 '23514', null, 'ticker curto demais e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'PETR 4')$$,
                 '23514', null, 'ticker com espaco e recusado');
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo, nome) values
  ('a1000000-0000-0000-0000-00000000000a', 'acao', 'PETR4', 'Petrobras PN'),
  ('a1000000-0000-0000-0000-00000000000a', 'fii', 'KNRI11', null),
  ('a1000000-0000-0000-0000-00000000000a', 'etf', 'BOVA11', null),
  ('a1000000-0000-0000-0000-00000000000a', 'bdr', 'AAPL34', null),
  ('a1000000-0000-0000-0000-00000000000a', 'etf', 'QBTC11', 'ETF de cripto')$$,
  'acao, FII, ETF (inclusive cripto via ETF) e BDR sao aceitos');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'fundo', '11222333000182')$$,
                 '23514', null, 'H-05.5: CNPJ com digito verificador errado e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'fundo', '11111111111111')$$,
                 '23514', null, 'CNPJ com digitos repetidos e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'fundo', '11.222.333/0001-81')$$,
                 '23514', null, 'CNPJ formatado e recusado (o servidor envia so os 14 digitos)');
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo, nome) values ('a1000000-0000-0000-0000-00000000000a', 'fundo', '11222333000181', 'Fundo Exemplo')$$,
                'CNPJ valido e aceito');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'outro', E'x\ny')$$,
                 '23514', null, 'codigo com caractere de controle e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'outro', ' X')$$,
                 '23514', null, 'codigo com espaco nas pontas e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'PETR4')$$,
                 '23505', null, 'instrumento duplicado (classe + codigo) e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, nome) values ('a1000000-0000-0000-0000-00000000000a', 'outro', 'LONGO', repeat('n', 121))$$,
                 '23514', null, 'nome acima de 120 caracteres e recusado');
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'outro', 'CRIPTO-MANUAL')$$,
                'ativo sem fonte de preco (classe outro) e aceito');

-- ===== instrumento: termos de renda fixa =====
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador) values ('a1000000-0000-0000-0000-00000000000a', 'fii', 'HGLG11', 'cdi')$$,
                 '23514', null, 'renda variavel nao aceita indexador');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3', '2030-01-01')$$,
                 '23514', null, 'renda variavel nao aceita vencimento');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'SEM-INDEXADOR', '2030-01-01')$$,
                 '23514', null, 'CDB exige indexador');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'SEM-VENC', 'cdi', 110)$$,
                 '23514', null, 'CDB exige vencimento');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'CDI-SEM-PCT', 'cdi', '2030-01-01')$$,
                 '23514', null, 'CDB pos-fixado exige o percentual do indexador');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, taxa_aa_pct, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'PRE-COM-PCT', 'pre', 100, 12, '2030-01-01')$$,
                 '23514', null, 'prefixado nao aceita percentual de indexador');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'PRE-SEM-TAXA', 'pre', '2030-01-01')$$,
                 '23514', null, 'prefixado exige a taxa');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'PCT-ZERO', 'cdi', 0, '2030-01-01')$$,
                 '23514', null, 'percentual zero e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'PCT-ALTO', 'cdi', 1001, '2030-01-01')$$,
                 '23514', null, 'percentual acima de 1000 e recusado');
select throws_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, vencimento) values ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'PCT-NAN', 'cdi', 'NaN', '2030-01-01')$$,
                 '23514', null, 'NaN no percentual e recusado');
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo, emissor, indexador, percentual_indexador_pct, vencimento) values
  ('a1000000-0000-0000-0000-00000000000a', 'cdb', 'CDB-110', 'Banco Exemplo', 'cdi', 110, '2030-01-01')$$, 'CDB 110% do CDI e aceito');
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo, indexador, taxa_aa_pct, vencimento) values
  ('a1000000-0000-0000-0000-00000000000a', 'lci', 'LCI-PRE', 'pre', 10.5, '2028-06-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'lca', 'LCA-IPCA', 'ipca', 5.25, '2029-06-01'),
  ('a1000000-0000-0000-0000-00000000000a', 'tesouro', 'Tesouro IPCA+ 2035', 'ipca', 6.2, '2035-05-15')$$,
  'LCI prefixada, LCA IPCA+ e Tesouro IPCA+ sao aceitos');

-- ===== operacao: valores e tipos =====
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 0, 10)$$,
  '23514', null, 'quantidade zero e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', -5, 10)$$,
  '23514', null, 'quantidade negativa e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 'NaN', 10)$$,
  '23514', null, 'quantidade NaN e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1, 'NaN')$$,
  '23514', null, 'preco NaN e recusado');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1, -1)$$,
  '23514', null, 'preco negativo e recusado');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1e15, 1)$$,
  '23514', null, 'quantidade acima do limite e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario, valor)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1, 1, 1)$$,
  '23514', null, 'quantidade e valor juntos sao recusados');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 100)$$,
  '23514', null, 'compra exige quantidade e preco');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario, taxas)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1, 1, -1)$$,
  '23514', null, 'taxas negativas sao recusadas');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario, hash_linha)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 1, 1, 'abc')$$,
  '23514', null, 'hash_linha fora do formato SHA-256 e recusado');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', current_date + 5, 1, 1)$$,
  'RB002', null, 'H-05.8: data futura e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '1999-12-31', 1, 1)$$,
  '23514', null, 'data anterior a 2000 e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('CDB-110'), 'compra', '2026-03-02', 1, 1)$$,
  'RB002', null, 'CDB so aceita aplicacao e resgate');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'aplicacao', '2026-03-02', 100)$$,
  'RB002', null, 'acao so aceita compra e venda');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('CDB-110'), 'aplicacao', '2026-03-02', 10000.55)$$,
  'aplicacao em CDB por valor e aceita');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('Tesouro IPCA+ 2035'), 'compra', '2026-03-02', 0.5, 4000)$$,
  'Tesouro por quantidade e PU e aceito');

-- ===== H-05.1 e H-05.2: preco medio, venda parcial, resultado realizado =====
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario) values
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-02', 100, 10.00),
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'compra', '2026-03-03', 50, 13.00)$$,
  'H-05.1: 100 a R$ 10,00 e 50 a R$ 13,00');
select results_eq($$select quantidade, preco_medio, custo from public.posicoes_carteira('2026-03-09') where codigo = 'PETR4'$$,
                  $$values (150::numeric, 11::numeric, 1650::numeric)$$, 'H-05.1: 150 a preco medio de R$ 11,00 (custo 1650,00)');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'venda', '2026-03-10', 151, 15)$$,
  'RB001', null, 'H-05.2: venda acima da quantidade e recusada');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'venda', '2026-03-10', 60, 15)$$,
  'H-05.2: venda parcial de 60 das 150');
select results_eq($$select quantidade, preco_medio, custo, resultado_realizado from public.posicoes_carteira('2026-03-31') where codigo = 'PETR4'$$,
                  $$values (90::numeric, 11::numeric, 990::numeric, 240::numeric)$$,
                  'H-05.2: sobram 90 a preco medio R$ 11,00; resultado realizado R$ 240,00');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'venda', '2026-03-11', 91, 15)$$,
  'RB001', null, 'venda de 91 com 90 em carteira e recusada');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), 'venda', '2026-03-01', 1, 15)$$,
  'RB001', null, 'venda anterior a primeira compra deixaria saldo negativo');
select throws_ok($$delete from public.operacao where quantidade = 100 and tipo = 'compra'$$,
                 'RB001', null, 'apagar a compra que sustenta a venda e recusado');
select lives_ok($$delete from public.operacao where tipo = 'venda'$$, 'apagar a venda e permitido');
select is((select quantidade from public.posicoes_carteira('2026-03-31') where codigo = 'PETR4'), 150::numeric,
          'apos apagar a venda, a posicao volta a 150');

-- custos: compra 100 a 10 + R$ 5,00; venda de 40 a 12 - R$ 2,00
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'ITUB4')$$, 'ITUB4 cadastrado');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario, taxas) values
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('ITUB4'), 'compra', '2026-03-02', 100, 10, 5.00),
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('ITUB4'), 'venda', '2026-03-05', 40, 12, 2.00)$$,
  'compra e venda com taxas');
select results_eq($$select quantidade, preco_medio, custo, resultado_realizado from public.posicoes_carteira('2026-03-31') where codigo = 'ITUB4'$$,
                  $$values (60::numeric, 10.05::numeric, 603::numeric, 76::numeric)$$,
                  'taxas entram no custo (1005,00 -> pm 10,05); venda liquida 478,00 - custo baixado 402,00 = 76,00');
-- mesmo dia: compra antes da venda vale; venda sozinha nao
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3')$$, 'VALE3 cadastrado');
select throws_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('VALE3'), 'venda', '2026-03-04', 10, 1)$$,
  'RB001', null, 'venda sem saldo e recusada');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario) values
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('VALE3'), 'compra', '2026-03-04', 10, 1),
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('VALE3'), 'venda', '2026-03-04', 10, 2)$$,
  'compra e venda do mesmo dia (na mesma instrucao) sao aceitas');
select is((select encerrada from public.posicoes_carteira('2026-03-31') where codigo = 'VALE3'), true, 'posicao zerada fica encerrada');
select is((select resultado_realizado from public.posicoes_carteira('2026-03-31') where codigo = 'VALE3'), 10::numeric,
          'resultado realizado da posicao encerrada (10 x (2 - 1))');

-- ===== H-05.7: aritmetica decimal (0,1 + 0,2 = 0,30 exato) =====
select lives_ok($$insert into public.instrumento (membro_id, classe, codigo) values
  ('a1000000-0000-0000-0000-00000000000a', 'outro', 'DEC-A'), ('a1000000-0000-0000-0000-00000000000a', 'outro', 'DEC-B')$$, 'ativos de teste decimal');
select lives_ok($$insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario) values
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('DEC-A'), 'compra', '2026-03-02', 1, 0.1),
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('DEC-B'), 'compra', '2026-03-02', 1, 0.2)$$, 'compras 0,1 e 0,2');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco) values
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('DEC-A'), '2026-03-03', 0.1),
  ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('DEC-B'), '2026-03-03', 0.2)$$, 'precos manuais 0,1 e 0,2');
select is((select valor_atual::text from public.resumo_carteira('2026-03-04', 365) where classe = 'outro'), '0.30',
          'H-05.7: 0,1 + 0,2 = 0,30 exato nos totais (numeric)');
select is((select pg_typeof(valor_atual)::text from public.resumo_carteira('2026-03-04') where total), 'numeric', 'totais saem em numeric, nunca em ponto flutuante');

-- ===== preco_manual =====
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), '2026-03-03', -1)$$, '23514', null, 'preco negativo e recusado');
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), '2026-03-03', 'NaN')$$, '23514', null, 'preco NaN e recusado');
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('CDB-110'), '2026-03-03', 100)$$, 'RB002', null, 'renda fixa nao aceita preco manual');
select throws_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), current_date + 3, 10)$$, 'RB002', null, 'preco com data futura e recusado');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), '2026-03-20', 12.34)
  on conflict (instrumento_id, data_preco) do update set preco = excluded.preco$$, 'preco manual novo (upsert)');
select lives_ok($$insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  values ('a1000000-0000-0000-0000-00000000000a', pg_temp.id_de('PETR4'), '2026-03-20', 12.50)
  on conflict (instrumento_id, data_preco) do update set preco = excluded.preco$$, 'o mesmo dia atualiza o preco (upsert)');
select results_eq($$select valor_atual, fonte_valor, data_valor from public.posicoes_carteira('2026-03-31') where codigo = 'PETR4'$$,
                  $$values (1875::numeric, 'preco_manual', date '2026-03-20')$$, 'valor = 150 x R$ 12,50 = 1875,00, com a data do preco');

-- ===== mapeamento_csv =====
select throws_ok($$insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento) values ('a1000000-0000-0000-0000-00000000000a', repeat('a', 64), '[1]')$$,
                 '23514', null, 'mapeamento precisa ser um objeto');
select throws_ok($$insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento) values ('a1000000-0000-0000-0000-00000000000a', repeat('a', 64),
                   jsonb_build_object('k', repeat('x', 5000)))$$, '23514', null, 'mapeamento acima de 4 KB e recusado');
select lives_ok($$insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento) values ('a1000000-0000-0000-0000-00000000000a', repeat('a', 64), '{"data":"Data"}')
                  on conflict (membro_id, layout_hash) do update set mapeamento = excluded.mapeamento, atualizado_em = now()$$, 'mapeamento salvo (upsert por layout)');
reset role;

-- ===== FKs compostas: operacao, preco e lote so apontam para linhas do MESMO membro =====
select is(
  (select count(*) from pg_constraint c
    where c.contype = 'f' and c.conname in ('operacao_instrumento_fk', 'preco_manual_instrumento_fk', 'operacao_importacao_fk')
      and array_length(c.conkey, 1) = 2 and c.confdeltype = 'c'),
  3::bigint, 'FKs compostas (id, membro_id) com cascata em operacao, preco_manual e lote');

select * from finish();
rollback;
