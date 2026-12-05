-- Migracao 10: menor privilegio do job_coleta (revisao de seguranca do M2, 2026-12-04: SEC-M2-01 e SEC-M2-08).
-- Reversao manual e somente local: supabase/rollback/20261204120000_menor_privilegio_job_coleta_down.sql.
-- So troca privilegios e uma politica: nenhum dado e alterado e nao ha bloqueio longo.
--
-- evento_capital e provento: nenhum coletor grava nelas. Com INSERT/UPDATE, quem tivesse a credencial do coletor
-- cadastrava um evento e passava pela quarentena de saltos (SEG-24). O SELECT de evento_capital FICA: o gatilho
-- private.trg_cotacao_coletada (security invoker) consulta a tabela como job_coleta. provento nao e lido por job algum.
-- Quando existir um coletor de proventos, a permissao volta em migracao propria.
-- Limite conhecido: a quarentena protege contra fonte errada, nao contra credencial do coletor comprometida
-- (atualizacoes sucessivas abaixo do limite continuam possiveis).

drop policy if exists evento_capital_job_coleta_insert on public.evento_capital;
drop policy if exists evento_capital_job_coleta_update on public.evento_capital;
revoke insert, update on public.evento_capital from job_coleta;

drop policy if exists provento_job_coleta_select on public.provento;
drop policy if exists provento_job_coleta_insert on public.provento;
drop policy if exists provento_job_coleta_update on public.provento;
revoke select, insert, update on public.provento from job_coleta;

-- execucao_coleta: o coletor so fecha execucoes abertas; o historico concluido (visto em /status) nao e reescrito.
drop policy if exists execucao_coleta_job_coleta_update on public.execucao_coleta;
create policy execucao_coleta_job_coleta_update on public.execucao_coleta for update to job_coleta
  using (status = 'em_andamento') with check (true);
