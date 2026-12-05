-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261204120000_menor_privilegio_job_coleta.
-- Nao e aplicada pelo Supabase CLI. Aplicar ANTES dos rollbacks das migracoes anteriores.
-- Restaura os privilegios e politicas da migracao 20261108120000. Nenhum dado e alterado.

grant insert, update (fator, coletado_em) on public.evento_capital to job_coleta;
create policy evento_capital_job_coleta_insert on public.evento_capital for insert to job_coleta with check (true);
create policy evento_capital_job_coleta_update on public.evento_capital for update to job_coleta using (true) with check (true);

grant select, insert, update (data_pagamento, coletado_em) on public.provento to job_coleta;
create policy provento_job_coleta_select on public.provento for select to job_coleta using (true);
create policy provento_job_coleta_insert on public.provento for insert to job_coleta with check (true);
create policy provento_job_coleta_update on public.provento for update to job_coleta using (true) with check (true);

drop policy if exists execucao_coleta_job_coleta_update on public.execucao_coleta;
create policy execucao_coleta_job_coleta_update on public.execucao_coleta for update to job_coleta using (true) with check (true);
