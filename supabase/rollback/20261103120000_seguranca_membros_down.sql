-- Reversao MANUAL e SOMENTE LOCAL da migracao 20261103120000_seguranca_membros.
-- Nao e aplicada pelo Supabase CLI. Destrutiva: apaga membro e consentimento.
drop function if exists public.excluir_minha_conta();
drop function if exists public.meu_estado();
drop trigger if exists criar_membro_apos_insert_em_auth_users on auth.users;
drop table if exists public.consentimento;
drop table if exists public.membro;
drop function if exists private.proteger_membro();
drop function if exists private.criar_membro();
drop function if exists private.membro_apto();
drop function if exists private.membro_ativo();
drop schema if exists private;
drop role if exists job_coleta;
drop role if exists job_analise;
drop role if exists job_manutencao;
drop role if exists job_ml;
-- Os alter default privileges do passo 0 nao sao desfeitos (sao o padrao desejado).
