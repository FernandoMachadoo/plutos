-- PLUTOS - Migracao 2: correcoes do Quality Gate da fundacao (T-0004 / M0).
-- R-01/A-02: EXECUTE de PUBLIC em funcoes novas. R-03/A-04: unico titular ativo nao
-- exclui a propria conta. R-04: gatilho de auth.users so ativa usuario convidado.
-- Migracao nova (a 20261103120000 ja foi aplicada e nao e editada).
-- Reversao: supabase/rollback/20261103130000_correcoes_gate_seguranca_down.sql (apenas local).

-- ---------------------------------------------------------------------------
-- 1. R-01: o Postgres concede EXECUTE a PUBLIC em toda funcao nova, e anon herda
--    de PUBLIC (o revoke da migracao 1 atingia so concessoes explicitas a
--    anon/authenticated). Como a concessao implicita e GLOBAL, a revogacao nao
--    pode usar "in schema": vale para todos os schemas de objetos criados por
--    postgres (public e private). Cada migracao concede EXECUTE de forma explicita.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke all on tables from public;
alter default privileges for role postgres in schema public revoke all on sequences from public;

-- ---------------------------------------------------------------------------
-- 2. R-04: so usuario convidado nasce ativo. O Auth preenche auth.users.invited_at
--    no invite (admin/convite e generate_link type=invite); autocadastro e
--    admin createUser deixam invited_at nulo, e o titular ativa o membro por SQL.
--    Corpo identico ao da migracao 1, exceto a coluna ativo.
-- ---------------------------------------------------------------------------
create or replace function private.criar_membro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.membro (id, ativo)
  values (new.id, new.invited_at is not null)
  on conflict (id) do nothing;
  return new;
end;
$$;

-- O Auth (GoTrue) cria o usuario do invite e so DEPOIS grava invited_at (verificado
-- no banco local: o gatilho de insert sozinho deixava o convidado inativo). Por isso
-- a transicao invited_at nulo -> preenchido tambem ativa o membro. Dispara uma unica
-- vez por usuario; mudancas posteriores de invited_at nao reativam membro suspenso.
create function private.ativar_membro_convidado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.membro set ativo = true where id = new.id;
  return new;
end;
$$;
revoke all on function private.ativar_membro_convidado() from public, anon, authenticated;

create trigger ativar_membro_convidado_apos_update_em_auth_users
  after update of invited_at on auth.users
  for each row
  when (old.invited_at is null and new.invited_at is not null)
  execute function private.ativar_membro_convidado();

-- ---------------------------------------------------------------------------
-- 3. R-03: o unico titular ativo nao exclui a propria conta (o grupo ficaria sem
--    quem convide e suspenda). FOR UPDATE nas linhas de titulares ativos serializa
--    exclusoes concorrentes de dois titulares, evitando que ambos passem na checagem.
--    Dono, search_path e grants permanecem (create or replace preserva o ACL).
-- ---------------------------------------------------------------------------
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
