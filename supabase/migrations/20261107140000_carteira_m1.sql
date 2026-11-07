-- PLUTOS - Migracao 4: carteira do M1 (T-0005, onda 1 de backend).
-- CA1: janela de autenticacao recente de excluir_minha_conta() cai de 300 s para 120 s.
-- Modelo da carteira: instrumento, operacao, preco_manual, importacao, mapeamento_csv, mais as
-- tabelas de referencia de mercado serie_indice e feriado. Tudo de membro tem membro_id, RLS
-- (membro_id = auth.uid() E membro_apto()), sem excecao para o titular, sem acesso de anon e job_*.
-- Calculos de renda fixa e do painel em SQL (security invoker, search_path vazio).
-- Reversao: supabase/rollback/20261107140000_carteira_m1_down.sql (apenas local).
--
-- Codigos de erro proprios (SQLSTATE; o PostgREST os devolve em "code"):
--   RA001 reautenticacao necessaria (migracao 3)
--   RB001 venda acima da quantidade disponivel
--   RB002 dado ou regra de negocio invalida (linha rejeitada)
--   RB003 importacao fora dos limites (hash, formato do lote, 1 a 2000 linhas)
--   RB004 importacao nao encontrada
--   RB900 uso interno (desfaz a subtransacao da previa); nunca chega ao cliente

-- ---------------------------------------------------------------------------
-- 1. CA1: janela de autenticacao recente = 120 s (mesmo corpo da migracao 3).
-- ---------------------------------------------------------------------------
create or replace function private.autenticacao_recente()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c        jsonb := (select auth.jwt());
  agora    bigint := extract(epoch from clock_timestamp())::bigint;
  janela   constant bigint := 120;
  v_iat    bigint;
  v_login  bigint;
begin
  begin
    v_iat := (c ->> 'iat')::bigint;
    select max((e ->> 'timestamp')::bigint) into v_login from jsonb_array_elements(c -> 'amr') e;
  exception when others then
    return false;
  end;
  if v_iat is null or v_login is null then
    return false;
  end if;
  return v_iat   between agora - janela and agora + 60
     and v_login between agora - janela and agora + 60;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Funcoes puras de apoio (sem dados pessoais). EXECUTE so para authenticated:
--    CHECKs e funcoes invoker rodam com o privilegio de quem chama.
-- ---------------------------------------------------------------------------
-- CNPJ com os 14 digitos e os dois digitos verificadores corretos (H-05.5).
create function private.cnpj_valido(p text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  w1 constant int[] := array[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  w2 constant int[] := array[6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  d  int[] := '{}';
  s  int;
  r  int;
  i  int;
  dv int;
begin
  if p is null or p !~ '^[0-9]{14}$' or p ~ '^(.)\1{13}$' then
    return false;
  end if;
  for i in 1..14 loop
    d := d || substr(p, i, 1)::int;
  end loop;
  s := 0;
  for i in 1..12 loop s := s + d[i] * w1[i]; end loop;
  r := s % 11;
  dv := 0;
  if r >= 2 then dv := 11 - r; end if;
  if d[13] <> dv then
    return false;
  end if;
  s := 0;
  for i in 1..13 loop s := s + d[i] * w2[i]; end loop;
  r := s % 11;
  dv := 0;
  if r >= 2 then dv := 11 - r; end if;
  return d[14] = dv;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tabelas de referencia de mercado (nao sao dados pessoais; ficam apos a exclusao do membro).
--    Leitura para membro apto; nenhuma escrita pela API. Os coletores (job_coleta) ganham
--    o minimo (insert/update) na migracao do coletor correspondente.
-- ---------------------------------------------------------------------------
-- cdi, selic: valor = taxa em % AO DIA (formato das series 12 e 11 do SGS/BCB), uma linha por dia util.
-- ipca: valor = variacao em % NO MES (serie 433), data_ref = primeiro dia do mes de referencia.
create table public.serie_indice (
  serie       text not null check (serie in ('cdi', 'selic', 'ipca')),
  data_ref    date not null check (data_ref >= date '1990-01-01'),
  valor       numeric(14, 8) not null check (valor > -100 and valor < 1000),
  fonte       text not null default 'bcb-sgs' check (char_length(fonte) between 1 and 40),
  coletado_em timestamptz not null default now(),
  primary key (serie, data_ref),
  constraint serie_indice_ipca_mes_ck check (serie <> 'ipca' or data_ref = date_trunc('month', data_ref::timestamp)::date)
);
comment on table public.serie_indice is
  'Series do BCB usadas na curva da renda fixa (cdi/selic % a.d.; ipca % no mes). Dado publico.';

-- Calendario de dias uteis: feriados nacionais (ANBIMA: confraternizacao, Carnaval seg/ter, Sexta-feira
-- Santa, Tiradentes, Trabalho, Corpus Christi, Independencia, N. Sra. Aparecida, Finados, Republica,
-- Consciencia Negra desde 2024, Natal). Cobertura 2024 a 2027; apos isso a curva marca "estimativa".
-- NAO CONFERIDO contra o calendario oficial da ANBIMA: conferir antes de usar valores como verdade.
create table public.feriado (
  data date primary key,
  nome text not null check (char_length(nome) between 1 and 80)
);
comment on table public.feriado is 'Feriados nacionais que nao sao dias uteis (cobertura 2024-2027).';

insert into public.feriado (data, nome) values
  ('2024-01-01', 'Confraternizacao Universal'), ('2024-02-12', 'Carnaval'), ('2024-02-13', 'Carnaval'),
  ('2024-03-29', 'Sexta-feira Santa'), ('2024-04-21', 'Tiradentes'), ('2024-05-01', 'Dia do Trabalho'),
  ('2024-05-30', 'Corpus Christi'), ('2024-09-07', 'Independencia'), ('2024-10-12', 'Nossa Senhora Aparecida'),
  ('2024-11-02', 'Finados'), ('2024-11-15', 'Proclamacao da Republica'), ('2024-11-20', 'Consciencia Negra'),
  ('2024-12-25', 'Natal'),
  ('2025-01-01', 'Confraternizacao Universal'), ('2025-03-03', 'Carnaval'), ('2025-03-04', 'Carnaval'),
  ('2025-04-18', 'Sexta-feira Santa'), ('2025-04-21', 'Tiradentes'), ('2025-05-01', 'Dia do Trabalho'),
  ('2025-06-19', 'Corpus Christi'), ('2025-09-07', 'Independencia'), ('2025-10-12', 'Nossa Senhora Aparecida'),
  ('2025-11-02', 'Finados'), ('2025-11-15', 'Proclamacao da Republica'), ('2025-11-20', 'Consciencia Negra'),
  ('2025-12-25', 'Natal'),
  ('2026-01-01', 'Confraternizacao Universal'), ('2026-02-16', 'Carnaval'), ('2026-02-17', 'Carnaval'),
  ('2026-04-03', 'Sexta-feira Santa'), ('2026-04-21', 'Tiradentes'), ('2026-05-01', 'Dia do Trabalho'),
  ('2026-06-04', 'Corpus Christi'), ('2026-09-07', 'Independencia'), ('2026-10-12', 'Nossa Senhora Aparecida'),
  ('2026-11-02', 'Finados'), ('2026-11-15', 'Proclamacao da Republica'), ('2026-11-20', 'Consciencia Negra'),
  ('2026-12-25', 'Natal'),
  ('2027-01-01', 'Confraternizacao Universal'), ('2027-02-08', 'Carnaval'), ('2027-02-09', 'Carnaval'),
  ('2027-03-26', 'Sexta-feira Santa'), ('2027-04-21', 'Tiradentes'), ('2027-05-01', 'Dia do Trabalho'),
  ('2027-05-27', 'Corpus Christi'), ('2027-09-07', 'Independencia'), ('2027-10-12', 'Nossa Senhora Aparecida'),
  ('2027-11-02', 'Finados'), ('2027-11-15', 'Proclamacao da Republica'), ('2027-11-20', 'Consciencia Negra'),
  ('2027-12-25', 'Natal');

alter table public.serie_indice enable row level security;
alter table public.feriado enable row level security;
revoke all on public.serie_indice, public.feriado from public, anon, authenticated;
grant select on public.serie_indice, public.feriado to authenticated;
create policy serie_indice_select_apto on public.serie_indice for select to authenticated
  using ((select private.membro_apto()));
create policy feriado_select_apto on public.feriado for select to authenticated
  using ((select private.membro_apto()));

-- ---------------------------------------------------------------------------
-- 4. Tabelas da carteira (todas com membro_id; exclusao em cascata a partir de public.membro).
-- ---------------------------------------------------------------------------
create table public.instrumento (
  id                       uuid primary key default gen_random_uuid(),
  membro_id                uuid not null references public.membro (id) on delete cascade,
  classe                   text not null check (classe in
                             ('acao', 'fii', 'etf', 'bdr', 'tesouro', 'cdb', 'lci', 'lca', 'fundo', 'outro')),
  codigo                   text not null,
  nome                     text check (char_length(nome) between 1 and 120),
  emissor                  text check (char_length(emissor) between 1 and 80),
  indexador                text check (indexador in ('pre', 'cdi', 'selic', 'ipca')),
  percentual_indexador_pct numeric(9, 4) check (percentual_indexador_pct > 0 and percentual_indexador_pct <= 1000),
  taxa_aa_pct              numeric(9, 4) check (taxa_aa_pct >= 0 and taxa_aa_pct <= 1000),
  vencimento               date check (vencimento >= date '2000-01-01' and vencimento <= date '2100-12-31'),
  criado_em                timestamptz not null default now(),
  unique (id, membro_id),
  unique (membro_id, classe, codigo),
  constraint instrumento_codigo_ck check (
    char_length(codigo) between 1 and 40
    and codigo = btrim(codigo)
    and codigo !~ '[[:cntrl:]]'
    and case
          when classe in ('acao', 'fii', 'etf', 'bdr') then codigo ~ '^[A-Z0-9]{4,10}$'
          when classe = 'fundo' then private.cnpj_valido(codigo)
          else true
        end
  ),
  -- Renda variavel, fundos e "outro" nao tem termos; Tesouro/CDB/LCI/LCA exigem indexador e vencimento:
  -- cdi/selic com percentual (sem taxa); pre/ipca com taxa a.a. (sem percentual).
  constraint instrumento_termos_ck check (
    (classe in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'outro')
       and indexador is null and percentual_indexador_pct is null and taxa_aa_pct is null
       and vencimento is null and emissor is null)
    or
    (classe in ('tesouro', 'cdb', 'lci', 'lca') and indexador is not null and vencimento is not null
       and ((indexador in ('cdi', 'selic') and percentual_indexador_pct is not null and taxa_aa_pct is null)
            or (indexador in ('pre', 'ipca') and taxa_aa_pct is not null and percentual_indexador_pct is null)))
  )
);
comment on table public.instrumento is
  'Cadastro de ativos do membro (acao, fii, etf, bdr, tesouro, cdb, lci, lca, fundo, outro). Cripto so via ETF. Moeda: BRL.';
comment on column public.instrumento.percentual_indexador_pct is 'Ex.: 110 = 110% do CDI.';
comment on column public.instrumento.taxa_aa_pct is 'Ex.: 12.5 = 12,5% a.a. (prefixado) ou spread sobre o IPCA.';

create table public.importacao (
  id                uuid primary key default gen_random_uuid(),
  membro_id         uuid not null references public.membro (id) on delete cascade,
  hash_arquivo      text not null check (hash_arquivo ~ '^[0-9a-f]{64}$'),
  linhas_total      integer not null check (linhas_total between 1 and 2000),
  linhas_novas      integer not null check (linhas_novas between 0 and 2000),
  linhas_existentes integer not null check (linhas_existentes between 0 and 2000),
  linhas_ignoradas  integer not null default 0 check (linhas_ignoradas between 0 and 2000),
  status            text not null default 'confirmada' check (status in ('confirmada', 'desfeita')),
  criado_em         timestamptz not null default now(),
  desfeita_em       timestamptz,
  unique (id, membro_id)
);
comment on table public.importacao is 'Lote de importacao CSV: so hash e contagens. O arquivo NUNCA e guardado.';
create index importacao_membro_criado_idx on public.importacao (membro_id, criado_em desc);

create table public.operacao (
  id             uuid primary key default gen_random_uuid(),
  membro_id      uuid not null references public.membro (id) on delete cascade,
  instrumento_id uuid not null,
  importacao_id  uuid,
  tipo           text not null check (tipo in ('compra', 'venda', 'aplicacao', 'resgate')),
  data_operacao  date not null check (data_operacao >= date '2000-01-01'),
  quantidade     numeric(28, 10) check (quantidade > 0 and quantidade < 1e15),
  preco_unitario numeric(28, 10) check (preco_unitario >= 0 and preco_unitario < 1e15),
  valor          numeric(20, 2) check (valor > 0 and valor < 1e15),
  taxas          numeric(20, 2) not null default 0 check (taxas >= 0 and taxas < 1e15),
  corretora      text check (char_length(corretora) between 1 and 80),
  origem         text not null default 'manual' check (origem in ('manual', 'csv')),
  hash_linha     text check (hash_linha ~ '^[0-9a-f]{64}$'),
  criado_em      timestamptz not null default now(),
  constraint operacao_instrumento_fk foreign key (instrumento_id, membro_id)
    references public.instrumento (id, membro_id) on delete cascade,
  -- deferido: a importacao e gravada depois das operacoes, na mesma transacao
  constraint operacao_importacao_fk foreign key (importacao_id, membro_id)
    references public.importacao (id, membro_id) on delete cascade deferrable initially deferred,
  constraint operacao_hash_unico unique (membro_id, hash_linha),
  -- ou quantidade e preco (compra/venda), ou valor total (aplicacao/resgate), nunca os dois
  constraint operacao_valores_ck check (
    (quantidade is not null and preco_unitario is not null and valor is null)
    or (quantidade is null and preco_unitario is null and valor is not null)
  ),
  constraint operacao_tipo_valores_ck check (
    (tipo in ('compra', 'venda') and quantidade is not null)
    or (tipo in ('aplicacao', 'resgate') and valor is not null)
  )
);
comment on table public.operacao is
  'Lancamentos do membro. compra/venda: quantidade x preco_unitario (+/- taxas); aplicacao/resgate: valor. Sem edicao: apague e relance.';
create index operacao_membro_instrumento_data_idx on public.operacao (membro_id, instrumento_id, data_operacao);
create index operacao_importacao_idx on public.operacao (importacao_id) where importacao_id is not null;

create table public.preco_manual (
  id             uuid primary key default gen_random_uuid(),
  membro_id      uuid not null references public.membro (id) on delete cascade,
  instrumento_id uuid not null,
  data_preco     date not null check (data_preco >= date '2000-01-01'),
  preco          numeric(28, 10) not null check (preco >= 0 and preco < 1e15),
  criado_em      timestamptz not null default now(),
  constraint preco_manual_instrumento_fk foreign key (instrumento_id, membro_id)
    references public.instrumento (id, membro_id) on delete cascade,
  unique (instrumento_id, data_preco)
);
comment on table public.preco_manual is 'Preco por unidade informado pelo membro, com a data (selo "valor informado por voce em dd/mm/aaaa").';
create index preco_manual_membro_idx on public.preco_manual (membro_id);

create table public.mapeamento_csv (
  id            uuid primary key default gen_random_uuid(),
  membro_id     uuid not null references public.membro (id) on delete cascade,
  layout_hash   text not null check (layout_hash ~ '^[0-9a-f]{64}$'),
  mapeamento    jsonb not null check (jsonb_typeof(mapeamento) = 'object' and pg_column_size(mapeamento) <= 4096),
  atualizado_em timestamptz not null default now(),
  unique (membro_id, layout_hash)
);
comment on table public.mapeamento_csv is 'Mapeamento de colunas por layout (hash do cabecalho), reaproveitado na proxima importacao (H-06.2).';

-- ---------------------------------------------------------------------------
-- 5. Regras de integridade em gatilhos (executam como quem chama; leem so linhas do proprio membro)
-- ---------------------------------------------------------------------------
create function private.validar_operacao()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_classe text;
  v_hoje   date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select i.classe into v_classe
    from public.instrumento i where i.id = new.instrumento_id and i.membro_id = new.membro_id;
  if v_classe is null then
    raise exception 'instrumento nao encontrado' using errcode = 'RB002';
  end if;
  if new.data_operacao > v_hoje then
    raise exception 'data da operacao no futuro' using errcode = 'RB002';
  end if;
  if v_classe in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'outro') and new.tipo not in ('compra', 'venda') then
    raise exception 'tipo % invalido para a classe %', new.tipo, v_classe using errcode = 'RB002';
  end if;
  if v_classe in ('cdb', 'lci', 'lca') and new.tipo not in ('aplicacao', 'resgate') then
    raise exception 'tipo % invalido para a classe %', new.tipo, v_classe using errcode = 'RB002';
  end if;
  return new;
end;
$$;
revoke all on function private.validar_operacao() from public, anon, authenticated;
create trigger operacao_validar before insert or update on public.operacao
  for each row execute function private.validar_operacao();

create function private.validar_preco_manual()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_classe text;
begin
  select i.classe into v_classe
    from public.instrumento i where i.id = new.instrumento_id and i.membro_id = new.membro_id;
  if v_classe is null then
    raise exception 'instrumento nao encontrado' using errcode = 'RB002';
  end if;
  if v_classe in ('tesouro', 'cdb', 'lci', 'lca') then
    raise exception 'preco manual nao se aplica a renda fixa (valorizada na curva)' using errcode = 'RB002';
  end if;
  if new.data_preco > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'data do preco no futuro' using errcode = 'RB002';
  end if;
  return new;
end;
$$;
revoke all on function private.validar_preco_manual() from public, anon, authenticated;
create trigger preco_manual_validar before insert or update on public.preco_manual
  for each row execute function private.validar_preco_manual();

-- Saldo nunca negativo: a soma acumulada (por data; compras antes de vendas no mesmo dia) de cada
-- instrumento de renda variavel/fundo/outro nao pode ficar abaixo de zero (H-05.2).
create function private.saldo_negativo(p_instrumentos uuid[])
returns table (instrumento_id uuid, codigo text, data_operacao date)
language sql
stable
set search_path = ''
as $$
  select distinct on (s.instrumento_id) s.instrumento_id, s.codigo, s.data_operacao
    from (
      select o.instrumento_id, i.codigo, o.data_operacao,
             sum(case o.tipo when 'compra' then o.quantidade else -o.quantidade end)
               over (partition by o.instrumento_id
                     order by o.data_operacao, (o.tipo = 'venda'), o.id
                     rows between unbounded preceding and current row) as saldo
        from public.operacao o
        join public.instrumento i on i.id = o.instrumento_id and i.membro_id = o.membro_id
       where o.instrumento_id = any (p_instrumentos)
         and i.classe in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'outro')
         and o.tipo in ('compra', 'venda')
    ) s
   where s.saldo < 0
   order by s.instrumento_id, s.data_operacao
$$;

-- Gatilhos de instrucao (tabelas de transicao): validam depois de cada INSERT/UPDATE/DELETE. A
-- importacao em lote adia a checagem (GUC local da transacao) e valida uma vez no fim.
create function private.trg_operacao_saldo()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  r record;
begin
  if current_setting('plutos.adiar_saldo', true) = 'on' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    for r in select * from private.saldo_negativo(array(select distinct n.instrumento_id from novas n)) limit 1 loop
      raise exception 'venda de % acima da quantidade disponivel em %', r.codigo, r.data_operacao using errcode = 'RB001';
    end loop;
  elsif tg_op = 'DELETE' then
    for r in select * from private.saldo_negativo(array(select distinct a.instrumento_id from antigas a)) limit 1 loop
      raise exception 'a exclusao deixaria % com saldo negativo em %', r.codigo, r.data_operacao using errcode = 'RB001';
    end loop;
  else
    for r in select * from private.saldo_negativo(
               array(select n.instrumento_id from novas n union select a.instrumento_id from antigas a)) limit 1 loop
      raise exception 'a alteracao deixaria % com saldo negativo em %', r.codigo, r.data_operacao using errcode = 'RB001';
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function private.trg_operacao_saldo() from public, anon, authenticated;
create trigger operacao_saldo_ins after insert on public.operacao
  referencing new table as novas for each statement execute function private.trg_operacao_saldo();
create trigger operacao_saldo_del after delete on public.operacao
  referencing old table as antigas for each statement execute function private.trg_operacao_saldo();
create trigger operacao_saldo_upd after update on public.operacao
  referencing old table as antigas new table as novas for each statement execute function private.trg_operacao_saldo();

-- ---------------------------------------------------------------------------
-- 6. RLS e privilegios (negacao por padrao; sem excecao para o titular; sem anon e job_*)
-- ---------------------------------------------------------------------------
alter table public.instrumento    enable row level security;
alter table public.importacao     enable row level security;
alter table public.operacao       enable row level security;
alter table public.preco_manual   enable row level security;
alter table public.mapeamento_csv enable row level security;

revoke all on public.instrumento, public.importacao, public.operacao, public.preco_manual, public.mapeamento_csv
  from public, anon, authenticated;

grant select on public.instrumento, public.importacao, public.operacao, public.preco_manual, public.mapeamento_csv
  to authenticated;
grant insert (membro_id, classe, codigo, nome, emissor, indexador, percentual_indexador_pct, taxa_aa_pct, vencimento)
  on public.instrumento to authenticated;
grant update (nome, emissor, indexador, percentual_indexador_pct, taxa_aa_pct, vencimento)
  on public.instrumento to authenticated;
grant delete on public.instrumento to authenticated;

grant insert (id, membro_id, hash_arquivo, linhas_total, linhas_novas, linhas_existentes, linhas_ignoradas)
  on public.importacao to authenticated;
grant update (status, desfeita_em) on public.importacao to authenticated;

grant insert (membro_id, instrumento_id, importacao_id, tipo, data_operacao, quantidade, preco_unitario, valor,
              taxas, corretora, origem, hash_linha)
  on public.operacao to authenticated;
grant delete on public.operacao to authenticated;

grant insert (membro_id, instrumento_id, data_preco, preco) on public.preco_manual to authenticated;
grant update (preco) on public.preco_manual to authenticated;
grant delete on public.preco_manual to authenticated;

grant insert (membro_id, layout_hash, mapeamento) on public.mapeamento_csv to authenticated;
grant update (mapeamento, atualizado_em) on public.mapeamento_csv to authenticated;
grant delete on public.mapeamento_csv to authenticated;

-- Condicao comum: linha do proprio membro E membro apto (ativo + termo vigente).
create policy instrumento_select_proprio on public.instrumento for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy instrumento_insert_proprio on public.instrumento for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy instrumento_update_proprio on public.instrumento for update to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()))
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy instrumento_delete_proprio on public.instrumento for delete to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

create policy importacao_select_proprio on public.importacao for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy importacao_insert_proprio on public.importacao for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy importacao_update_proprio on public.importacao for update to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()))
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));

create policy operacao_select_proprio on public.operacao for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy operacao_insert_proprio on public.operacao for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy operacao_delete_proprio on public.operacao for delete to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

create policy preco_manual_select_proprio on public.preco_manual for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy preco_manual_insert_proprio on public.preco_manual for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy preco_manual_update_proprio on public.preco_manual for update to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()))
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy preco_manual_delete_proprio on public.preco_manual for delete to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

create policy mapeamento_csv_select_proprio on public.mapeamento_csv for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy mapeamento_csv_insert_proprio on public.mapeamento_csv for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy mapeamento_csv_update_proprio on public.mapeamento_csv for update to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()))
  with check (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy mapeamento_csv_delete_proprio on public.mapeamento_csv for delete to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

-- ---------------------------------------------------------------------------
-- 7. Calculo da renda fixa (security invoker; leem so linhas do proprio membro + series publicas)
-- ---------------------------------------------------------------------------
-- Dias uteis em [p_ini, p_fim): inclui o inicio, exclui o fim (convencao ANBIMA para o 252).
create function private.dias_uteis(p_ini date, p_fim date)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
    from generate_series(p_ini::timestamp, (p_fim - 1)::timestamp, interval '1 day') g(d)
   where extract(isodow from g.d) < 6
     and not exists (select 1 from public.feriado f where f.data = g.d::date)
$$;

-- Fator de acumulacao entre p_ini (inclusive) e p_fim (exclusive).
--  pre   : (1 + taxa)^(du/252)
--  cdi/selic: produto, por dia com taxa publicada, de (1 + taxa_dia x percentual)
--  ipca  : produto por mes de (1 + ipca_mes)^(fracao de du do mes) x (1 + taxa)^(du/252);
--          mes sem IPCA publicado usa a ultima variacao conhecida (estimativa = true)
-- estimativa = true quando faltam dados (dias sem taxa, mes de IPCA estimado, fim alem do calendario).
create function private.fator_renda_fixa(
  p_indexador text, p_pct numeric, p_taxa_aa_pct numeric, p_ini date, p_fim date)
returns table (fator numeric, estimativa boolean, dados_ate date)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_du        integer;
  v_n         integer;
  v_cobertura date;
  v_est       boolean := false;
  v_ate       date;
  v_fator     numeric;
  v_log       numeric := 0;
  v_mes       date;
  v_prox      date;
  v_frac      numeric;
  v_pub       numeric;
begin
  if p_ini is null or p_fim is null or p_fim <= p_ini then
    return query select 1::numeric, false, null::date;
    return;
  end if;
  v_du := private.dias_uteis(p_ini, p_fim);
  v_cobertura := (select make_date(extract(year from max(f.data))::integer + 1, 1, 1) from public.feriado f);
  v_est := coalesce(p_fim > v_cobertura, true);

  if p_indexador = 'pre' then
    return query select power(1 + p_taxa_aa_pct / 100, v_du::numeric / 252), v_est, p_fim;

  elsif p_indexador in ('cdi', 'selic') then
    select count(*)::integer, exp(coalesce(sum(ln(1 + s.valor / 100 * p_pct / 100)), 0)), max(s.data_ref) + 1
      into v_n, v_fator, v_ate
      from public.serie_indice s
     where s.serie = p_indexador and s.data_ref >= p_ini and s.data_ref < p_fim;
    return query select v_fator, v_est or v_n < v_du, v_ate;

  elsif p_indexador = 'ipca' then
    for v_mes in
      select g::date from generate_series(date_trunc('month', p_ini::timestamp),
                                          date_trunc('month', (p_fim - 1)::timestamp), interval '1 month') g
    loop
      v_prox := (v_mes + interval '1 month')::date;
      v_frac := private.dias_uteis(greatest(p_ini, v_mes), least(p_fim, v_prox))::numeric
                / private.dias_uteis(v_mes, v_prox);
      select s.valor into v_pub from public.serie_indice s where s.serie = 'ipca' and s.data_ref = v_mes;
      if v_pub is null then
        v_est := true;
        select s.valor into v_pub from public.serie_indice s
         where s.serie = 'ipca' and s.data_ref < v_mes order by s.data_ref desc limit 1;
      else
        v_ate := v_prox;
      end if;
      v_log := v_log + v_frac * ln(1 + coalesce(v_pub, 0) / 100);
    end loop;
    return query select exp(v_log) * power(1 + p_taxa_aa_pct / 100, v_du::numeric / 252), v_est, v_ate;

  else
    raise exception 'indexador desconhecido: %', p_indexador using errcode = 'RB002';
  end if;
end;
$$;

-- Valor bruto estimado de UM instrumento de renda fixa (Tesouro, CDB, LCI, LCA) na data p_data.
-- Cada aplicacao rende da sua data ate min(p_data, vencimento); resgate e uma aplicacao negativa.
-- Vencido: congela no vencimento. Devolve 0 linhas se o instrumento nao existe, nao e do chamador
-- (RLS) ou nao e de renda fixa.
create function public.valor_renda_fixa(
  p_instrumento_id uuid,
  p_data date default (now() at time zone 'America/Sao_Paulo')::date)
returns table (
  valor_bruto numeric, principal_liquido numeric, data_calculo date, vencido boolean, estimativa boolean,
  dados_ate date, indexador text, percentual_indexador_pct numeric, taxa_aa_pct numeric, vencimento date)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_i     public.instrumento%rowtype;
  v_fim   date;
  v_valor numeric := 0;
  v_princ numeric := 0;
  v_est   boolean := false;
  v_ate   date;
  o       record;
  f       record;
begin
  select * into v_i from public.instrumento i where i.id = p_instrumento_id;
  if v_i.id is null or v_i.classe not in ('tesouro', 'cdb', 'lci', 'lca') then
    return;
  end if;
  v_fim := least(p_data, v_i.vencimento);
  for o in
    select x.data_operacao,
           case when x.tipo in ('compra', 'aplicacao') then 1 else -1 end as sinal,
           coalesce(x.valor, x.quantidade * x.preco_unitario) as base
      from public.operacao x
     where x.instrumento_id = v_i.id and x.data_operacao <= p_data
  loop
    select * into f from private.fator_renda_fixa(
      v_i.indexador, v_i.percentual_indexador_pct, v_i.taxa_aa_pct, o.data_operacao, v_fim);
    v_valor := v_valor + o.sinal * o.base * f.fator;
    v_princ := v_princ + o.sinal * o.base;
    v_est := v_est or f.estimativa;
    v_ate := case when v_ate is null then f.dados_ate else least(v_ate, f.dados_ate) end;
  end loop;
  return query select round(v_valor, 2), round(v_princ, 2), v_fim, p_data >= v_i.vencimento, v_est, v_ate,
                      v_i.indexador, v_i.percentual_indexador_pct, v_i.taxa_aa_pct, v_i.vencimento;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Painel: posicoes e resumo (security invoker; so o proprio membro)
-- ---------------------------------------------------------------------------
-- Uma linha por instrumento com lancamentos ate p_data.
--  Renda variavel/fundo/outro: custo medio movel (compra soma custo + taxas; venda baixa pelo preco
--   medio e guarda o resultado realizado = liquido da venda - custo baixado). Valor = quantidade x
--   ultimo preco manual (<= p_data). Sem preco: valor_atual nulo, fonte_valor 'sem_preco'.
--  Tesouro/CDB/LCI/LCA: valor na curva (valor_renda_fixa); custo = principal liquido aplicado.
--  Valores monetarios saem arredondados a 2 casas (a soma dos totais confere com as linhas).
create function public.posicoes_carteira(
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

-- Totais por classe e geral (total = true). Posicoes encerradas nao entram em contagens, custo e
-- valor; o resultado realizado soma todas (inclusive as encerradas). resultado = valor_atual -
-- custo_com_valor (so posicoes com valor).
create function public.resumo_carteira(
  p_data date default (now() at time zone 'America/Sao_Paulo')::date,
  p_dias_atualidade integer default 7)
returns table (
  classe text, total boolean, n_posicoes integer, n_sem_valor integer, n_desatualizadas integer,
  custo numeric, custo_com_valor numeric, valor_atual numeric, resultado numeric, resultado_realizado numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.classe,
         grouping(p.classe) = 1,
         (count(*) filter (where not p.encerrada))::integer,
         (count(*) filter (where not p.encerrada and p.valor_atual is null))::integer,
         (count(*) filter (where not p.encerrada and p.desatualizada))::integer,
         coalesce(sum(p.custo) filter (where not p.encerrada), 0),
         coalesce(sum(p.custo) filter (where not p.encerrada and p.valor_atual is not null), 0),
         coalesce(sum(p.valor_atual) filter (where not p.encerrada), 0),
         coalesce(sum(p.resultado) filter (where not p.encerrada), 0),
         coalesce(sum(p.resultado_realizado), 0)
    from public.posicoes_carteira(p_data, p_dias_atualidade) p
   group by rollup (p.classe)
   order by grouping(p.classe), p.classe
$$;

-- ---------------------------------------------------------------------------
-- 9. Lancamento e importacao (atomicos, idempotentes, security invoker: a RLS vale)
-- ---------------------------------------------------------------------------
-- Uma linha normalizada pelo servidor: cadastra o instrumento (se novo) e grava a operacao.
-- Devolve {"ok":true,"inserida":bool,"instrumento_id":..,"operacao_id":..} ou
-- {"ok":false,"codigo":..,"campo":..,"mensagem":..}. Falha nunca deixa instrumento orfao.
create function private.inserir_linha_operacao(p_linha jsonb, p_importacao uuid, p_origem text)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid        uuid := (select auth.uid());
  c_permitidos constant text[] := array['linha', 'classe', 'codigo', 'nome', 'tipo', 'data', 'quantidade',
    'preco_unitario', 'valor', 'taxas', 'corretora', 'emissor', 'indexador', 'percentual_indexador', 'taxa',
    'vencimento', 'hash_linha'];
  c_num        constant text := '^[0-9]{1,15}(\.[0-9]{1,10})?$';
  c_data       constant text := '^[0-9]{4}-[0-9]{2}-[0-9]{2}$';
  v_campo      text;
  v_txt        text;
  v_classe     text;
  v_codigo     text;
  v_tipo       text;
  v_data       date;
  v_qtd        numeric;
  v_preco      numeric;
  v_valor      numeric;
  v_taxas      numeric;
  v_indexador  text;
  v_pct        numeric;
  v_taxa       numeric;
  v_venc       date;
  v_hash       text;
  v_inst       public.instrumento%rowtype;
  v_inst_id    uuid;
  v_op         uuid;
  v_constraint text;
  v_coluna     text;
begin
  if p_linha is null or jsonb_typeof(p_linha) <> 'object' then
    return jsonb_build_object('ok', false, 'codigo', 'linha_invalida', 'campo', null, 'mensagem', 'A linha deve ser um objeto');
  end if;
  select k into v_campo from jsonb_object_keys(p_linha) k where k <> all (c_permitidos) limit 1;
  if v_campo is not null then
    return jsonb_build_object('ok', false, 'codigo', 'campo_desconhecido', 'campo', left(v_campo, 40),
                              'mensagem', 'Coluna nao aceita');
  end if;
  select e.key into v_campo from jsonb_each(p_linha) e where jsonb_typeof(e.value) not in ('string', 'number', 'null') limit 1;
  if v_campo is not null then
    return jsonb_build_object('ok', false, 'codigo', 'formato_invalido', 'campo', v_campo, 'mensagem', 'Valor deve ser texto ou numero');
  end if;

  foreach v_campo in array array['quantidade', 'preco_unitario', 'valor', 'taxas', 'percentual_indexador', 'taxa'] loop
    v_txt := nullif(btrim(p_linha ->> v_campo), '');
    if v_txt is not null and v_txt !~ c_num then
      return jsonb_build_object('ok', false, 'codigo', 'formato_invalido', 'campo', v_campo,
                                'mensagem', 'Use numero positivo com ponto decimal, ate 10 casas');
    end if;
  end loop;
  foreach v_campo in array array['data', 'vencimento'] loop
    v_txt := nullif(btrim(p_linha ->> v_campo), '');
    if v_txt is not null and v_txt !~ c_data then
      return jsonb_build_object('ok', false, 'codigo', 'formato_invalido', 'campo', v_campo, 'mensagem', 'Use a data no formato aaaa-mm-dd');
    end if;
  end loop;
  v_hash := nullif(btrim(p_linha ->> 'hash_linha'), '');
  if p_origem = 'csv' and (v_hash is null or v_hash !~ '^[0-9a-f]{64}$') then
    return jsonb_build_object('ok', false, 'codigo', 'formato_invalido', 'campo', 'hash_linha', 'mensagem', 'hash_linha deve ser SHA-256 em hexadecimal minusculo');
  end if;
  if p_origem <> 'csv' then
    v_hash := null;
  end if;

  v_classe    := nullif(btrim(p_linha ->> 'classe'), '');
  v_codigo    := nullif(btrim(p_linha ->> 'codigo'), '');
  v_tipo      := nullif(btrim(p_linha ->> 'tipo'), '');
  v_data      := nullif(btrim(p_linha ->> 'data'), '')::date;
  v_qtd       := nullif(btrim(p_linha ->> 'quantidade'), '')::numeric;
  v_preco     := nullif(btrim(p_linha ->> 'preco_unitario'), '')::numeric;
  v_valor     := nullif(btrim(p_linha ->> 'valor'), '')::numeric;
  v_taxas     := coalesce(nullif(btrim(p_linha ->> 'taxas'), '')::numeric, 0);
  v_indexador := nullif(btrim(p_linha ->> 'indexador'), '');
  v_pct       := nullif(btrim(p_linha ->> 'percentual_indexador'), '')::numeric;
  v_taxa      := nullif(btrim(p_linha ->> 'taxa'), '')::numeric;
  v_venc      := nullif(btrim(p_linha ->> 'vencimento'), '')::date;
  if v_classe in ('acao', 'fii', 'etf', 'bdr') then
    v_codigo := upper(v_codigo);
  elsif v_classe = 'fundo' then
    v_codigo := regexp_replace(v_codigo, '[^0-9]', '', 'g');
  end if;

  select * into v_inst from public.instrumento i
   where i.membro_id = v_uid and i.classe = v_classe and i.codigo = v_codigo;
  if v_inst.id is not null then
    if (v_indexador is not null and v_indexador is distinct from v_inst.indexador)
       or (v_pct is not null and v_pct is distinct from v_inst.percentual_indexador_pct)
       or (v_taxa is not null and v_taxa is distinct from v_inst.taxa_aa_pct)
       or (v_venc is not null and v_venc is distinct from v_inst.vencimento) then
      return jsonb_build_object('ok', false, 'codigo', 'termos_divergentes', 'campo', 'codigo',
                                'mensagem', 'O instrumento ja existe com outros termos (indexador, taxa ou vencimento)');
    end if;
    v_inst_id := v_inst.id;
  else
    insert into public.instrumento (membro_id, classe, codigo, nome, emissor, indexador,
                                    percentual_indexador_pct, taxa_aa_pct, vencimento)
    values (v_uid, v_classe, v_codigo, nullif(btrim(p_linha ->> 'nome'), ''), nullif(btrim(p_linha ->> 'emissor'), ''),
            v_indexador, v_pct, v_taxa, v_venc)
    returning id into v_inst_id;
  end if;

  insert into public.operacao (membro_id, instrumento_id, importacao_id, tipo, data_operacao, quantidade,
                               preco_unitario, valor, taxas, corretora, origem, hash_linha)
  values (v_uid, v_inst_id, p_importacao, v_tipo, v_data, v_qtd, v_preco, v_valor, v_taxas,
          nullif(btrim(p_linha ->> 'corretora'), ''), p_origem, v_hash)
  on conflict (membro_id, hash_linha) do nothing
  returning id into v_op;

  return jsonb_build_object('ok', true, 'inserida', v_op is not null, 'instrumento_id', v_inst_id, 'operacao_id', v_op);
exception
  when check_violation or not_null_violation or string_data_right_truncation or numeric_value_out_of_range
       or invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
    get stacked diagnostics v_constraint = constraint_name, v_coluna = column_name;
    return jsonb_build_object('ok', false, 'codigo', 'violacao_regra', 'campo', coalesce(v_constraint, v_coluna),
                              'mensagem', 'Valor fora das regras do cadastro');
  when sqlstate 'RB002' then
    return jsonb_build_object('ok', false, 'codigo', 'regra_negocio', 'campo', null, 'mensagem', sqlerrm);
end;
$$;

-- Lancamento manual atomico (instrumento + operacao). Erros: RB002 (linha invalida; detail =
-- "codigo:campo"), RB001 (saldo), 42501 (membro sem acesso), 28000 (sem sessao).
create function public.registrar_operacao(p_linha jsonb)
returns uuid
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if (select auth.uid()) is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_apto()) then
    raise exception 'membro sem acesso aos dados' using errcode = '42501';
  end if;
  v_res := private.inserir_linha_operacao(p_linha, null, 'manual');
  if not (v_res ->> 'ok')::boolean then
    raise exception '%', coalesce(v_res ->> 'mensagem', 'linha invalida')
      using errcode = 'RB002', detail = (v_res ->> 'codigo') || ':' || coalesce(v_res ->> 'campo', '');
  end if;
  return (v_res ->> 'operacao_id')::uuid;
end;
$$;

-- Importacao em lote (1 a 2000 linhas ja validadas e normalizadas pelo servidor), idempotente por
-- hash_linha. p_confirmar = false e a previa: faz tudo, devolve o resultado e desfaz.
-- Tudo ou nada: com qualquer erro nada e gravado. Resultado:
-- {"confirmada":bool,"importacao_id":uuid|null,"novas":n,"existentes":n,"erros":[{"indice","linha","codigo","campo","mensagem"}]}
-- Sem linhas novas (reimportacao) nao cria lote: importacao_id nulo e novas = 0.
create function public.importar_operacoes(
  p_hash_arquivo text, p_linhas jsonb, p_confirmar boolean default true, p_ignoradas integer default 0)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_imp     uuid := gen_random_uuid();
  v_n       integer;
  v_i       integer := 0;
  v_linha   jsonb;
  v_res     jsonb;
  v_erros   jsonb := '[]'::jsonb;
  v_novas   integer := 0;
  v_exist   integer := 0;
  v_primeira jsonb := '{}'::jsonb;
  v_ok      boolean := false;
  v_lote    uuid;
  r         record;
begin
  if v_uid is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  if not (select private.membro_apto()) then
    raise exception 'membro sem acesso aos dados' using errcode = '42501';
  end if;
  if p_hash_arquivo is null or p_hash_arquivo !~ '^[0-9a-f]{64}$' then
    raise exception 'hash do arquivo invalido (SHA-256 hexadecimal minusculo)' using errcode = 'RB003';
  end if;
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array' then
    raise exception 'as linhas devem ser uma lista' using errcode = 'RB003';
  end if;
  v_n := jsonb_array_length(p_linhas);
  if v_n < 1 or v_n > 2000 then
    raise exception 'a importacao aceita de 1 a 2000 linhas' using errcode = 'RB003';
  end if;
  if p_ignoradas is null or p_ignoradas < 0 or p_ignoradas > 2000 then
    raise exception 'contagem de linhas ignoradas invalida' using errcode = 'RB003';
  end if;

  perform set_config('plutos.adiar_saldo', 'on', true);
  begin
    for v_linha in select e.value from jsonb_array_elements(p_linhas) with ordinality as e(value, ord) order by e.ord loop
      v_i := v_i + 1;
      v_res := private.inserir_linha_operacao(v_linha, v_imp, 'csv');
      if (v_res ->> 'ok')::boolean then
        if (v_res ->> 'inserida')::boolean then v_novas := v_novas + 1; else v_exist := v_exist + 1; end if;
        if not (v_primeira ? (v_res ->> 'instrumento_id')) then
          v_primeira := v_primeira || jsonb_build_object(v_res ->> 'instrumento_id', v_i);
        end if;
      else
        v_erros := v_erros || jsonb_build_array(
          jsonb_build_object('indice', v_i, 'linha', v_linha -> 'linha') || (v_res - 'ok'));
      end if;
    end loop;

    if jsonb_array_length(v_erros) = 0 then
      for r in select s.instrumento_id, s.codigo, s.data_operacao
                 from private.saldo_negativo(array(select k::uuid from jsonb_object_keys(v_primeira) k)) s loop
        v_erros := v_erros || jsonb_build_array(jsonb_build_object(
          'indice', (v_primeira ->> r.instrumento_id::text)::integer, 'linha', null,
          'codigo', 'venda_acima_da_quantidade', 'campo', 'quantidade',
          'mensagem', format('Venda de %s acima da quantidade disponivel em %s', r.codigo, r.data_operacao)));
      end loop;
    end if;

    if jsonb_array_length(v_erros) = 0 and p_confirmar then
      if v_novas > 0 then
        insert into public.importacao (id, membro_id, hash_arquivo, linhas_total, linhas_novas, linhas_existentes, linhas_ignoradas)
        values (v_imp, v_uid, p_hash_arquivo, v_n, v_novas, v_exist, p_ignoradas);
        v_lote := v_imp;
      end if;
      v_ok := true;
    else
      raise exception 'previa ou erros: desfaz' using errcode = 'RB900';
    end if;
  exception when sqlstate 'RB900' then
    null;
  end;
  perform set_config('plutos.adiar_saldo', 'off', true);

  return jsonb_build_object('confirmada', v_ok, 'importacao_id', v_lote, 'novas', v_novas,
                            'existentes', v_exist, 'erros', v_erros);
end;
$$;

-- Desfaz um lote: apaga as operacoes dele e marca a importacao como desfeita. Devolve quantas
-- operacoes apagou (0 se ja estava desfeita). RB004 se o lote nao existe ou nao e do chamador;
-- RB001 se apagar deixaria algum saldo negativo (vendas posteriores dependem do lote).
create function public.desfazer_importacao(p_importacao_id uuid)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_status text;
  v_n      integer;
begin
  select i.status into v_status from public.importacao i where i.id = p_importacao_id;
  if v_status is null then
    raise exception 'importacao nao encontrada' using errcode = 'RB004';
  end if;
  if v_status = 'desfeita' then
    return 0;
  end if;
  delete from public.operacao o where o.importacao_id = p_importacao_id;
  get diagnostics v_n = row_count;
  update public.importacao i set status = 'desfeita', desfeita_em = now() where i.id = p_importacao_id;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. EXECUTE: nada por PUBLIC/anon/jobs; authenticated so no que precisa
-- ---------------------------------------------------------------------------
revoke all on function private.cnpj_valido(text) from public, anon;
revoke all on function private.dias_uteis(date, date) from public, anon;
revoke all on function private.fator_renda_fixa(text, numeric, numeric, date, date) from public, anon;
revoke all on function private.saldo_negativo(uuid[]) from public, anon;
revoke all on function private.inserir_linha_operacao(jsonb, uuid, text) from public, anon;
grant execute on function private.cnpj_valido(text) to authenticated;
grant execute on function private.dias_uteis(date, date) to authenticated;
grant execute on function private.fator_renda_fixa(text, numeric, numeric, date, date) to authenticated;
grant execute on function private.saldo_negativo(uuid[]) to authenticated;
grant execute on function private.inserir_linha_operacao(jsonb, uuid, text) to authenticated;

revoke all on function public.valor_renda_fixa(uuid, date) from public, anon, authenticated;
revoke all on function public.posicoes_carteira(date, integer) from public, anon, authenticated;
revoke all on function public.resumo_carteira(date, integer) from public, anon, authenticated;
revoke all on function public.registrar_operacao(jsonb) from public, anon, authenticated;
revoke all on function public.importar_operacoes(text, jsonb, boolean, integer) from public, anon, authenticated;
revoke all on function public.desfazer_importacao(uuid) from public, anon, authenticated;
grant execute on function public.valor_renda_fixa(uuid, date) to authenticated;
grant execute on function public.posicoes_carteira(date, integer) to authenticated;
grant execute on function public.resumo_carteira(date, integer) to authenticated;
grant execute on function public.registrar_operacao(jsonb) to authenticated;
grant execute on function public.importar_operacoes(text, jsonb, boolean, integer) to authenticated;
grant execute on function public.desfazer_importacao(uuid) to authenticated;
