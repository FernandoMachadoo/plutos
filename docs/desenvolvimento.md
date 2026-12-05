# Guia de desenvolvimento do PLUTOS

Para quem vai rodar, alterar ou revisar o código. Para a visão geral, veja o [README](../README.md); para os motivos das escolhas, [decisoes.md](decisoes.md).

Última revisão: 2026-12-05. Os comandos usam PowerShell no Windows; os comandos `npm` e `npx` valem também em outros sistemas. Esta revisão da documentação não reexecutou os comandos: os resultados de testes citados no README vêm de execuções anteriores, com as datas indicadas.

## Requisitos e instalação

- Node.js 26.13.0 ou superior e npm 11 ou superior.
- Docker Desktop (ou Docker) em execução, para o Supabase local.
- O Supabase CLI é dependência local do projeto; nada precisa ser instalado globalmente para desenvolver.

```powershell
npm ci
```

Copie `.env.example` para `.env.local` e preencha `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` com os valores locais de `npx supabase status`. Arquivos `.env*` nunca são versionados, exceto `.env.example`, que contém só nomes.

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Next.js em <http://localhost:3000> |
| `npm run build` e `npm start` | Build e execução de produção |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` com TypeScript estrito |
| `npm test` | Vitest: unitários e integração (a integração é pulada sem banco local no ar) |
| `npm run test:e2e` | Playwright (exige banco local, `.env.local` e a demonstração completa) |
| `npm run capturas` | Refaz as imagens de `docs/capturas/` |
| `npm run db:start`, `db:stop`, `db:reset`, `db:test` | Supabase local; `db:test` roda o pgTAP |
| `npm run seed:demo` | Usuário e carteira de demonstração (exige séries já carregadas) |
| `npm run seed:demo:completo` | Demonstração inteira com dados sintéticos |
| `npm run check:secrets` | Falha se houver segredo no repositório ou arquivo acima de 2 MB |
| `npm run check:bundle` | Depois do build: varre `.next/static` e `.next/server` em busca de segredos; falha fechada |
| `npm run check:gitleaks` | gitleaks sobre o histórico Git, com `--redact` (exige o gitleaks instalado) |

## Banco local (Supabase)

```powershell
npm run db:start     # sobe o stack local (Docker)
npm run db:reset     # APAGA o banco local, recria e reaplica as migrações
npm run db:test      # pgTAP
npm run db:stop
```

O Supabase local usa chaves padrão de desenvolvimento. Não o exponha a redes não confiáveis, não guarde dados reais nele sem revisar essa configuração e desligue-o quando terminar.

Nunca execute migrações em banco compartilhado, de homologação ou de produção sem aprovação explícita do responsável.

### Portas no Windows

O stack padrão usa portas na faixa 54320 a 54329 (API 54321, banco 54322, Studio 54323, e-mail de teste 54324, análise 54327). Em alguns computadores o Windows reserva faixas dinâmicas que incluem portas como 54321 a 54327, e o `supabase start` falha ao publicá-las, mesmo sem outro programa as usando.

Para conferir as faixas reservadas (somente leitura):

```powershell
netsh interface ipv4 show excludedportrange protocol=tcp
```

Se houver conflito, use um stack local alternativo com outras portas, sem mudar a configuração do sistema:

1. Crie uma pasta fora do repositório e copie para ela a pasta `supabase/`, **sem** `supabase/.temp` e `supabase/.branches`.
2. No `config.toml` da cópia, mude `project_id` (por exemplo, `plutos-qa`) e as portas (por exemplo, 54321 para 55321, 54322 para 55322, 54324 para 55324, e as demais da mesma forma).
3. Suba o stack e aponte testes, scripts e app para ele:

```powershell
npx supabase start --workdir <pasta-do-stack>
npx supabase status --workdir <pasta-do-stack>   # URL e chave pública

$env:PLUTOS_TESTE_PROJETO = 'plutos-qa'
$env:PLUTOS_TESTE_PORTA_API = '55321'
$env:PLUTOS_TESTE_PORTA_DB = '55322'
$env:PLUTOS_TESTE_PORTA_MAIL = '55324'
$env:PLUTOS_SUPABASE_WORKDIR = '<pasta-do-stack>'
$env:NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:55321'
# defina também NEXT_PUBLIC_SUPABASE_ANON_KEY com a chave pública desse stack

npx supabase db reset --workdir $env:PLUTOS_SUPABASE_WORKDIR
npm run seed:demo:completo
npm run test:e2e
```

A cópia não acompanha mudanças futuras: recopie as migrações quando elas mudarem. A validação de 2026-12-05 usou um stack alternativo com essas variáveis; o passo de cópia da pasta, como descrito aqui, não foi retestado.

### Variáveis `PLUTOS_TESTE_*`

Definidas em `scripts/alvo-local.mjs`, único lugar com nomes e portas do alvo local. O host é sempre `127.0.0.1` e não é configurável. Valor inválido interrompe a execução.

| Variável | Significado | Padrão |
|---|---|---|
| `PLUTOS_TESTE_PROJETO` | Id do projeto Supabase; o contêiner do banco é `supabase_db_<projeto>` | `plutos` |
| `PLUTOS_TESTE_PORTA_API` | Porta da API | 54321 |
| `PLUTOS_TESTE_PORTA_DB` | Porta do Postgres | 54322 |
| `PLUTOS_TESTE_PORTA_MAIL` | Porta do e-mail de teste (Mailpit) | 54324 |
| `PLUTOS_TESTE_PORTA_APP` | Porta do app no E2E (deve combinar com o `site_url` do stack) | 3000 |
| `PLUTOS_SUPABASE_WORKDIR` | Pasta que contém `supabase/config.toml` do stack | repositório |

## Migrações

Ficam em `supabase/migrations/`; os testes de banco, em `supabase/tests/database/`. São dez:

| N | Arquivo | Conteúdo |
|---|---|---|
| 1 | `20261103120000_seguranca_membros` | Membros, consentimento, RLS e papéis de job |
| 2 | `20261103130000_correcoes_gate_seguranca` | Correções da revisão de segurança |
| 3 | `20261107120000_pre_m1_exclusao_termo_jobs` | Exclusão com login recente, versão do termo, papéis de job sem privilégios |
| 4 | `20261107140000_carteira_m1` | Carteira, séries, feriados e renda fixa |
| 5 | `20261107160000_revoga_rls_auto_enable_e_confere_feriados` | Revogação condicional de função e conferência do calendário |
| 6 | `20261107180000_correcoes_carteira_exclusao_teto_saldo` | Exclusão pela API Admin, teto de lançamentos e vendas concorrentes |
| 7 | `20261107190000_ajuste_desatualizadas_e_revoga_privadas` | Contagem de posições desatualizadas |
| 8 | `20261108120000_mercado_m2` | Mercado, notícias, coleta, lista de acompanhamento e grants dos jobs |
| 9 | `20261108130000_mercado_leitura_posicoes` | Leitura de mercado para a interface e carteira com cotação |
| 10 | `20261204120000_menor_privilegio_job_coleta` | Remove privilégios sem uso do coletor |

Reversão manual, **somente local**: `supabase/rollback/`, aplicando na ordem inversa. Há arquivos de reversão das migrações 1 a 10. Cuidados:

- Reverter a migração 4 apaga as tabelas da carteira e volta a janela de exclusão para 300 s.
- Reverter a migração 6 reabre os defeitos que ela corrigiu (exclusão pela API Admin, teto de lançamentos e vendas concorrentes); reverta-a antes das anteriores.
- Reverter a migração 10 devolve ao coletor os privilégios retirados.

Regra para funções: elas nascem **sem** `EXECUTE` para `PUBLIC`, `anon` e `authenticated`; cada migração concede de forma explícita. O teste de catálogo (`02_catalogo_e_papeis`) falha se uma função de `public` ficar executável por `anon` ou fora da lista permitida.

## Autenticação local

- E-mail de convite: modelo em `supabase/templates/invite.html`, referenciado em `[auth.email.template.invite]` do `config.toml`. O link usa `{{ .SiteURL }}/auth/confirm?token_hash=...&type=invite` (query, lida por `GET /auth/confirm`; o modelo padrão do Supabase usa fragmento `#`, que o servidor não lê). Em um ambiente hospedado, configure o mesmo modelo e o Site URL.
- Os e-mails locais chegam no Mailpit (`http://127.0.0.1:54324` no stack padrão).
- Em desenvolvimento, `next dev` pode redirecionar `/auth/confirm` para `http://localhost:3000` mesmo quando o link foi aberto em `127.0.0.1`; o cookie é por host e a sessão se perde. Abra o link trocando o host para `localhost` (ou ajuste o `site_url`). Comportamento observado no marco M0 e não reverificado depois.
- Limites locais (`[auth.rate_limit]`): `sign_in_sign_ups = 10` e `token_verifications = 30` por 5 minutos por IP.

## Regras de segurança

- A chave secreta do Supabase (`service_role` ou `sb_secret_*`) nunca vai para o código do app nem para a hospedagem do app web. Valores de chave secreta e strings de conexão com usuário e senha são proibidos em qualquer arquivo versionado (inclusive `jobs/`, `.github/`, documentação e `.env*`); fora do app web, só o **nome** da variável é permitido. `npm run check:secrets` aplica a regra, mas não detecta evasão (concatenação, base64).
- `npm run check:secrets` também carrega em memória os segredos locais do coletor, quando existem, para procurar o valor no repositório; nada é impresso.
- `npm run check:bundle` varre `.next/static` e `.next/server` depois do build (sem os source maps do servidor, que embutem documentação de bibliotecas).
- O app confia em `x-forwarded-host` e `Host` para montar redirecionamentos (`src/lib/destino.ts`). Fora de uma plataforma que controle esses cabeçalhos, o proxy reverso deve **sobrescrever** `x-forwarded-host`, nunca repassar o valor do cliente.
- Em desenvolvimento, use `127.0.0.1` ou `localhost` de forma consistente (cookies de sessão são por host).
- Toda tabela em `public` tem RLS e `anon` não tem acesso (testado em pgTAP).
- `membro.papel` só muda por SQL executado pelo titular, nunca pelo app. Convites, suspensão e remoção de membros são feitos pelo titular no painel do Supabase.
- Somente usuário **convidado** (convite do Auth, que grava `invited_at`) vira membro ativo. Usuário criado de outro modo (autocadastro ou `createUser` administrativo) nasce inativo e o titular o ativa por SQL. O cadastro público está desligado no `config.toml`; desative-o também em qualquer projeto hospedado.
- `excluir_minha_conta()` é bloqueada (erro `55000`) quando quem chama é o único titular ativo: transfira o papel antes.
- `excluir_minha_conta()` exige **autenticação recente**: o `iat` do JWT **e** o instante do login (`amr[].timestamp`) precisam estar dentro de **120 s** (migração 4; antes eram 300 s), com tolerância de 60 s para relógio adiantado. Só o `iat` não basta, porque a renovação de sessão o atualiza; o `amr` só muda com novo login. Informação ausente ou malformada resulta em recusa, com o erro `RA001`. O fluxo do app (`signInWithPassword` seguido da RPC no mesmo cliente) emite token novo.
- Cada exclusão grava um evento `conta_excluida` em `private.evento_seguranca`, só com tipo e instante. A tabela tem RLS e nenhum grant para `anon`, `authenticated` ou papéis de job; apenas uma função `SECURITY DEFINER` insere.
- Versão vigente do termo: definida no banco por `private.versao_termo_vigente()` (hoje `'1'`, igual a `VERSAO_TERMO` no frontend). Trocar a versão exige migração que redefina a função e atualização da constante; quem aceitou só a anterior precisa aceitar a nova. O banco só aceita inserir consentimento da versão vigente. `meu_estado()` devolve `(ativo, consentiu, termo_vigente)`.

## Papéis de banco dos jobs

`job_coleta`, `job_analise`, `job_manutencao` e `job_ml` nascem `NOLOGIN`, `NOINHERIT` e sem `BYPASSRLS`. O pgTAP `02_catalogo_e_papeis` verifica o catálogo: o único membro de cada papel é `postgres`, com `ADMIN OPTION` e sem `INHERIT` nem `SET`; `anon`, `authenticated`, `authenticator` e `service_role` não herdam nem administram esses papéis.

| Papel | Situação após as 10 migrações | Há job implementado? |
|---|---|---|
| `job_coleta` | Grants mínimos por tabela e coluna nas tabelas de mercado, notícias e coleta, com uma política por comando. `fonte` é somente leitura. Sem `DELETE` ou `TRUNCATE`. Sem acesso a membro, consentimento, carteira, importação, preço manual ou lista de acompanhamento. Limites: 3 conexões e tempo máximo por comando | Sim (`jobs/`) |
| `job_manutencao` | Leitura e exclusão em `execucao_coleta`, `coleta_rejeicao` e `ativo`, conforme as políticas de retenção | Não |
| `job_ml` | Lê apenas `id`, `titulo` e `idioma` de `noticia` e grava `noticia_analise`. Nunca carteira | Não |
| `job_analise` | Sem privilégios | Não |

A única janela do coletor para a carteira é `private.universo_coleta()`: devolve classe, código e origem (carteira ou lista), sem identificar membro, quantidade ou número de donos.

Para usar um papel:

1. O operador habilita o login à mão, fora do repositório (`\password` no `psql` e depois `alter role ... login`). A senha nunca vai para arquivo versionado.
2. A URL de conexão é um segredo do ambiente do job, nunca do app web. Em nuvem, TLS é obrigatório.
3. Cada migração que criar tabela de job concede o mínimo por papel e coluna e acrescenta o teste de catálogo.
4. Quando houver RLS, a política é explícita (`to job_x`), com negação por padrão.

## Carteira

- Tabelas do membro: `instrumento`, `operacao`, `preco_manual`, `importacao` e `mapeamento_csv`, todas com `membro_id` e RLS `membro_id = auth.uid()` **e** `membro_apto()`, sem exceção para o titular e sem acesso de `anon` ou papéis de job. Valores em `numeric` com `CHECK` de faixa (`NaN` rejeitado).
- Referências de mercado, só leitura para membro apto: `serie_indice` (CDI, Selic, IPCA) e `feriado` (2024 a 2027; conferido em 2026-11-07 contra a lista oficial da ANBIMA, com 52 de 52 datas iguais).
- RPCs da carteira (`security invoker`, `search_path` vazio): `registrar_operacao`, `importar_operacoes` (prévia e confirmação, idempotente por `hash_linha`), `desfazer_importacao`, `posicoes_carteira`, `resumo_carteira` e `valor_renda_fixa`.
- Curva de renda fixa em SQL (`private.fator_renda_fixa`, `private.dias_uteis`): pós-fixado (CDI ou Selic), prefixado e IPCA + taxa, sempre rotulada como estimativa bruta. Oráculo independente: `py -I scripts/oraculo-renda-fixa.py`.
- Em `posicoes_carteira`, entre cotação coletada e preço manual vale a data mais recente; em empate, o preço informado pelo membro. Renda fixa na curva nunca é marcada como desatualizada: tem selo de estimativa.
- Códigos de erro: `RA001` reautenticação; `RB001` saldo; `RB002` linha ou regra inválida; `RB003` lote fora dos limites; `RB004` lote não encontrado; `RB005` limite excedido (lançamentos ou lista de acompanhamento). Na importação em lote, o teto de lançamentos aparece em `erros[]` com `codigo = 'limite_de_lancamentos'`.
- `excluir_minha_conta()` remove a carteira inteira por cascata. O pgTAP `08_exclusao_carteira` enumera as tabelas com `membro_id` e falha se surgir uma nova sem cascata.

Correções da migração 6:

- **Exclusão de usuário pela API Admin do Auth:** o gatilho de saldo é `SECURITY DEFINER`, com `search_path` vazio e sem `EXECUTE` para ninguém. Gatilhos de `DELETE` alcançados pela cascata de `auth.users` precisam ser `SECURITY DEFINER`; o pgTAP `12_correcoes_exclusao_teto_saldo` falha se surgir um gatilho `INVOKER`. A prova como `supabase_auth_admin` é a regressão HTTP: `node scripts/verificar-exclusao-admin-auth.mjs`, com o banco local no ar.
- **Teto de lançamentos:** 5000 por membro e 1500 de renda fixa (`private.limites_carteira()`). No pior caso medido localmente (CDB prefixado de 2000 a 2100) foram cerca de 2,6 ms por lançamento na curva. Mudar o teto exige migração.
- **Vendas concorrentes:** o gatilho de saldo e a importação em lote tomam uma trava consultiva por instrumento, em ordem de id. Prova com duas sessões: `node scripts/verificar-concorrencia-saldo.mjs`.

## Demonstração e capturas

O `scripts/seed-demo.mjs` aceita:

| Opção | Efeito |
|---|---|
| nenhuma (`npm run seed:demo`) | Usuário e carteira de exemplo; exige séries CDI, Selic e IPCA no banco |
| `--series-sinteticas` | Grava séries inventadas; não sobrescreve as existentes |
| `--mercado` | Grava cotações, histórico, notícias, status das fontes e lista de acompanhamento fictícios |
| `--titular` | Torna o usuário demo titular, para exibir o status das fontes |
| `--completo` (`npm run seed:demo:completo`) | As três opções acima |

Garantias e cuidados:

- Só roda contra Supabase **local**: recusa URL que não seja `localhost`/`127.0.0.1`/`::1`, contêiner fora do padrão e Docker remoto. Não usa nem imprime chave do Supabase.
- Os lançamentos passam por `registrar_operacao` com o papel `authenticated` do usuário demo, então RLS, restrições e regra de saldo valem.
- É idempotente: refaz só os dados do usuário demo.
- Com `--completo`, `--series-sinteticas`, `--mercado` ou `--titular`, o script recusa um banco que tenha contas além da demo e das criadas pelos testes E2E: essas opções são só para banco descartável.
- A senha de demonstração é fixa, fictícia, descartável e impressa pelo script. Nunca reutilize uma senha real nem crie esse usuário fora do ambiente local.
- Os ativos do mercado fictício são EXMP3, MODL4, FICT11, NADA3 (sem dado) e FORA3 (sem cobertura); os veículos são inventados e as URLs usam domínios `example`. A carteira mantém PETR4, VALE3 e ITUB4 com preços inventados, mostrados como informados pelo usuário.
- Telas logadas exibem a faixa "Demonstração com dados fictícios".
- As fontes reais aparecem como atrasadas no status, porque nunca coletam nesse cenário.

Principais telas:

| Tela | Endereço |
|---|---|
| Carteira | `/carteira` |
| Adicionar ativo | `/carteira/novo` |
| Importar CSV | `/carteira/importar` |
| Lista de acompanhamento | `/acompanhar` |
| Detalhe de um ativo | `/ativos/<codigo>` |
| Notícias | `/noticias` |
| Status das fontes (titular) | `/status` |
| Fontes e avisos | `/fontes-e-avisos` |

Capturas: rode `npm run seed:demo:completo` e depois `npm run capturas`. São 12 imagens em `docs/capturas/`; o script falha se alguma passar de 500 KB.

## Séries de mercado e feriados

Sem séries, os títulos pós-fixados ou IPCA + taxa valem só o principal. Para carregar as séries reais no banco **local** (consulta pública e somente leitura ao Banco Central):

```powershell
node scripts/carregar-series-bcb.mjs --dry-run   # consulta e valida; não grava
node scripts/carregar-series-bcb.mjs             # upsert idempotente desde 2024-01-01
node scripts/carregar-series-bcb.mjs --inicio 2025-01-01 --fim 2026-06-30
```

- Fonte: API de séries temporais do BCB (SGS): CDI = série 12 (% ao dia), Selic = 11 (% ao dia), IPCA = 433 (% no mês, data no dia 1). Referência: <https://dadosabertos.bcb.gov.br/dataset/11-taxa-de-juros---selic> (consultada em 2026-11-07; janela máxima de 10 anos; dados abertos sob ODbL).
- Validação antes de gravar (qualquer erro aborta tudo): datas reais, decimais estritos, faixas (CDI e Selic entre 0 e 1% ao dia; IPCA entre -2 e 5% no mês), sem duplicatas, sem dado em fim de semana ou feriado, sem dia útil sem taxa nem mês sem IPCA. Defasagem de publicação no fim da série (até 5 dias úteis; até 2 meses de IPCA) vira aviso.
- O script grava por `docker exec ... psql` no contêiner local e recusa `PGHOST` ou `DATABASE_URL` remotos, `DOCKER_HOST` ou contexto do Docker que não seja local, contêiner fora do padrão `supabase_db_*` ou sem imagem `supabase/postgres`, e as opções `--host`, `--url` e `--remote`.
- Conferência independente da curva com séries reais: `scripts/verificar-renda-fixa-series-reais.sql` (transação com `ROLLBACK`) e `scripts/oraculo-renda-fixa-series.py`.
- Os testes pgTAP 08, 09 e 10 apagam `serie_indice` dentro da própria transação: rodam com ou sem séries.
- Calendário: conferido contra <https://www.anbima.com.br/feriados/arqs/feriados_nacionais.xls> em 2026-11-07. Estender além de 2027 exige migração; depois de 31/12/2027 a curva marca estimativa.

## Coletores

Os coletores ficam em `jobs/` e conectam somente com o papel `job_coleta`. Eles fazem requisições a serviços externos: leia os termos de cada fonte antes de habilitá-la ou executá-la.

```powershell
npm run coleta:tick -- --dry-run     # mostra o que está pendente; sem requisição nem gravação
npm run coleta:tick                  # executa o que está devido
npm run coleta:series -- --sem-gravar   # baixa e valida, sem gravar nos dados de mercado
```

Há também `coleta:brapi`, `coleta:tesouro`, `coleta:fundos`, `coleta:noticias` e `coleta:cotahist`. Opções dos comandos manuais: `--dry-run`, `--sem-gravar`, `--forcar` (não ignora cota nem termos); na brapi, `--canario`, `--historico` ou `--ticker`; no COTAHIST, `--arquivo`.

Códigos de saída: 0 sucesso ou nada a fazer; 1 falha; 2 configuração ou ambiente inseguro; 3 banco indisponível; 10 parcial.

| Variável | Uso | Obrigatória |
|---|---|---|
| `DATABASE_URL_JOB` | URL do banco com o papel `job_coleta` (alternativa: arquivo `segredos/job_coleta.url` na pasta de dados) | Sim |
| `BRAPI_TOKEN` | Token da brapi (alternativa: arquivo `segredos/brapi.token`) | Não |
| `PLUTOS_DADOS_DIR` | Pasta de logs, entrada e segredos; caminho absoluto, fora do repositório e do OneDrive. Padrão no Windows: `%LOCALAPPDATA%\PLUTOS` | Não |
| `PLUTOS_MODO` | `local` (padrão, só banco local) ou `nuvem` (exige TLS verificado) | Não |
| `PLUTOS_FUSO` | Só `America/Sao_Paulo` | Não |
| `PLUTOS_CONTATO` (ou `SEC_CONTACT_EMAIL`) | Contato incluído no `User-Agent` enviado às fontes; use um alias dedicado | Para a SEC |
| `PLUTOS_LOG_NIVEL` | `debug`, `info`, `aviso` ou `erro` | Não |
| `PLUTOS_COTAHIST_ATIVO` | `1` liga o importador manual do COTAHIST (a fonte também precisa estar habilitada no banco) | Não |
| `PLUTOS_CANARIO_TICKER` | Código líquido usado como canário da brapi (padrão `PETR4`) | Não |

Proteções: os coletores recusam variáveis `PG*`, proxies e opções que enfraqueçam o TLS; os logs são estruturados e não trazem códigos de ativos nem segredos; um arquivo chamado `PARAR` na pasta de dados interrompe as execuções.

Fontes: brapi, COTAHIST e SEC vêm **desligadas**; ligar uma fonte é decisão do titular, por SQL, após revisar os termos (`termos_revisados`, `termos_revisados_em` e `habilitada`). Não há coletor da SEC nem de cadastro da CVM. Também não há agendamento, `coleta:loop`, job de retenção nem rotina de backup e restauração.

## Testes

- `npm test` com o banco local no ar inclui a integração; em outro stack, exporte as variáveis `PLUTOS_*` acima.
- E2E do zero: `npm run db:start`, `npm run db:reset`, `npm run seed:demo:completo`, `npx playwright install chromium`, `npm run test:e2e`. A porta do app precisa estar livre.
- Os E2E criam, alteram e apagam usuários e rebaixam temporariamente titulares: use só banco local descartável, nunca um ambiente remoto.
- Não desative nem enfraqueça testes para obter sucesso.

## CI e segredos

- Hook de pre-commit versionado: `.githooks/pre-commit` roda `check:secrets` e `gitleaks git --pre-commit --staged --redact`, e falha se faltar `node` ou `gitleaks`. Ative uma vez por clone: `git config core.hooksPath .githooks`. No Windows, o gitleaks pode ser instalado com `winget install Gitleaks.Gitleaks`.
- `.gitleaks.toml` estende as regras padrão. A única exceção é um `token_hash` fictício em `tests/unit/identidade-schemas.test.ts`, casado por arquivo e linha. Dados de teste com formato de segredo são montados em tempo de execução.
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) tem três jobs:
  - `qualidade`: lint, typecheck, testes, `check:secrets`, build, `check:bundle` e `npm audit --omit=dev` como bloqueador;
  - `banco-e2e`: Supabase no runner, pgTAP, testes, demonstração completa e Playwright, só com chaves locais geradas pela CLI;
  - `gitleaks`: histórico completo.
- O workflow usa `permissions: contents: read`, não usa segredos do repositório e fixa actions por SHA. **Ele nunca foi executado no GitHub**: confira os SHAs na primeira execução. A imagem do gitleaks é fixada por tag, não por digest.
- Antes de criar um workflow de coleta na nuvem: segredos em ambiente protegido, nenhum segredo disponível a `pull_request` e nenhum código de ativo nos logs (em repositório público, os logs são públicos).

## Carga em ambiente hospedado

Não há ambiente publicado nem carga hospedada configurada. Antes de qualquer execução contra um banco hospedado:

1. Obter aprovação explícita para aplicar as migrações e para a primeira carga.
2. Usar apenas `job_coleta`, nunca a chave secreta nem o papel `postgres`, com TLS obrigatório (`PLUTOS_MODO=nuvem`).
3. Habilitar o login do papel à mão e guardar a URL só como segredo do job.
4. Manter a regra de validação: falha não grava dados e fica visível.
5. Nunca rodar o seed de demonstração contra esse ambiente.
