// Carrega CDI, Selic e IPCA do Banco Central em public.serie_indice do banco LOCAL (controle de dado publico).
//   node scripts/carregar-series-bcb.mjs [--dry-run] [--inicio AAAA-MM-DD] [--fim AAAA-MM-DD] [--container NOME]
//
// Fonte: API publica de series temporais do BCB (SGS), somente leitura, sem autenticacao.
//   https://api.bcb.gov.br/dados/serie/bcdata.sgs.{codigo}/dados?formato=json&dataInicial=dd/MM/aaaa&dataFinal=dd/MM/aaaa
//   Documentacao: https://dadosabertos.bcb.gov.br/dataset/11-taxa-de-juros---selic (consultada em 2026-11-07):
//   datas em dd/MM/aaaa, janela maxima de 10 anos em series diarias, volume limitado e filtros obrigatorios
//   desde 26/03/2025. Codigos: 12 = CDI (taxa % ao dia), 11 = Selic (taxa % ao dia), 433 = IPCA (variacao % no mes,
//   data = dia 1 do mes). Dados abertos sob ODbL.
// Seguranca: nao ha credencial alguma. A gravacao usa `docker exec <container> psql` pelo socket Unix DENTRO do
// contêiner do Supabase local; o script recusa host remoto, DOCKER_HOST remoto, contexto do Docker cujo endpoint
// nao seja npipe:// ou unix:// (SEC-004) e contêiner que nao seja supabase_db_*. Nunca usa a chave secreta nem
// conecta ao projeto hospedado.
// Idempotente: upsert por (serie, data_ref); reexecutar nao duplica. --dry-run valida e nao grava.
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { alvoLocal } from "./alvo-local.mjs";

export const SERIES = Object.freeze([
  Object.freeze({ serie: "cdi", codigo: 12, periodicidade: "diaria", min: 0, max: 1 }),
  Object.freeze({ serie: "selic", codigo: 11, periodicidade: "diaria", min: 0, max: 1 }),
  Object.freeze({ serie: "ipca", codigo: 433, periodicidade: "mensal", min: -2, max: 5 }),
]);

export const BASE_URL = "https://api.bcb.gov.br/dados/serie";
export const FONTE = "bcb-sgs";
export const INICIO_PADRAO = "2024-01-01"; // inicio da cobertura do calendario de feriados
const TOLERANCIA_DEFASAGEM_DIARIA = 5; // dias uteis finais sem publicacao ainda explicaveis
const TOLERANCIA_DEFASAGEM_MENSAL = 2; // meses finais sem publicacao
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

// ---------------------------------------------------------------- datas
function utc(iso) {
  const m = ISO.exec(iso);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === iso ? d : null;
}
const toIso = (d) => d.toISOString().slice(0, 10);
const somaDias = (iso, n) => toIso(new Date(utc(iso).getTime() + n * 86400000));
const ehFimDeSemana = (iso) => [0, 6].includes(utc(iso).getUTCDay());

/** "dd/mm/aaaa" -> "aaaa-mm-dd" ou null se invalida (inclusive 31/02). */
export function parseDataBr(texto) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto));
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  return utc(iso) ? iso : null;
}

/** Valor do SGS como string decimal estrita (ponto, ate 8 casas, sem notacao cientifica). null se invalido. */
export function parseValor(texto) {
  if (typeof texto !== "string") return null;
  const t = texto.trim();
  if (!/^-?\d{1,6}(\.\d{1,8})?$/.test(t)) return null;
  return Number.isFinite(Number(t)) ? t : null;
}

export function hojeSaoPaulo(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(agora);
}

/** Janelas consecutivas de ate `anos` anos (limite da API: 10) cobrindo [inicio, fim], em ISO. */
export function janelasConsulta(inicio, fim, anos = 9) {
  const a = utc(inicio);
  const b = utc(fim);
  if (!a || !b || a > b) throw new Error("intervalo de datas invalido");
  const janelas = [];
  let cursor = a;
  while (cursor <= b) {
    const limite = new Date(Date.UTC(cursor.getUTCFullYear() + anos, cursor.getUTCMonth(), cursor.getUTCDate()));
    limite.setUTCDate(limite.getUTCDate() - 1);
    const fimJanela = limite < b ? limite : b;
    janelas.push({ inicio: toIso(cursor), fim: toIso(fimJanela) });
    cursor = new Date(fimJanela.getTime() + 86400000);
  }
  return janelas;
}

const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function urlSerie(codigo, inicio, fim) {
  if (!Number.isInteger(codigo)) throw new Error("codigo de serie invalido");
  return `${BASE_URL}/bcdata.sgs.${codigo}/dados?formato=json&dataInicial=${dataBr(inicio)}&dataFinal=${dataBr(fim)}`;
}

// ---------------------------------------------------------------- validacao
const mesDe = (iso) => `${iso.slice(0, 7)}-01`;
function proximoMes(iso) {
  const d = utc(iso);
  return toIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
}

/**
 * Valida os registros brutos do SGS ({data: "dd/mm/aaaa", valor: "0.05"}) de uma serie.
 * Devolve {linhas, erros, avisos, lacunas}. `erros` nao vazio = nada deve ser gravado.
 * `feriados`: Set de datas ISO (public.feriado). Dia util sem dado em [inicio, fim] e lacuna
 * inexplicada (erro), exceto a defasagem final de publicacao (aviso, dentro da tolerancia).
 */
export function validarSerie({ serie, registros, feriados, inicio, fim }) {
  const def = SERIES.find((s) => s.serie === serie);
  if (!def) throw new Error(`serie desconhecida: ${serie}`);
  const erros = [];
  const avisos = [];
  const lacunas = [];
  // Serie mensal: o dado do mes de `inicio` tem data no dia 1, anterior a `inicio`.
  const inicioEfetivo = def.periodicidade === "mensal" ? mesDe(inicio) : inicio;
  if (!Array.isArray(registros) || registros.length === 0) {
    return { linhas: [], erros: [`${serie}: a resposta nao trouxe nenhum registro`], avisos, lacunas };
  }

  const porData = new Map();
  registros.forEach((r, i) => {
    const pos = `${serie}[${i}]`;
    if (r === null || typeof r !== "object") return void erros.push(`${pos}: registro nao e objeto`);
    const data = parseDataBr(r.data);
    if (!data) return void erros.push(`${pos}: data invalida`);
    const valor = parseValor(r.valor);
    if (valor === null) return void erros.push(`${pos} (${data}): valor invalido ou nao numerico`);
    const n = Number(valor);
    if (!(n > def.min && n < def.max)) {
      return void erros.push(`${pos} (${data}): valor ${valor} fora da faixa (${def.min}, ${def.max}) % ${def.periodicidade === "diaria" ? "ao dia" : "no mes"}`);
    }
    if (data < inicioEfetivo || data > fim) return void erros.push(`${pos} (${data}): fora do intervalo pedido`);
    if (porData.has(data)) return void erros.push(`${pos} (${data}): data duplicada`);
    if (def.periodicidade === "diaria") {
      if (ehFimDeSemana(data)) return void erros.push(`${pos} (${data}): dado em fim de semana`);
      if (feriados.has(data)) return void erros.push(`${pos} (${data}): dado em feriado nacional do calendario`);
    } else if (data !== mesDe(data)) {
      return void erros.push(`${pos} (${data}): IPCA deve ter data no dia 1 do mes`);
    }
    porData.set(data, valor);
  });

  const datas = [...porData.keys()].sort();
  if (datas.length === 0) return { linhas: [], erros, avisos, lacunas };

  const anosCalendario = [...feriados].map((d) => +d.slice(0, 4));
  const calMin = Math.min(...anosCalendario);
  const calMax = Math.max(...anosCalendario);

  if (def.periodicidade === "diaria") {
    const ausentes = [];
    for (let d = inicio; d <= fim; d = somaDias(d, 1)) {
      if (ehFimDeSemana(d) || feriados.has(d) || porData.has(d)) continue;
      ausentes.push(d);
    }
    // Defasagem final: dias uteis ausentes que formam a cauda depois do ultimo dado publicado.
    const ultimo = datas[datas.length - 1];
    const cauda = ausentes.filter((d) => d > ultimo);
    const meio = ausentes.filter((d) => d < ultimo);
    for (const d of meio) {
      const ano = +d.slice(0, 4);
      const msg = `${serie}: dia util sem taxa em ${d}`;
      if (ano < calMin || ano > calMax) avisos.push(`${msg} (calendario de feriados nao cobre ${ano}; nao ha como explicar)`);
      else {
        lacunas.push(d);
        erros.push(`${msg} (lacuna inexplicada)`);
      }
    }
    if (cauda.length > TOLERANCIA_DEFASAGEM_DIARIA) {
      erros.push(`${serie}: ${cauda.length} dias uteis finais sem taxa (${cauda[0]} a ${cauda[cauda.length - 1]}); acima da tolerancia de ${TOLERANCIA_DEFASAGEM_DIARIA}`);
    } else if (cauda.length > 0) {
      avisos.push(`${serie}: dados publicados ate ${ultimo}; ${cauda.length} dia(s) util(eis) final(is) ainda sem publicacao (${cauda.join(", ")})`);
    }
  } else {
    const primeiroMes = mesDe(inicio);
    const ultimoMes = datas[datas.length - 1];
    for (let m = primeiroMes; m <= ultimoMes; m = proximoMes(m)) {
      if (!porData.has(m)) {
        lacunas.push(m);
        erros.push(`${serie}: mes sem IPCA em ${m.slice(0, 7)} (lacuna inexplicada)`);
      }
    }
    const mesFim = mesDe(fim);
    let faltamNoFim = 0;
    for (let m = proximoMes(ultimoMes); m <= mesFim; m = proximoMes(m)) faltamNoFim++;
    if (faltamNoFim > TOLERANCIA_DEFASAGEM_MENSAL) {
      erros.push(`${serie}: ${faltamNoFim} meses finais sem IPCA; acima da tolerancia de ${TOLERANCIA_DEFASAGEM_MENSAL}`);
    } else if (faltamNoFim > 0) {
      avisos.push(`${serie}: dados publicados ate ${ultimoMes.slice(0, 7)}; ${faltamNoFim} mes(es) final(is) ainda sem publicacao`);
    }
  }

  const linhas = datas.map((d) => ({ serie, data_ref: d, valor: porData.get(d) }));
  return { linhas, erros, avisos, lacunas };
}

// ---------------------------------------------------------------- SQL
/** Um upsert por serie; devolve linhas "serie|novas|atualizadas". Entradas ja validadas por regex estrita. */
export function montarSql(linhasPorSerie) {
  const partes = ["set client_min_messages = warning;"];
  for (const [serie, linhas] of Object.entries(linhasPorSerie)) {
    if (!SERIES.some((s) => s.serie === serie)) throw new Error(`serie desconhecida: ${serie}`);
    if (linhas.length === 0) continue;
    const valores = linhas.map((l) => {
      if (!utc(l.data_ref) || parseValor(l.valor) === null) throw new Error("linha invalida para SQL");
      return `('${serie}'::text, '${l.data_ref}'::date, ${l.valor}::numeric)`;
    });
    partes.push(
      `with r as (insert into public.serie_indice (serie, data_ref, valor, fonte) select v.serie, v.data_ref, v.valor, '${FONTE}' ` +
        `from (values ${valores.join(", ")}) as v(serie, data_ref, valor) ` +
        `on conflict (serie, data_ref) do update set valor = excluded.valor, fonte = excluded.fonte, coletado_em = now() ` +
        `where public.serie_indice.valor is distinct from excluded.valor returning (xmax = 0) as nova) ` +
        `select '${serie}', count(*) filter (where nova), count(*) filter (where not nova) from r;`,
    );
  }
  return partes.join("\n") + "\n";
}

// ---------------------------------------------------------------- guarda do banco local
const HOSTS_LOCAIS = new Set(["", "localhost", "127.0.0.1", "::1", "[::1]"]);

function hostDeUrl(valor) {
  try {
    return new URL(valor).hostname;
  } catch {
    return null;
  }
}

/** Lanca Error se o ambiente aponta para algo que nao seja o Postgres local do Supabase. */
export function assegurarBancoLocal({ env, container, executar }) {
  for (const nome of ["PGHOST", "PGHOSTADDR"]) {
    if (!HOSTS_LOCAIS.has((env[nome] ?? "").trim().toLowerCase())) {
      throw new Error(`recusado: ${nome} aponta para host que nao e local`);
    }
  }
  for (const nome of ["DATABASE_URL", "SUPABASE_DB_URL", "POSTGRES_URL"]) {
    const v = (env[nome] ?? "").trim();
    if (v) {
      const host = hostDeUrl(v);
      if (host === null || !HOSTS_LOCAIS.has(host.toLowerCase())) throw new Error(`recusado: ${nome} nao aponta para o banco local`);
    }
  }
  const dockerHost = (env.DOCKER_HOST ?? "").trim();
  if (dockerHost && !/^(npipe|unix):\/\//i.test(dockerHost)) {
    throw new Error("recusado: DOCKER_HOST aponta para um daemon remoto");
  }
  if (!/^supabase_db_[a-z0-9_-]+$/.test(container)) {
    throw new Error("recusado: o contêiner precisa se chamar supabase_db_<projeto> (Supabase local)");
  }
  // SEC-004: o contexto do Docker (variavel DOCKER_CONTEXT ou o contexto ativo do CLI) tambem escolhe o daemon.
  // Exige-se que o endpoint seja um pipe/socket local; ssh://, tcp:// (inclusive 127.0.0.1) e contexto
  // que nao se consegue verificar sao recusados.
  const contexto = (env.DOCKER_CONTEXT ?? "").trim();
  if (contexto && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(contexto)) {
    throw new Error("recusado: DOCKER_CONTEXT com nome invalido");
  }
  const ctx = executar("docker", ["context", "inspect", ...(contexto ? [contexto] : []), "--format", "{{.Endpoints.docker.Host}}"]);
  const endpoint = String(ctx.stdout ?? "").trim();
  if (ctx.status !== 0 || !endpoint) {
    throw new Error("recusado: nao foi possivel verificar o contexto do Docker");
  }
  if (!/^(npipe|unix):\/\//i.test(endpoint)) {
    throw new Error("recusado: o contexto do Docker aponta para um daemon que nao e local (so npipe:// ou unix://)");
  }
  const r = executar("docker", ["inspect", "--format", "{{.State.Running}}|{{.Config.Image}}", container]);
  if (r.status !== 0) throw new Error(`contêiner ${container} nao encontrado; rode "npx supabase start"`);
  const [rodando, imagem] = String(r.stdout).trim().split("|");
  if (rodando !== "true") throw new Error(`contêiner ${container} nao esta em execucao; rode "npx supabase start"`);
  if (!/supabase\/postgres/.test(imagem ?? "")) throw new Error("recusado: o contêiner nao usa a imagem supabase/postgres");
  return { endpoint };
}

function psql(container, sql, executar) {
  // Sem host e sem senha: conexao pelo socket Unix dentro do contêiner local.
  const r = executar(
    "docker",
    ["exec", "-i", container, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-At", "-F", "|", "-v", "ON_ERROR_STOP=1", "-1", "-f", "-"],
    sql,
  );
  if (r.status !== 0) {
    // stderr do psql pode citar SQL/valores; mostra so a primeira linha.
    const primeira = String(r.stderr ?? "").split(/\r?\n/).find(Boolean) ?? "erro desconhecido";
    throw new Error(`psql falhou: ${primeira.slice(0, 200)}`);
  }
  return String(r.stdout);
}

function executarReal(cmd, args, input) {
  return spawnSync(cmd, args, { input, encoding: "utf8", timeout: 120000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}

// ---------------------------------------------------------------- rede
async function baixarJanela(fetchFn, codigo, janela, tentativas = 3) {
  const url = urlSerie(codigo, janela.inicio, janela.fim);
  let ultimo = "";
  for (let i = 1; i <= tentativas; i++) {
    try {
      const resp = await fetchFn(url, {
        headers: { Accept: "application/json", "User-Agent": "plutos-dev/0.1 (carga local de series publicas)" },
        signal: AbortSignal.timeout(30000),
      });
      if (resp.ok) {
        const corpo = await resp.json();
        if (!Array.isArray(corpo)) throw new Error("resposta inesperada (nao e lista)");
        if (corpo.length > 20000) throw new Error("resposta grande demais");
        return corpo;
      }
      ultimo = `HTTP ${resp.status}`;
      if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) break; // erro do pedido: nao repete
    } catch (e) {
      ultimo = e instanceof Error ? e.message.slice(0, 120) : "falha de rede";
    }
    if (i < tentativas) await new Promise((r) => setTimeout(r, 1000 * 2 ** (i - 1)));
  }
  throw new Error(`API do BCB indisponivel para a serie ${codigo} (${ultimo})`);
}

// ---------------------------------------------------------------- CLI
export function lerArgumentos(argv, env = process.env) {
  const opc = { dryRun: false, inicio: INICIO_PADRAO, fim: null, container: alvoLocal(env).containerDb };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") opc.dryRun = true;
    else if (a === "--inicio") opc.inicio = argv[++i] ?? "";
    else if (a === "--fim") opc.fim = argv[++i] ?? "";
    else if (a === "--container") opc.container = argv[++i] ?? "";
    else if (["--host", "--url", "--remote", "--db-url", "--linked"].includes(a)) {
      throw new Error(`opcao ${a} nao existe: o script so grava no Supabase local`);
    } else throw new Error(`argumento desconhecido: ${a}`);
  }
  return opc;
}

export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const executar = deps.executar ?? executarReal;
  const log = deps.log ?? ((m) => console.log(m));
  const hoje = deps.hoje ?? hojeSaoPaulo();

  const opc = lerArgumentos(argv, env);
  const fim = opc.fim ?? hoje;
  if (!utc(opc.inicio) || !utc(fim)) throw new Error("--inicio e --fim devem ser datas AAAA-MM-DD validas");
  if (opc.inicio < "2000-01-01") throw new Error("--inicio anterior a 2000-01-01 nao e suportado (faixas de validacao)");
  if (fim > hoje) throw new Error("--fim no futuro");
  if (opc.inicio > fim) throw new Error("--inicio depois de --fim");

  const { endpoint } = assegurarBancoLocal({ env, container: opc.container, executar });
  log(`Docker: ${endpoint}; contêiner ${opc.container}.`);
  const feriados = new Set(
    psql(opc.container, "select data from public.feriado order by 1;", executar).split(/\r?\n/).filter((l) => ISO.test(l)),
  );
  if (feriados.size === 0) throw new Error("public.feriado vazio: sem calendario nao ha como explicar lacunas");

  log(`Fonte: ${BASE_URL} (BCB SGS, leitura). Intervalo ${opc.inicio} a ${fim}. Modo: ${opc.dryRun ? "dry-run (nao grava)" : "carga no banco local"}.`);
  const porSerie = {};
  const errosTotais = [];
  for (const def of SERIES) {
    const registros = [];
    const deste = def.periodicidade === "mensal" ? `${opc.inicio.slice(0, 7)}-01` : opc.inicio;
    for (const janela of janelasConsulta(deste, fim)) {
      registros.push(...(await baixarJanela(fetchFn, def.codigo, janela)));
    }
    const v = validarSerie({ serie: def.serie, registros, feriados, inicio: opc.inicio, fim });
    porSerie[def.serie] = v.linhas;
    errosTotais.push(...v.erros);
    const faixa = v.linhas.length ? `${v.linhas[0].data_ref} a ${v.linhas[v.linhas.length - 1].data_ref}` : "-";
    log(`${def.serie} (SGS ${def.codigo}): ${registros.length} registros, ${v.linhas.length} validos, ${faixa}, ${v.lacunas.length} lacunas.`);
    for (const a of v.avisos) log(`  aviso: ${a}`);
  }
  const dCdi = new Set(porSerie.cdi.map((l) => l.data_ref));
  const dSelic = new Set(porSerie.selic.map((l) => l.data_ref));
  const soUma = [...dCdi].filter((d) => !dSelic.has(d)).length + [...dSelic].filter((d) => !dCdi.has(d)).length;
  if (soUma > 0) log(`  aviso: CDI e Selic diferem em ${soUma} data(s) (defasagem de publicacao)`);

  if (errosTotais.length > 0) {
    for (const e of errosTotais.slice(0, 20)) log(`  ERRO: ${e}`);
    if (errosTotais.length > 20) log(`  ... e mais ${errosTotais.length - 20} erro(s)`);
    throw new Error(`validacao falhou (${errosTotais.length} erro(s)); nada foi gravado`);
  }
  if (opc.dryRun) {
    log("dry-run: validacao concluida; nada foi gravado.");
    return 0;
  }
  const saida = psql(opc.container, montarSql(porSerie), executar);
  const contagens = new Map(
    saida.split(/\r?\n/).filter(Boolean).map((l) => {
      const [serie, ...resto] = l.split("|");
      return [serie, resto];
    }),
  );
  for (const def of SERIES) {
    const [novas = "0", atualizadas = "0"] = contagens.get(def.serie) ?? [];
    const total = porSerie[def.serie].length;
    log(`${def.serie}: ${novas} novas, ${atualizadas} atualizadas, ${total - Number(novas) - Number(atualizadas)} sem mudanca.`);
  }
  log("carga concluida.");
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (e) => {
      console.error(`ERRO: ${e instanceof Error ? e.message : "falha desconhecida"}`);
      process.exit(1);
    },
  );
}
