-- PLUTOS - Migracao 6: correcoes da carteira do M1 (T-0005, rodada de correcao do backend).
--   D-01   DELETE /auth/v1/admin/users/<id> devolvia 500: o gatilho de saldo (SECURITY INVOKER) rodava como
--          supabase_auth_admin, que nao tem USAGE no schema private. Passa a ser SECURITY DEFINER.
--   SEC-001 teto de lancamentos por membro (custo da renda fixa e do painel).
--   SEC-003 vendas concorrentes do mesmo instrumento sao serializadas por trava consultiva transacional.
-- Nao edita migracoes anteriores. Reversao (somente local): supabase/rollback/20261107180000_correcoes_carteira_exclusao_teto_saldo_down.sql
--
-- Codigo de erro novo (SQLSTATE; o PostgREST o devolve em "code"):
--   RB005 limite de lancamentos por membro excedido (total ou renda fixa)

-- ---------------------------------------------------------------------------
-- 1. SEC-003: trava por instrumento (sempre em ordem de id, para nao gerar deadlock entre sessoes)
-- ---------------------------------------------------------------------------
-- pg_advisory_xact_lock e transacional: solta no COMMIT/ROLLBACK. SELECT ... FOR UPDATE no instrumento
-- nao serve: o INSERT em operacao ja segura FOR KEY SHARE na linha do instrumento (FK) e duas sessoes
-- se bloqueariam mutuamente (deadlock). Colisao de hash so causa espera extra, nunca erro de saldo.
create function private.travar_instrumentos(p_ids uuid[])
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  for v_id in select distinct x from unnest(p_ids) x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('plutos:instrumento:' || v_id::text, 0));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. SEC-001: teto de lancamentos por membro
-- ---------------------------------------------------------------------------
-- Custo medido (banco local, CDB prefixado 2000-01-03 a 2100-12-31, pior caso): ~2,6 ms por lancamento
-- de renda fixa em valor_renda_fixa (500 lancamentos = 1,3 s; 2000 = 4,9 s). O papel authenticated do
-- Supabase hospedado costuma ter statement_timeout de 8 s. Por isso:
--   * 5000 lancamentos no total por membro (renda variavel e fundos custam pouco);
--   * 1500 lancamentos de renda fixa (Tesouro, CDB, LCI, LCA) por membro: pior caso ~3,9 s, abaixo de 8 s.
-- O uso familiar real fica ordens de grandeza abaixo. Alterar aqui exige nova migracao e novo teste.
create function private.limites_carteira()
returns table (total integer, renda_fixa integer)
language sql
immutable
set search_path = ''
as $$ select 5000, 1500 $$;

-- Devolve NULL se o membro esta dentro dos limites, ou a mensagem (ASCII, sem dados pessoais).
-- Serializa por membro (trava consultiva) para que duas sessoes nao estourem o teto juntas.
-- SECURITY INVOKER: chamada pelo membro, a RLS limita a contagem as linhas dele.
create function private.teto_excedido(p_membro uuid)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_total bigint;
  v_rf    bigint;
  v_lim   record;
begin
  perform pg_advisory_xact_lock(hashtextextended('plutos:membro:' || p_membro::text, 0));
  select count(*), count(*) filter (where i.classe in ('tesouro', 'cdb', 'lci', 'lca'))
    into v_total, v_rf
    from public.operacao o
    join public.instrumento i on i.id = o.instrumento_id and i.membro_id = o.membro_id
   where o.membro_id = p_membro;
  select * into v_lim from private.limites_carteira();
  if v_total > v_lim.total then
    return format('Limite de %s lancamentos por membro excedido; apague lancamentos antigos ou encerrados', v_lim.total);
  elsif v_rf > v_lim.renda_fixa then
    return format('Limite de %s lancamentos de renda fixa por membro excedido; apague lancamentos antigos ou encerrados', v_lim.renda_fixa);
  end if;
  return null;
end;
$$;

-- Gatilho de instrucao: vale para INSERT direto (PostgREST), registrar_operacao e importacao fora do lote.
-- Na importacao em lote (GUC local plutos.adiar_saldo = on) a checagem e feita uma vez no fim de
-- importar_operacoes, para nao contar 2000 vezes.
create function private.trg_operacao_teto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membro uuid;
  v_msg    text;
begin
  if current_setting('plutos.adiar_saldo', true) = 'on' then
    return null;
  end if;
  for v_membro in select distinct n.membro_id from novas n order by 1 loop
    v_msg := private.teto_excedido(v_membro);
    if v_msg is not null then
      raise exception '%', v_msg using errcode = 'RB005';
    end if;
  end loop;
  return null;
end;
$$;
create trigger operacao_teto_ins after insert on public.operacao
  referencing new table as novas for each statement execute function private.trg_operacao_teto();

-- ---------------------------------------------------------------------------
-- 3. D-01 + SEC-003: gatilho de saldo SECURITY DEFINER, com trava por instrumento
-- ---------------------------------------------------------------------------
-- Por que DEFINER: a exclusao em cascata (auth.users -> membro -> instrumento -> operacao) dispara este
-- gatilho de instrucao como o papel que apagou o usuario (supabase_auth_admin no painel/API Admin do Auth),
-- que nao e dono nem tem USAGE em private. Como DEFINER ele roda como o dono (postgres), com search_path
-- vazio, e so le as tabelas de transicao do proprio comando; o EXECUTE continua revogado de todos.
-- Na exclusao, instrumentos cujo membro ja foi apagado (cascata em curso) nao sao checados: a ordem das
-- cascatas nao pode bloquear a exclusao da conta.
create or replace function private.trg_operacao_saldo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r     record;
  v_ids uuid[];
begin
  if current_setting('plutos.adiar_saldo', true) = 'on' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    v_ids := array(select distinct n.instrumento_id from novas n order by 1);
  elsif tg_op = 'DELETE' then
    v_ids := array(select distinct a.instrumento_id from antigas a
                    where exists (select 1 from public.membro m where m.id = a.membro_id) order by 1);
  else
    v_ids := array(select x.instrumento_id from (
                     select n.instrumento_id from novas n union select a.instrumento_id from antigas a) x
                   order by 1);
  end if;
  -- Serializa vendas/apagamentos concorrentes do mesmo instrumento: a sessao seguinte espera o COMMIT da
  -- anterior e a consulta abaixo (novo snapshot, READ COMMITTED) ja enxerga a venda dela.
  perform private.travar_instrumentos(v_ids);
  for r in select * from private.saldo_negativo(v_ids) limit 1 loop
    if tg_op = 'INSERT' then
      raise exception 'venda de % acima da quantidade disponivel em %', r.codigo, r.data_operacao using errcode = 'RB001';
    elsif tg_op = 'DELETE' then
      raise exception 'a exclusao deixaria % com saldo negativo em %', r.codigo, r.data_operacao using errcode = 'RB001';
    else
      raise exception 'a alteracao deixaria % com saldo negativo em %', r.codigo, r.data_operacao using errcode = 'RB001';
    end if;
  end loop;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. importar_operacoes: trava por instrumento e teto no fim do lote (mesmo corpo da migracao 4 + 2 blocos)
-- ---------------------------------------------------------------------------
create or replace function public.importar_operacoes(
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
  v_msg     text;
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
      -- SEC-003: serializa com vendas concorrentes dos mesmos instrumentos (ordem: instrumentos, depois membro)
      perform private.travar_instrumentos(array(select k::uuid from jsonb_object_keys(v_primeira) k));
      -- SEC-001: teto de lancamentos por membro, uma vez por lote
      v_msg := private.teto_excedido(v_uid);
      if v_msg is not null then
        v_erros := v_erros || jsonb_build_array(jsonb_build_object(
          'indice', 1, 'linha', null, 'codigo', 'limite_de_lancamentos', 'campo', null, 'mensagem', v_msg));
      end if;
    end if;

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

-- ---------------------------------------------------------------------------
-- 5. EXECUTE (negacao por padrao). Gatilhos: ninguem. Auxiliares chamados pelo membro: so authenticated.
-- ---------------------------------------------------------------------------
revoke all on function private.trg_operacao_saldo() from public, anon, authenticated;
revoke all on function private.trg_operacao_teto() from public, anon, authenticated;
revoke all on function private.travar_instrumentos(uuid[]) from public, anon;
revoke all on function private.limites_carteira() from public, anon;
revoke all on function private.teto_excedido(uuid) from public, anon;
grant execute on function private.travar_instrumentos(uuid[]) to authenticated;
grant execute on function private.limites_carteira() to authenticated;
grant execute on function private.teto_excedido(uuid) to authenticated;
