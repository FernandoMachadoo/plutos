// Configuracao 100% por variaveis de ambiente (CR-1) e guardas de ambiente (SEG-05, SEG-54). Nenhum valor aqui
// e segredo: a URL do banco e o token entram por `lerSegredo` e viram objetos `Segredo`.
//
//   DATABASE_URL_JOB      URL do banco com o papel job_coleta (ou arquivo segredos/job_coleta.url)   [obrigatoria]
//   BRAPI_TOKEN           token gratuito da brapi (ou arquivo segredos/brapi.token)                   [opcional]
//   PLUTOS_DADOS_DIR      raiz de logs/entrada/segredos (padrao: %LOCALAPPDATA%\PLUTOS)               [opcional]
//   PLUTOS_MODO           local (padrao) | nuvem (exige TLS verificado no banco)
//   PLUTOS_FUSO           America/Sao_Paulo (unico aceito: o calendario da B3 e de Brasilia)
//   PLUTOS_CONTATO        e-mail de contato do User-Agent (obrigatorio para a SEC; alias dedicado). Alias: SEC_CONTACT_EMAIL
//   PLUTOS_LOG_NIVEL      debug | info | aviso | erro
//   PLUTOS_COTAHIST_ATIVO 1 liga o importador MANUAL do COTAHIST (padrao: desligado)
//   PLUTOS_CANARIO_TICKER ticker liquido usado como canario da brapi (padrao PETR4)
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ErroConfig } from "./erros.mjs";
import { lerSegredo } from "./segredo.mjs";
import { raizDadosPadrao, validarRaizDados } from "./arquivos.mjs";

export const REPO_RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAPEL = "job_coleta";
const HOSTS_LOCAIS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const PROXIES = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"];

/** SEG-05: falha fechada de TLS/ambiente. Lanca ErroConfig (saida 2, 0 requisicoes). */
export function verificarAmbienteSeguro(env = process.env) {
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new ErroConfig("NODE_TLS_REJECT_UNAUTHORIZED=0 e proibido");
  if (/--insecure-http-parser/.test(env.NODE_OPTIONS ?? "")) throw new ErroConfig("--insecure-http-parser e proibido");
  if (/--use-openssl-ca|--tls-min-v1\.[01]/.test(env.NODE_OPTIONS ?? "")) throw new ErroConfig("opcao de TLS enfraquecida em NODE_OPTIONS");
  for (const n of PROXIES) {
    if ((env[n] ?? "").trim() !== "") throw new ErroConfig(`${n} definido: proxy nao e permitido sem lista explicita`);
  }
  for (const n of ["PLUTOS_DB_USER", "PGUSER", "PGHOST", "PGHOSTADDR", "PGPASSWORD", "PGSERVICE", "PGOPTIONS"]) {
    // o papel e o host vem SO da URL do segredo; a biblioteca nao pode herdar nada do ambiente
    if ((env[n] ?? "").trim() !== "") throw new ErroConfig(`${n} definido: o banco so se configura por DATABASE_URL_JOB`);
  }
}

/** Valida a URL do banco e devolve opcoes explicitas para o driver (nenhum campo herdado do ambiente). */
export function parseUrlBanco(url, modo) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new ErroConfig("DATABASE_URL_JOB invalida");
  }
  if (!/^postgres(ql)?:$/.test(u.protocol)) throw new ErroConfig("DATABASE_URL_JOB deve usar o esquema postgres");
  const usuario = decodeURIComponent(u.username);
  // na nuvem o pooler do Supabase identifica o projeto no usuario (papel.<referencia>); o papel continua o mesmo
  const peloPooler = modo === "nuvem" && /^job_coleta\.[a-z0-9]{20}$/.test(usuario);
  if (usuario !== PAPEL && !peloPooler) throw new ErroConfig(`o coletor so conecta com o papel ${PAPEL}`);
  const senha = decodeURIComponent(u.password);
  if (senha === "") throw new ErroConfig("DATABASE_URL_JOB sem senha");
  const host = u.hostname;
  if (modo === "local" && !HOSTS_LOCAIS.has(host)) throw new ErroConfig("no modo local o banco precisa ser 127.0.0.1/localhost");
  const sslmode = u.searchParams.get("sslmode");
  if (modo === "nuvem" && (sslmode === "disable" || sslmode === "allow" || sslmode === "prefer")) {
    throw new ErroConfig("no modo nuvem o TLS e obrigatorio (sslmode=require ou mais)");
  }
  return {
    host: host.replace(/^\[|\]$/g, ""),
    port: u.port ? Number(u.port) : 5432,
    user: usuario,
    password: senha,
    database: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    ssl: modo === "nuvem" ? { rejectUnauthorized: true, minVersion: "TLSv1.2" } : false,
    connectionTimeoutMillis: 5000,
    query_timeout: 30000,
    application_name: "plutos-coleta",
  };
}

/**
 * @returns configuracao validada. `exigirBanco:false` serve ao --dry-run e ao check de ambiente.
 */
export function carregarConfig(env = process.env, { exigirBanco = true, repoRaiz = REPO_RAIZ, plataforma = process.platform } = {}) {
  verificarAmbienteSeguro(env);
  const modo = (env.PLUTOS_MODO ?? "local").trim();
  if (modo !== "local" && modo !== "nuvem") throw new ErroConfig("PLUTOS_MODO deve ser local ou nuvem");
  const fuso = (env.PLUTOS_FUSO ?? "America/Sao_Paulo").trim();
  if (fuso !== "America/Sao_Paulo") throw new ErroConfig("PLUTOS_FUSO: so America/Sao_Paulo e suportado");
  const nivelLog = (env.PLUTOS_LOG_NIVEL ?? "info").trim();
  if (!["debug", "info", "aviso", "erro"].includes(nivelLog)) throw new ErroConfig("PLUTOS_LOG_NIVEL invalido");
  const dadosDir = validarRaizDados(raizDadosPadrao(env, plataforma), { repoRaiz, env });
  const contato = (env.PLUTOS_CONTATO ?? env.SEC_CONTACT_EMAIL ?? "").trim();
  if (contato && !/^[^\s@<>"']{1,64}@[^\s@<>"']{1,120}$/.test(contato)) throw new ErroConfig("PLUTOS_CONTATO invalido");
  const canario = (env.PLUTOS_CANARIO_TICKER ?? "PETR4").trim().toUpperCase();
  if (!/^[A-Z]{4}[0-9]{1,2}$/.test(canario)) throw new ErroConfig("PLUTOS_CANARIO_TICKER invalido");

  const segredos = { brapi: lerSegredo("brapi", { env, dadosDir }), banco: null };
  let banco = null;
  if (exigirBanco) {
    segredos.banco = lerSegredo("banco", { env, dadosDir });
    if (!segredos.banco) throw new ErroConfig("DATABASE_URL_JOB nao configurada");
    banco = parseUrlBanco(segredos.banco.revelar(), modo);
  }
  return {
    modo,
    fuso,
    nivelLog,
    dadosDir,
    contato: contato || null,
    canarioTicker: canario,
    cotahistAtivo: env.PLUTOS_COTAHIST_ATIVO === "1",
    segredos,
    banco,
  };
}
