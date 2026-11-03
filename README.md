# PLUTOS

Apoio a decisao de investimento para um grupo fechado. **Nao e recomendacao de investimento.**
Esta e a fundacao (M0): projeto web, Supabase local e a primeira migracao de seguranca. Ainda nao ha telas de produto.

A documentacao de produto e arquitetura fica no ATLAS (`PROJECTS/PLUTOS/docs/`).

## Requisitos

- Node.js >= 26.13.0 e npm >= 11
- Docker Desktop aberto (para o Supabase local)

Tudo e dependencia local do projeto (inclusive o Supabase CLI); nada global.

## Instalacao

```powershell
npm ci
```

Copie `.env.example` para `.env.local` e preencha os valores locais de `npx supabase status`. `.env*` nunca e versionado (exceto `.env.example`).

## Desenvolvimento

```powershell
npm run dev          # Next.js em http://localhost:3000
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit (TypeScript estrito)
npm test             # Vitest (unitarios)
npm run check:secrets  # falha se service_role/SUPABASE_SERVICE_ROLE estiver no app web
npm run build
```

## Banco local (Supabase)

```powershell
npx supabase start            # sobe o stack local (Docker)
npx supabase db reset         # recria o banco e reaplica as migracoes
npm run db:test               # pgTAP: supabase test db
npx supabase stop
```

- Migracoes: `supabase/migrations/`. Testes de RLS: `supabase/tests/database/`.
- Reversao manual (somente local) da migracao 1: `supabase/rollback/`.
- Nunca execute migracoes em banco compartilhado, de staging ou de producao sem aprovacao.

## Regras de seguranca

- A chave secreta do Supabase (`service_role` / `sb_secret_*`) nunca vai para o codigo do app nem para a Vercel; `npm run check:secrets` aplica a regra.
- `membro.papel` so muda por SQL executado pelo titular (painel do Supabase ou migracao), nunca pelo app.
- Toda tabela em `public` tem RLS; `anon` nao tem acesso (testado em pgTAP).
- Convites e suspensao/remocao de membros sao feitos pelo titular no painel do Supabase.
