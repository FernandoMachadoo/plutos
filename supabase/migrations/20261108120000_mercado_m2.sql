-- PLUTOS - Migracao 8: modelo de dados de mercado do M2 (T-0006 / BE-1).
-- Tabelas: fonte, ativo, ativo_alias, lista_acompanhamento, cotacao_atual, cotacao_historico, provento,
-- evento_capital, tesouro_preco, fundo_cota, noticia, noticia_fonte, vinculo_noticia_ativo, noticia_analise,
-- execucao_coleta, coleta_cursor, pregao_fechado_extra (+ view cotacao_fechamento).
-- Regras de acesso (plano tecnico m2, secoes 3.2 e 3.3):
--   * Dado de mercado e PUBLICO para membro apto (private.membro_apto()): so SELECT, nunca escrita pela API.
--   * Escrita so pelos papeis de job (job_coleta; job_ml em noticia_analise), com grants minimos por tabela/coluna
--     e politicas RLS por comando. Nenhum service_role. Os papeis continuam NOLOGIN aqui: habilitar login e
--     definir a senha e uma etapa do operador FORA do repositorio (ver o fim deste arquivo).
--   * lista_acompanhamento e privada do membro (membro_id = auth.uid() E membro_apto()), com teto por membro.
--   * execucao_coleta so o titular le; coleta_cursor so job_coleta.
--   * job_coleta enxerga a carteira apenas por private.universo_coleta() (tickers distintos, sem membro_id).
-- Idempotencia: chaves naturais unicas + gatilhos que nunca regridem coletado_em (rodar duas vezes nao duplica).
-- Cloud-ready: nada depende de caminho local; os papeis e grants sao os mesmos no Supabase hospedado.
-- Reversao (somente local): supabase/rollback/20261108120000_mercado_m2_down.sql
--
-- Codigos de erro (SQLSTATE; o PostgREST os devolve em "code"): RB002 dado invalido; RB005 limite excedido.

-- ---------------------------------------------------------------------------
-- 1. Funcoes de apoio (privadas). EXECUTE explicito; nada para PUBLIC/anon.
-- ---------------------------------------------------------------------------
-- Membro apto E titular (papel imposto pelo banco). Usada na politica de execucao_coleta.
create function private.membro_titular()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.membro m
    where m.id = (select auth.uid()) and m.papel = 'titular' and (select private.membro_apto())
  );
$$;

-- Tetos de mercado (valores provisorios; alterar exige migracao nova e teste).
--   lista_acompanhamento: ativos adicionados por membro (ativos da carteira nao ocupam vaga, H-19.3);
--   ativos_pendentes: ativos ainda nao confirmados pelo coletor, no cadastro inteiro (freio contra lixo).
create function private.limites_mercado()
returns table (lista_acompanhamento integer, ativos_pendentes integer)
language sql
immutable
set search_path = ''
as $$ select 30, 200 $$;

-- ---------------------------------------------------------------------------
-- 2. Fontes de dados (catalogo). Escrita so por migracao/SQL do titular; o coletor so ajusta a cobertura.
-- ---------------------------------------------------------------------------
create table public.fonte (
  id                  text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  nome                text not null check (char_length(nome) between 1 and 80),
  funcao              text check (char_length(funcao) between 1 and 80),
  url_termos          text check (url_termos ~ '^https://[^[:space:]]{4,255}$'),
  licenca             text check (char_length(licenca) between 1 and 200),
  atribuicao          text check (char_length(atribuicao) between 1 and 240),
  atraso_nominal_min  integer check (atraso_nominal_min between 0 and 10080),
  requer_chave        boolean not null default false,
  -- false = fonte de importacao manual/arquivo: nao conta como "cotacao automatica" na UI
  automatica          boolean not null default true,
  -- classes de ativo cujas cotacoes a fonte fornece (nulo = nao e fonte de cotacao)
  classes_cobertas    text[] check (classes_cobertas <@ array['acao', 'fii', 'etf', 'bdr', 'fundo', 'tesouro', 'acao_eua']::text[]),
  -- 'ampla' = qualquer ativo das classes; 'restrita' = so os codigos de ativos_cobertos (ex.: modo de testes)
  cobertura           text not null default 'ampla' check (cobertura in ('ampla', 'restrita')),
  ativos_cobertos     text[],
  cota_limite         integer check (cota_limite > 0),
  cota_periodo        text check (cota_periodo in ('dia', 'mes')),
  prioridade          integer not null default 100 check (prioridade between 0 and 1000),
  termos_revisados    boolean not null default false,
  termos_revisados_em timestamptz,
  habilitada          boolean not null default false,
  criado_em           timestamptz not null default now(),
  constraint fonte_cota_ck check ((cota_limite is null) = (cota_periodo is null)),
  constraint fonte_cobertura_ck check (
    (cobertura = 'ampla' and ativos_cobertos is null)
    or (cobertura = 'restrita' and coalesce(
          cardinality(ativos_cobertos) between 1 and 100
          and array_to_string(ativos_cobertos, ',') ~ '^[A-Z0-9]{4,10}(,[A-Z0-9]{4,10})*$', false))
  ),
  -- H-16.2: fonte so e consultada depois de revisao de termos documentada
  constraint fonte_revisao_ck check (not termos_revisados or termos_revisados_em is not null),
  constraint fonte_habilitada_ck check (not habilitada or termos_revisados)
);
comment on table public.fonte is
  'Catalogo de fontes de dados. habilitada exige termos_revisados (H-16.2). prioridade maior vence quando duas fontes tem o mesmo dia (cotacao_fechamento).';
comment on column public.fonte.cobertura is
  'ampla = todas as classes_cobertas; restrita = so ativos_cobertos (modo de testes sem chave). Alterado so pelo titular (SQL); o coletor apenas le (SEG-50).';

-- ---------------------------------------------------------------------------
-- 3. Catalogo de ativos e dicionario de nomes
-- ---------------------------------------------------------------------------
create table public.ativo (
  id        uuid primary key default gen_random_uuid(),
  classe    text not null check (classe in ('acao', 'fii', 'etf', 'bdr', 'fundo', 'tesouro', 'acao_eua')),
  mercado   text generated always as (
              case classe when 'fundo' then 'cvm' when 'tesouro' then 'tesouro' when 'acao_eua' then 'eua' else 'b3' end
            ) stored,
  codigo    text not null,
  nome      text check (char_length(nome) between 1 and 120),
  cnpj      text check (cnpj is null or private.cnpj_valido(cnpj)),
  cik       text check (cik ~ '^[0-9]{1,10}$'),
  situacao  text not null default 'pendente' check (situacao in ('pendente', 'ativo', 'sem_dado', 'inativo')),
  criado_em timestamptz not null default now(),
  unique (classe, codigo),
  constraint ativo_codigo_ck check (
    char_length(codigo) between 1 and 40
    and codigo = btrim(codigo)
    and codigo !~ '[[:cntrl:]]'
    and case
          when classe in ('acao', 'fii', 'etf', 'bdr') then codigo ~ '^[A-Z0-9]{4,10}$'
          when classe = 'fundo' then private.cnpj_valido(codigo)
          when classe = 'acao_eua' then codigo ~ '^[A-Z]{1,5}([.-][A-Z])?$'
          else true
        end
  )
);
comment on table public.ativo is
  'Catalogo global de ativos (sem dado de membro). O vinculo com instrumento (carteira) e por valor: (classe, codigo).';
comment on column public.ativo.situacao is 'pendente = cadastrado, ainda nao confirmado pelo coletor; sem_dado = a fonte nao devolve dado (H-13.7).';
create index ativo_cnpj_idx on public.ativo (cnpj) where cnpj is not null;
create index ativo_situacao_idx on public.ativo (situacao);

create table public.ativo_alias (
  ativo_id uuid not null references public.ativo (id) on delete cascade,
  termo    text not null check (char_length(termo) between 2 and 120 and termo = btrim(termo) and termo !~ '[[:cntrl:]]'),
  tipo     text not null check (tipo in ('ticker', 'razao_social', 'apelido')),
  primary key (ativo_id, termo)
);
comment on table public.ativo_alias is 'Dicionario de entidades para o vinculo de noticias (ticker, razao social, apelido).';
create index ativo_alias_termo_idx on public.ativo_alias (termo);

-- ---------------------------------------------------------------------------
-- 4. Lista de acompanhamento: PRIVADA do membro (como a carteira). Teto por membro no gatilho.
-- ---------------------------------------------------------------------------
create table public.lista_acompanhamento (
  membro_id uuid not null references public.membro (id) on delete cascade,
  ativo_id  uuid not null references public.ativo (id) on delete restrict,
  criado_em timestamptz not null default now(),
  primary key (membro_id, ativo_id)
);
comment on table public.lista_acompanhamento is
  'Ativos que o membro acompanha alem da carteira (H-19). Privada: so o proprio membro le/remove; entrada pela RPC acompanhar_ativo.';
create index lista_acompanhamento_ativo_idx on public.lista_acompanhamento (ativo_id);

-- Teto (SECURITY DEFINER para contar sem depender da RLS; serializa por membro para duas sessoes nao
-- estourarem o limite juntas). So o gatilho executa: EXECUTE revogado de todos.
create function private.trg_lista_teto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n bigint;
  v_lim integer := (select l.lista_acompanhamento from private.limites_mercado() l);
begin
  perform pg_advisory_xact_lock(hashtextextended('plutos:lista:' || new.membro_id::text, 0));
  select count(*) into v_n from public.lista_acompanhamento x where x.membro_id = new.membro_id;
  if v_n >= v_lim then
    raise exception 'Limite de % ativos adicionados por membro atingido; pare de acompanhar um deles', v_lim
      using errcode = 'RB005';
  end if;
  return new;
end;
$$;
create trigger lista_acompanhamento_teto before insert on public.lista_acompanhamento
  for each row execute function private.trg_lista_teto();

-- ---------------------------------------------------------------------------
-- 5. Cotacoes
-- ---------------------------------------------------------------------------
create table public.cotacao_atual (
  ativo_id      uuid primary key references public.ativo (id) on delete cascade,
  preco         numeric(28, 10) not null check (preco > 0 and preco < 1e7),
  variacao_pct  numeric(14, 6) check (variacao_pct > -100 and variacao_pct <= 10000),
  volume        numeric(28, 4) check (volume >= 0 and volume < 1e24),
  referencia_em timestamptz,
  coletado_em   timestamptz not null default now(),
  fonte_id      text not null references public.fonte (id),
  constraint cotacao_atual_referencia_ck check (referencia_em is null or referencia_em <= coletado_em + interval '5 minutes')
);
comment on table public.cotacao_atual is
  'Ultima cotacao por ativo (uma linha). referencia_em = horario da fonte; coletado_em = quando o PLUTOS coletou (base do selo de frescor). Nunca regride.';
create index cotacao_atual_coletado_idx on public.cotacao_atual (coletado_em desc);

create table public.cotacao_historico (
  ativo_id            uuid not null references public.ativo (id) on delete cascade,
  data                date not null check (data >= date '1986-01-01'),
  fonte_id            text not null references public.fonte (id),
  abertura            numeric(28, 10) check (abertura > 0 and abertura < 1e7),
  maxima              numeric(28, 10) check (maxima > 0 and maxima < 1e7),
  minima              numeric(28, 10) check (minima > 0 and minima < 1e7),
  fechamento          numeric(28, 10) not null check (fechamento > 0 and fechamento < 1e7),
  -- fechamento_ajustado: calculado pelo PLUTOS a partir de evento_capital quando fechamento e cru; nulo se nao calculado
  fechamento_ajustado numeric(28, 10) check (fechamento_ajustado > 0 and fechamento_ajustado < 1e7),
  volume              numeric(28, 4) check (volume >= 0 and volume < 1e24 and volume = trunc(volume)),
  -- ajustado = o valor de "fechamento" ja vem ajustado por proventos/desdobramentos (ex.: adjustedClose da brapi)
  ajustado            boolean not null default false,
  origem              text not null check (origem in ('coleta_diaria', 'carga_inicial', 'importacao_arquivo')),
  coletado_em         timestamptz not null default now(),
  primary key (ativo_id, data, fonte_id),
  constraint cotacao_historico_ohlc_ck check (
    (minima is null or maxima is null or minima <= maxima)
    and (abertura is null or ((minima is null or abertura >= minima) and (maxima is null or abertura <= maxima)))
    and ((minima is null or fechamento >= minima) and (maxima is null or fechamento <= maxima))
  ),
  constraint cotacao_historico_ajuste_ck check (not (ajustado and fechamento_ajustado is not null))
);
comment on table public.cotacao_historico is
  'Fechamento diario por (ativo, data, fonte). Series de fontes diferentes nunca se misturam na mesma linha (R-10); a view cotacao_fechamento escolhe por prioridade.';
create index cotacao_historico_data_idx on public.cotacao_historico (data desc);

-- Quarentena de valores implausiveis (SEG-24): so o coletor passa por ela; o titular (postgres) corrige por SQL.
create table public.coleta_rejeicao (
  id             bigint generated always as identity primary key,
  fonte_id       text not null references public.fonte (id),
  ativo_id       uuid not null references public.ativo (id) on delete cascade,
  tabela         text not null check (tabela in ('cotacao_atual', 'cotacao_historico')),
  data           date,
  valor_proposto numeric(28, 10) not null,
  valor_anterior numeric(28, 10) not null,
  motivo         text not null check (motivo in ('salto')),
  criado_em      timestamptz not null default now()
);
comment on table public.coleta_rejeicao is
  'Quarentena de saltos implausiveis (cotacao_atual > 30%, fechamento > 50%) sem evento_capital que os explique. Retencao de 30 dias (job_manutencao). Sem dado pessoal.';
create index coleta_rejeicao_criado_idx on public.coleta_rejeicao (criado_em);

-- Gatilho comum (SECURITY INVOKER): coletado_em nunca no futuro e nunca regride (reaplicar a mesma coleta e
-- um no-op silencioso); fechamento so em dia de pregao e nunca no futuro; para o papel job_coleta, salto
-- implausivel contra o ultimo valor vai para coleta_rejeicao em vez da tabela, salvo evento_capital proximo.
create function private.trg_cotacao_coletada()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_ant    numeric;
  v_novo   numeric;
  v_limite numeric;
  v_data   date;
begin
  if new.coletado_em > now() + interval '5 minutes' then
    raise exception 'coletado_em no futuro' using errcode = 'RB002';
  end if;
  if tg_table_name = 'cotacao_historico' then
    if new.data > (now() at time zone 'America/Sao_Paulo')::date then
      raise exception 'data do fechamento no futuro' using errcode = 'RB002';
    end if;
    if not private.pregao_aberto(new.data) then
      raise exception 'data do fechamento nao e dia de pregao' using errcode = 'RB002';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.coletado_em <= old.coletado_em then
    return null;
  end if;

  if current_user = 'job_coleta' then
    if tg_table_name = 'cotacao_atual' then
      v_limite := 0.30;
      v_data := (now() at time zone 'America/Sao_Paulo')::date;
      v_novo := new.preco;
      select c.preco into v_ant from public.cotacao_atual c where c.ativo_id = new.ativo_id;
    else
      v_limite := 0.50;
      v_data := new.data;
      v_novo := new.fechamento;
      select h.fechamento into v_ant from public.cotacao_historico h
       where h.ativo_id = new.ativo_id and h.fonte_id = new.fonte_id and h.data < new.data
       order by h.data desc limit 1;
    end if;
    -- valores nao positivos, NaN ou acima do teto NAO sao salto: caem nos CHECKs da tabela (erro 23514)
    if v_ant is not null and v_novo > 0 and v_novo < 1e7 and abs(v_novo / v_ant - 1) > v_limite
       and not exists (select 1 from public.evento_capital e
                        where e.ativo_id = new.ativo_id and e.data_com between v_data - 7 and v_data + 1) then
      insert into public.coleta_rejeicao (fonte_id, ativo_id, tabela, data, valor_proposto, valor_anterior, motivo)
      values (new.fonte_id, new.ativo_id, tg_table_name,
              case tg_table_name when 'cotacao_historico' then v_data end, v_novo, v_ant, 'salto');
      return null;
    end if;
  end if;
  return new;
end;
$$;
create trigger cotacao_atual_coletada before insert or update on public.cotacao_atual
  for each row execute function private.trg_cotacao_coletada();
create trigger cotacao_historico_coletada before insert or update on public.cotacao_historico
  for each row execute function private.trg_cotacao_coletada();

-- Uma linha por (ativo, data): a de maior fonte.prioridade (empate: a coletada por ultimo).
create view public.cotacao_fechamento with (security_invoker = true) as
  select distinct on (h.ativo_id, h.data)
         h.ativo_id, h.data, h.fonte_id, h.abertura, h.maxima, h.minima, h.fechamento, h.fechamento_ajustado,
         h.volume, h.ajustado, h.origem, h.coletado_em
    from public.cotacao_historico h
    join public.fonte f on f.id = h.fonte_id
   order by h.ativo_id, h.data, f.prioridade desc, h.coletado_em desc;
comment on view public.cotacao_fechamento is 'Fechamento diario escolhido por prioridade da fonte (security_invoker: vale a RLS do chamador).';

-- ---------------------------------------------------------------------------
-- 6. Proventos, eventos de capital, Tesouro e fundos
-- ---------------------------------------------------------------------------
create table public.provento (
  id              bigint generated always as identity primary key,
  ativo_id        uuid not null references public.ativo (id) on delete cascade,
  tipo            text not null check (tipo in ('dividendo', 'jcp', 'rendimento')),
  data_com        date not null check (data_com >= date '1986-01-01'),
  data_pagamento  date check (data_pagamento >= date '1986-01-01'),
  valor_por_cota  numeric(28, 10) not null check (valor_por_cota > 0 and valor_por_cota < 1e15),
  fonte_id        text not null references public.fonte (id),
  coletado_em     timestamptz not null default now(),
  unique (ativo_id, tipo, data_com, valor_por_cota)
);
comment on table public.provento is 'Proventos por cota. Cadastro manual (titular, SQL) ou coletor; M3 usa para o retorno (H-27).';

create table public.evento_capital (
  id          bigint generated always as identity primary key,
  ativo_id    uuid not null references public.ativo (id) on delete cascade,
  tipo        text not null check (tipo in ('desdobramento', 'grupamento', 'bonificacao')),
  data_com    date not null check (data_com >= date '1986-01-01'),
  fator       numeric(20, 10) not null check (fator > 0 and fator < 1e9),
  fonte_id    text not null references public.fonte (id),
  coletado_em timestamptz not null default now(),
  unique (ativo_id, tipo, data_com)
);
comment on table public.evento_capital is 'Desdobramentos, grupamentos e bonificacoes: base do ajuste calculado pelo PLUTOS (R-10).';

create table public.tesouro_preco (
  titulo       text not null check (char_length(titulo) between 1 and 80 and titulo = btrim(titulo) and titulo !~ '[[:cntrl:]]'),
  vencimento   date not null check (vencimento >= date '2000-01-01' and vencimento <= date '2100-12-31'),
  data_base    date not null check (data_base >= date '2000-01-01'),
  taxa_compra  numeric(12, 6) check (taxa_compra > -100 and taxa_compra < 1000),
  taxa_venda   numeric(12, 6) check (taxa_venda > -100 and taxa_venda < 1000),
  pu_compra    numeric(20, 6) check (pu_compra > 0 and pu_compra < 1e12),
  pu_venda     numeric(20, 6) check (pu_venda > 0 and pu_venda < 1e12),
  fonte_id     text not null default 'tesouro' references public.fonte (id),
  coletado_em  timestamptz not null default now(),
  primary key (titulo, vencimento, data_base)
);
comment on table public.tesouro_preco is 'Taxas e precos unitarios do Tesouro Direto (Tesouro Transparente, ODbL).';

create table public.fundo_cota (
  ativo_id           uuid not null references public.ativo (id) on delete cascade,
  data               date not null check (data >= date '2000-01-01'),
  cota               numeric(28, 10) not null check (cota > 0 and cota < 1e15),
  patrimonio_liquido numeric(24, 2) check (patrimonio_liquido >= 0 and patrimonio_liquido < 1e18),
  cotistas           integer check (cotistas >= 0),
  captacao_dia       numeric(24, 2) check (captacao_dia >= 0 and captacao_dia < 1e18),
  resgate_dia        numeric(24, 2) check (resgate_dia >= 0 and resgate_dia < 1e18),
  fonte_id           text not null default 'cvm-informe' references public.fonte (id),
  coletado_em        timestamptz not null default now(),
  primary key (ativo_id, data)
);
comment on table public.fundo_cota is 'Informe diario de fundos da CVM (cota, patrimonio, captacao e resgate).';

-- ---------------------------------------------------------------------------
-- 7. Noticias: SO metadados (H-16.1). Nenhuma coluna de texto de materia.
-- ---------------------------------------------------------------------------
create table public.noticia (
  id            uuid primary key default gen_random_uuid(),
  url_canonica  text not null unique check (
                  char_length(url_canonica) <= 2048
                  and url_canonica ~ '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'
                  and url_canonica !~ '[[:cntrl:]]'),
  titulo        text not null check (
                  char_length(titulo) between 1 and 300
                  and titulo = btrim(titulo)
                  and titulo !~ '[[:cntrl:]]'
                  and titulo !~ '[‎‏‪-‮⁦-⁩]'),
  veiculo       text check (char_length(veiculo) between 1 and 120 and veiculo !~ '[[:cntrl:]]'),
  idioma        text not null default 'pt' check (idioma ~ '^[a-z]{2,3}$'),
  publicado_em  timestamptz not null,
  coletado_em   timestamptz not null default now(),
  fonte_id      text not null references public.fonte (id),
  -- Rotulo de conteudo da tela (H-17.5). "opiniao" so com sinal explicito (categoria do feed ou caminho da URL);
  -- sem sinal e "noticia". "fato_oficial" = documento protocolado pela propria empresa (CVM IPE, SEC).
  tipo_conteudo text not null default 'noticia' check (tipo_conteudo in ('fato_oficial', 'noticia', 'opiniao')),
  sinal_tipo    text check (sinal_tipo in ('documento_oficial', 'categoria_feed', 'caminho_url')),
  constraint noticia_tipo_sinal_ck check (
    (tipo_conteudo = 'noticia' and sinal_tipo is null)
    or (tipo_conteudo = 'fato_oficial' and coalesce(sinal_tipo = 'documento_oficial', false))
    or (tipo_conteudo = 'opiniao' and coalesce(sinal_tipo in ('categoria_feed', 'caminho_url'), false))
  )
);
comment on table public.noticia is
  'Metadados de noticia (titulo, URL canonica, veiculo, data, idioma). NUNCA texto integral nem resumo do veiculo (H-16.1, direito autoral).';
create index noticia_publicado_idx on public.noticia (publicado_em desc);

create table public.noticia_fonte (
  noticia_id   uuid not null references public.noticia (id) on delete cascade,
  fonte_id     text not null references public.fonte (id),
  url_original text check (char_length(url_original) <= 2048 and url_original ~ '^https?://[^/?#@[:space:]]+([/?#][^[:space:]]*)?$'
                           and url_original !~ '[[:cntrl:]]'),
  coletado_em  timestamptz not null default now(),
  primary key (noticia_id, fonte_id)
);
comment on table public.noticia_fonte is 'Fontes que trouxeram a mesma noticia (H-16.3).';
create index noticia_fonte_fonte_idx on public.noticia_fonte (fonte_id);

create table public.vinculo_noticia_ativo (
  noticia_id        uuid not null references public.noticia (id) on delete cascade,
  ativo_id          uuid not null references public.ativo (id) on delete cascade,
  motivo            text not null check (motivo in ('ticker_no_titulo', 'razao_social_no_titulo', 'documento_oficial', 'sugerido')),
  termo             text check (char_length(termo) between 1 and 120 and termo !~ '[[:cntrl:]]'),
  confianca         text not null check (confianca in ('alta', 'media', 'baixa')),
  versao_dicionario text not null check (char_length(versao_dicionario) between 1 and 40),
  primary key (noticia_id, ativo_id)
);
comment on table public.vinculo_noticia_ativo is 'Ligacao automatica noticia-ativo com motivo e confianca; motivo sugerido nao alimenta regras (H-16.5).';
create index vinculo_noticia_ativo_ativo_idx on public.vinculo_noticia_ativo (ativo_id, noticia_id);

create table public.noticia_analise (
  noticia_id uuid not null references public.noticia (id) on delete cascade,
  analisador text not null check (char_length(analisador) between 1 and 40),
  versao     text not null check (char_length(versao) between 1 and 40),
  tom        text not null check (tom in ('positivo', 'neutro', 'negativo')),
  score      numeric(6, 5) check (score >= 0 and score <= 1),
  criado_em  timestamptz not null default now(),
  primary key (noticia_id, analisador, versao)
);
comment on table public.noticia_analise is 'Tom automatico (FinBERT, opcional). Escrita so do papel job_ml; indicativo, nunca previsao.';

-- ---------------------------------------------------------------------------
-- 8. Observabilidade da coleta
-- ---------------------------------------------------------------------------
create table public.execucao_coleta (
  id             bigint generated always as identity primary key,
  job            text not null check (job ~ '^[a-z0-9][a-z0-9:_-]{1,39}$'),
  fonte_id       text references public.fonte (id),
  inicio         timestamptz not null default now(),
  fim            timestamptz,
  status         text not null default 'em_andamento' check (status in ('em_andamento', 'ok', 'parcial', 'falha', 'pulada')),
  itens          integer not null default 0 check (itens >= 0),
  requisicoes    integer not null default 0 check (requisicoes >= 0),
  erro_codigo    text check (erro_codigo ~ '^[A-Za-z0-9_.:-]{1,40}$'),
  erro_resumo    text check (char_length(erro_resumo) <= 200 and erro_resumo !~ '[[:cntrl:]]'),
  gatilho        text not null default 'agendador' check (gatilho in ('agendador', 'manual')),
  versao_coletor text check (char_length(versao_coletor) between 1 and 40),
  constraint execucao_coleta_fim_ck check ((status = 'em_andamento') = (fim is null)),
  constraint execucao_coleta_ordem_ck check (fim is null or fim >= inicio)
);
comment on table public.execucao_coleta is
  'Uma linha por execucao de coletor (sem dado pessoal). Leitura so do titular. erro_resumo e sanitizado por gatilho (sem chave, token nem query de URL).';
create index execucao_coleta_job_idx on public.execucao_coleta (job, inicio desc);
create index execucao_coleta_fonte_idx on public.execucao_coleta (fonte_id, inicio desc) where fonte_id is not null;
create index execucao_coleta_aberta_idx on public.execucao_coleta (inicio) where status = 'em_andamento';

-- C-12: defesa em profundidade. Remove pares chave=valor suspeitos e a query de URLs ANTES de gravar, e limita
-- a 200 caracteres. Nao rejeita (para nao perder o registro da falha).
create function private.trg_execucao_sanitizar()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.erro_resumo is not null then
    new.erro_resumo := regexp_replace(new.erro_resumo, '[[:cntrl:]]+', ' ', 'g');
    new.erro_resumo := regexp_replace(new.erro_resumo, '(https?://)[^/@[:space:]]*@', '\1', 'gi');
    new.erro_resumo := regexp_replace(new.erro_resumo, '(https?://[^[:space:]?#]+)[?#][^[:space:]]*', '\1?[removido]', 'gi');
    new.erro_resumo := regexp_replace(new.erro_resumo, '(bearer)[[:space:]]+[^[:space:]]+', '\1=[removido]', 'gi');
    new.erro_resumo := regexp_replace(new.erro_resumo,
      '(token|api[_-]?key|apikey|secret|password|senha|authorization)[[:space:]]*[=:][[:space:]]*[^[:space:]]+',
      '\1=[removido]', 'gi');
    new.erro_resumo := left(new.erro_resumo, 200);
  end if;
  return new;
end;
$$;
create trigger execucao_coleta_sanitizar before insert or update on public.execucao_coleta
  for each row execute function private.trg_execucao_sanitizar();

-- Contador de cota em tabela SEPARADA de fonte (AMC-04): o coletor nunca escreve em fonte. So sobe (gatilho).
create table public.fonte_consumo (
  fonte_id       text not null references public.fonte (id),
  periodo_inicio date not null check (periodo_inicio >= date '2026-01-01'),
  requisicoes    integer not null default 0 check (requisicoes >= 0),
  atualizado_em  timestamptz not null default now(),
  primary key (fonte_id, periodo_inicio)
);
comment on table public.fonte_consumo is
  'Requisicoes consumidas por fonte no periodo da cota (periodo_inicio = dia ou 1o dia do mes, America/Sao_Paulo). requisicoes nunca diminui. Leitura so do titular.';
create function private.trg_consumo_monotono()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.requisicoes < old.requisicoes then
    raise exception 'o contador de cota nao pode diminuir' using errcode = 'RB002';
  end if;
  new.atualizado_em := now();
  return new;
end;
$$;
create trigger fonte_consumo_monotono before update on public.fonte_consumo
  for each row execute function private.trg_consumo_monotono();

create table public.coleta_cursor (
  fonte_id      text not null references public.fonte (id),
  recurso       text not null check (char_length(recurso) between 1 and 120 and recurso !~ '[[:cntrl:]]'),
  etag          text check (char_length(etag) <= 200),
  last_modified text check (char_length(last_modified) <= 100),
  tamanho       bigint check (tamanho >= 0),
  hash          text check (hash ~ '^[0-9a-f]{64}$'),
  atualizado_em timestamptz not null default now(),
  primary key (fonte_id, recurso)
);
comment on table public.coleta_cursor is 'Cache condicional de fontes de arquivo (ETag, Last-Modified, hash). Sem acesso pela API.';

-- ---------------------------------------------------------------------------
-- 9. Calendario de pregao: dias de B3 fechada que nao constam em feriado
-- ---------------------------------------------------------------------------
create table public.pregao_fechado_extra (
  data   date primary key check (data >= date '2000-01-01'),
  motivo text not null check (char_length(motivo) between 1 and 80)
);
comment on table public.pregao_fechado_extra is
  'Dias sem sessao na B3 que nao sao feriado nacional (24/12 e 31/12). 2026: confirmado em noticia da B3 sobre o calendario de negociacao de 2026 (https://www.b3.com.br/pt_br/noticias/calendario-de-negociacao-da-b3-confira-o-funcionamento-da-bolsa-em-2026.htm, acesso em 2026-11-07); demais anos: mesma regra, NAO confirmada em fonte oficial.';
insert into public.pregao_fechado_extra (data, motivo)
select make_date(a, m, d), case d when 24 then 'Vespera de Natal (sem sessao)' else 'Vespera de Ano Novo (sem sessao)' end
  from generate_series(2024, 2027) a, (values (12, 24), (12, 31)) v(m, d);

-- Dia com pregao: segunda a sexta, fora de feriado nacional e de pregao_fechado_extra. So olha a DATA
-- (o horario do dia esta em horario_pregao). SECURITY INVOKER: quem chama le as tabelas de calendario.
create function private.pregao_aberto(p_data date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_data is not null
     and extract(isodow from p_data) < 6
     and not exists (select 1 from public.feriado f where f.data = p_data)
     and not exists (select 1 from public.pregao_fechado_extra x where x.data = p_data)
$$;

-- Ultimo dia com pregao em ou antes de p_data (janela de 14 dias; maior lacuna real = Carnaval + fim de semana).
create function private.ultimo_pregao(p_data date)
returns date
language sql
stable
set search_path = ''
as $$
  select max(g.d::date)
    from generate_series((p_data - 14)::timestamp, p_data::timestamp, interval '1 day') g(d)
   where private.pregao_aberto(g.d::date)
$$;

-- Dias com pregao em [p_ini, p_fim] (intervalo fechado), no maximo 3700 dias (cerca de 10 anos).
create function private.dias_pregao(p_ini date, p_fim date)
returns setof date
language sql
stable
set search_path = ''
as $$
  select g.d::date
    from generate_series(p_ini::timestamp, least(p_fim, p_ini + 3700)::timestamp, interval '1 day') g(d)
   where private.pregao_aberto(g.d::date)
$$;

-- Janela da sessao regular de acoes (horario de Brasilia). ATENCAO: a B3 muda o horario conforme o horario de
-- verao dos EUA (de 2a domingo de marco a 1o domingo de novembro: 10:00-16:55; no resto do ano: 10:00-17:55).
-- Fonte: reportagens sobre o oficio circular de novos horarios de 2026 (NAO confirmado no texto oficial da B3,
-- que nao foi lido). Concentrado aqui para corrigir em UM lugar.
create function private.horario_pregao(p_data date)
returns table (abertura time, fechamento time)
language sql
immutable
set search_path = ''
as $$
  with a as (
    select extract(year from p_data)::integer as ano
  ), j as (
    select make_date(ano, 3, 1)  + ((7 - extract(dow from make_date(ano, 3, 1))::integer) % 7) + 7  as inicio_dst,
           make_date(ano, 11, 1) + ((7 - extract(dow from make_date(ano, 11, 1))::integer) % 7)       as fim_dst
      from a
  )
  select time '10:00',
         case when p_data >= j.inicio_dst and p_data < j.fim_dst then time '16:55' else time '17:55' end
    from j
$$;

-- ---------------------------------------------------------------------------
-- 10. Cobertura automatica e universo do coletor
-- ---------------------------------------------------------------------------
-- Algum fornecedor de cotacao HABILITADO cobre (classe, codigo)? SECURITY INVOKER: usa so a tabela fonte.
create function private.cobertura_automatica(p_classe text, p_codigo text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.fonte f
     where f.habilitada and f.termos_revisados
       and f.automatica and p_classe = any (f.classes_cobertas)
       and (f.cobertura = 'ampla' or p_codigo = any (f.ativos_cobertos))
  )
$$;

-- UNICA janela do job_coleta para a carteira: tickers distintos que alguem tem em carteira (posicao liquida > 0,
-- renda variavel e fundos) mais os das listas de acompanhamento. NAO devolve membro_id, quantidade nem
-- quantos membros tem o ativo. origem 'carteira' tem prioridade sobre 'lista' (H-13.4).
-- SECURITY DEFINER e indispensavel: job_coleta nao pode ler instrumento/operacao/lista_acompanhamento.
create function private.universo_coleta()
returns table (classe text, codigo text, origem text)
language sql
stable
security definer
set search_path = ''
as $$
  with carteira as (
    select distinct i.classe, i.codigo
      from public.instrumento i
     where i.classe in ('acao', 'fii', 'etf', 'bdr', 'fundo')
       and coalesce((select sum(case o.tipo when 'compra' then o.quantidade else -o.quantidade end)
                       from public.operacao o where o.instrumento_id = i.id), 0) > 0
  ), lista as (
    select distinct a.classe, a.codigo
      from public.lista_acompanhamento l join public.ativo a on a.id = l.ativo_id
  ), todos as (
    select c.classe, c.codigo, 'carteira'::text as origem from carteira c
    union all
    select l.classe, l.codigo, 'lista' from lista l
     where not exists (select 1 from carteira c where c.classe = l.classe and c.codigo = l.codigo)
  )
  select t.classe, t.codigo, t.origem
    from todos t
   order by (t.origem <> 'carteira'), t.classe, t.codigo
   limit 5000
$$;
comment on function private.universo_coleta() is
  'Universo do coletor: (classe, codigo, origem), ate 5000 linhas. Sem membro_id nem quantidades. Unica porta de job_coleta para a carteira.';

-- ---------------------------------------------------------------------------
-- 11. RLS e privilegios
-- ---------------------------------------------------------------------------
alter table public.fonte                 enable row level security;
alter table public.ativo                 enable row level security;
alter table public.ativo_alias           enable row level security;
alter table public.lista_acompanhamento  enable row level security;
alter table public.cotacao_atual         enable row level security;
alter table public.cotacao_historico     enable row level security;
alter table public.provento              enable row level security;
alter table public.evento_capital        enable row level security;
alter table public.tesouro_preco         enable row level security;
alter table public.fundo_cota            enable row level security;
alter table public.noticia               enable row level security;
alter table public.noticia_fonte         enable row level security;
alter table public.vinculo_noticia_ativo enable row level security;
alter table public.noticia_analise       enable row level security;
alter table public.execucao_coleta       enable row level security;
alter table public.coleta_cursor         enable row level security;
alter table public.fonte_consumo         enable row level security;
alter table public.coleta_rejeicao       enable row level security;
alter table public.pregao_fechado_extra  enable row level security;

revoke all on public.fonte, public.ativo, public.ativo_alias, public.lista_acompanhamento, public.cotacao_atual,
  public.cotacao_historico, public.provento, public.evento_capital, public.tesouro_preco, public.fundo_cota,
  public.noticia, public.noticia_fonte, public.vinculo_noticia_ativo, public.noticia_analise,
  public.execucao_coleta, public.coleta_cursor, public.fonte_consumo, public.coleta_rejeicao,
  public.pregao_fechado_extra, public.cotacao_fechamento
  from public, anon, authenticated;

-- 11.1 Membro apto: so leitura do mercado (nenhuma politica nem grant de escrita).
grant select on public.fonte, public.ativo, public.ativo_alias, public.cotacao_atual, public.cotacao_historico,
  public.provento, public.evento_capital, public.tesouro_preco, public.fundo_cota, public.noticia,
  public.noticia_fonte, public.vinculo_noticia_ativo, public.noticia_analise, public.pregao_fechado_extra,
  public.cotacao_fechamento
  to authenticated;

create policy fonte_select_apto                 on public.fonte                 for select to authenticated using ((select private.membro_apto()));
create policy ativo_select_apto                 on public.ativo                 for select to authenticated using ((select private.membro_apto()));
create policy ativo_alias_select_apto           on public.ativo_alias           for select to authenticated using ((select private.membro_apto()));
create policy cotacao_atual_select_apto         on public.cotacao_atual         for select to authenticated using ((select private.membro_apto()));
create policy cotacao_historico_select_apto     on public.cotacao_historico     for select to authenticated using ((select private.membro_apto()));
create policy provento_select_apto              on public.provento              for select to authenticated using ((select private.membro_apto()));
create policy evento_capital_select_apto        on public.evento_capital        for select to authenticated using ((select private.membro_apto()));
create policy tesouro_preco_select_apto         on public.tesouro_preco         for select to authenticated using ((select private.membro_apto()));
create policy fundo_cota_select_apto            on public.fundo_cota            for select to authenticated using ((select private.membro_apto()));
create policy noticia_select_apto               on public.noticia               for select to authenticated using ((select private.membro_apto()));
create policy noticia_fonte_select_apto         on public.noticia_fonte         for select to authenticated using ((select private.membro_apto()));
create policy vinculo_noticia_ativo_select_apto on public.vinculo_noticia_ativo for select to authenticated using ((select private.membro_apto()));
create policy noticia_analise_select_apto       on public.noticia_analise       for select to authenticated using ((select private.membro_apto()));
create policy pregao_fechado_extra_select_apto  on public.pregao_fechado_extra  for select to authenticated using ((select private.membro_apto()));

-- 11.2 Lista de acompanhamento: privada do membro. Le e remove a propria; a entrada e pela RPC (migracao 9),
--      que tambem cria o ativo pendente. Sem INSERT/UPDATE direto.
grant select, delete on public.lista_acompanhamento to authenticated;
create policy lista_acompanhamento_select_proprio on public.lista_acompanhamento for select to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));
create policy lista_acompanhamento_delete_proprio on public.lista_acompanhamento for delete to authenticated
  using (membro_id = (select auth.uid()) and (select private.membro_apto()));

-- 11.3 Observabilidade: so o titular le a execucao; ninguem da API le o cursor.
grant select on public.execucao_coleta, public.fonte_consumo, public.coleta_rejeicao to authenticated;
create policy execucao_coleta_select_titular on public.execucao_coleta for select to authenticated
  using ((select private.membro_titular()));
create policy fonte_consumo_select_titular on public.fonte_consumo for select to authenticated
  using ((select private.membro_titular()));
create policy coleta_rejeicao_select_titular on public.coleta_rejeicao for select to authenticated
  using ((select private.membro_titular()));

-- 11.4 job_coleta: grants MINIMOS por tabela/coluna e uma politica por comando concedido.
--      Sem acesso a membro, consentimento, instrumento, operacao, importacao, preco_manual, mapeamento_csv,
--      lista_acompanhamento nem private.evento_seguranca. A carteira so chega por private.universo_coleta().
grant usage on schema public  to job_coleta;
grant usage on schema private to job_coleta;   -- necessario para executar as funcoes abaixo (nenhuma tabela em private)

-- fonte: SOMENTE leitura (SEG-50). habilitada, termos_revisados e cobertura so o titular altera.
grant select on public.fonte to job_coleta;
create policy fonte_job_coleta_select on public.fonte for select to job_coleta using (true);

grant select on public.ativo to job_coleta;
grant insert (classe, codigo, nome, cnpj, cik, situacao) on public.ativo to job_coleta;
grant update (nome, cnpj, cik, situacao) on public.ativo to job_coleta;
create policy ativo_job_coleta_select on public.ativo for select to job_coleta using (true);
create policy ativo_job_coleta_insert on public.ativo for insert to job_coleta with check (true);
create policy ativo_job_coleta_update on public.ativo for update to job_coleta using (true) with check (true);

grant select, insert on public.ativo_alias to job_coleta;
grant update (tipo) on public.ativo_alias to job_coleta;
create policy ativo_alias_job_coleta_select on public.ativo_alias for select to job_coleta using (true);
create policy ativo_alias_job_coleta_insert on public.ativo_alias for insert to job_coleta with check (true);
create policy ativo_alias_job_coleta_update on public.ativo_alias for update to job_coleta using (true) with check (true);

grant select, insert on public.cotacao_atual to job_coleta;
grant update (preco, variacao_pct, volume, referencia_em, coletado_em, fonte_id) on public.cotacao_atual to job_coleta;
create policy cotacao_atual_job_coleta_select on public.cotacao_atual for select to job_coleta using (true);
create policy cotacao_atual_job_coleta_insert on public.cotacao_atual for insert to job_coleta with check (true);
create policy cotacao_atual_job_coleta_update on public.cotacao_atual for update to job_coleta using (true) with check (true);

grant select, insert on public.cotacao_historico to job_coleta;
grant update (abertura, maxima, minima, fechamento, fechamento_ajustado, volume, ajustado, origem, coletado_em)
  on public.cotacao_historico to job_coleta;
create policy cotacao_historico_job_coleta_select on public.cotacao_historico for select to job_coleta using (true);
create policy cotacao_historico_job_coleta_insert on public.cotacao_historico for insert to job_coleta with check (true);
create policy cotacao_historico_job_coleta_update on public.cotacao_historico for update to job_coleta using (true) with check (true);

grant select, insert on public.provento to job_coleta;
grant update (data_pagamento, coletado_em) on public.provento to job_coleta;
create policy provento_job_coleta_select on public.provento for select to job_coleta using (true);
create policy provento_job_coleta_insert on public.provento for insert to job_coleta with check (true);
create policy provento_job_coleta_update on public.provento for update to job_coleta using (true) with check (true);

grant select, insert on public.evento_capital to job_coleta;
grant update (fator, coletado_em) on public.evento_capital to job_coleta;
create policy evento_capital_job_coleta_select on public.evento_capital for select to job_coleta using (true);
create policy evento_capital_job_coleta_insert on public.evento_capital for insert to job_coleta with check (true);
create policy evento_capital_job_coleta_update on public.evento_capital for update to job_coleta using (true) with check (true);

grant select, insert on public.tesouro_preco to job_coleta;
grant update (taxa_compra, taxa_venda, pu_compra, pu_venda, coletado_em) on public.tesouro_preco to job_coleta;
create policy tesouro_preco_job_coleta_select on public.tesouro_preco for select to job_coleta using (true);
create policy tesouro_preco_job_coleta_insert on public.tesouro_preco for insert to job_coleta with check (true);
create policy tesouro_preco_job_coleta_update on public.tesouro_preco for update to job_coleta using (true) with check (true);

grant select, insert on public.fundo_cota to job_coleta;
grant update (cota, patrimonio_liquido, cotistas, captacao_dia, resgate_dia, coletado_em) on public.fundo_cota to job_coleta;
create policy fundo_cota_job_coleta_select on public.fundo_cota for select to job_coleta using (true);
create policy fundo_cota_job_coleta_insert on public.fundo_cota for insert to job_coleta with check (true);
create policy fundo_cota_job_coleta_update on public.fundo_cota for update to job_coleta using (true) with check (true);

-- noticia: so insere (on conflict do nothing) e le; nao reescreve metadados ja gravados
grant select, insert on public.noticia to job_coleta;
create policy noticia_job_coleta_select on public.noticia for select to job_coleta using (true);
create policy noticia_job_coleta_insert on public.noticia for insert to job_coleta with check (true);

grant select, insert on public.noticia_fonte to job_coleta;
create policy noticia_fonte_job_coleta_select on public.noticia_fonte for select to job_coleta using (true);
create policy noticia_fonte_job_coleta_insert on public.noticia_fonte for insert to job_coleta with check (true);

grant select, insert on public.vinculo_noticia_ativo to job_coleta;
grant update (motivo, termo, confianca, versao_dicionario) on public.vinculo_noticia_ativo to job_coleta;
create policy vinculo_job_coleta_select on public.vinculo_noticia_ativo for select to job_coleta using (true);
create policy vinculo_job_coleta_insert on public.vinculo_noticia_ativo for insert to job_coleta with check (true);
create policy vinculo_job_coleta_update on public.vinculo_noticia_ativo for update to job_coleta using (true) with check (true);

grant select, insert on public.execucao_coleta to job_coleta;
grant update (fim, status, itens, requisicoes, erro_codigo, erro_resumo) on public.execucao_coleta to job_coleta;
create policy execucao_coleta_job_coleta_select on public.execucao_coleta for select to job_coleta using (true);
create policy execucao_coleta_job_coleta_insert on public.execucao_coleta for insert to job_coleta with check (true);
create policy execucao_coleta_job_coleta_update on public.execucao_coleta for update to job_coleta using (true) with check (true);

grant select, insert on public.fonte_consumo to job_coleta;
grant update (requisicoes) on public.fonte_consumo to job_coleta;
create policy fonte_consumo_job_coleta_select on public.fonte_consumo for select to job_coleta using (true);
create policy fonte_consumo_job_coleta_insert on public.fonte_consumo for insert to job_coleta with check (true);
create policy fonte_consumo_job_coleta_update on public.fonte_consumo for update to job_coleta using (true) with check (true);

grant insert on public.coleta_rejeicao to job_coleta;
create policy coleta_rejeicao_job_coleta_insert on public.coleta_rejeicao for insert to job_coleta with check (true);

grant select, insert on public.coleta_cursor to job_coleta;
grant update (etag, last_modified, tamanho, hash, atualizado_em) on public.coleta_cursor to job_coleta;
create policy coleta_cursor_job_coleta_select on public.coleta_cursor for select to job_coleta using (true);
create policy coleta_cursor_job_coleta_insert on public.coleta_cursor for insert to job_coleta with check (true);
create policy coleta_cursor_job_coleta_update on public.coleta_cursor for update to job_coleta using (true) with check (true);

-- calendario (leitura): necessario a private.pregao_aberto, que roda como o chamador
grant select on public.feriado, public.pregao_fechado_extra to job_coleta;
create policy feriado_job_coleta_select on public.feriado for select to job_coleta using (true);
create policy pregao_fechado_extra_job_coleta_select on public.pregao_fechado_extra for select to job_coleta using (true);
-- series do BCB (a migracao 4 prometeu o minimo ao coletor correspondente): gravacao pelo mesmo papel
grant select, insert on public.serie_indice to job_coleta;
grant update (valor, fonte, coletado_em) on public.serie_indice to job_coleta;
create policy serie_indice_job_coleta_select on public.serie_indice for select to job_coleta using (true);
create policy serie_indice_job_coleta_insert on public.serie_indice for insert to job_coleta with check (true);
create policy serie_indice_job_coleta_update on public.serie_indice for update to job_coleta using (true) with check (true);

-- 11.4b job_manutencao: unico papel que APAGA (retencao). Sem escrita em mais nada.
grant usage on schema public to job_manutencao;
grant select, delete on public.execucao_coleta to job_manutencao;
create policy execucao_coleta_job_manutencao_select on public.execucao_coleta for select to job_manutencao using (true);
create policy execucao_coleta_job_manutencao_delete on public.execucao_coleta for delete to job_manutencao
  using (inicio < now() - interval '90 days');
grant select, delete on public.coleta_rejeicao to job_manutencao;
create policy coleta_rejeicao_job_manutencao_select on public.coleta_rejeicao for select to job_manutencao using (true);
create policy coleta_rejeicao_job_manutencao_delete on public.coleta_rejeicao for delete to job_manutencao
  using (criado_em < now() - interval '30 days');
grant select, delete on public.ativo to job_manutencao;
create policy ativo_job_manutencao_select on public.ativo for select to job_manutencao using (true);
-- limpeza de ativos pendentes antigos; a FK restrict protege os que estao em alguma lista
create policy ativo_job_manutencao_delete on public.ativo for delete to job_manutencao
  using (situacao = 'pendente' and criado_em < now() - interval '7 days');

-- 11.5 job_ml (FinBERT): le SO id, titulo e idioma das noticias; grava SO noticia_analise. Nada de carteira.
grant usage on schema public to job_ml;
grant select (id, titulo, idioma) on public.noticia to job_ml;
create policy noticia_job_ml_select on public.noticia for select to job_ml using (true);
grant insert on public.noticia_analise to job_ml;
create policy noticia_analise_job_ml_insert on public.noticia_analise for insert to job_ml with check (true);

-- ---------------------------------------------------------------------------
-- 12. EXECUTE (negacao por padrao)
-- ---------------------------------------------------------------------------
revoke all on function private.membro_titular() from public, anon;
revoke all on function private.limites_mercado() from public, anon;
revoke all on function private.trg_lista_teto() from public, anon, authenticated;
revoke all on function private.trg_cotacao_coletada() from public, anon, authenticated;
revoke all on function private.trg_execucao_sanitizar() from public, anon, authenticated;
revoke all on function private.trg_consumo_monotono() from public, anon, authenticated;
revoke all on function private.pregao_aberto(date) from public, anon;
revoke all on function private.ultimo_pregao(date) from public, anon;
revoke all on function private.dias_pregao(date, date) from public, anon;
revoke all on function private.horario_pregao(date) from public, anon;
revoke all on function private.cobertura_automatica(text, text) from public, anon;
revoke all on function private.universo_coleta() from public, anon, authenticated;

-- authenticated: politicas (membro_titular) e funcoes SECURITY INVOKER da migracao 9 chamam estas
grant execute on function private.membro_titular() to authenticated;
grant execute on function private.limites_mercado() to authenticated;
grant execute on function private.pregao_aberto(date) to authenticated;
grant execute on function private.ultimo_pregao(date) to authenticated;
grant execute on function private.dias_pregao(date, date) to authenticated;
grant execute on function private.horario_pregao(date) to authenticated;
grant execute on function private.cobertura_automatica(text, text) to authenticated;

-- job_coleta: so o necessario. cnpj_valido e avaliada nos CHECKs de ativo com o privilegio de quem grava.
grant execute on function private.universo_coleta() to job_coleta;
grant execute on function private.pregao_aberto(date) to job_coleta;
grant execute on function private.ultimo_pregao(date) to job_coleta;
grant execute on function private.dias_pregao(date, date) to job_coleta;
grant execute on function private.cnpj_valido(text) to job_coleta;

-- ---------------------------------------------------------------------------
-- 13. Limites do papel de coleta (valem no LOGIN; SET ROLE nao os aplica)
-- ---------------------------------------------------------------------------
alter role job_coleta connection limit 3;
alter role job_coleta set statement_timeout = '30s';
alter role job_coleta set idle_in_transaction_session_timeout = '30s';
alter role job_coleta set lock_timeout = '5s';
alter role job_ml set statement_timeout = '30s';
alter role job_ml set idle_in_transaction_session_timeout = '30s';

-- ---------------------------------------------------------------------------
-- 14. Fontes iniciais (dado de referencia). Revisao de termos: m2-plano-tecnico.md, secao 2 (2026-11-07).
--     Nada depende de chave: as fontes abertas ficam habilitadas; brapi, SEC e COTAHIST ficam DESLIGADAS ate
--     o titular decidir (UPDATE por SQL: termos_revisados, termos_revisados_em e habilitada).
-- ---------------------------------------------------------------------------
insert into public.fonte
  (id, nome, funcao, url_termos, licenca, atribuicao, atraso_nominal_min, requer_chave, automatica, classes_cobertas,
   cobertura, ativos_cobertos, cota_limite, cota_periodo, prioridade, termos_revisados, termos_revisados_em, habilitada)
values
  ('brapi', 'brapi', 'Cotações da B3', 'https://brapi.dev/legal/terms-of-use',
   'Termos de uso da brapi (07/06/2025): proíbe revender e redistribuir os dados; silêncio sobre armazenamento',
   'Cotações: brapi (não é distribuidora licenciada da B3; sem garantia de precisão)', 30, true, true,
   array['acao', 'fii', 'etf', 'bdr'], 'restrita', array['PETR4', 'VALE3', 'MGLU3', 'ITUB4'], 15000, 'mes', 80,
   false, null, false),
  ('b3-cotahist-arquivo', 'B3 - histórico (arquivo)', 'Histórico diário importado de arquivo baixado manualmente',
   'https://www.b3.com.br/pt_br/termos-de-uso-e-protecao-de-dados/termos-de-uso',
   'Termos de uso da B3: coleta automatizada vedada; importação manual local e desligada por padrão',
   'Histórico: B3 (sem ajuste por proventos)', null, false, false, array['acao', 'fii', 'etf', 'bdr'], 'ampla', null, null, null, 90,
   false, null, false),
  ('bcb-sgs', 'Banco Central (SGS)', 'CDI, Selic e IPCA', 'https://dadosabertos.bcb.gov.br/', 'ODbL',
   'Dados: Banco Central do Brasil (SGS)', 0, false, true, null, 'ampla', null, null, null, 100,
   true, timestamptz '2026-11-07 00:00:00-03', true),
  ('tesouro', 'Tesouro Transparente', 'Taxas e preços do Tesouro Direto',
   'https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto', 'ODbL',
   'Dados: Tesouro Transparente (Tesouro Nacional)', 1440, false, true, array['tesouro'], 'ampla', null, null, null, 100,
   true, timestamptz '2026-11-07 00:00:00-03', true),
  ('cvm-informe', 'CVM - informe diário de fundos', 'Cota, patrimônio e fluxo de fundos',
   'https://dados.cvm.gov.br/dataset/fi-doc-inf_diario', 'ODbL', 'Dados: CVM (dados abertos)', 1440, false, true,
   array['fundo'], 'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', true),
  ('cvm-cadastro', 'CVM - cadastro e FCA', 'Companhias abertas, CNPJ e códigos de negociação',
   'https://dados.cvm.gov.br/dataset/cia_aberta-cad', 'ODbL', 'Dados: CVM (dados abertos)', 10080, false, true,
   null, 'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', true),
  ('cvm-ipe', 'CVM - documentos (IPE)', 'Fatos relevantes, comunicados e avisos',
   'https://dados.cvm.gov.br/dataset/cia_aberta-doc-ipe', 'ODbL', 'Dados: CVM (dados abertos)', 10080, false, true,
   null, 'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', true),
  ('gdelt', 'GDELT', 'Notícias por metadados', 'https://www.gdeltproject.org/about.html',
   'Uso irrestrito, inclusive comercial, com citação ao GDELT Project e link', 'Notícias: GDELT Project (gdeltproject.org)',
   15, false, true, null, 'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', true),
  ('sec-edgar', 'SEC EDGAR', 'Documentos de companhias dos EUA',
   'https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data',
   'Dados públicos; User-Agent com nome e contato obrigatório; 10 req/s', 'Documentos: SEC EDGAR', 60, false, true,
   null, 'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', false),
  ('manual', 'Arquivo do titular (CSV)', 'Fechamentos importados de arquivo próprio', null,
   'Dado do próprio titular', 'Valores importados pelo titular', null, false, false, array['acao', 'fii', 'etf', 'bdr', 'fundo'],
   'ampla', null, null, null, 100, true, timestamptz '2026-11-07 00:00:00-03', true);

-- Para HABILITAR o login do coletor (ETAPA DO OPERADOR, fora do repositorio, exige aprovacao A-3), execute como
-- postgres, com a senha vinda de um arquivo seu e NUNCA colada em arquivo versionado:
--   ALTER ROLE job_coleta LOGIN PASSWORD '<senha lida de %LOCALAPPDATA%\PLUTOS\segredos\>';
-- No Supabase hospedado o procedimento e o mesmo (SQL editor), com o segredo no gerenciador de segredos.
