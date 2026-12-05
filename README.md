# PLUTOS

Aplicação web para acompanhar investimentos de um grupo fechado: carteira, renda fixa, cotações, histórico e notícias, sempre com a fonte e o horário de cada dado.

> **O PLUTOS serve só para análise.** Ele não envia ordens, não se conecta a corretoras e **não é recomendação de investimento**.

**Demonstração:** `<URL-DEMO>` (ainda não publicada).

![Next.js 16.5.0](https://img.shields.io/badge/Next.js-16.5.0-000000?logo=nextdotjs&logoColor=white)
![React 19.3.1](https://img.shields.io/badge/React-19.3.1-149ECA?logo=react&logoColor=white)
![TypeScript 5.9.3](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS 4.3.4](https://img.shields.io/badge/Tailwind_CSS-4.3.4-06B6D4?logo=tailwindcss&logoColor=white)
![supabase-js 2.118.0](https://img.shields.io/badge/supabase--js-2.118.0-3FCF8E?logo=supabase&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Node.js 26.13 ou superior](https://img.shields.io/badge/Node.js-%E2%89%A5_26.13-5FA04E?logo=nodedotjs&logoColor=white)
![Zod 4.6.7](https://img.shields.io/badge/Zod-4.6.7-3E67B1?logo=zod&logoColor=white)
![Vitest 5.1.0](https://img.shields.io/badge/Vitest-5.1.0-6E9F18?logo=vitest&logoColor=white)
![Playwright 1.65.0](https://img.shields.io/badge/Playwright-1.65.0-2EAD33)

Status do CI: o selo será ativado depois que o repositório for publicado. Até lá, o workflow [`ci.yml`](.github/workflows/ci.yml) **nunca foi executado no GitHub**.

```markdown
[![CI](<URL-REPO>/actions/workflows/ci.yml/badge.svg)](<URL-REPO>/actions/workflows/ci.yml)
```

## Capturas

Todas as telas abaixo usam **dados fictícios** gerados por script.

| Tema claro | Tema escuro |
|---|---|
| ![Painel da carteira no tema claro](docs/capturas/painel-claro.png) | ![Painel da carteira no tema escuro](docs/capturas/painel-escuro.png) |
| ![Detalhe de um ativo no tema claro](docs/capturas/ativo-claro.png) | ![Detalhe de um ativo no tema escuro](docs/capturas/ativo-escuro.png) |
| ![Notícias no tema claro](docs/capturas/noticias-claro.png) | ![Notícias no tema escuro](docs/capturas/noticias-escuro.png) |
| ![Lista de acompanhamento no tema claro](docs/capturas/acompanhar-claro.png) | ![Lista de acompanhamento no tema escuro](docs/capturas/acompanhar-escuro.png) |
| ![Status das fontes no tema claro](docs/capturas/status-claro.png) | ![Status das fontes no tema escuro](docs/capturas/status-escuro.png) |

**No celular:**

<p>
  <img src="docs/capturas/painel-celular.png" alt="Painel da carteira em tela de celular" width="260">
  <img src="docs/capturas/ativo-celular.png" alt="Detalhe de um ativo em tela de celular" width="260">
</p>

## O que o PLUTOS faz

**Carteira**
- Cadastro manual de compras, vendas e aplicações: ações, Tesouro Direto, CDB, LCI, fundos e outras classes.
- Importação de planilha CSV com modelo para baixar, prévia com erros por linha, reimportação sem duplicar e opção de desfazer.
- Regra de saldo no banco: uma venda maior que a posição é recusada, inclusive com duas sessões concorrentes.
- Renda fixa avaliada na curva (CDI, Selic, prefixado e IPCA + taxa), sempre rotulada como estimativa bruta, antes de impostos.
- Preço informado manualmente quando não há cotação automática, com aviso de dado desatualizado.

**Mercado e notícias**
- Lista de acompanhamento privada, com limite de 30 ativos adicionados por membro.
- Página do ativo com cotação, procedência (fonte, horário da fonte, horário da coleta, atraso) e histórico em gráfico ou tabela.
- Notícias ligadas a ativos, só com metadados (título, link, veículo e data), com filtros e atribuição.
- Tela de status das fontes, visível apenas para o titular do grupo.
- Coletores em linha de comando para brapi, Banco Central (SGS), Tesouro Transparente, CVM (informe de fundos e documentos IPE) e GDELT, além de importação manual do COTAHIST. A brapi e o COTAHIST vêm desligados.

**Acesso e interface**
- Acesso somente por convite, aceite de termo versionado e exclusão da própria conta com os dados.
- Temas claro, escuro e automático; layout para celular e desktop; estados de carregando, vazio, erro e não encontrado.

## Arquitetura

```mermaid
flowchart LR
  navegador([Navegador do membro])
  subgraph app[Aplicação Next.js]
    ui[App Router<br/>Server Components e Server Actions]
    dominio[Domínio em TypeScript<br/>regras puras e validação]
  end
  subgraph supa[Supabase local]
    auth[Auth por convite]
    db[(PostgreSQL 17<br/>RLS, RPCs e gatilhos)]
  end
  subgraph coleta[Coletores Node]
    tick[coleta:tick<br/>roda o que está pendente]
  end
  fontes[(Fontes externas<br/>brapi, BCB, Tesouro, CVM, GDELT)]

  navegador -->|HTTP, cookie httpOnly| ui
  ui --> dominio
  ui --> auth
  ui -->|token do usuário, sujeito a RLS| db
  tick -->|HTTPS, lista fixa de hosts| fontes
  tick -->|papel job_coleta, menor privilégio| db
```

O app **nunca consulta fontes externas de dados de mercado**: ele lê o banco. Quem busca dados são os coletores, executados à parte. O agendamento automático ainda não foi configurado.

## Decisões técnicas em destaque

| Decisão | Motivo |
|---|---|
| Autorização no banco (RLS), não só na interface | A regra vale mesmo para quem chama a API com o próprio token |
| Dinheiro em `numeric` e cálculo da renda fixa em SQL | Evita erro de ponto flutuante; um oráculo em Python confere a curva |
| Coleta "por pendência", idempotente e com trava no banco | Um ciclo perdido é recuperado no seguinte, sem duplicar dados |
| Nunca prometer "tempo real" | Cada dado mostra fonte, horário e atraso |
| Notícias só como metadados | Direitos autorais e minimização de dados |
| Demonstração 100% sintética | Ativos, cotações e notícias do mercado de exemplo são inventados |

O raciocínio completo, incluindo o que foi planejado e **ainda não foi construído**, está em [docs/decisoes.md](docs/decisoes.md).

## Segurança

- **RLS em todas as tabelas de `public`**, sem acesso anônimo. Dados de carteira são isolados por membro, sem exceção para o titular. Há testes pgTAP que verificam o catálogo.
- **Papéis de banco por job**, sem `BYPASSRLS`. O coletor (`job_coleta`) não lê carteira nem membros: recebe apenas a lista de códigos a coletar, sem identificar pessoas nem quantidades.
- **Menor privilégio por tabela e coluna**, sem chave `service_role` no app nem nos coletores.
- **Cliente HTTP dos coletores com defesa contra SSRF:** lista exata de hosts, validação do IP resolvido, limites de tamanho e tempo, TLS verificado.
- **Dados externos tratados como não confiáveis:** parsers com limites, quarentena de saltos de preço implausíveis, URLs validadas e título exibido só como texto.
- **Sessão em cookie `httpOnly`**, cabeçalhos de segurança, e exclusão de conta que exige login recente.
- **Verificação de segredos** no repositório, no bundle de produção e no histórico (gitleaks).

Uma revisão interna de segurança do código de coleta e das telas de mercado (2026-12-04) não encontrou achado crítico, alto ou médio próprio desse código, para uso local com dados de demonstração. Parte dos achados baixos foi corrigida depois; o que continua aberto está em [Limitações](#limitações-conhecidas).

## Testes e CI

Resultados observados em execuções locais (Windows 11, Node 26, Supabase local descartável):

| Verificação | Resultado | Data |
|---|---|---|
| Unitários e integração (`npm test`, com banco) | 825 testes aprovados em 37 arquivos | 2026-12-05 |
| Ponta a ponta (Playwright, Chromium), suíte completa em uma execução | 65 aprovados, 0 falhas | 2026-12-05 |
| `npm run lint` e `npm run typecheck` | sem erros | 2026-12-05 |
| `npm run build` | concluído, 17/17 páginas geradas | 2026-12-05 |
| `npm run check:secrets` e `npm run check:bundle` | nenhum segredo (354 arquivos do bundle) | 2026-12-05 |
| Banco (pgTAP, `supabase test db`) | 647 asserções em 16 arquivos, aprovadas | 2026-12-04 |
| `npm audit --omit=dev` | 0 vulnerabilidades | 2026-12-04 |

Os testes de ponta a ponta incluem verificações de acessibilidade com axe e de rolagem horizontal em 360, 768 e 1280 px, nos dois temas.

O workflow [`ci.yml`](.github/workflows/ci.yml) define três jobs (qualidade, banco com ponta a ponta, e gitleaks), com permissões mínimas e actions fixadas por SHA. Ele **ainda não rodou no GitHub**.

## Rodar a demonstração do zero

A demonstração usa só dados sintéticos e não consulta fontes de mercado. A primeira instalação precisa de internet (pacotes npm, imagens Docker, navegador do Playwright), e o Next.js busca a fonte tipográfica no Google Fonts ao compilar.

**Pré-requisitos:** Node.js 26.13 ou superior, npm 11 ou superior e Docker em execução.

1. Instale as dependências:
   ```powershell
   npm ci
   ```
2. Suba o banco local (a primeira vez demora, porque baixa as imagens):
   ```powershell
   npm run db:start
   ```
3. Copie `.env.example` para `.env.local` e preencha as duas variáveis `NEXT_PUBLIC_...` com a URL da API e a chave pública (anon) mostradas por:
   ```powershell
   npx supabase status
   ```
4. Crie o banco e carregue a demonstração. **Atenção: `db:reset` apaga todos os dados do banco local.**
   ```powershell
   npm run db:reset
   npm run seed:demo:completo
   ```
5. Ligue o app:
   ```powershell
   npm run dev
   ```
6. Abra <http://localhost:3000> (use `localhost`, para a sessão não se perder) e entre com `demo@plutos.local` e a senha de demonstração impressa pelo seed.

Para encerrar, use `Ctrl+C` no terminal do app e `npm run db:stop`.

Para rodar os testes de ponta a ponta sobre essa demonstração (a porta 3000 precisa estar livre):

```powershell
npx playwright install chromium
npm run test:e2e
```

Os testes criam, alteram e apagam usuários: use apenas um banco local descartável. Se `db:start` falhar por causa de portas no Windows, veja [Portas no Windows](docs/desenvolvimento.md#portas-no-windows).

## Limitações conhecidas

- **Sem deploy:** o projeto roda localmente. Não há demonstração pública.
- **CI nunca executado no GitHub**; os SHAs das actions precisam ser conferidos na primeira execução.
- **GDELT sem validação real:** nenhuma coleta real bem-sucedida até 2026-12-04 (a fonte respondeu com limite de requisições). A coleta real de BCB, brapi (ativos de teste sem chave), Tesouro e CVM IPE foi feita localmente nessa data; o informe de fundos da CVM executou sem itens.
- **CSP sem nonce:** a política atual não restringe `script-src`, `img-src` nem `connect-src`.
- **Cotações com atraso:** a fonte gratuita prevista (brapi) atualiza a cada 30 minutos.
- **Operação incompleta:** sem agendamento automático dos coletores, rotina de retenção, backup e restauração, cadastro de CNPJ da CVM, teto de ativos pendentes por membro ou armazenamento cifrado da credencial do coletor.
- **Qualidade do vínculo entre notícia e ativo não medida** (não há conjunto rotulado).
- **Não implementados:** sinais e regras por membro, análise de tom, criptoativos e cotações dos EUA.
- **Testes de navegador só em Chromium**; leitor de tela real não foi testado.
- **Auditoria de dependências de desenvolvimento** (2026-12-04): 1 vulnerabilidade crítica e 9 moderadas na cadeia de ferramentas; nenhuma em produção.
- **Dados de exemplo:** a carteira da demonstração usa códigos de empresas reais (PETR4, VALE3, ITUB4) com preços inventados, mostrados como "informados por você". O mercado fictício usa ativos e veículos inventados.

## Documentação

- [Guia de desenvolvimento](docs/desenvolvimento.md): comandos, banco, migrações, carteira, séries, coletores, papéis, testes e CI.
- [Decisões técnicas](docs/decisoes.md): o que foi escolhido, por quê e o que ficou para depois.

## Licença

Ainda não definida. Este repositório não inclui um arquivo de licença.
