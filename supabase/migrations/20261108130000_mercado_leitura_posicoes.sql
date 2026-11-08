-- PLUTOS - Migracao 9: leitura de mercado para a UI e carteira com cotacao (T-0006 / BE-1 + BE-3).
-- 1. posicoes_carteira passa a usar a COTACAO MAIS RECENTE entre cotacao_atual e preco_manual
--    (novo fonte_valor 'cotacao'; colunas novas no fim, todas nulas quando vale o preco informado).
--    resumo_carteira nao muda (le posicoes_carteira).
-- 2. RPCs de leitura/escrita controlada da UI do M2 (docs/design/m2-telas-mercado.md, secoes 4, 5, 6 e 8).
--    Todas: schema public, search_path vazio, EXECUTE so para authenticated, exigem membro apto.
-- Nao edita migracoes anteriores. Reversao (somente local): supabase/rollback/20261108130000_mercado_leitura_posicoes_down.sql
--
-- Codigos de erro novos/usados: 28000 sem sessao; 42501 sem acesso (ou restrito ao titular);
-- RB002 dado invalido (detail = "codigo:campo"); RB005 limite excedido.

-- ---------------------------------------------------------------------------
-- 1. posicoes_carteira com cotacao
-- ---------------------------------------------------------------------------
-- Regra (renda variavel/fundo/outro com posicao aberta): vale a fonte de DATA mais recente.
--   data da cotacao  = data local (America/Sao_Paulo) de coalesce(referencia_em, coletado_em)
--   data do manual   = preco_manual.data_preco
--   cotacao so conta se a data <= p_data; EMPATE de data = vale o preco informado pelo membro (ato explicito).
-- A cotacao se liga ao instrumento POR VALOR: ativo.(classe, codigo) = instrumento.(classe, codigo).
-- desatualizada = data_valor ausente ou mais velha que p_dias_atualidade (o instante exato do selo de frescor vem
-- de cotacao_coletado_em/cotacao_referencia_em). Para p_data no passado a cotacao_atual (de hoje) e ignorada.
drop function public.posicoes_carteira(date, integer);
create function public.posicoes_carteira(
  p_data date default (now() at time zone 'America/Sao_Paulo')::date,
  p_dias_atualidade integer default 7)
returns table (
  instrumento_id uuid, classe text, codigo text, nome text, quantidade numeric, preco_medio numeric,
  custo numeric, resultado_realizado numeric, valor_atual numeric, resultado numeric, resultado_pct numeric,
  fonte_valor text, data_valor date, desatualizada boolean, estimativa boolean, vencido boolean, encerrada boolean,
  cotacao_variacao_pct numeric, cotacao_referencia_em timestamptz, cotacao_coletado_em timestamptz,
  cotacao_fonte_id text)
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
  ), rv0 as (
    select i.id as instrumento_id, i.classe, i.codigo, i.nome, f.qtd, f.custo, f.realizado,
           pm.preco as preco_pm, pm.data_preco,
           co.preco as preco_co, co.data_co, co.variacao_pct, co.referencia_em, co.coletado_em, co.fonte_id as fonte_co,
           (co.preco is not null and (pm.preco is null or co.data_co > pm.data_preco)) as usa_cotacao
      from fim_rv f
      join public.instrumento i on i.id = f.instrumento_id
      left join lateral (
        select m.preco, m.data_preco from public.preco_manual m
         where m.instrumento_id = i.id and m.data_preco <= p_data
         order by m.data_preco desc limit 1) pm on true
      left join lateral (
        select c.preco, c.variacao_pct, c.referencia_em, c.coletado_em, c.fonte_id,
               (coalesce(c.referencia_em, c.coletado_em) at time zone 'America/Sao_Paulo')::date as data_co
          from public.ativo a
          join public.cotacao_atual c on c.ativo_id = a.id
         where a.classe = i.classe and a.codigo = i.codigo
           and (coalesce(c.referencia_em, c.coletado_em) at time zone 'America/Sao_Paulo')::date <= p_data) co on true
  ), rv as (
    select r.instrumento_id, r.classe, r.codigo, r.nome,
           r.qtd as quantidade,
           case when r.qtd > 0 then round(r.custo / r.qtd, 6) end as preco_medio,
           round(r.custo, 2) as custo,
           round(r.realizado, 2) as resultado_realizado,
           case when r.qtd <= 0 then 0::numeric
                when r.usa_cotacao then round(r.qtd * r.preco_co, 2)
                when r.preco_pm is not null then round(r.qtd * r.preco_pm, 2) end as valor_atual,
           case when r.qtd <= 0 then 'encerrada'
                when r.usa_cotacao then 'cotacao'
                when r.preco_pm is not null then 'preco_manual' else 'sem_preco' end as fonte_valor,
           case when r.usa_cotacao then r.data_co else r.data_preco end as data_valor,
           case when r.qtd <= 0 then false
                else coalesce(case when r.usa_cotacao then r.data_co else r.data_preco end, date '1900-01-01')
                     < p_data - p_dias_atualidade end as desatualizada,
           false as estimativa, false as vencido, (r.qtd <= 0) as encerrada,
           case when r.qtd > 0 and r.usa_cotacao then r.variacao_pct end as cotacao_variacao_pct,
           case when r.qtd > 0 and r.usa_cotacao then r.referencia_em end as cotacao_referencia_em,
           case when r.qtd > 0 and r.usa_cotacao then r.coletado_em end as cotacao_coletado_em,
           case when r.qtd > 0 and r.usa_cotacao then r.fonte_co end as cotacao_fonte_id
      from rv0 r
  ), rf as (
    select i.id as instrumento_id, i.classe, i.codigo, i.nome,
           null::numeric as quantidade, null::numeric as preco_medio,
           v.principal_liquido as custo, null::numeric as resultado_realizado,
           case when v.principal_liquido <= 0 then 0::numeric else v.valor_bruto end as valor_atual,
           case when v.principal_liquido <= 0 then 'encerrada' else 'curva' end as fonte_valor,
           v.data_calculo as data_valor,
           false as desatualizada,
           v.estimativa, v.vencido, (v.principal_liquido <= 0) as encerrada,
           null::numeric as cotacao_variacao_pct, null::timestamptz as cotacao_referencia_em,
           null::timestamptz as cotacao_coletado_em, null::text as cotacao_fonte_id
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
         t.fonte_valor, t.data_valor, t.desatualizada, t.estimativa, t.vencido, t.encerrada,
         t.cotacao_variacao_pct, t.cotacao_referencia_em, t.cotacao_coletado_em, t.cotacao_fonte_id
    from todas t
   order by t.classe, t.codigo
$$;

comment on function public.posicoes_carteira(date, integer) is
  'Posicoes da carteira. Renda variavel: vale a data mais recente entre cotacao_atual (fonte_valor cotacao) e preco_manual (empate = manual). desatualizada = data do valor mais velha que p_dias_atualidade ou sem preco; renda fixa na curva nunca e desatualizada (use estimativa). cotacao_* so vem preenchidas quando fonte_valor = cotacao.';

revoke all on function public.posicoes_carteira(date, integer) from public, anon, authenticated;
grant execute on function public.posicoes_carteira(date, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Papel do membro (o app decide o que mostrar; a RLS ja impede o acesso indevido aos dados)
-- ---------------------------------------------------------------------------
-- 'titular' | 'familiar' | NULL (nao apto). SECURITY INVOKER: a politica de membro devolve so a propria linha.
create function public.meu_papel()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select m.papel from public.membro m where m.id = (select auth.uid())
$$;

-- ---------------------------------------------------------------------------
-- 3. Estado do mercado (qualquer membro apto): linha "Dados de mercado atualizados as ..."
-- ---------------------------------------------------------------------------
create function public.estado_mercado(p_agora timestamptz default now())
returns table (
  agora timestamptz, data_local date, dia_de_pregao boolean, abertura time, fechamento time,
  pregao_aberto_agora boolean, ultimo_pregao date, ultima_cotacao_em timestamptz, ultimo_fechamento date)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_data date := (p_agora at time zone 'America/Sao_Paulo')::date;
  v_hora time := (p_agora at time zone 'America/Sao_Paulo')::time;
  v_dia  boolean;
  v_abre time;
  v_fecha time;
begin
  if (select auth.uid()) is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_apto()) then
    raise exception 'membro sem acesso aos dados' using errcode = '42501';
  end if;
  v_dia := private.pregao_aberto(v_data);
  select h.abertura, h.fechamento into v_abre, v_fecha from private.horario_pregao(v_data) h;
  return query
    select p_agora, v_data, v_dia, v_abre, v_fecha,
           (v_dia and v_hora >= v_abre and v_hora < v_fecha),
           private.ultimo_pregao(v_data),
           (select max(c.coletado_em) from public.cotacao_atual c),
           (select max(x.data) from public.cotacao_historico x);
end;
$$;
comment on function public.estado_mercado(timestamptz) is
  'Calendario e frescor agregado do mercado para todo membro apto (sem detalhe operacional). Horario do pregao: ver private.horario_pregao (nao confirmado no texto oficial da B3).';

-- ---------------------------------------------------------------------------
-- 4. Uso de cota por fonte (SO titular): soma de fonte_consumo no periodo da cota
-- ---------------------------------------------------------------------------
create function public.uso_cota_fontes(p_agora timestamptz default now())
returns table (fonte_id text, cota_limite integer, cota_periodo text, periodo_inicio date, requisicoes bigint, uso_pct numeric)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_hoje date := (p_agora at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.uid()) is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_titular()) then
    raise exception 'restrito ao titular' using errcode = '42501';
  end if;
  return query
    select f.id, f.cota_limite, f.cota_periodo, i.ini,
           coalesce(u.n, 0)::bigint,
           round(100.0 * coalesce(u.n, 0) / f.cota_limite, 2)
      from public.fonte f
      cross join lateral (select case f.cota_periodo when 'mes' then date_trunc('month', v_hoje::timestamp)::date else v_hoje end as ini) i
      left join lateral (
        select sum(c.requisicoes) as n from public.fonte_consumo c
         where c.fonte_id = f.id and c.periodo_inicio >= i.ini) u on true
     where f.cota_limite is not null
     order by f.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Lista de acompanhamento (privada do membro)
-- ---------------------------------------------------------------------------
-- Adiciona um ativo a lista do chamador. Cadastra o ativo como 'pendente' se p_classe vier e ele nao existir
-- (membro nao escreve no catalogo: por isso SECURITY DEFINER, com tetos). Sem p_classe, so resolve o que ja
-- existe no catalogo. Resultado: {"resultado": "adicionado" | "ja_acompanha" | "na_carteira" | "nao_encontrado", ...}.
-- Erros: RB002 (codigo/classe invalidos ou ambiguos), RB005 (teto de 30 por membro, ou muitos ativos pendentes).
-- Ativo da carteira nunca ocupa vaga nem e recusado (H-19.3): devolve "na_carteira" sem gravar.
create function public.acompanhar_ativo(p_codigo text, p_classe text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_codigo text := upper(btrim(p_codigo));
  v_classe text := nullif(btrim(p_classe), '');
  v_ativo  public.ativo%rowtype;
  v_n      integer;
  v_lim    record;
  v_ins    integer;
begin
  if v_uid is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_apto()) then
    raise exception 'membro sem acesso aos dados' using errcode = '42501';
  end if;
  if v_codigo is null or v_codigo !~ '^[A-Z0-9][A-Z0-9.-]{0,39}$' then
    raise exception 'codigo do ativo invalido' using errcode = 'RB002', detail = 'codigo_invalido:codigo';
  end if;
  if v_classe is not null and v_classe not in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'tesouro', 'acao_eua') then
    raise exception 'classe do ativo invalida' using errcode = 'RB002', detail = 'classe_invalida:classe';
  end if;

  if v_classe is null then
    select count(*) into v_n from public.ativo a where a.codigo = v_codigo;
    if v_n = 0 then
      return jsonb_build_object('resultado', 'nao_encontrado', 'codigo', v_codigo);
    elsif v_n > 1 then
      raise exception 'codigo existe em mais de uma classe; informe a classe' using errcode = 'RB002', detail = 'classe_ambigua:classe';
    end if;
    select * into v_ativo from public.ativo a where a.codigo = v_codigo;
  else
    select * into v_ativo from public.ativo a where a.classe = v_classe and a.codigo = v_codigo;
    if v_ativo.id is null then
      select count(*) into v_n from public.ativo a where a.situacao = 'pendente';
      select * into v_lim from private.limites_mercado();
      if v_n >= v_lim.ativos_pendentes then
        raise exception 'cadastro com muitos ativos aguardando confirmacao; tente mais tarde' using errcode = 'RB005';
      end if;
      begin
        insert into public.ativo (classe, codigo) values (v_classe, v_codigo) on conflict (classe, codigo) do nothing;
      exception when check_violation then
        raise exception 'codigo invalido para a classe' using errcode = 'RB002', detail = 'codigo_invalido:codigo';
      end;
      select * into v_ativo from public.ativo a where a.classe = v_classe and a.codigo = v_codigo;
    end if;
  end if;

  if exists (
    select 1 from public.instrumento i
     where i.membro_id = v_uid and i.classe = v_ativo.classe and i.codigo = v_ativo.codigo
       and coalesce((select sum(case o.tipo when 'compra' then o.quantidade else -o.quantidade end)
                       from public.operacao o where o.instrumento_id = i.id), 0) > 0) then
    return jsonb_build_object('resultado', 'na_carteira', 'ativo_id', v_ativo.id, 'classe', v_ativo.classe,
      'codigo', v_ativo.codigo, 'situacao', v_ativo.situacao,
      'cobertura_automatica', private.cobertura_automatica(v_ativo.classe, v_ativo.codigo));
  end if;

  if exists (select 1 from public.lista_acompanhamento l where l.membro_id = v_uid and l.ativo_id = v_ativo.id) then
    v_ins := 0;
  else
    insert into public.lista_acompanhamento (membro_id, ativo_id) values (v_uid, v_ativo.id) on conflict do nothing;
    get diagnostics v_ins = row_count;
  end if;

  return jsonb_build_object('resultado', case when v_ins = 1 then 'adicionado' else 'ja_acompanha' end,
    'ativo_id', v_ativo.id, 'classe', v_ativo.classe, 'codigo', v_ativo.codigo, 'situacao', v_ativo.situacao,
    'cobertura_automatica', private.cobertura_automatica(v_ativo.classe, v_ativo.codigo));
end;
$$;

-- A lista do chamador: ativos da carteira (posicao aberta de renda variavel/fundo, origem 'carteira') mais os
-- adicionados que nao estao na carteira (origem 'adicionado'). Cotacao atual, fonte e atraso nominal vem
-- prontos; cobertura_automatica diz se alguma fonte habilitada cobre o ativo. Carteira primeiro, depois codigo.
create function public.minha_lista_acompanhamento()
returns table (
  origem text, ativo_id uuid, classe text, codigo text, nome text, situacao text,
  preco numeric, variacao_pct numeric, referencia_em timestamptz, coletado_em timestamptz, cotacao_fonte_id text,
  atraso_nominal_min integer, cobertura_automatica boolean, preco_manual numeric, data_preco_manual date)
language sql
stable
security invoker
set search_path = ''
as $$
  with carteira as (
    select i.id as instrumento_id, i.classe, i.codigo, i.nome
      from public.instrumento i
     where i.classe in ('acao', 'fii', 'etf', 'bdr', 'fundo')
       and coalesce((select sum(case o.tipo when 'compra' then o.quantidade else -o.quantidade end)
                       from public.operacao o where o.instrumento_id = i.id), 0) > 0
  ), base as (
    select 'carteira'::text as origem, a.id as ativo_id, c.classe, c.codigo, coalesce(a.nome, c.nome) as nome,
           a.situacao, c.instrumento_id
      from carteira c
      left join public.ativo a on a.classe = c.classe and a.codigo = c.codigo
    union all
    select 'adicionado', a.id, a.classe, a.codigo, a.nome, a.situacao, null::uuid
      from public.lista_acompanhamento l
      join public.ativo a on a.id = l.ativo_id
     where not exists (select 1 from carteira c where c.classe = a.classe and c.codigo = a.codigo)
  )
  select b.origem, b.ativo_id, b.classe, b.codigo, b.nome, b.situacao,
         co.preco, co.variacao_pct, co.referencia_em, co.coletado_em, co.fonte_id,
         f.atraso_nominal_min,
         private.cobertura_automatica(b.classe, b.codigo),
         pm.preco, pm.data_preco
    from base b
    left join public.cotacao_atual co on co.ativo_id = b.ativo_id
    left join public.fonte f on f.id = co.fonte_id
    left join lateral (
      select m.preco, m.data_preco from public.preco_manual m
       where m.instrumento_id = b.instrumento_id order by m.data_preco desc limit 1) pm on true
   where (select private.membro_apto())
   order by (b.origem <> 'carteira'), b.codigo
$$;

-- Medidor do limite: adicionados = linhas da lista do chamador (mesma contagem do gatilho de teto);
-- da_carteira = posicoes abertas de renda variavel/fundo (nao ocupam vaga).
create function public.uso_lista_acompanhamento()
returns table (adicionados integer, limite integer, da_carteira integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select (select count(*) from public.lista_acompanhamento)::integer,
         (select l.lista_acompanhamento from private.limites_mercado() l),
         (select count(*) from public.instrumento i
           where i.classe in ('acao', 'fii', 'etf', 'bdr', 'fundo')
             and coalesce((select sum(case o.tipo when 'compra' then o.quantidade else -o.quantidade end)
                             from public.operacao o where o.instrumento_id = i.id), 0) > 0)::integer
   where (select private.membro_apto())
$$;

-- ---------------------------------------------------------------------------
-- 6. Serie do grafico (pontos ja normalizados no banco, em numeric: nada de aritmetica de dinheiro no cliente)
-- ---------------------------------------------------------------------------
-- Uma unica FONTE por serie (nunca mistura ajustada com crua): entre as fontes cuja ultima data esta a ate 7 dias
-- da mais recente, a de maior prioridade; senao a de dado mais recente. Periodo ancorado na ultima data da
-- fonte: '1m', '3m' ou 'desde-inicio'. Devolve no maximo p_max_pontos (2 a 500, padrao 90), os MAIS RECENTES.
--   x: inteiro 0..1000 proporcional ao calendario (500 se ha 1 ponto)
--   y: inteiro 60..940, topo = valor maior (500 se a serie e constante)
--   lacuna_antes: ha dia de pregao sem dado entre este ponto e o anterior
--   truncada: o periodo tem mais pontos que o devolvido
create function public.serie_grafico(p_ativo_id uuid, p_periodo text default '3m', p_max_pontos integer default 90)
returns table (
  data date, fechamento numeric, x integer, y integer, lacuna_antes boolean, ajustado boolean, fonte_id text,
  historico_desde date, total_periodo integer, truncada boolean)
language plpgsql
stable
security invoker
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_fonte text;
  v_fim   date;
  v_ini   date;
  v_desde date;
begin
  if (select auth.uid()) is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_apto()) then
    raise exception 'membro sem acesso aos dados' using errcode = '42501';
  end if;
  if p_periodo is null or p_periodo not in ('1m', '3m', 'desde-inicio') then
    raise exception 'periodo invalido' using errcode = 'RB002', detail = 'periodo_invalido:periodo';
  end if;
  if p_max_pontos is null or p_max_pontos < 2 or p_max_pontos > 500 then
    raise exception 'limite de pontos invalido (2 a 500)' using errcode = 'RB002', detail = 'limite_invalido:p_max_pontos';
  end if;

  select s.fonte_id into v_fonte
    from (select h.fonte_id, f.prioridade, max(h.data) as ultima, max(max(h.data)) over () as ultima_geral
            from public.cotacao_historico h join public.fonte f on f.id = h.fonte_id
           where h.ativo_id = p_ativo_id group by h.fonte_id, f.prioridade) s
   order by (s.ultima >= s.ultima_geral - 7) desc, s.prioridade desc, s.ultima desc
   limit 1;
  if v_fonte is null then
    return;
  end if;

  select max(h.data), min(h.data) into v_fim, v_desde
    from public.cotacao_historico h where h.ativo_id = p_ativo_id and h.fonte_id = v_fonte;
  v_ini := case p_periodo when '1m' then (v_fim - interval '1 month')::date
                          when '3m' then (v_fim - interval '3 months')::date
                          else v_desde end;

  return query
    with pts as (
      select h.data, h.fechamento, h.ajustado
        from public.cotacao_historico h
       where h.ativo_id = p_ativo_id and h.fonte_id = v_fonte and h.data between v_ini and v_fim
    ), tot as (
      select count(*)::integer as n from pts
    ), ult as (
      select p.* from pts p order by p.data desc limit p_max_pontos
    ), lim as (
      select min(u.data) as dmin, max(u.data) as dmax, min(u.fechamento) as vmin, max(u.fechamento) as vmax from ult u
    ), ord as (
      select u.data, u.fechamento, u.ajustado, lag(u.data) over (order by u.data) as ant from ult u
    )
    select o.data, o.fechamento,
           case when l.dmax = l.dmin then 500
                else round((o.data - l.dmin)::numeric * 1000 / (l.dmax - l.dmin))::integer end,
           case when l.vmax = l.vmin then 500
                else (940 - round((o.fechamento - l.vmin) * 880 / (l.vmax - l.vmin)))::integer end,
           (o.ant is not null and exists (
              select 1 from generate_series((o.ant + 1)::timestamp, (o.data - 1)::timestamp, interval '1 day') g(d)
               where private.pregao_aberto(g.d::date))),
           o.ajustado, v_fonte, v_desde, t.n, (t.n > p_max_pontos)
      from ord o cross join lim l cross join tot t
     order by o.data;
end;
$$;
comment on function public.serie_grafico(uuid, text, integer) is
  'Pontos do grafico de fechamento ja normalizados (x 0..1000, y 60..940). Uma fonte por serie; ver o cabecalho da migracao 9.';

-- ---------------------------------------------------------------------------
-- 7. EXECUTE
-- ---------------------------------------------------------------------------
revoke all on function public.meu_papel() from public, anon, authenticated;
revoke all on function public.estado_mercado(timestamptz) from public, anon, authenticated;
revoke all on function public.uso_cota_fontes(timestamptz) from public, anon, authenticated;
revoke all on function public.acompanhar_ativo(text, text) from public, anon, authenticated;
revoke all on function public.minha_lista_acompanhamento() from public, anon, authenticated;
revoke all on function public.uso_lista_acompanhamento() from public, anon, authenticated;
revoke all on function public.serie_grafico(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.meu_papel() to authenticated;
grant execute on function public.estado_mercado(timestamptz) to authenticated;
grant execute on function public.uso_cota_fontes(timestamptz) to authenticated;
grant execute on function public.acompanhar_ativo(text, text) to authenticated;
grant execute on function public.minha_lista_acompanhamento() to authenticated;
grant execute on function public.uso_lista_acompanhamento() to authenticated;
grant execute on function public.serie_grafico(uuid, text, integer) to authenticated;
