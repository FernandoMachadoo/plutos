-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261107140000_carteira_m1.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES do rollback da migracao 20261107120000.
-- Atencao: APAGA todas as tabelas da carteira e os dados que elas contem.

drop function if exists public.desfazer_importacao(uuid);
drop function if exists public.importar_operacoes(text, jsonb, boolean, integer);
drop function if exists public.registrar_operacao(jsonb);
drop function if exists public.resumo_carteira(date, integer);
drop function if exists public.posicoes_carteira(date, integer);
drop function if exists public.valor_renda_fixa(uuid, date);

drop table if exists public.mapeamento_csv;
drop table if exists public.preco_manual;
drop table if exists public.operacao;
drop table if exists public.importacao;
drop table if exists public.instrumento;
drop table if exists public.feriado;
drop table if exists public.serie_indice;

drop function if exists private.inserir_linha_operacao(jsonb, uuid, text);
drop function if exists private.fator_renda_fixa(text, numeric, numeric, date, date);
drop function if exists private.dias_uteis(date, date);
drop function if exists private.saldo_negativo(uuid[]);
drop function if exists private.trg_operacao_saldo();
drop function if exists private.validar_preco_manual();
drop function if exists private.validar_operacao();
drop function if exists private.cnpj_valido(text);

-- Janela de autenticacao recente volta a 300 s (migracao 3).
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
  janela   constant bigint := 300;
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
