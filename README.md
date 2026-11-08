# PLUTOS

Apoio a decisao de investimento para um grupo fechado. **Nao e recomendacao de investimento.**
O M0 (fundacao: projeto web, Supabase local e migracoes de seguranca) esta concluido. O M1 (carteira, renda fixa e fundos) existe em **previa local**: cadastro manual, importacao de CSV e painel, com dados ficticios (veja "Previa local" abaixo).

A documentacao de produto e arquitetura fica no ATLAS (`PROJECTS/PLUTOS/docs/`).

## Previa local

Roteiro para ver o PLUTOS funcionando no seu computador, com dados de exemplo. Tudo roda so na sua maquina: nada vai para a internet (exceto a carga das taxas publicas do Banco Central, no passo 6) e nada e publicado. Os dados sao **ficticios** e o app **nao e recomendacao de investimento**.

1. **Abra o Docker Desktop** e espere ele dizer que esta em execucao (o icone da baleia fica estavel).
2. Abra o PowerShell na pasta do projeto (`plutos`) e instale as dependencias, uma unica vez:
   ```powershell
   npm ci
   ```
3. Confira o arquivo `.env.local`. Se ainda nao existir, copie `.env.example` para `.env.local` e preencha os dois valores `NEXT_PUBLIC_...` com o que aparece em `npx supabase status` (URL `http://127.0.0.1:54321` e a chave publica/anon).
4. Ligue o banco local (a primeira vez demora alguns minutos, porque baixa as imagens):
   ```powershell
   npm run db:start
   ```
5. Crie as tabelas. Na primeira vez (ou para recomecar do zero, **apagando tudo do banco local**):
   ```powershell
   npm run db:reset
   ```
6. Carregue as taxas CDI, Selic e IPCA (consulta publica e somente leitura ao Banco Central, 3 pedidos). Sem elas, os titulos de renda fixa aparecem so pelo valor aplicado:
   ```powershell
   node scripts/carregar-series-bcb.mjs
   ```
7. Crie o usuario de demonstracao e a carteira de exemplo:
   ```powershell
   npm run seed:demo
   ```
   O comando mostra o e-mail e a senha de demonstracao e uma conferencia das posicoes. Pode ser repetido quantas vezes quiser: ele refaz a carteira do usuario demo sem mexer em mais ninguem.
8. Ligue o app:
   ```powershell
   npm run dev
   ```
9. Abra <http://localhost:3000> no navegador (use `localhost`, nao `127.0.0.1`, para a sessao nao se perder).
10. Entre com **e-mail `demo@plutos.local`** e **senha `Demo-Plutos-2026!`**. E uma conta de exemplo, so existe no seu banco local, e o termo de uso ja esta aceito.

### O que ver em cada tela

| Tela | Endereco | O que mostra |
|---|---|---|
| Carteira (painel) | `/carteira` | Totais por tipo de ativo e a lista de posicoes: 3 acoes (PETR4, VALE3, ITUB4), 2 CDBs, 1 LCI, 1 Tesouro e 1 fundo, com custo, valor atual e resultado. Procure os avisos de "estimativa" na renda fixa e de preco desatualizado no ITUB4 (proposital). |
| Detalhe do ativo | clique no codigo de um ativo (por exemplo, PETR4) na lista de posicoes | Os lancamentos do ativo e, nos ativos de preco manual, o campo para informar um preco novo. PETR4 tem compras e uma venda. |
| Adicionar ativo | `/carteira/novo` | Formulario para lancar compras, vendas e aplicacoes. Experimente informar uma venda maior que a quantidade em carteira: o app recusa. |
| Importar | `/carteira/importar` | Importacao de planilha CSV, com previa antes de gravar. |
| Fontes e avisos | `/fontes-e-avisos` | De onde vem cada informacao e os avisos legais. Esta no menu (ultimo item) e no link "Aviso completo" do rodape. |
| Sair e tema | barra superior de todas as telas | O botao "Sair" fica na barra superior (no celular, so o icone). Ao lado dele, o botao de tema alterna Automatico, Claro e Escuro. |

### Como parar

- Pare o app com `Ctrl+C` na janela do `npm run dev`.
- Desligue o banco local com `npm run db:stop` (os dados ficam guardados para a proxima vez). Depois pode fechar o Docker Desktop.
- Para recomecar do zero: `npm run db:reset`, carregue as taxas de novo (passo 6) e rode `npm run seed:demo`.

### Notas tecnicas do seed

- `scripts/seed-demo.mjs` so roda contra o Supabase **local**: recusa qualquer `NEXT_PUBLIC_SUPABASE_URL` que nao seja `localhost`/`127.0.0.1` e usa as mesmas guardas do carregador de series (conteiner `supabase_db_*`, Docker local). Nao usa nem imprime nenhuma chave do Supabase.
- Os lancamentos passam pela funcao real `registrar_operacao`, com o papel `authenticated` do usuario demo; portanto RLS, restricoes e a regra de saldo valem como no app. Se faltar CDI, Selic ou IPCA no banco, o script para e manda rodar o passo 6.
- A senha de demonstracao e fixa, ficticia e descartavel. Nunca reutilize uma senha real nem crie esse usuario fora do ambiente local.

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

- Tabelas do membro (todas com `membro_id`, RLS `membro_id = auth.uid()` E `membro_apto()`, sem excecao para o titular, sem acesso de `anon` e `job_*`): `instrumento`, `operacao`, `preco_manual`, `importacao`, `mapeamento_csv`. Valores em `numeric` com `CHECK` de faixa (NaN rejeitado). Referencias publicas de mercado (so leitura para membro apto): `serie_indice` (CDI, Selic, IPCA) e `feriado` (2024-2027, conferido em 2026-11-07 contra a lista oficial da ANBIMA: 52 de 52 datas coincidem).
- RPCs (todas `security invoker`, `search_path` vazio): `registrar_operacao`, `importar_operacoes` (previa e confirmacao, idempotente por `hash_linha`), `desfazer_importacao`, `posicoes_carteira`, `resumo_carteira`, `valor_renda_fixa`.
- Curva da renda fixa em SQL (`private.fator_renda_fixa`, `private.dias_uteis`): pos-fixado (CDI/Selic), prefixado e IPCA + taxa, sempre rotulada "estimativa bruta". Oraculo independente em Python: `py -I scripts/oraculo-renda-fixa.py`.
- Codigos de erro proprios: `RA001` reautenticacao, `RB001` saldo, `RB002` linha/regra invalida, `RB003` lote fora dos limites, `RB004` lote nao encontrado, `RB005` limite de lancamentos por membro excedido (migracao 6). Na importacao em lote o limite aparece em `erros[]` com `codigo = 'limite_de_lancamentos'`.
- `excluir_minha_conta()` remove a carteira inteira por cascata (`membro` -> tabelas com `membro_id`); o pgTAP `08_exclusao_carteira` enumera as tabelas com `membro_id` e falha se surgir uma nova sem a cascata.
- Reversao local: `supabase/rollback/20261107140000_carteira_m1_down.sql` (apaga as tabelas da carteira e volta a janela a 300 s).

### Correcoes da carteira (migracao 6, `20261107180000_correcoes_carteira_exclusao_teto_saldo`)

- **Exclusao de usuario pela API Admin do Auth (D-01).** O gatilho de saldo (`private.trg_operacao_saldo`) e `SECURITY DEFINER` com `search_path` vazio e sem `EXECUTE` para ninguem. Gatilhos de `DELETE` alcancados pela cascata de `auth.users` precisam ser `SECURITY DEFINER` (o papel `supabase_auth_admin` nao tem `USAGE` em `private`): o pgTAP `12_correcoes_exclusao_teto_saldo` varre o catalogo e falha se surgir um gatilho `INVOKER`. A prova **como** `supabase_auth_admin` e a regressao HTTP real: `node scripts/verificar-exclusao-admin-auth.mjs` (banco local no ar; o pgTAP desse papel nao roda em `supabase test db` porque o `postgres` nao pode assumi-lo).
- **Teto de lancamentos (SEC-001).** 5000 lancamentos por membro e 1500 de renda fixa (`private.limites_carteira()`). Medido no banco local, pior caso (CDB prefixado de 2000 a 2100): ~2,6 ms por lancamento na curva (500 = 1,3 s; 2000 = 4,9 s), e o `authenticated` hospedado costuma ter `statement_timeout` de 8 s. Acima do teto: `RB005` (INSERT direto, `registrar_operacao`) ou erro `limite_de_lancamentos` no lote (nada e gravado). Mudar o teto exige migracao nova.
- **Vendas concorrentes (SEC-003).** O gatilho de saldo toma `pg_advisory_xact_lock` por instrumento (em ordem de id, sem deadlock; `FOR UPDATE` no instrumento causaria deadlock com o `FOR KEY SHARE` da FK); `importar_operacoes` faz o mesmo antes de validar o saldo do lote. Prova com duas sessoes reais: `node scripts/verificar-concorrencia-saldo.mjs` (a segunda venda espera o COMMIT da primeira e falha com `RB001`).
- Reversao local: `supabase/rollback/20261107180000_correcoes_carteira_exclusao_teto_saldo_down.sql` (reabre D-01, SEC-001 e SEC-003; aplique antes das reversoes anteriores).

### Series de mercado (CDI, Selic, IPCA) e feriados

Sem series carregadas, CDB/LCI/LCA/Tesouro pos-fixado ou IPCA+ valem so o principal e aparecem como "estimativa". Para carregar no banco **local**:

```powershell
npx supabase start
node scripts/carregar-series-bcb.mjs --dry-run   # consulta e valida; nao grava
node scripts/carregar-series-bcb.mjs             # carrega (upsert idempotente) desde 2024-01-01
node scripts/carregar-series-bcb.mjs --inicio 2025-01-01 --fim 2026-06-30
```

- Fonte: API publica de series temporais do BCB (SGS), somente leitura e sem login: CDI = serie 12 (% ao dia), Selic = 11 (% ao dia), IPCA = 433 (% no mes, data = dia 1). Documentacao: <https://dadosabertos.bcb.gov.br/dataset/11-taxa-de-juros---selic> (consultada em 2026-11-07; janela maxima de 10 anos e filtros obrigatorios; dados abertos sob ODbL). Sao 3 requisicoes por execucao.
- Validacao antes de gravar (qualquer erro aborta tudo): datas reais, valores decimais estritos (sem NaN/notacao cientifica), faixas (CDI/Selic entre 0 e 1% ao dia; IPCA entre -2 e 5% no mes), sem duplicatas, sem dado em fim de semana ou feriado, e **sem dia util sem taxa** nem mes sem IPCA (usa `public.feriado` para explicar ausencias). A defasagem de publicacao no fim da serie (ate 5 dias uteis; ate 2 meses de IPCA) vira aviso, nao erro.
- Seguranca: o script nao usa credencial nem host. Grava por `docker exec supabase_db_<projeto> psql` (socket Unix dentro do conteiner) e **recusa** `PGHOST`/`DATABASE_URL` remotos, `DOCKER_HOST` remoto, **contexto do Docker** (`DOCKER_CONTEXT` ou o ativo, verificado por `docker context inspect`) cujo endpoint nao seja `npipe://` ou `unix://` (SEC-004; o endpoint usado aparece no log), conteiner fora do padrao `supabase_db_*` ou sem imagem `supabase/postgres`, alem das opcoes `--host`, `--url` e `--remote`. Nunca toca o projeto hospedado.
- Conferencia independente da curva com as series reais: `scripts/verificar-renda-fixa-series-reais.sql` (transacao com ROLLBACK, banco local) e `scripts/oraculo-renda-fixa-series.py` (Python, decimal de 60 digitos; ver o cabecalho do arquivo para exportar as series).
- Os testes pgTAP 08, 09 e 10 apagam `serie_indice` dentro da propria transacao (rollback no fim): rodam com ou sem series carregadas.
- Calendario `public.feriado`: conferido contra <https://www.anbima.com.br/feriados/arqs/feriados_nacionais.xls> (consulta unica em 2026-11-07), sem divergencia. O arquivo da ANBIMA vai ate 2099; estender o calendario alem de 2027 e uma migracao nova (a curva marca "estimativa" depois de 31/12/2027).

**Carga no projeto hospedado (NAO implementada; exige aprovacao explicita do usuario).** Desenho:
1. Um job agendado (GitHub Actions) executa o coletor com o papel `job_coleta`, e nunca com a chave secreta nem com o papel `postgres`.
2. Migracao propria concede o minimo: `grant select, insert, update on public.serie_indice to job_coleta` (somente essa tabela; nada em `membro`, carteira ou `feriado`) e uma politica `to job_coleta` para `insert`/`update` (a tabela tem RLS ligado e hoje so a politica de leitura de `authenticated`). O teste `02_catalogo_e_papeis` passa a esperar exatamente esse GRANT.
3. O login de `job_coleta` e habilitado a mao pelo operador e a string de conexao fica so como segredo do job (secao "Papeis de banco dos jobs"); pooler em modo transacao, TLS obrigatorio.
4. O coletor reaproveita a validacao deste script (mesmas regras) e grava por upsert idempotente; falha de validacao nao grava nada e o job falha de forma visivel.
5. Antes de qualquer execucao no hospedado: aprovacao do usuario para a migracao (`db push`) e para a primeira carga.

## CI e segredos (T-0004 follow-up)

- Pre-commit local versionado: `.githooks/pre-commit` roda `check:secrets` e `gitleaks git --pre-commit --staged --redact`; falha fechada se `node` ou `gitleaks` faltarem. Ative uma vez por clone: `git config core.hooksPath .githooks`. Instalar o gitleaks: `winget install Gitleaks.Gitleaks` (nova sessao do shell; o script tambem procura no diretorio do winget).
- `.gitleaks.toml` estende as regras padrao; a unica excecao e o `token_hash` ficticio de teste (literal alfanumerico curto) em `tests/unit/identidade-schemas.test.ts` (falso positivo `generic-api-key`, casado por arquivo E linha). Fixtures com formato de segredo sao montadas em tempo de execucao e nao precisam de excecao; `.env.example` so tem nomes.
- `.github/workflows/ci.yml` define o pipeline (lint, typecheck, test, check:secrets, build, check:bundle, `npm audit --omit=dev` como bloqueador e gitleaks no historico completo). **Nao foi executado**: nao ha remoto. Actions fixadas por SHA; confirme os SHAs ao criar o remoto.
