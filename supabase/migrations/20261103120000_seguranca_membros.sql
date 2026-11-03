-- PLUTOS - Migracao 1: seguranca e membros (T-0004 / M0).
-- Controles: SEC-001 (papeis de banco de privilegio minimo), SEC-002 (papel nao
-- editavel), C-01 (toda tabela com RLS), C-02/C-03 (isolamento entre membros).
-- Reversao: supabase/rollback/20261103120000_seguranca_membros_down.sql (apenas local).

-- ---------------------------------------------------------------------------
-- 0. Padrao seguro: tabelas, funcoes e sequencias novas em public nascem SEM
--    privilegios para anon/authenticated. Cada migracao concede o que precisa.
-- ---------------------------------------------------------------------------
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

-- Schema privado: funcoes auxiliares fora da API (PostgREST so expoe public).
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------
create table public.membro (
  id        uuid primary key references auth.users (id) on delete cascade,
  papel     text not null default 'familiar' check (papel in ('titular', 'familiar')),
  ativo     boolean not null default true,
  criado_em timestamptz not null default now()
);
comment on table public.membro is 'Pessoa do grupo. papel so muda por SQL do titular no painel/migracao (SEC-002).';

create table public.consentimento (
  id           bigint generated always as identity primary key,
  membro_id    uuid not null references public.membro (id) on delete cascade,
  versao_termo text not null check (char_length(versao_termo) between 1 and 32),
  aceito_em    timestamptz not null default now(),
  unique (membro_id, versao_termo)
);
comment on table public.consentimento is 'Aceite do termo (LGPD). Imutavel pelo app: so insert.';

alter table public.membro enable row level security;
alter table public.consentimento enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Funcoes auxiliares (security definer, search_path vazio)
-- ---------------------------------------------------------------------------
-- Membro autenticado, ativo e com consentimento registrado.
create function private.membro_apto()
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

-- Membro autenticado e ativo (consentimento ainda nao exigido): usado so para
-- permitir o proprio aceite do termo.
create function private.membro_ativo()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membro m
    where m.id = (select auth.uid()) and m.ativo
  );
$$;

revoke all on function private.membro_apto() from public, anon;
revoke all on function private.membro_ativo() from public, anon;
grant execute on function private.membro_apto() to authenticated;
grant execute on function private.membro_ativo() to authenticated;

-- Gatilho: todo novo usuario do Auth vira membro familiar ativo.
create function private.criar_membro()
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
revoke all on function private.criar_membro() from public, anon, authenticated;

create trigger criar_membro_apos_insert_em_auth_users
  after insert on auth.users
  for each row execute function private.criar_membro();

-- Defesa em profundidade (SEC-002): mesmo que um dia surja um grant ou politica
-- de UPDATE em membro, papel e id nao mudam por sessao de API.
create function private.proteger_membro()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user in ('anon', 'authenticated') then
    if new.papel is distinct from old.papel or new.id is distinct from old.id then
      raise exception 'papel e id do membro nao podem ser alterados pela API' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.proteger_membro() from public, anon, authenticated;

create trigger proteger_membro_antes_update
  before update on public.membro
  for each row execute function private.proteger_membro();

-- ---------------------------------------------------------------------------
-- 3. Politicas RLS e privilegios
--    membro: somente SELECT do proprio registro. Nenhuma politica nem grant de
--    escrita (papel e ativo so mudam pelo titular, via painel/SQL).
-- ---------------------------------------------------------------------------
revoke all on public.membro from public, anon, authenticated;
revoke all on public.consentimento from public, anon, authenticated;

grant select on public.membro to authenticated;
create policy membro_select_proprio on public.membro
  for select to authenticated
  using (id = (select auth.uid()) and (select private.membro_apto()));

-- consentimento: le o proprio (se apto) e insere o proprio aceite (se ativo).
-- Colunas de insert restritas: o app nao escolhe aceito_em nem id.
grant select on public.consentimento to authenticated;
grant insert (membro_id, versao_termo) on public.consentimento to authenticated;

create policy consentimento_select_proprio on public.consentimento
  for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

create policy consentimento_insert_proprio on public.consentimento
  for insert to authenticated
  with check (membro_id = (select auth.uid()) and (select private.membro_ativo()));

-- ---------------------------------------------------------------------------
-- 4. Funcoes publicas (RPC) para usuarios autenticados
-- ---------------------------------------------------------------------------
-- Estado do proprio chamador, para a tela de consentimento/suspensao. Expoe
-- apenas dois booleanos do proprio usuario.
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

-- Exclusao da propria conta (LGPD), sem chave secreta. Apaga somente auth.uid();
-- membro e consentimento saem em cascata.
create function public.excluir_minha_conta()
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

revoke all on function public.meu_estado() from public, anon, authenticated;
revoke all on function public.excluir_minha_conta() from public, anon, authenticated;
grant execute on function public.meu_estado() to authenticated;
grant execute on function public.excluir_minha_conta() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Papeis de banco de privilegio minimo para os futuros jobs (SEC-001)
--    NOLOGIN e sem herdar privilegios: o operador habilita login e define a
--    senha FORA do repositorio. Cada migracao futura concede grants minimos
--    por tabela. job_ml (FinBERT) nunca recebe acesso a dados de carteira.
-- ---------------------------------------------------------------------------
do $$
declare
  r text;
begin
  foreach r in array array['job_coleta', 'job_analise', 'job_manutencao', 'job_ml'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format(
        'create role %I nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls',
        r
      );
    end if;
  end loop;
end
$$;

comment on role job_coleta is 'Coletores de dados de mercado. Sem acesso a carteiras (SEC-001).';
comment on role job_analise is 'Analise e geracao de sinais. Grants minimos por tabela, a definir.';
comment on role job_manutencao is 'Retencao e saude dos dados.';
comment on role job_ml is 'FinBERT: apenas titulos de noticias; nunca carteiras (SEC-001).';

revoke all on schema public from job_coleta, job_analise, job_manutencao, job_ml;
revoke all on schema private from job_coleta, job_analise, job_manutencao, job_ml;
revoke all on public.membro from job_coleta, job_analise, job_manutencao, job_ml;
revoke all on public.consentimento from job_coleta, job_analise, job_manutencao, job_ml;
