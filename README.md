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
npm run check:bundle   # APOS o build: varre .next/static e .next/server (service_role, sb_secret_, string de conexao, JWT service_role); falha fechada
npm run check:gitleaks # gitleaks sobre o historico git (--redact; nunca imprime valores)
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
- E-mail de convite: modelo em `supabase/templates/invite.html` (referenciado em `[auth.email.template.invite]` do `config.toml`). O link usa `{{ .SiteURL }}/auth/confirm?token_hash=...&type=invite` (query, lida por `GET /auth/confirm`; o modelo padrao usa fragmento `#`, que o servidor nao le). Em producao, configure o mesmo modelo e o Site URL no painel do Supabase. Localmente, os e-mails chegam no Mailpit (`http://127.0.0.1:54324`). Atencao (dev): `next dev` redireciona `/auth/confirm` para `http://localhost:3000`, mesmo quando o link foi aberto em `127.0.0.1`; o cookie de sessao e por host e se perde. Abra o link trocando o host para `localhost` (ou ajuste `site_url` para `http://localhost:3000`) ate o frontend corrigir o redirecionamento.
- Limites do Auth local (`[auth.rate_limit]`): `sign_in_sign_ups = 10` e `token_verifications = 30` por 5 min por IP.

## Regras de seguranca

- A chave secreta do Supabase (`service_role` / `sb_secret_*`) nunca vai para o codigo do app nem para a Vercel; `npm run check:secrets` aplica a regra. Valores de chave secreta e strings de conexao do banco (usuario:senha@host) sao proibidos em qualquer arquivo versionado (inclusive `jobs/`, `.github/`, docs e `.env*`); apenas o NOME da variavel, sem valor, e permitido fora do app web. Nao detecta evasao (concatenacao, base64). O bundle (`.next/static` e `.next/server`, sem source maps do servidor, que embutem a documentacao das bibliotecas) e varrido por `npm run check:bundle` depois do build.
- O app confia em `x-forwarded-host`/`Host` da requisicao para montar redirects (`src/lib/destino.ts`).
- Fora da Vercel, o proxy reverso deve SOBRESCREVER `x-forwarded-host` (nunca repassar o valor do cliente).
- Em dev, use `127.0.0.1` ou `localhost` de forma consistente (cookies de sessao sao por host).
- `membro.papel` so muda por SQL executado pelo titular (painel do Supabase ou migracao), nunca pelo app.
- Toda tabela em `public` tem RLS; `anon` nao tem acesso (testado em pgTAP).
- Convites e suspensao/remocao de membros sao feitos pelo titular no painel do Supabase.
- Somente usuario CONVIDADO (invite do Auth, que grava `invited_at`) vira membro `ativo`. Usuario criado de outro modo (autocadastro, `createUser` do admin) nasce `ativo=false` e o titular o ativa por SQL. Desative o cadastro publico tambem no projeto hospedado.
- `excluir_minha_conta()` e bloqueada (erro `55000`) quando o chamador e o unico titular ativo: transfira o papel de titular antes.
- `excluir_minha_conta()` exige **autenticacao recente** (migracao 3): o `iat` do JWT E o instante do login (`amr[].timestamp`) precisam estar dentro de **120 s** (migracao 4; era 300 s) (tolerancia de 60 s para relogio adiantado). So o `iat` nao basta, porque o refresh o renova; o `amr` e preservado pelo refresh e so muda com novo login. Claim ausente ou malformado = recusa. Erro `RA001` ("reautenticacao necessaria"). O fluxo do app (`signInWithPassword` e, em seguida, a RPC na mesma instancia do cliente) emite token novo e continua funcionando.
- Cada exclusao grava um evento `conta_excluida` em `private.evento_seguranca` (somente tipo e instante, sem uuid, e-mail ou qualquer dado pessoal). A tabela tem RLS ligado e nenhum grant: nem `anon`, `authenticated` nem os papeis de jobs a acessam; so a funcao `SECURITY DEFINER` insere. Consulta: operador, pelo painel/SQL.
- **Versao vigente do termo** (R-05): definida no banco por `private.versao_termo_vigente()` (hoje `'1'`, igual a `VERSAO_TERMO` do frontend). Trocar a versao = migracao nova que redefine a funcao e atualiza `VERSAO_TERMO`; quem aceitou so a anterior volta a `consentiu=false` ate aceitar a nova. `INSERT` em `consentimento` so aceita a versao vigente (RLS). `meu_estado()` devolve `(ativo, consentiu, termo_vigente)`; `membro_apto()` considera apenas o aceite vigente.

### Papeis de banco dos jobs (R-08)

`job_coleta`, `job_analise`, `job_manutencao` e `job_ml` sao `NOLOGIN`, `NOINHERIT`, sem `BYPASSRLS`, e hoje **nao tem nenhum privilegio** de tabela, sequencia ou funcao (nem objetos futuros de `postgres`: ACL padrao revogada). O catalogo e testado em pgTAP (`02_catalogo_e_papeis`): unico membro de cada papel e `postgres`, com ADMIN OPTION mas **sem INHERIT e sem SET** (resultado do `CREATE ROLE` feito pelo dono das migracoes), e ninguem mais (`anon`, `authenticated`, `authenticator`, `service_role`) herda ou administra esses papeis.

Desenho de conexao proposto (ainda NAO implementado; entra com o primeiro job, no M1+):
1. Cada job usa **o seu proprio papel**, com o login habilitado pelo operador fora do repositorio (`ALTER ROLE job_x LOGIN PASSWORD ...` executado a mao; a senha vai direto ao gerenciador de segredos do GitHub Actions, nunca a um arquivo).
2. A string de conexao de cada job e um segredo separado do ambiente do job (nunca da Vercel nem do app web); conexao pelo pooler em modo transacao, TLS obrigatorio.
3. Cada migracao que criar uma tabela de job concede o **minimo por papel e por coluna** (ex.: `grant select, insert on public.cotacao to job_coleta`) e acrescenta o teste de catalogo correspondente. `job_ml` nunca recebe acesso a carteira ou membro.
4. Quando o job precisar de RLS, uma politica `to job_x` explicita (negacao por padrao).

## Carteira (M1, migracao 4)

Contrato completo (tabelas, RPCs, erros e o que o frontend implementa): `TASKS/T-0005-plutos-m1-carteira/outputs/backend-engineer-contrato-carteira.md` no ATLAS.

- Tabelas do membro (todas com `membro_id`, RLS `membro_id = auth.uid()` E `membro_apto()`, sem excecao para o titular, sem acesso de `anon` e `job_*`): `instrumento`, `operacao`, `preco_manual`, `importacao`, `mapeamento_csv`. Valores em `numeric` com `CHECK` de faixa (NaN rejeitado). Referencias publicas de mercado (so leitura para membro apto): `serie_indice` (CDI, Selic, IPCA) e `feriado` (2024-2027, a conferir contra a ANBIMA).
- RPCs (todas `security invoker`, `search_path` vazio): `registrar_operacao`, `importar_operacoes` (previa e confirmacao, idempotente por `hash_linha`), `desfazer_importacao`, `posicoes_carteira`, `resumo_carteira`, `valor_renda_fixa`.
- Curva da renda fixa em SQL (`private.fator_renda_fixa`, `private.dias_uteis`): pos-fixado (CDI/Selic), prefixado e IPCA + taxa, sempre rotulada "estimativa bruta". Oraculo independente em Python: `py -I scripts/oraculo-renda-fixa.py`.
- Codigos de erro proprios: `RA001` reautenticacao, `RB001` saldo, `RB002` linha/regra invalida, `RB003` lote fora dos limites, `RB004` lote nao encontrado.
- `excluir_minha_conta()` remove a carteira inteira por cascata (`membro` -> tabelas com `membro_id`); o pgTAP `08_exclusao_carteira` enumera as tabelas com `membro_id` e falha se surgir uma nova sem a cascata.
- Reversao local: `supabase/rollback/20261107140000_carteira_m1_down.sql` (apaga as tabelas da carteira e volta a janela a 300 s).

## CI e segredos (T-0004 follow-up)

- Pre-commit local versionado: `.githooks/pre-commit` roda `check:secrets` e `gitleaks git --pre-commit --staged --redact`; falha fechada se `node` ou `gitleaks` faltarem. Ative uma vez por clone: `git config core.hooksPath .githooks`. Instalar o gitleaks: `winget install Gitleaks.Gitleaks` (nova sessao do shell; o script tambem procura no diretorio do winget).
- `.gitleaks.toml` estende as regras padrao; a unica excecao e o `token_hash` ficticio de teste (literal alfanumerico curto) em `tests/unit/identidade-schemas.test.ts` (falso positivo `generic-api-key`, casado por arquivo E linha). Fixtures com formato de segredo sao montadas em tempo de execucao e nao precisam de excecao; `.env.example` so tem nomes.
- `.github/workflows/ci.yml` define o pipeline (lint, typecheck, test, check:secrets, build, check:bundle, `npm audit --omit=dev` como bloqueador e gitleaks no historico completo). **Nao foi executado**: nao ha remoto. Actions fixadas por SHA; confirme os SHAs ao criar o remoto.
