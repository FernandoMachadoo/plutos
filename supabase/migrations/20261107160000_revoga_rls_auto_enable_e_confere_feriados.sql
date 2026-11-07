-- PLUTOS - Migracao 5 (T-0005, onda 2).
-- 1. Achado do `supabase db advisors` no projeto hospedado (anon_security_definer_function_executable):
--    public.rls_auto_enable() e uma funcao de gatilho de evento criada pela opcao "automatic RLS" do
--    Supabase. Ela existe no hospedado e pode nao existir no banco local; por isso a revogacao e
--    condicional e idempotente. O gatilho de evento roda com os privilegios do dono, entao revogar
--    EXECUTE de anon, authenticated e PUBLIC nao o desativa.
-- 2. Registra no comentario de public.feriado a conferencia contra a ANBIMA (sem alterar dados).
-- Reversao: supabase/rollback/20261107160000_revoga_rls_auto_enable_e_confere_feriados_down.sql (apenas local).

create function private.revogar_execucao_rls_auto_enable()
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if to_regprocedure('public.rls_auto_enable()') is null then
    return false;
  end if;
  revoke all on function public.rls_auto_enable() from public;
  revoke all on function public.rls_auto_enable() from anon, authenticated;
  return true;
end;
$$;

comment on function private.revogar_execucao_rls_auto_enable() is
  'Revoga EXECUTE de public.rls_auto_enable() (anon, authenticated, PUBLIC) se ela existir; devolve se agiu. Idempotente.';
revoke all on function private.revogar_execucao_rls_auto_enable() from public, anon, authenticated;

select private.revogar_execucao_rls_auto_enable();

comment on table public.feriado is
  'Feriados nacionais que nao sao dias uteis (2024-2027). Conferido em 2026-11-07 contra a lista oficial da ANBIMA (https://www.anbima.com.br/feriados/arqs/feriados_nacionais.xls): 52 de 52 datas coincidem, sem divergencia.';
