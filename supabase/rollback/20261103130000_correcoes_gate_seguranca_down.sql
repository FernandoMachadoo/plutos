-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261103130000_correcoes_gate_seguranca.
-- Nao e aplicada pelo Supabase CLI. Restaura o comportamento da migracao 1.
-- Aplicar ANTES do rollback da migracao 1 (ordem inversa).
alter default privileges for role postgres grant execute on functions to public;

drop trigger if exists ativar_membro_convidado_apos_update_em_auth_users on auth.users;
drop function if exists private.ativar_membro_convidado();

create or replace function private.criar_membro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.membro (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function public.excluir_minha_conta()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;
  delete from auth.users where id = v_uid;
end;
$$;
-- Os "revoke all ... from public" em tables/sequences nao sao desfeitos (padrao desejado).
-- Funcoes criadas enquanto a migracao 2 estava ativa ficam sem EXECUTE para PUBLIC.
