# Decisões técnicas do PLUTOS

Por que o projeto é como é. Resume os registros de arquitetura feitos a partir de 2026-10-31 e o plano do marco de mercado (M2), comparados com o que existe no código em 2026-12-05. Comandos e referência estão no [guia de desenvolvimento](desenvolvimento.md).

Cada decisão traz a situação: **implementada**, **parcial** ou **planejada** (não existe no código).

## Princípios

- **Só análise.** Sem ordens e sem integração com corretoras. A linguagem evita recomendar compra ou venda.
- **Grupo fechado.** Poucas contas, apenas por convite.
- **Custo zero.** Só fontes e serviços gratuitos.
- **Procedência visível.** Fonte, horário e atraso junto do dado; nunca "tempo real".
- **Minimização de dados.** Sem documento pessoal, número de conta ou senha de corretora; notícias sem texto integral.

## Stack e organização

**Situação: implementada.** Next.js (App Router), React e TypeScript estrito; Supabase (Postgres, Auth e RLS); SQL versionado sem ORM; Zod na entrada externa; Vitest, Playwright e pgTAP. As dependências têm versão exata no `package.json`.

O app é um monólito modular: rotas (`src/app`) usam módulos (`src/modules`), que usam o domínio (`src/domain`). Os coletores (`jobs/`) são Node puro e se integram ao app apenas pelo banco.

| Alternativa descartada | Motivo |
|---|---|
| Backend separado em Python | Exigiria outro serviço sempre ligado e duplicaria o domínio |
| ORM | Camada a mais sobre um banco cujo controle de acesso é a RLS |
| Microsserviços, filas e cache dedicados | Desnecessários para a escala; o banco é o ponto de integração |
| Acesso direto do navegador ao banco | Duas rotas de acesso; o app concentra leituras e escritas no servidor |

## Autorização no banco

**Situação: implementada.** RLS em todas as tabelas de `public`; dados de carteira isolados por membro, sem exceção para o titular; funções com `search_path` vazio e `EXECUTE` concedido de forma explícita; papéis de job com privilégio mínimo. A exclusão de conta exige login feito há no máximo 120 segundos.

**Consequência:** a proteção vale mesmo fora da interface, e cada tabela ou função nova precisa de política, grant e teste.

## Carteira

**Situação: implementada.** Entrada por cadastro manual e CSV, porque não há API de posições acessível a pessoa física nas fontes avaliadas. A importação tem prévia com erros por linha, confirmação em transação, deduplicação por hash de linha e desfazer. Limites de 5000 lançamentos por membro, 1500 de renda fixa.

**Planejado:** exportação da carteira em CSV. **Descartado no escopo inicial:** XLSX e guardar o arquivo original.

## Renda fixa na curva

**Situação: parcial.** CDB e LCI não têm cotação pública, então o valor é calculado a partir das séries do Banco Central e mostrado como estimativa. O cálculo está em funções SQL com `numeric`, conferido por um oráculo independente em Python.

**Ainda não existe:** valor líquido de impostos. O IPCA usa uma aproximação no mês corrente. O calendário de feriados vai até 2027.

**Alternativas descartadas:** marcação a mercado (sem preço público) e calculadora de terceiros (exigiria enviar dados da carteira).

## Fontes de dados e termos de uso

**Situação: parcial.** Nova fonte só é consultada depois de os termos serem revisados e registrados no banco.

| Dado | Fonte | Cuidado |
|---|---|---|
| Cotações da B3 | brapi, plano gratuito (desligada por padrão) | Atraso de 30 minutos; sem redistribuição; não é distribuidora licenciada da B3; os termos não tratam de armazenamento |
| CDI, Selic, IPCA | Banco Central (SGS) | Atribuição (ODbL) |
| Tesouro Direto | Tesouro Transparente | Atribuição (ODbL) |
| Fundos e documentos de companhias | CVM | Atribuição (ODbL); documentos IPE com atualização semanal |
| Notícias | GDELT e CVM IPE | Só metadados, com citação; GDELT sem coleta real bem-sucedida até 2026-12-04 |
| Histórico da B3 | COTAHIST, arquivo baixado manualmente (desligado) | Coleta automatizada vedada pelos termos |

**Descartadas** nas pesquisas de outubro e novembro de 2026: Yahoo Finance (termos), Finnhub (proíbe compartilhar dados), NewsAPI Developer (proibido em produção) e o texto integral de feeds (direitos autorais). Confira os termos vigentes antes de qualquer uso.

## Coleta de mercado (M2)

**Situação: implementada para execução manual; agendamento planejado.**

- **Por pendência:** uma única entrada (`coleta:tick`) decide o que está devido. Um ciclo perdido é recuperado no seguinte.
- **Idempotente:** gravações repetidas não duplicam; trava consultiva impede dois executores no mesmo job.
- **Cota governada:** o consumo é registrado no banco; há recuo após falha e interrupção de fonte problemática.
- **Sinal-canário:** um código líquido é consultado para perceber quando a fonte atualizou, antes da passada completa.
- **Configuração por ambiente:** o mesmo código foi desenhado para rodar localmente ou em um agendador na nuvem; a nuvem não foi testada.
- **Falha isolada e fechada:** erro em uma fonte não derruba as outras; dado implausível vai para quarentena. A quarentena protege contra fonte errada, não contra uma credencial de coletor comprometida.
- **Cliente HTTP restrito:** hosts em lista exata, IP validado e fixado, TLS verificado, limites de tamanho e tempo. O GDELT tem tempos maiores porque o estabelecimento da conexão medido passou do padrão.
- **O app não chama fontes** e não oferece botão de atualização: isso exigiria dar ao app a credencial do coletor.

## Notícias

**Situação: parcial.** Guarda-se título, link canônico, veículo e datas; o vínculo com ativos usa um dicionário de códigos e nomes. Rótulo de documento oficial depende da fonte, e o veículo vem do host do link.

**Limitações:** sem coleta do cadastro da CVM (não há vínculo por CNPJ); precisão e cobertura do vínculo não medidas; sem rotina de retenção.

## Demonstração sintética

**Situação: implementada.** Mercado, notícias e séries inventados, com travas que só permitem gravar em banco local e faixa de aviso nas telas. Assim, o projeto pode ser mostrado sem dados reais e sem consultar fontes. Os testes de ponta a ponta calculam os valores que dependem da data, para não envelhecerem.

## Hospedagem

**Situação: planejada; nada foi publicado.**

| Camada | Plano | Observação |
|---|---|---|
| App | Vercel Hobby | Somente uso pessoal e não comercial; o agendamento do plano é diário e não serve para coletas |
| Banco e Auth | Supabase, plano gratuito | Sem backup automático; pausa por inatividade |
| Agendador e CI | GitHub Actions | Agendamentos podem atrasar; em repositório público os logs são públicos |

O desenho inicial previa repositório privado; o plano do M2 passou a considerar repositório público, com a regra de não registrar códigos de ativos nos logs. Alternativas avaliadas: agendamento no próprio banco com funções de borda (exigiria reescrever os coletores), Cloudflare Workers (limite de CPU baixo demais) e um processo sempre ligado pago.

Limites e preços de serviços mudam: confirme nas páginas oficiais antes de publicar.

## Decisões planejadas e não implementadas

| Tema | Intenção registrada |
|---|---|
| Motor de sinais | Regras declarativas configuradas por cada membro, com critérios explicados e histórico de acerto; nunca regra de uma pessoa aplicada à carteira de outra |
| Análise de tom | FinBERT-PT-BR em processo Python separado, condicionado a um experimento de custo e qualidade; há apenas a tabela e o papel de banco reservados |
| Cotações dos EUA | Se vierem, restritas ao titular, em tabela própria com RLS, por causa dos termos de uso pessoal |
| Criptoativos | Fora do escopo atual |
| Endurecimento | CSP com nonce, retenção automatizada, teto de pendentes por membro, proteção da credencial do coletor e backup com restauração testada |
