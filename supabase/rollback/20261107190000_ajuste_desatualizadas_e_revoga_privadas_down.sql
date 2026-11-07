-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261107190000_ajuste_desatualizadas_e_revoga_privadas.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES dos rollbacks das migracoes anteriores.
-- Restaura posicoes_carteira da migracao 20261107140000 (renda fixa estimada conta como desatualizada)
-- e remove os comentarios. Grants nao foram alterados pela migracao, entao nada a restaurar.

create or replace function public.posicoes_carteira(
  p_data date default (now() at time zone 'America/Sao_Paulo')::date,
  p_dias_atualidade integer default 7)
returns table (
  instrumento_id uuid, classe text, codigo text, nome text, quantidade numeric, preco_medio numeric,
  custo numeric, resultado_realizado numeric, valor_atual numeric, resultado numeric, resultado_pct numeric,
  fonte_valor text, data_valor date, desatualizada boolean, estimativa boolean, vencido boolean, encerrada boolean)
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive base as (
    select o.instrumento_id, o.tipo, o.quantidade::numeric as q, o.preco_unitario::numeric as p, o.taxas::numeric as t,
           row_number() over (partition by o.instrumento_id order by o.data_operacao, (o.tipo = 'venda'), o.id) as n
      from public.operacao o
      join public.instrumento i on i.id = o.instrumento_id and i.membro_id = o.membro_id
     where o.data_operacao <= p_data and i.classe in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'outro')
  ), acc as (
    select b.instrumento_id, b.n,
           (case when b.tipo = 'compra' then b.q else -b.q end)::numeric as qtd,
           (case when b.tipo = 'compra' then b.q * b.p + b.t else 0 end)::numeric as custo,
           0::numeric as realizado
      from base b where b.n = 1
    union all
    select b.instrumento_id, b.n,
           (a.qtd + case when b.tipo = 'compra' then b.q else -b.q end)::numeric,
           (case when b.tipo = 'compra' then a.custo + b.q * b.p + b.t
                 when a.qtd <= 0 or a.qtd - b.q <= 0 then 0
                 else a.custo * (a.qtd - b.q) / a.qtd end)::numeric,
           (a.realizado + case when b.tipo = 'venda' and a.qtd > 0
                               then (b.q * b.p - b.t) - a.custo * b.q / a.qtd else 0 end)::numeric
      from acc a join base b on b.instrumento_id = a.instrumento_id and b.n = a.n + 1
  ), fim_rv as (
    select distinct on (a.instrumento_id) a.instrumento_id, a.qtd, a.custo, a.realizado
      from acc a order by a.instrumento_id, a.n desc
  ), rv as (
    select i.id as instrumento_id, i.classe, i.codigo, i.nome,
           f.qtd as quantidade,
           case when f.qtd > 0 then round(f.custo / f.qtd, 6) end as preco_medio,
           round(f.custo, 2) as custo,
           round(f.realizado, 2) as resultado_realizado,
           case when f.qtd <= 0 then 0::numeric
                when pm.preco is not null then round(f.qtd * pm.preco, 2) end as valor_atual,
           case when f.qtd <= 0 then 'encerrada'
                when pm.preco is not null then 'preco_manual' else 'sem_preco' end as fonte_valor,
           pm.data_preco as data_valor,
           case when f.qtd <= 0 then false
                else pm.data_preco is null or pm.data_preco < p_data - p_dias_atualidade end as desatualizada,
           false as estimativa, false as vencido, (f.qtd <= 0) as encerrada
      from fim_rv f
      join public.instrumento i on i.id = f.instrumento_id
      left join lateral (
        select m.preco, m.data_preco from public.preco_manual m
         where m.instrumento_id = i.id and m.data_preco <= p_data
         order by m.data_preco desc limit 1) pm on true
  ), rf as (
    select i.id as instrumento_id, i.classe, i.codigo, i.nome,
           null::numeric as quantidade, null::numeric as preco_medio,
           v.principal_liquido as custo, null::numeric as resultado_realizado,
           case when v.principal_liquido <= 0 then 0::numeric else v.valor_bruto end as valor_atual,
           case when v.principal_liquido <= 0 then 'encerrada' else 'curva' end as fonte_valor,
           v.data_calculo as data_valor,
           (v.principal_liquido > 0 and v.estimativa) as desatualizada,
           v.estimativa, v.vencido, (v.principal_liquido <= 0) as encerrada
      from public.instrumento i
      cross join lateral public.valor_renda_fixa(i.id, p_data) v
     where i.classe in ('tesouro', 'cdb', 'lci', 'lca')
       and exists (select 1 from public.operacao x where x.instrumento_id = i.id and x.data_operacao <= p_data)
  ), todas as (
    select * from rv union all select * from rf
  )
  select t.instrumento_id, t.classe, t.codigo, t.nome, t.quantidade, t.preco_medio, t.custo,
         t.resultado_realizado, t.valor_atual,
         case when t.valor_atual is not null then t.valor_atual - t.custo end,
         case when t.valor_atual is not null and t.custo > 0
              then round((t.valor_atual - t.custo) / t.custo * 100, 4) end,
         t.fonte_valor, t.data_valor, t.desatualizada, t.estimativa, t.vencido, t.encerrada
    from todas t
   order by t.classe, t.codigo
$$;

comment on function public.posicoes_carteira(date, integer) is null;
comment on function private.teto_excedido(uuid) is null;
comment on function private.travar_instrumentos(uuid[]) is null;
