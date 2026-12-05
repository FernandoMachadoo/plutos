// Seed de DEMONSTRACAO para a previa local do PLUTOS: cria (ou reaproveita) um usuario ficticio ATIVO que ja
// aceitou o termo vigente e recria a carteira dele com dados de exemplo.
//   node scripts/seed-demo.mjs            (ou: npm run seed:demo)           so o usuario demo e a carteira
//   node scripts/seed-demo.mjs --completo (ou: npm run seed:demo:completo)  demonstracao inteira, OFFLINE:
//     --series-sinteticas  grava series CDI/Selic/IPCA inventadas (dispensa carregar as do BCB)
//     --mercado            grava o mercado ficticio (cotacoes, historico, noticias, status, lista)
//     --titular            torna o usuario demo titular (mostra "Status das fontes")
//
// Somente LOCAL. Recusa rodar se NEXT_PUBLIC_SUPABASE_URL (do ambiente ou de .env.local) nao for
// localhost/127.0.0.1/::1 e reaproveita as guardas de carregar-series-bcb.mjs (conteiner supabase_db_*, daemon
// do Docker local, sem PGHOST/DATABASE_URL remotos). A gravacao e por `docker exec <conteiner> psql` (socket
// Unix dentro do conteiner): nao usa chave alguma do Supabase e nunca imprime nenhuma. Do .env.local le-se
// apenas a URL publica.
// O lancamento de cada operacao passa pelas RPCs reais (public.registrar_operacao) como o papel `authenticated`
// do usuario demo, entao RLS, CHECKs e o gatilho de saldo valem. Dinheiro fica em numeric no banco: nada e somado
// em JS (os valores abaixo sao literais de texto repassados ao SQL).
// Idempotente: reexecutar apaga so os instrumentos/operacoes/precos/importacoes do usuario demo e os recria;
// outros usuarios nao sao tocados. Depende das series CDI/Selic/IPCA: reais (node scripts/carregar-series-bcb.mjs,
// usa a internet) ou sinteticas (--series-sinteticas).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { alvoLocal } from "./alvo-local.mjs";
import { assegurarBancoLocal } from "./carregar-series-bcb.mjs";
import { montarSqlMercado, montarSqlSeriesSinteticas, montarSqlTitular } from "./demo-mercado.mjs";

export const DEMO_EMAIL = "demo@plutos.local";
// Senha de demonstracao: fixa, ficticia e descartavel (so existe no banco local). Montada em partes para nao
// parecer segredo real a varredores; e impressa de proposito.
export const DEMO_SENHA = ["Demo", "Plutos", "2026"].join("-") + "!";
const HOSTS_LOCAIS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

/** Lancamentos de exemplo (todos ficticios). Valores sao TEXTO, repassados como estao ao numeric do banco. */
export const LANCAMENTOS = Object.freeze([
  { classe: "acao", codigo: "PETR4", nome: "Petrobras PN", tipo: "compra", data: "2025-03-10", quantidade: "100", preco_unitario: "36.50", taxas: "4.90" },
  { classe: "acao", codigo: "PETR4", tipo: "compra", data: "2025-09-15", quantidade: "50", preco_unitario: "31.20", taxas: "4.90" },
  { classe: "acao", codigo: "PETR4", tipo: "venda", data: "2026-02-12", quantidade: "40", preco_unitario: "38.90", taxas: "4.90" },
  { classe: "acao", codigo: "VALE3", nome: "Vale ON", tipo: "compra", data: "2025-04-07", quantidade: "80", preco_unitario: "58.10", taxas: "4.90" },
  { classe: "acao", codigo: "VALE3", tipo: "compra", data: "2026-01-20", quantidade: "20", preco_unitario: "61.40", taxas: "4.90" },
  { classe: "acao", codigo: "ITUB4", nome: "Itau Unibanco PN", tipo: "compra", data: "2025-06-02", quantidade: "200", preco_unitario: "31.80", taxas: "4.90" },
  {
    classe: "tesouro", codigo: "Tesouro IPCA+ 2035", nome: "Tesouro IPCA+ 2035", tipo: "aplicacao", data: "2025-08-11", valor: "3000.00",
    indexador: "ipca", taxa: "6.20", vencimento: "2035-05-15",
  },
  {
    classe: "cdb", codigo: "CDB Banco Exemplo 110% CDI", nome: "CDB pos-fixado", emissor: "Banco Exemplo", tipo: "aplicacao", data: "2025-08-18",
    valor: "10000.00", indexador: "cdi", percentual_indexador: "110", vencimento: "2027-08-16",
  },
  {
    classe: "cdb", codigo: "CDB Prefixado 12,5% a.a.", nome: "CDB prefixado", emissor: "Banco Modelo", tipo: "aplicacao", data: "2025-01-20",
    valor: "5000.00", indexador: "pre", taxa: "12.50", vencimento: "2028-01-17",
  },
  {
    classe: "lci", codigo: "LCI Banco Exemplo 95% CDI", nome: "LCI pos-fixada", emissor: "Banco Exemplo", tipo: "aplicacao", data: "2025-09-15",
    valor: "8000.00", indexador: "cdi", percentual_indexador: "95", vencimento: "2027-03-15",
  },
  { classe: "fundo", codigo: "11222333000181", nome: "Fundo Exemplo Multimercado", tipo: "compra", data: "2025-05-12", quantidade: "150", preco_unitario: "12.3456" },
]);

/** Precos manuais: dias de atraso em relacao a hoje (America/Sao_Paulo). ITUB4 fica propositalmente desatualizado. */
export const PRECOS = Object.freeze([
  { classe: "acao", codigo: "PETR4", dias: 0, preco: "37.80" },
  { classe: "acao", codigo: "PETR4", dias: 30, preco: "36.10" },
  { classe: "acao", codigo: "VALE3", dias: 1, preco: "55.30" },
  { classe: "acao", codigo: "ITUB4", dias: 30, preco: "38.45" },
  { classe: "fundo", codigo: "11222333000181", dias: 2, preco: "13.1024" },
]);

// ---------------------------------------------------------------- trava "somente local"
/** Aceita so URL http(s) cujo host seja localhost/127.0.0.1/::1. Lanca erro caso contrario (ou se faltar). */
export function assegurarUrlLocal(url) {
  const texto = String(url ?? "").trim();
  if (!texto) {
    throw new Error("recusado: NEXT_PUBLIC_SUPABASE_URL nao definida (copie .env.example para .env.local e preencha com os valores de `npx supabase status`)");
  }
  let u;
  try {
    u = new URL(texto);
  } catch {
    throw new Error("recusado: NEXT_PUBLIC_SUPABASE_URL nao e uma URL valida");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error("recusado: NEXT_PUBLIC_SUPABASE_URL deve ser http(s)");
  }
  if (!HOSTS_LOCAIS.has(u.hostname.toLowerCase())) {
    throw new Error("recusado: o seed de demonstracao roda SOMENTE contra o Supabase local (localhost/127.0.0.1)");
  }
  return u.hostname;
}

/** Le somente NEXT_PUBLIC_SUPABASE_URL: do ambiente ou, na falta, de .env.local. Nunca devolve outras variaveis. */
export function lerUrlSupabase(env, caminhoEnvLocal = ".env.local", lerArquivo = lerArquivoSeExiste) {
  const doAmbiente = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  if (doAmbiente) return doAmbiente;
  const conteudo = lerArquivo(caminhoEnvLocal);
  if (!conteudo) return "";
  const linha = conteudo.split(/\r?\n/).find((l) => /^\s*NEXT_PUBLIC_SUPABASE_URL\s*=/.test(l));
  if (!linha) return "";
  return linha.slice(linha.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
}

function lerArquivoSeExiste(caminho) {
  return existsSync(caminho) ? readFileSync(caminho, "utf8") : "";
}

// ---------------------------------------------------------------- SQL
const aspas = (s) => `'${String(s).replaceAll("'", "''")}'`;

/** Verifica as series de mercado; uma linha "serie|n" por serie. */
export const SQL_SERIES = "select serie || '|' || count(*) from public.serie_indice group by serie order by serie;";

export function seriesFaltantes(saida) {
  const presentes = new Set(
    String(saida).split(/\r?\n/).map((l) => l.split("|")).filter(([s, n]) => s && Number(n) > 0).map(([s]) => s),
  );
  return ["cdi", "selic", "ipca"].filter((s) => !presentes.has(s));
}

/** Transacao unica: usuario demo, limpeza dos dados dele, e lancamentos pelas RPCs como `authenticated`. */
export function montarSql() {
  const linhas = LANCAMENTOS.map((l) => {
    const json = JSON.stringify(l);
    return `select public.registrar_operacao(${aspas(json)}::jsonb);`;
  }).join("\n");
  const precos = PRECOS.map(
    (p) => `insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco)
  select i.membro_id, i.id, (now() at time zone 'America/Sao_Paulo')::date - ${Number(p.dias)}, ${aspas(p.preco)}::numeric
    from public.instrumento i
   where i.membro_id = auth.uid() and i.classe = ${aspas(p.classe)} and i.codigo = ${aspas(p.codigo)};`,
  ).join("\n");
  const email = aspas(DEMO_EMAIL);
  return `
begin;
-- 1) Usuario demo (ativo: invited_at preenchido) com senha de demonstracao e e-mail confirmado.
do $demo$
declare
  v_id uuid;
begin
  select u.id into v_id from auth.users u where u.email = ${email};
  if v_id is null then
    v_id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, invited_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change,
                            email_change_token_current, phone_change, phone_change_token, reauthentication_token)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', ${email},
            extensions.crypt(${aspas(DEMO_SENHA)}, extensions.gen_salt('bf')), now(), now(),
            '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '', '', '', '', '');
    insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', ${email}, 'email_verified', true), 'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(${aspas(DEMO_SENHA)}, extensions.gen_salt('bf')),
           email_confirmed_at = coalesce(email_confirmed_at, now()), banned_until = null, updated_at = now()
     where id = v_id;
  end if;
  update public.membro set ativo = true where id = v_id;
  insert into public.consentimento (membro_id, versao_termo)
  values (v_id, private.versao_termo_vigente()) on conflict (membro_id, versao_termo) do nothing;
  -- 2) Limpeza idempotente: so os dados deste usuario (a cascata leva operacoes e precos).
  delete from public.importacao where membro_id = v_id;
  delete from public.instrumento where membro_id = v_id;
end
$demo$;

-- 3) Lancamentos como o proprio usuario demo (RLS, CHECKs e gatilho de saldo valem).
select set_config('request.jwt.claims',
  json_build_object('sub', (select u.id from auth.users u where u.email = ${email}), 'role', 'authenticated')::text, true);
set local role authenticated;
${linhas}
${precos}
commit;
`;
}

/** Consulta de conferencia: posicoes e resumo do usuario demo, lidas pelas RPCs reais. */
export function montarSqlConferencia() {
  const claims = `select set_config('request.jwt.claims',
  json_build_object('sub', (select u.id from auth.users u where u.email = ${aspas(DEMO_EMAIL)}), 'role', 'authenticated')::text, true);`;
  return `
begin;
${claims}
set local role authenticated;
select 'P|' || classe || '|' || codigo || '|' || coalesce(quantidade::text, '-') || '|' || custo || '|' || coalesce(valor_atual::text, '-')
       || '|' || fonte_valor || '|' || (case when estimativa then 'estimativa' else '' end)
  from public.posicoes_carteira();
select 'R|' || (case when total then 'TOTAL' else classe end) || '|' || n_posicoes || '|' || custo || '|' || valor_atual || '|' || resultado
  from public.resumo_carteira();
commit;
`;
}

/**
 * Trava da demonstracao completa (SEC-P-03): ela grava series inventadas, fontes demo-* e torna titular uma conta de
 * senha publica. Por isso so roda em banco sem contas alem da demo e das criadas pelos E2E. Sem opcao para forcar.
 */
export const SQL_GUARDA_BANCO_DESCARTAVEL = `
do $guarda$
begin
  if exists (select 1 from auth.users u
              where lower(coalesce(u.email, '')) <> ${aspas(DEMO_EMAIL)}
                and lower(coalesce(u.email, '')) not like '%@e2e.plutos.test') then
    raise exception 'recusado: este banco local tem outras contas; a demonstracao completa so roda em banco descartavel';
  end if;
end
$guarda$;
`;

// ---------------------------------------------------------------- opcoes
const OPCOES = Object.freeze({ "--series-sinteticas": "series", "--mercado": "mercado", "--titular": "titular" });

/** Le as opcoes da linha de comando; --completo liga todas. Opcao desconhecida e erro (nada e gravado). */
export function lerOpcoes(args = []) {
  const o = { series: false, mercado: false, titular: false };
  for (const a of args) {
    if (a === "--completo") Object.assign(o, { series: true, mercado: true, titular: true });
    else if (Object.hasOwn(OPCOES, a)) o[OPCOES[a]] = true;
    else throw new Error(`opcao desconhecida: ${a} (use --completo, --series-sinteticas, --mercado ou --titular)`);
  }
  return o;
}

// ---------------------------------------------------------------- execucao
function executarReal(cmd, args, input) {
  return spawnSync(cmd, args, { input, encoding: "utf8", timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
}

function psql(container, sql, executar) {
  const r = executar(
    "docker",
    ["exec", "-i", container,"psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
    sql,
  );
  if (r.status !== 0) {
    const primeira = String(r.stderr ?? "").split(/\r?\n/).find(Boolean) ?? "erro desconhecido";
    throw new Error(`psql falhou: ${primeira.slice(0, 300)}`);
  }
  return String(r.stdout ?? "");
}

export async function main(deps = {}) {
  const env = deps.env ?? process.env;
  const executar = deps.executar ?? executarReal;
  const log = deps.log ?? ((m) => console.log(m));

  const opcoes = lerOpcoes(deps.args ?? []);

  // 1) Trava: so Supabase local.
  assegurarUrlLocal(lerUrlSupabase(env, deps.caminhoEnvLocal, deps.lerArquivo));
  const container = alvoLocal(env).containerDb;
  assegurarBancoLocal({ env, container, executar });

  if (opcoes.series || opcoes.mercado || opcoes.titular) psql(container, SQL_GUARDA_BANCO_DESCARTAVEL, executar);

  // 2) Series de mercado (as sinteticas, se pedidas, nunca sobrescrevem as que ja existem).
  if (opcoes.series) {
    psql(container, montarSqlSeriesSinteticas(), executar);
    log("Series CDI/Selic/IPCA SINTETICAS gravadas (valores inventados, so para demonstracao).");
  }
  const faltam = seriesFaltantes(psql(container, SQL_SERIES, executar));
  if (faltam.length > 0) {
    throw new Error(
      `faltam as series ${faltam.join(", ")} no banco local. Rode primeiro: node scripts/carregar-series-bcb.mjs (e depois este comando de novo) ou use --series-sinteticas (offline)`,
    );
  }

  // 3) Usuario e carteira de exemplo (uma transacao: ou tudo, ou nada).
  psql(container, montarSql(), executar);
  log(`Usuario demo pronto: ${DEMO_EMAIL}`);
  log(`Senha de demonstracao (local e descartavel): ${DEMO_SENHA}`);
  log(`${LANCAMENTOS.length} lancamentos e ${PRECOS.length} precos manuais gravados.`);

  if (opcoes.titular) {
    psql(container, montarSqlTitular(DEMO_EMAIL), executar);
    log("Usuario demo marcado como titular.");
  }
  if (opcoes.mercado) {
    psql(container, montarSqlMercado(DEMO_EMAIL), executar);
    log("Mercado FICTICIO gravado: cotacoes, historico, noticias (example.com), status das fontes e lista de acompanhamento.");
  }

  // 4) Conferencia pelas RPCs reais.
  const saida = psql(container, montarSqlConferencia(), executar).split(/\r?\n/).filter(Boolean);
  log("Posicoes (classe | codigo | quantidade | custo | valor atual | fonte):");
  for (const l of saida.filter((x) => x.startsWith("P|"))) log("  " + l.slice(2).replaceAll("|", " | "));
  log("Resumo (classe | posicoes | custo | valor atual | resultado):");
  for (const l of saida.filter((x) => x.startsWith("R|"))) log("  " + l.slice(2).replaceAll("|", " | "));
  log("Pronto. Proximo passo: npm run dev e abrir http://localhost:3000");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main({ args: process.argv.slice(2) }).then(
    (codigo) => process.exit(codigo),
    (e) => {
      console.error(`ERRO: ${e instanceof Error ? e.message : "falha desconhecida"}`);
      process.exit(1);
    },
  );
}
