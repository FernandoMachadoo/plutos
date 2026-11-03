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
npm run check:secrets  # falha se houver valor de chave secreta/string de conexao no repositorio, nome de chave secreta no app web ou arquivo acima de 2 MB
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
- Reversao manual (somente local) das migracoes: `supabase/rollback/` (aplique na ordem inversa; a da migracao 2 antes da 1).
- Funcoes novas nascem SEM `EXECUTE` para `PUBLIC`/`anon`/`authenticated`: cada migracao concede de forma explicita (`grant execute ... to authenticated`). O teste de catalogo (`02_catalogo_e_papeis`) falha se uma funcao de `public` ficar executavel por `anon` ou fora da lista explicita.
- Nunca execute migracoes em banco compartilhado, de staging ou de producao sem aprovacao.

## Regras de seguranca

- A chave secreta do Supabase (`service_role` / `sb_secret_*`) nunca vai para o codigo do app nem para a Vercel; `npm run check:secrets` aplica a regra. Valores de chave secreta e strings de conexao do banco (usuario:senha@host) sao proibidos em qualquer arquivo versionado (inclusive `jobs/`, `.github/`, docs e `.env*`); apenas o NOME da variavel, sem valor, e permitido fora do app web. Nao detecta evasao (concatenacao, base64) nem varre o bundle `.next`.
- `membro.papel` so muda por SQL executado pelo titular (painel do Supabase ou migracao), nunca pelo app.
- Toda tabela em `public` tem RLS; `anon` nao tem acesso (testado em pgTAP).
- Convites e suspensao/remocao de membros sao feitos pelo titular no painel do Supabase.
- Somente usuario CONVIDADO (invite do Auth, que grava `invited_at`) vira membro `ativo`. Usuario criado de outro modo (autocadastro, `createUser` do admin) nasce `ativo=false` e o titular o ativa por SQL. Desative o cadastro publico tambem no projeto hospedado.
- `excluir_minha_conta()` e bloqueada (erro `55000`) quando o chamador e o unico titular ativo: transfira o papel de titular antes.
