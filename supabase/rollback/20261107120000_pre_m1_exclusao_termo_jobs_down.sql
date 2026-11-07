-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261107120000_pre_m1_exclusao_termo_jobs.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES dos rollbacks das migracoes 2 e 1.
-- Atencao: apaga a trilha private.evento_seguranca (dados de auditoria).

-- excluir_minha_conta: volta ao corpo da migracao 2 (sem autenticacao recente nem trilha).
create or replace function public.excluir_minha_conta()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_titular_ativo boolean;
  v_outros_titulares bigint;
begin
  if v_uid is null then
    raise exception 'nao autenticado' using errcode = '28000';
  end if;

  perform 1 from public.membro m where m.papel = 'titular' and m.ativo order by m.id for update;

  select exists (select 1 from public.membro m where m.id = v_uid and m.papel = 'titular' and m.ativo)
    into v_titular_ativo;
  select count(*) into v_outros_titulares
    from public.membro m where m.papel = 'titular' and m.ativo and m.id <> v_uid;

  if v_titular_ativo and v_outros_titulares = 0 then
    raise exception 'unico titular ativo: transfira o papel de titular antes de excluir a conta'
      using errcode = '55000';
  end if;

  delete from auth.users where id = v_uid;
end;
$$;

drop function if exists private.autenticacao_recente();
drop table if exists private.evento_seguranca;

-- meu_estado: volta a (ativo, consentiu) com consentimento de qualquer versao.
drop function public.meu_estado();
create function public.meu_estado()
returns table (ativo boolean, consentiu boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select m.ativo,
         exists (select 1 from public.consentimento c where c.membro_id = m.id)
  from public.membro m
  where m.id = (select auth.uid());
$$;
revoke all on function public.meu_estado() from public, anon, authenticated;
grant execute on function public.meu_estado() to authenticated;

alter policy consentimento_insert_proprio on public.consentimento
  with check (membro_id = (select auth.uid()) and (select private.membro_ativo()));

create or replace function private.membro_apto()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.membro m
    where m.id = (select auth.uid())
      and m.ativo
      and exists (select 1 from public.consentimento c where c.membro_id = m.id)
  );
$$;

drop function if exists private.versao_termo_vigente();
-- Os revokes/default privileges dos papeis de jobs (secao 3) sao idempotentes e nao sao desfeitos.
