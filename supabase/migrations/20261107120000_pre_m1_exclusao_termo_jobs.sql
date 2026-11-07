-- PLUTOS - Migracao 3: pendencias de seguranca antes do M1 (T-0004 follow-up).
-- F-04/R-03: excluir_minha_conta() exige autenticacao recente e deixa trilha sem dados pessoais.
-- R-05: versao vigente do termo imposta no banco (meu_estado, membro_apto, INSERT).
-- R-08: grants minimos explicitos dos papeis de jobs.
-- Reversao: supabase/rollback/20261107120000_pre_m1_exclusao_termo_jobs_down.sql (apenas local).

-- ---------------------------------------------------------------------------
-- 1. R-05: versao vigente do termo. Trocar de versao e uma migracao nova que
--    redefine esta funcao; quem aceitou so a versao anterior volta a ser
--    "sem consentimento" (membro_apto = false) ate aceitar a nova.
--    O frontend (src/modules/identidade/termo.ts, VERSAO_TERMO) deve enviar o
--    mesmo valor; meu_estado() devolve a versao exigida para ele conferir.
-- ---------------------------------------------------------------------------
create function private.versao_termo_vigente()
returns text
language sql
immutable
set search_path = ''
as $$ select '1'::text $$;

revoke all on function private.versao_termo_vigente() from public, anon;
grant execute on function private.versao_termo_vigente() to authenticated;

-- Apto = ativo + consentimento da versao VIGENTE (mesma assinatura e grants).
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
      and exists (
        select 1 from public.consentimento c
        where c.membro_id = m.id and c.versao_termo = private.versao_termo_vigente()
      )
  );
$$;

-- INSERT so aceita a versao vigente (alem de membro_id proprio e membro ativo).
alter policy consentimento_insert_proprio on public.consentimento
  with check (
    membro_id = (select auth.uid())
    and (select private.membro_ativo())
    and versao_termo = (select private.versao_termo_vigente())
  );

-- meu_estado ganha a coluna termo_vigente; a assinatura de retorno muda, entao
-- a funcao e recriada. ativo e consentiu mantem nome, tipo e posicao (retrocompativel).
drop function public.meu_estado();
create function public.meu_estado()
returns table (ativo boolean, consentiu boolean, termo_vigente text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.ativo,
         exists (
           select 1 from public.consentimento c
           where c.membro_id = m.id and c.versao_termo = private.versao_termo_vigente()
         ),
         private.versao_termo_vigente()
  from public.membro m
  where m.id = (select auth.uid());
$$;
revoke all on function public.meu_estado() from public, anon, authenticated;
grant execute on function public.meu_estado() to authenticated;

-- ---------------------------------------------------------------------------
-- 2. F-04/R-03: trilha de eventos de seguranca, SEM dados pessoais (so tipo e
--    instante). Fica em private (fora da API), com RLS ligado e nenhuma politica
--    nem grant: nem anon nem authenticated (nem os papeis de jobs) leem ou
--    escrevem; so funcoes SECURITY DEFINER do dono inserem.
-- ---------------------------------------------------------------------------
create table private.evento_seguranca (
  id          bigint generated always as identity primary key,
  tipo        text not null check (tipo in ('conta_excluida')),
  ocorrido_em timestamptz not null default now()
);
comment on table private.evento_seguranca is
  'Trilha de eventos de seguranca sem dados pessoais (so tipo e instante). Sem acesso pela API.';
alter table private.evento_seguranca enable row level security;
revoke all on private.evento_seguranca from public, anon, authenticated, job_coleta, job_analise, job_manutencao, job_ml;
revoke all on sequence private.evento_seguranca_id_seq from public, anon, authenticated, job_coleta, job_analise, job_manutencao, job_ml;

-- Autenticacao recente: o JWT e o LOGIN (amr) ocorreram ha no maximo 300 s.
--  * iat: instante de emissao do access token. Um refresh gera iat novo, entao
--    sozinho nao prova reautenticacao (refresh token roubado).
--  * amr[].timestamp: instante em que o metodo (senha, otp...) foi usado; o refresh
--    PRESERVA esse valor (verificado no Auth local), logo so um novo login o renova.
--  Exige os dois dentro da janela (tolerancia de 60 s para relogio adiantado).
--  Claim ausente ou malformado = nao recente (falha fechada).
--  Fluxo normal: signInWithPassword (reautenticacao do app) emite token novo com
--  iat e amr de agora, e a RPC seguinte usa esse token.
create function private.autenticacao_recente()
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
revoke all on function private.autenticacao_recente() from public, anon, authenticated;

-- Corpo anterior (migracao 2) + exigencia de autenticacao recente + trilha.
-- Erro RA001 (classe propria) = reautenticacao necessaria; o frontend decide pelo codigo.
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

  if not private.autenticacao_recente() then
    raise exception 'reautenticacao necessaria: entre novamente com a senha e repita a exclusao'
      using errcode = 'RA001';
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
  insert into private.evento_seguranca (tipo) values ('conta_excluida');
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. R-08: grants minimos explicitos dos papeis de jobs. Hoje NENHUM privilegio
--    de tabela/sequencia/funcao (as migracoes que criarem tabelas de jobs
--    concedem o minimo por papel). Objetos futuros de postgres tambem nascem
--    sem acesso para eles.
-- ---------------------------------------------------------------------------
revoke all on all tables    in schema public, private from job_coleta, job_analise, job_manutencao, job_ml;
revoke all on all sequences in schema public, private from job_coleta, job_analise, job_manutencao, job_ml;
revoke all on all functions in schema public, private from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema public  revoke all on tables    from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema public  revoke all on sequences from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema public  revoke all on functions from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema private revoke all on tables    from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema private revoke all on sequences from job_coleta, job_analise, job_manutencao, job_ml;
alter default privileges for role postgres in schema private revoke all on functions from job_coleta, job_analise, job_manutencao, job_ml;
