-- Executa, no banco LOCAL e dentro de uma transacao que SEMPRE termina em ROLLBACK, os casos de renda fixa
-- com as series reais carregadas em public.serie_indice (scripts/carregar-series-bcb.mjs). Nada e gravado.
-- Uso: docker exec -i supabase_db_plutos psql -U supabase_admin -d postgres -X -q -At -F '|' -f - < scripts/verificar-renda-fixa-series-reais.sql
-- Saida: caso|valor_bruto|estimativa|dados_ate|vencido|data_calculo   (comparar com scripts/oraculo-renda-fixa-series.py)
begin;

insert into auth.users (id, aud, role, email, invited_at)
  values ('c1000000-0000-0000-0000-00000000000c', 'authenticated', 'authenticated', 'serie-real@teste.local', now());
insert into public.consentimento (membro_id, versao_termo) values ('c1000000-0000-0000-0000-00000000000c', '1');

insert into public.instrumento (membro_id, classe, codigo, emissor, indexador, percentual_indexador_pct, taxa_aa_pct, vencimento) values
  ('c1000000-0000-0000-0000-00000000000c', 'cdb', 'C1', 'Banco A', 'cdi', 110, null, '2030-01-01'),
  ('c1000000-0000-0000-0000-00000000000c', 'cdb', 'C2', 'Banco A', 'pre', null, 12, '2030-01-01'),
  ('c1000000-0000-0000-0000-00000000000c', 'tesouro', 'C3', null, 'ipca', null, 6, '2035-05-15'),
  ('c1000000-0000-0000-0000-00000000000c', 'lci', 'C4', 'Banco B', 'pre', null, 10, '2030-01-01'),
  ('c1000000-0000-0000-0000-00000000000c', 'cdb', 'C5', 'Banco C', 'pre', null, 10, '2026-03-02'),
  ('c1000000-0000-0000-0000-00000000000c', 'cdb', 'X1', 'Banco A', 'cdi', 110, null, '2030-01-01'),
  ('c1000000-0000-0000-0000-00000000000c', 'tesouro', 'X3', null, 'selic', 100, null, '2030-01-01'),
  ('c1000000-0000-0000-0000-00000000000c', 'tesouro', 'X4', null, 'ipca', null, 6, '2035-05-15');
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor)
  select 'c1000000-0000-0000-0000-00000000000c', i.id, 'aplicacao', d.dt::date, d.v
    from (values ('C1', '2026-03-02', 10000), ('C2', '2026-03-02', 10000), ('C3', '2026-03-02', 10000),
                 ('C4', '2026-03-30', 20000), ('C5', '2026-01-02', 10000), ('X1', '2026-03-02', 10000),
                 ('X3', '2026-03-02', 10000), ('X4', '2026-03-02', 10000)) d(cod, dt, v)
    join public.instrumento i on i.codigo = d.cod;

set local role authenticated;
set local request.jwt.claims = '{"sub":"c1000000-0000-0000-0000-00000000000c","role":"authenticated"}';

select c.caso, r.valor_bruto, r.estimativa, r.dados_ate, r.vencido, r.data_calculo
  from (values ('C1', 'C1', '2026-03-09'), ('C2', 'C2', '2026-03-30'), ('C3', 'C3', '2026-04-01'),
               ('C4', 'C4', '2026-04-06'), ('C5', 'C5', '2026-06-01'),
               ('X1a', 'X1', '2026-11-05'), ('X1b', 'X1', '2026-11-09'),
               ('X3', 'X3', '2026-11-06'), ('X4a', 'X4', '2026-09-15'), ('X4b', 'X4', '2026-11-07')) c(caso, cod, dt)
  cross join lateral public.valor_renda_fixa((select id from public.instrumento where codigo = c.cod), c.dt::date) r
 order by c.caso;

rollback;
