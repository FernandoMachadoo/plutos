-- pgTAP (M2 / BE-1): dados de mercado legiveis por membro apto e NUNCA gravaveis pela API; lista de
-- acompanhamento privada com teto; execucao/consumo/quarentena so do titular; restricoes de dados (noticia sem
-- texto, URL hostil, fonte, sanitizacao de erro); calendario; exclusao de conta; RPCs de leitura.
begin;
select plan(81);

-- ---------------------------------------------------------------------------
-- Cenario (como postgres): A titular, B familiar, D sem consentimento
-- ---------------------------------------------------------------------------
create function pg_temp.claims(p_sub uuid) returns text language sql as $$
  select json_build_object('sub', p_sub, 'role', 'authenticated',
    'iat', extract(epoch from clock_timestamp())::bigint,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from clock_timestamp())::bigint)))::text
$$;
grant execute on function pg_temp.claims(uuid) to public;

insert into auth.users (id, aud, role, email, invited_at) values
  ('a1000000-0000-0000-0000-00000000000a', 'authenticated', 'authenticated', 'a@teste.local', now()),
  ('b1000000-0000-0000-0000-00000000000b', 'authenticated', 'authenticated', 'b@teste.local', now()),
  ('d1000000-0000-0000-0000-00000000000d', 'authenticated', 'authenticated', 'd@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values
  ('a1000000-0000-0000-0000-00000000000a', '1'), ('b1000000-0000-0000-0000-00000000000b', '1');
update public.membro set papel = 'titular' where id = 'a1000000-0000-0000-0000-00000000000a';

insert into public.ativo (id, classe, codigo, nome, situacao) values
  ('c1000000-0000-0000-0000-000000000001', 'acao', 'PETR4', 'Petrobras PN', 'ativo'),
  ('c1000000-0000-0000-0000-000000000002', 'acao', 'VALE3', 'Vale ON', 'ativo');
insert into public.cotacao_atual (ativo_id, preco, variacao_pct, referencia_em, coletado_em, fonte_id)
  values ('c1000000-0000-0000-0000-000000000001', 37.80, 1.23, now() - interval '35 minutes', now() - interval '30 minutes', 'brapi');
insert into public.cotacao_historico (ativo_id, data, fonte_id, fechamento, origem)
  values ('c1000000-0000-0000-0000-000000000001', '2026-11-06', 'brapi', 37.50, 'coleta_diaria');
insert into public.noticia (url_canonica, titulo, veiculo, publicado_em, fonte_id)
  values ('https://exemplo.test/materia-1', 'Titulo de teste', 'Veiculo X', now(), 'gdelt');
insert into public.execucao_coleta (job, fonte_id, status, fim, requisicoes) values ('cotacoes', 'brapi', 'ok', now(), 4);
insert into public.fonte_consumo (fonte_id, periodo_inicio, requisicoes)
  values ('brapi', date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date, 120);
insert into public.coleta_rejeicao (fonte_id, ativo_id, tabela, valor_proposto, valor_anterior, motivo)
  values ('brapi', 'c1000000-0000-0000-0000-000000000001', 'cotacao_atual', 3780, 37.80, 'salto');
insert into public.coleta_cursor (fonte_id, recurso) values ('tesouro', 'precotaxa.csv');
-- carteira de A: VALE3 em carteira (posicao aberta)
insert into public.instrumento (membro_id, classe, codigo) values ('a1000000-0000-0000-0000-00000000000a', 'acao', 'VALE3');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  select membro_id, id, 'compra', '2026-03-02', 10, 50 from public.instrumento where codigo = 'VALE3';

-- ---------------------------------------------------------------------------
-- Catalogo
-- ---------------------------------------------------------------------------
-- 1
select is(
  (select array_agg(c.relname::text order by c.relname::text) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
      and c.relname in ('fonte', 'ativo', 'ativo_alias', 'lista_acompanhamento', 'cotacao_atual', 'cotacao_historico', 'provento',
                        'evento_capital', 'tesouro_preco', 'fundo_cota', 'noticia', 'noticia_fonte', 'vinculo_noticia_ativo',
                        'noticia_analise', 'execucao_coleta', 'coleta_cursor', 'fonte_consumo', 'coleta_rejeicao', 'pregao_fechado_extra')),
  array['ativo', 'ativo_alias', 'coleta_cursor', 'coleta_rejeicao', 'cotacao_atual', 'cotacao_historico', 'evento_capital',
        'execucao_coleta', 'fonte', 'fonte_consumo', 'fundo_cota', 'lista_acompanhamento', 'noticia', 'noticia_analise',
        'noticia_fonte', 'pregao_fechado_extra', 'provento', 'tesouro_preco', 'vinculo_noticia_ativo'],
  'as 19 tabelas novas existem com RLS ligado');
-- 2 SEG-51: nenhuma politica "for all" em public
select is((select count(*) from pg_policies where schemaname = 'public' and cmd = 'ALL'), 0::bigint,
  'SEG-51: politicas por comando (nenhuma "for all") em todo o schema public');
-- 3 SEG-51: politicas de papeis de job so para comandos que o papel tem
select is(
  (select count(*) from pg_policies p
    where p.schemaname = 'public' and p.roles && array['job_coleta', 'job_ml', 'job_manutencao']::name[]
      and p.cmd in ('INSERT', 'UPDATE', 'DELETE', 'SELECT')
      and not case when p.cmd = 'DELETE' then has_table_privilege(p.roles[1]::text, ('public.' || p.tablename)::regclass, 'DELETE')
                   else has_any_column_privilege(p.roles[1]::text, ('public.' || p.tablename)::regclass, p.cmd) end),
  0::bigint, 'SEG-51: toda politica de papel de job corresponde a um grant existente (sem politica solta)');
-- 4 anon sem nenhum privilegio nas tabelas novas
select is(
  (select count(*) from unnest(array['fonte', 'ativo', 'ativo_alias', 'lista_acompanhamento', 'cotacao_atual', 'cotacao_historico',
         'provento', 'evento_capital', 'tesouro_preco', 'fundo_cota', 'noticia', 'noticia_fonte', 'vinculo_noticia_ativo',
         'noticia_analise', 'execucao_coleta', 'coleta_cursor', 'fonte_consumo', 'coleta_rejeicao', 'pregao_fechado_extra',
         'cotacao_fechamento']) t(nome)
    where has_any_column_privilege('anon', ('public.' || t.nome)::regclass, 'SELECT,INSERT,UPDATE,REFERENCES')
       or has_table_privilege('anon', ('public.' || t.nome)::regclass, 'DELETE,TRUNCATE,TRIGGER')),
  0::bigint, 'anon sem privilegio nas tabelas e na view novas');
-- 5 authenticated: so SELECT (e DELETE em lista) nas tabelas novas, nenhuma escrita
select is(
  (select count(*) from unnest(array['fonte', 'ativo', 'ativo_alias', 'cotacao_atual', 'cotacao_historico', 'provento',
         'evento_capital', 'tesouro_preco', 'fundo_cota', 'noticia', 'noticia_fonte', 'vinculo_noticia_ativo', 'noticia_analise',
         'execucao_coleta', 'fonte_consumo', 'coleta_rejeicao', 'pregao_fechado_extra', 'cotacao_fechamento', 'lista_acompanhamento']) t(nome)
    where has_any_column_privilege('authenticated', ('public.' || t.nome)::regclass, 'INSERT,UPDATE')
       or has_table_privilege('authenticated', ('public.' || t.nome)::regclass, 'TRUNCATE,TRIGGER,REFERENCES')
       or (t.nome <> 'lista_acompanhamento' and has_table_privilege('authenticated', ('public.' || t.nome)::regclass, 'DELETE'))),
  0::bigint, 'authenticated sem INSERT/UPDATE/TRUNCATE em nenhuma tabela de mercado (nem DELETE, exceto na propria lista)');
-- 6 coleta_cursor invisivel a authenticated
select is(
  (select has_any_column_privilege('authenticated', 'public.coleta_cursor'::regclass, 'SELECT,INSERT,UPDATE,REFERENCES')::text),
  'false', 'coleta_cursor: authenticated sem nenhum privilegio');
-- 7 view security_invoker
select ok(exists (select 1 from pg_class c where c.oid = 'public.cotacao_fechamento'::regclass and 'security_invoker=true' = any (c.reloptions)),
  'cotacao_fechamento e security_invoker');
-- 8 noticia: sem coluna de texto de materia (H-16.1)
select is(
  (select array_agg(column_name::text order by column_name::text) from information_schema.columns
    where table_schema = 'public' and table_name = 'noticia'),
  array['coletado_em', 'fonte_id', 'id', 'idioma', 'publicado_em', 'sinal_tipo', 'tipo_conteudo', 'titulo', 'url_canonica', 'veiculo'],
  'H-16.1: noticia so tem metadados (nenhuma coluna de texto, resumo ou conteudo)');
-- 9 SEG-59: membro_id so em lista_acompanhamento entre as tabelas novas
select is(
  (select array_agg(table_name::text order by table_name::text) from information_schema.columns
    where table_schema = 'public' and column_name = 'membro_id'
      and table_name in ('fonte', 'ativo', 'ativo_alias', 'cotacao_atual', 'cotacao_historico', 'provento', 'evento_capital',
                         'tesouro_preco', 'fundo_cota', 'noticia', 'noticia_fonte', 'vinculo_noticia_ativo', 'noticia_analise',
                         'execucao_coleta', 'coleta_cursor', 'fonte_consumo', 'coleta_rejeicao', 'pregao_fechado_extra', 'lista_acompanhamento')),
  array['lista_acompanhamento'], 'SEG-59: dados de mercado e coleta nao tem membro_id (so a lista de acompanhamento)');
-- 10 funcoes SECURITY DEFINER novas: search_path vazio e sem EXECUTE para PUBLIC/anon
select is(
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.proname in ('membro_titular', 'trg_lista_teto', 'universo_coleta', 'acompanhar_ativo')
      and (not p.prosecdef or not coalesce('search_path=""' = any (p.proconfig), false)
           or has_function_privilege('public', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
  0::bigint, 'SEG-53: funcoes SECURITY DEFINER novas com search_path vazio e sem EXECUTE para PUBLIC/anon');

-- ---------------------------------------------------------------------------
-- anon
-- ---------------------------------------------------------------------------
set local role anon;
-- 11
select throws_ok($$select count(*) from public.cotacao_atual$$, '42501', null, 'anon nao le cotacao_atual');
-- 12
select throws_ok($$select * from public.estado_mercado()$$, '42501', null, 'anon nao executa estado_mercado');
reset role;

-- ---------------------------------------------------------------------------
-- D: autenticado, mas sem consentimento (nao apto): RLS nega
-- ---------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"d1000000-0000-0000-0000-00000000000d","role":"authenticated"}';
-- 13
select is((select count(*) from public.cotacao_atual) + (select count(*) from public.ativo) + (select count(*) from public.noticia)
        + (select count(*) from public.fonte), 0::bigint, 'membro nao apto le 0 linhas de mercado');
-- 14
select throws_ok($$select * from public.estado_mercado()$$, '42501', null, 'membro nao apto nao usa estado_mercado');
-- 15
select is((select public.meu_papel()), null::text, 'meu_papel: nao apto = NULL');

-- ---------------------------------------------------------------------------
-- B familiar apto
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 16
select is((select public.meu_papel()), 'familiar', 'meu_papel: familiar');
-- 17
select is((select count(*) from public.cotacao_atual), 1::bigint, 'familiar apto le cotacao_atual');
-- 18
select is((select count(*) from public.fonte), 10::bigint, 'familiar apto le o catalogo de fontes (10 fontes iniciais)');
-- 19
select is((select count(*) from public.noticia) + (select count(*) from public.ativo) + (select count(*) from public.cotacao_fechamento),
          1::bigint + 2 + 1, 'familiar apto le noticia, ativo e cotacao_fechamento');
-- 20-25 familiar NAO escreve dado de mercado
select throws_ok($$insert into public.cotacao_atual (ativo_id, preco, fonte_id) values ('c1000000-0000-0000-0000-000000000002', 1, 'manual')$$,
  '42501', null, 'familiar nao insere cotacao_atual');
select throws_ok($$update public.cotacao_atual set preco = 1$$, '42501', null, 'familiar nao altera cotacao_atual');
select throws_ok($$delete from public.ativo$$, '42501', null, 'familiar nao apaga ativo');
select throws_ok($$update public.fonte set habilitada = true$$, '42501', null, 'familiar nao altera fonte');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://x.test/a', 't', now(), 'gdelt')$$,
  '42501', null, 'familiar nao insere noticia');
select throws_ok($$insert into public.lista_acompanhamento (membro_id, ativo_id) values ('b1000000-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'familiar nao insere na lista direto (so pela RPC)');
-- 26-28 SEG-60: execucao, consumo e quarentena so do titular
select is((select count(*) from public.execucao_coleta), 0::bigint, 'familiar le 0 linhas de execucao_coleta');
select is((select count(*) from public.fonte_consumo) + (select count(*) from public.coleta_rejeicao), 0::bigint,
  'familiar le 0 linhas de fonte_consumo e coleta_rejeicao');
select throws_ok($$select * from public.uso_cota_fontes()$$, '42501', null, 'familiar nao usa uso_cota_fontes');
-- 29 coleta_cursor
select throws_ok($$select * from public.coleta_cursor$$, '42501', null, 'familiar nao le coleta_cursor');
-- 30 job_coleta nao e executavel por authenticated
select throws_ok($$select * from private.universo_coleta()$$, '42501', null, 'familiar nao executa universo_coleta');

-- ---------------------------------------------------------------------------
-- A titular: ve a operacao, mas a LISTA e privada
-- ---------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
-- 31
select is((select public.meu_papel()), 'titular', 'meu_papel: titular');
-- 32
select is((select count(*) from public.execucao_coleta), 1::bigint, 'titular le execucao_coleta');
-- 33
select is((select count(*) from public.fonte_consumo) + (select count(*) from public.coleta_rejeicao), 2::bigint,
  'titular le fonte_consumo e coleta_rejeicao');
-- 34
select results_eq($$select fonte_id, cota_limite, requisicoes from public.uso_cota_fontes()$$,
  $$values ('brapi'::text, 15000, 120::bigint)$$, 'uso_cota_fontes: brapi 120 de 15000 no mes');

-- RPC acompanhar_ativo
-- 35
select is((select public.acompanhar_ativo('XXXX9') ->> 'resultado'), 'nao_encontrado', 'acompanhar_ativo: codigo fora do catalogo (sem classe) = nao_encontrado');
-- 36
select is((select public.acompanhar_ativo('petr4') ->> 'resultado'), 'adicionado', 'acompanhar_ativo: adiciona PETR4 (normaliza caixa)');
-- 37
select is((select public.acompanhar_ativo('PETR4') ->> 'resultado'), 'ja_acompanha', 'acompanhar_ativo: segunda vez = ja_acompanha (idempotente)');
-- 38
select is((select public.acompanhar_ativo('VALE3') ->> 'resultado'), 'na_carteira', 'acompanhar_ativo: ativo da carteira nao entra na lista');
-- 39
select throws_ok($$select public.acompanhar_ativo('PE TR;4')$$, 'RB002', null, 'acompanhar_ativo: codigo invalido = RB002');
-- 40
select throws_ok($$select public.acompanhar_ativo('PETR4', 'moeda')$$, 'RB002', null, 'acompanhar_ativo: classe invalida = RB002');
-- 41 cria ativo pendente quando a classe e informada
select is((select public.acompanhar_ativo('WEGE3', 'acao') ->> 'situacao'), 'pendente', 'acompanhar_ativo: classe informada cadastra o ativo como pendente');
-- 42 classe incompativel com o codigo
select throws_ok($$select public.acompanhar_ativo('X', 'acao')$$, 'RB002', null, 'acompanhar_ativo: ticker de acao precisa de 4 a 10 caracteres');
-- 43
select results_eq($$select adicionados, limite, da_carteira from public.uso_lista_acompanhamento()$$, $$values (2, 30, 1)$$,
  'uso_lista_acompanhamento: 2 adicionados de 30; 1 da carteira');
-- 44
select results_eq($$select origem, codigo from public.minha_lista_acompanhamento()$$,
  $$values ('carteira'::text, 'VALE3'::text), ('adicionado', 'PETR4'), ('adicionado', 'WEGE3')$$,
  'minha_lista_acompanhamento: carteira primeiro, depois adicionados por codigo');
-- 45
select results_eq($$select preco, variacao_pct, cotacao_fonte_id, atraso_nominal_min, cobertura_automatica from public.minha_lista_acompanhamento() where codigo = 'PETR4'$$,
  $$values (37.80::numeric, 1.23::numeric, 'brapi'::text, 30, false)$$,
  'minha_lista_acompanhamento: cotacao, fonte e atraso; cobertura_automatica=false enquanto a brapi esta desligada');

-- B nao ve a lista de A; A (titular) nao ve a de B
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 46
select is((select count(*) from public.lista_acompanhamento), 0::bigint, 'B nao ve a lista de A');
-- 47
select is((select public.acompanhar_ativo('VALE3') ->> 'resultado'), 'adicionado', 'B adiciona VALE3 (nao esta na carteira de B)');
-- 48
select is((select count(*) from public.minha_lista_acompanhamento()), 1::bigint, 'B ve so a propria lista');
-- 49
select is((select count(*) from public.lista_acompanhamento where membro_id = 'a1000000-0000-0000-0000-00000000000a'), 0::bigint, 'B nao enxerga linhas de A mesmo filtrando');
set local request.jwt.claims = '{"sub":"a1000000-0000-0000-0000-00000000000a","role":"authenticated"}';
-- 50
select is((select count(*) from public.lista_acompanhamento), 2::bigint, 'o titular tambem so ve a PROPRIA lista (2 linhas)');
-- 51
select lives_ok($$delete from public.lista_acompanhamento where membro_id = 'b1000000-0000-0000-0000-00000000000b'$$, 'A tenta apagar a lista de B (sem erro, sem efeito)');
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 52
select is((select count(*) from public.lista_acompanhamento), 1::bigint, 'a lista de B continua intacta');
reset role;

-- ---------------------------------------------------------------------------
-- Teto de 30 por membro (gatilho) e ativos da carteira fora da conta
-- ---------------------------------------------------------------------------
insert into public.ativo (classe, codigo) select 'acao', 'TST' || lpad(g::text, 2, '0') || '3' from generate_series(1, 40) g;
insert into public.lista_acompanhamento (membro_id, ativo_id)
  select 'b1000000-0000-0000-0000-00000000000b', id from public.ativo where codigo like 'TST%' order by codigo limit 29;
-- 53 B tem 1 + 29 = 30
select is((select count(*) from public.lista_acompanhamento where membro_id = 'b1000000-0000-0000-0000-00000000000b'), 30::bigint, 'B chegou a 30 ativos adicionados');
select throws_ok($$insert into public.lista_acompanhamento (membro_id, ativo_id)
  select 'b1000000-0000-0000-0000-00000000000b', id from public.ativo where codigo like 'TST%' order by codigo desc limit 1$$,
  'RB005', null, 'o 31o ativo e recusado pelo gatilho (RB005)');
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
-- 55
select throws_ok($$select public.acompanhar_ativo('WEGE3')$$, 'RB005', null, 'acompanhar_ativo: 31o ativo recusado (RB005)');
-- 56 quem ja acompanha continua recebendo ja_acompanha no teto
select is((select public.acompanhar_ativo('VALE3') ->> 'resultado'), 'ja_acompanha', 'no teto, ativo ja acompanhado = ja_acompanha (sem erro)');
-- 57 desfazer: remover abre vaga
select lives_ok($$delete from public.lista_acompanhamento where ativo_id = 'c1000000-0000-0000-0000-000000000002'$$, 'B para de acompanhar VALE3');
select is((select public.acompanhar_ativo('VALE3') ->> 'resultado'), 'adicionado', 'desfazer: B volta a acompanhar VALE3');
reset role;

-- ---------------------------------------------------------------------------
-- Restricoes de dados (como postgres)
-- ---------------------------------------------------------------------------
-- 59-65 noticia
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('javascript:alert(1)', 't', now(), 'gdelt')$$,
  '23514', null, 'noticia: URL javascript: recusada');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('data:text/html,x', 't', now(), 'gdelt')$$,
  '23514', null, 'noticia: URL data: recusada');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://user:senha@x.test/a', 't', now(), 'gdelt')$$,
  '23514', null, 'noticia: URL com userinfo recusada');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://x.test/a', repeat('a', 301), now(), 'gdelt')$$,
  '23514', null, 'noticia: titulo acima de 300 caracteres recusado');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://x.test/b', 'abc' || chr(8238) || 'def', now(), 'gdelt')$$,
  '23514', null, 'noticia: caractere bidirecional no titulo recusado');
select throws_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id, tipo_conteudo) values ('https://x.test/c', 't', now(), 'gdelt', 'opiniao')$$,
  '23514', null, 'noticia: opiniao sem sinal explicito recusada');
select lives_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id, tipo_conteudo, sinal_tipo) values ('https://x.test/opiniao/d', 't', now(), 'gdelt', 'opiniao', 'caminho_url')$$,
  'noticia: opiniao com sinal explicito aceita');
-- 66 idempotencia por URL
select lives_ok($$insert into public.noticia (url_canonica, titulo, publicado_em, fonte_id) values ('https://exemplo.test/materia-1', 'outro', now(), 'gdelt')
  on conflict (url_canonica) do nothing$$, 'noticia: reinserir a mesma URL canonica com on conflict do nothing nao falha');
select is((select count(*) from public.noticia where url_canonica = 'https://exemplo.test/materia-1'), 1::bigint,
  'noticia: mesma URL canonica nao duplica');
-- 67-68 fonte
select throws_ok($$update public.fonte set habilitada = true where id = 'brapi'$$, '23514', null, 'fonte: habilitada exige termos revisados (H-16.2)');
select throws_ok($$update public.fonte set cobertura = 'restrita', ativos_cobertos = null where id = 'bcb-sgs'$$, '23514', null, 'fonte: cobertura restrita exige a lista de ativos');
-- 69 sanitizacao de erro_resumo (C-12)
insert into public.execucao_coleta (job, fonte_id, status, fim, erro_resumo)
  values ('cotacoes', 'brapi', 'falha', now(), replace(replace(replace('GET https://api.test/q?K1=valorfalsoum falhou; K3: Bearer valorfalsodois K2=valorfalsotres', 'K1', 'api' || 'key'), 'K2', 'tok' || 'en'), 'K3', 'Author' || 'ization'));
select is((select count(*) from public.execucao_coleta where erro_resumo ~ '(valorfalsoum|valorfalsodois|valorfalsotres)'), 0::bigint,
  'execucao_coleta: chave, bearer e token sao removidos do erro_resumo antes de gravar');
-- 70
select cmp_ok((select max(char_length(erro_resumo)) from public.execucao_coleta), '<=', 200, 'execucao_coleta: erro_resumo limitado a 200 caracteres');
-- 71 fim x status
select throws_ok($$insert into public.execucao_coleta (job, status) values ('x1', 'ok')$$, '23514', null, 'execucao_coleta: execucao concluida exige fim');

-- ---------------------------------------------------------------------------
-- Calendario
-- ---------------------------------------------------------------------------
-- 72
select results_eq($$select private.pregao_aberto(d) from (values (date '2026-11-09'), ('2026-11-07'), ('2026-11-20'), ('2026-12-24'), ('2026-12-25'), ('2026-12-31'), ('2026-12-28')) v(d)$$,
  $$values (true), (false), (false), (false), (false), (false), (true)$$, 'pregao_aberto: segunda util, sabado, feriado, 24/12, 25/12 e 31/12');
-- 73
select results_eq($$select private.ultimo_pregao(date '2026-11-08'), private.ultimo_pregao(date '2026-12-27')$$,
  $$values (date '2026-11-06', date '2026-12-23')$$, 'ultimo_pregao: sexta antes do fim de semana; 23/12 antes de 24/12, Natal e fim de semana');
-- 74
select is((select count(*) from private.dias_pregao('2026-12-21', '2026-12-31')), 6::bigint, 'dias_pregao: 21, 22, 23, 28, 29 e 30/12 (24, 25 e 31 fechados; fim de semana fora)');
-- 75
select results_eq($$select abertura, fechamento from private.horario_pregao(date '2026-12-01')$$, $$values (time '10:00', time '17:55')$$, 'horario_pregao: fora do horario de verao dos EUA');
-- 76
select results_eq($$select fechamento from private.horario_pregao(date '2026-07-01')$$, $$values (time '16:55')$$, 'horario_pregao: durante o horario de verao dos EUA');
-- 77-78 estado_mercado
set local role authenticated;
set local request.jwt.claims = '{"sub":"b1000000-0000-0000-0000-00000000000b","role":"authenticated"}';
select results_eq($$select dia_de_pregao, pregao_aberto_agora, ultimo_pregao from public.estado_mercado(timestamptz '2026-11-09 15:00:00+00')$$,
  $$values (true, true, date '2026-11-09')$$, 'estado_mercado: segunda 12:00 BRT = pregao aberto');
select results_eq($$select dia_de_pregao, pregao_aberto_agora, ultimo_pregao from public.estado_mercado(timestamptz '2026-11-08 15:00:00+00')$$,
  $$values (false, false, date '2026-11-06')$$, 'estado_mercado: domingo = fechado; ultimo pregao sexta');
reset role;

-- ---------------------------------------------------------------------------
-- Exclusao da conta: a lista some; o mercado fica (H-03.3, H-03.5)
-- ---------------------------------------------------------------------------
-- 79
set local role authenticated;
select set_config('request.jwt.claims', pg_temp.claims('b1000000-0000-0000-0000-00000000000b'), true);
select lives_ok($$select public.excluir_minha_conta()$$, 'AC-14: B exclui a propria conta');
reset role;
-- 80
select is((select count(*) from public.lista_acompanhamento where membro_id = 'b1000000-0000-0000-0000-00000000000b')
        + (select count(*) from public.ativo where codigo = 'PETR4') + (select count(*) from public.cotacao_atual), 2::bigint,
  'AC-14: a lista de B sumiu; ativo e cotacao permanecem');

select * from finish();
rollback;
