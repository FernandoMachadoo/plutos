-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261107180000_correcoes_carteira_exclusao_teto_saldo.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES dos rollbacks das migracoes anteriores.
-- Restaura o gatilho de saldo da migracao 4 (SECURITY INVOKER, sem trava: reabre D-01 e SEC-003) e o
-- corpo anterior de importar_operacoes; remove o teto de lancamentos (reabre SEC-001).

drop trigger if exists operacao_teto_ins on public.operacao;
drop function if exists private.trg_operacao_teto();
drop function if exists private.teto_excedido(uuid);
drop function if exists private.limites_carteira();

create or replace function private.trg_operacao_saldo()
returns trigger
language plpgsql
security invoker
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

drop function if exists private.travar_instrumentos(uuid[]);
