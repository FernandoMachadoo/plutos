-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261107160000_revoga_rls_auto_enable_e_confere_feriados.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES dos rollbacks das migracoes anteriores.
-- Restaura o EXECUTE padrao (PUBLIC) de public.rls_auto_enable() se ela existir (reabre o achado
-- anon_security_definer_function_executable) e remove o auxiliar.

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    grant execute on function public.rls_auto_enable() to public;
  end if;
end;
$$;

drop function if exists private.revogar_execucao_rls_auto_enable();

comment on table public.feriado is 'Feriados nacionais que nao sao dias uteis (cobertura 2024-2027).';
