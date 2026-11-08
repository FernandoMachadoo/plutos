-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261108120000_mercado_m2.
-- Nao e aplicada pelo Supabase CLI. Aplicar DEPOIS do rollback da migracao 20261108130000.
-- ATENCAO: APAGA todas as tabelas de mercado do M2 e os dados que elas contem (cotacoes, historico, noticias,
-- execucoes, listas de acompanhamento). Os papeis job_* permanecem (criados na migracao 1), sem nenhum privilegio.

drop view if exists public.cotacao_fechamento;
drop table if exists public.noticia_analise;
drop table if exists public.vinculo_noticia_ativo;
drop table if exists public.noticia_fonte;
drop table if exists public.noticia;
drop table if exists public.coleta_rejeicao;
drop table if exists public.fonte_consumo;
drop table if exists public.coleta_cursor;
drop table if exists public.execucao_coleta;
drop table if exists public.fundo_cota;
drop table if exists public.tesouro_preco;
drop table if exists public.evento_capital;
drop table if exists public.provento;
drop table if exists public.cotacao_historico;
drop table if exists public.cotacao_atual;
drop table if exists public.lista_acompanhamento;
drop table if exists public.ativo_alias;
drop table if exists public.ativo;
drop table if exists public.pregao_fechado_extra;
drop table if exists public.fonte;

drop function if exists private.universo_coleta();
drop function if exists private.cobertura_automatica(text, text);
drop function if exists private.horario_pregao(date);
drop function if exists private.dias_pregao(date, date);
drop function if exists private.ultimo_pregao(date);
drop function if exists private.pregao_aberto(date);
drop function if exists private.trg_consumo_monotono();
drop function if exists private.trg_execucao_sanitizar();
drop function if exists private.trg_cotacao_coletada();
drop function if exists private.trg_lista_teto();
drop function if exists private.limites_mercado();
drop function if exists private.membro_titular();

-- Grants dados as tabelas pre-existentes (calendario e series) e ao schema
revoke all on public.feriado, public.serie_indice from job_coleta;
drop policy if exists feriado_job_coleta_select on public.feriado;
drop policy if exists serie_indice_job_coleta_select on public.serie_indice;
drop policy if exists serie_indice_job_coleta_insert on public.serie_indice;
drop policy if exists serie_indice_job_coleta_update on public.serie_indice;
revoke execute on function private.cnpj_valido(text) from job_coleta;
revoke all on schema public from job_coleta, job_ml, job_manutencao;
revoke all on schema private from job_coleta;

-- Limites dos papeis
alter role job_coleta connection limit -1;
alter role job_coleta reset statement_timeout;
alter role job_coleta reset idle_in_transaction_session_timeout;
alter role job_coleta reset lock_timeout;
alter role job_ml reset statement_timeout;
alter role job_ml reset idle_in_transaction_session_timeout;
