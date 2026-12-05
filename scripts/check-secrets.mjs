// Guarda-corpo contra vazamento de chave secreta do Supabase e de credenciais do
// banco (controle C-04 / conciliacao N1). Falha (exit 1) quando encontra:
//   1. VALOR de segredo em QUALQUER arquivo do repositorio (jobs/, .github/, docs,
//      testes, scripts, .env*): JWT com role=service_role, sb_secret_..., string de
//      conexao do banco com senha embutida (esquema postgres) e atribuicoes NOME=valor de variaveis
//      sensiveis (SUPABASE_SECRET_KEY, SUPABASE_SERVICE_ROLE_KEY, *_SERVICE_KEY,
//      SUPABASE_DB_PASSWORD, DATABASE_URL...).
//   2. NOME de variavel sensivel no codigo do app web (src/, public/, configs da raiz).
//      Nomes sem valor continuam permitidos em .env*, README/docs, jobs/, .github/,
//      supabase/, scripts/ e tests/.
//   3. Arquivo que nao pode ser varrido (acima de 2 MB ou ilegivel): falha fechada.
//   4. (M2, SEG-45) Token de fonte externa (brapi e afins) por PADRAO: atribuicoes NOME=valor de *_TOKEN,
//      *_API_KEY, BRAPI_*, HGBRASIL_*, DATABASE_URL*; "Authorization: Bearer <literal>"; "?token=<literal>" /
//      "?apikey=..." / "?key=..." em URL. E por VALOR: o token local (variavel BRAPI_TOKEN ou arquivo
//      <PLUTOS_DADOS_DIR>/segredos/brapi.token) e a senha do banco do job sao carregados EM MEMORIA e procurados
//      no repositorio, em .next e em <PLUTOS_DADOS_DIR>/logs. Nunca imprime o valor: so arquivo e tipo.
// Limites conhecidos: nao detecta evasao (concatenacao, base64); a varredura por valor ignora arquivos de .next/logs
// acima de 20 MB; chave publica (anon / sb_publishable_) e permitida. Nunca imprime valores.
// Uso: node scripts/check-secrets.mjs [raiz] [--local]   (--local: busca por valor tambem em raizes explicitas)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { raizDadosPadrao } from "../jobs/lib/arquivos.mjs";
import { lerSegredo } from "../jobs/lib/segredo.mjs";

const MAX_BYTES = 2 * 1024 * 1024;
// Diretorios de build/dependencias ignorados SOMENTE na raiz do projeto: uma pasta
// aninhada com o mesmo nome (ex.: jobs/out, src/coverage) pode conter codigo ou config.
const SKIP_ROOT_DIRS = new Set(["node_modules", ".git", ".next", "coverage", "out"]);
const SKIP_PATHS = new Set(["supabase/.temp", "supabase/.branches"]);
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".pdf", ".zip", ".gz", ".mp3", ".mp4", ".wasm",
]);
// Fora do app web: o NOME de variavel e permitido (so o valor e proibido).
const NAME_EXEMPT_DIRS = ["jobs", "supabase", "scripts", "tests", ".github", "docs"];
const NAME_EXEMPT_EXT = new Set([".md", ".mdx"]);

// Valores que identificam um segredo em qualquer lugar.
const VALUE_PATTERNS = [
  { name: "sb_secret_ (chave secreta no formato novo)", re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
  // SEG-45(b): cabecalho Authorization com Bearer literal (referencias ${...}, $VAR e <x> nao contam)
  { name: "Authorization: Bearer com valor literal", re: /authorization["']?\s*[:=]\s*["'`]?bearer\s+[A-Za-z0-9._~+/=-]{8,}/i },
  // SEG-45(c): token/chave na query de uma URL
  { name: "token ou chave na query de URL", re: /[?&](?:token|apikey|api_key|key)=[A-Za-z0-9._~%-]{8,}/i },
];
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*/g;
// postgres(ql)://usuario:senha@host (senha literal; referencias inteiras como $VAR,
// ${VAR}, ${{ secrets.X }} e <x> sao aceitas; host local de desenvolvimento nao e segredo).
const DB_URL_RE = /postgres(?:ql)?:\/\/([^\s:@/'"`]+):([^\s@/'"`]+)@([^\s/'"`:?#]+)/gi;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "host.docker.internal"]);
// NOME=valor de variavel sensivel; "=" sempre, ":" so em yml/yaml/json.
// Referencias (${{ secrets.X }}, $VAR, process.env, import.meta) nao contam como valor.
const SENSITIVE_NAME =
  "(?:[A-Z0-9_]*(?:SERVICE_ROLE|SERVICE_KEY|SECRET_KEY)[A-Z0-9_]*|SUPABASE_DB_PASSWORD|SUPABASE_DB_URL|DATABASE_URL[A-Z0-9_]*" +
  "|[A-Z0-9_]*_TOKEN|[A-Z0-9_]*_API_KEY|BRAPI_[A-Z0-9_]*|HGBRASIL_[A-Z0-9_]*)";
// So espacos e tabs (nunca quebra de linha): "NOME=" vazio nao captura a linha seguinte.
const ASSIGN_VALUE = "[\"']?[ \\t]*{SEP}[ \\t]*[\"']?(?![ \\t\\r\\n\"'$<{#,;)}]|process\\.env|import\\.meta)[^\\s\"'#]+";
const ASSIGN_EQ_RE = new RegExp(`\\b${SENSITIVE_NAME}${ASSIGN_VALUE.replace("{SEP}", "=")}`);
const ASSIGN_ANY_RE = new RegExp(`\\b${SENSITIVE_NAME}${ASSIGN_VALUE.replace("{SEP}", "[:=]")}`);

// Nomes sensiveis no codigo do app web (qualquer ocorrencia).
const NAME_PATTERNS = [
  { name: "SUPABASE_SERVICE_ROLE", re: /SUPABASE_SERVICE_ROLE/i },
  { name: "service_role", re: /service_role/i },
  { name: "SUPABASE_SECRET_KEY", re: /SUPABASE_SECRET_KEY/i },
  { name: "SERVICE_KEY", re: /SERVICE_KEY/i },
  { name: "SUPABASE_DB_PASSWORD / DATABASE_URL", re: /SUPABASE_DB_PASSWORD|SUPABASE_DB_URL|DATABASE_URL/ },
  { name: "BRAPI_TOKEN (token de fonte externa no app web)", re: /BRAPI_TOKEN/ },
];

function jwtIsServiceRole(payloadB64) {
  try {
    const json = Buffer.from(payloadB64, "base64url").toString("utf8");
    return JSON.parse(json).role === "service_role";
  } catch {
    return false;
  }
}

// Placeholder real = referencia inteira: $VAR, ${VAR}, ${{ secrets.X }} ou <x>.
// Um prefixo isolado ($, <, {, %) NAO basta: senha literal URL-encoded comeca com "%".
const PLACEHOLDER_RES = [
  /^\$[A-Za-z_][A-Za-z0-9_]*$/,
  /^\$\{[A-Za-z_][A-Za-z0-9_]*(?::?[-=+?][^}]*)?\}$/,
  /^\$\{\{[^{}]*\}\}$/,
  /^<[^<>\s]+>$/,
];
function isPlaceholder(secret) {
  return PLACEHOLDER_RES.some((re) => re.test(secret));
}

/**
 * Procura segredos em um texto. Devolve so tipos de padrao (nunca o conteudo).
 * opts.names: inclui nomes sensiveis (codigo do app web). opts.colon: aceita NOME: valor.
 */
export function scanText(text, opts = {}) {
  const { names = true, colon = false } = opts;
  const hits = [];
  for (const p of VALUE_PATTERNS) if (p.re.test(text)) hits.push(p.name);
  for (const m of text.matchAll(JWT_RE)) {
    if (jwtIsServiceRole(m[1])) hits.push("JWT com role=service_role");
  }
  for (const m of text.matchAll(DB_URL_RE)) {
    if (!isPlaceholder(m[2]) && !LOCAL_HOSTS.has(m[3].toLowerCase())) {
      hits.push("string de conexao do banco com senha embutida");
    }
  }
  if ((colon ? ASSIGN_ANY_RE : ASSIGN_EQ_RE).test(text)) hits.push("variavel sensivel com valor (NOME=valor)");
  if (names) for (const p of NAME_PATTERNS) if (p.re.test(text)) hits.push(p.name);
  return hits;
}

function* walk(dir, root) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const rel = relative(root, full).split(sep).join("/");
    if (entry.isDirectory()) {
      if (SKIP_ROOT_DIRS.has(rel) || SKIP_PATHS.has(rel)) continue;
      yield* walk(full, root);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}

function nameScanApplies(rel) {
  const base = basename(rel);
  if (base.startsWith(".env")) return false; // filtro pelo NOME, nao pela extensao
  if (NAME_EXEMPT_EXT.has(extname(base).toLowerCase())) return false;
  const top = rel.split("/")[0];
  return !(rel.includes("/") && NAME_EXEMPT_DIRS.includes(top));
}

/** Valores secretos locais (token da brapi, senha do banco do job) para a busca por VALOR. Nunca impressos. */
export function carregarValoresLocais(env = process.env) {
  const valores = [];
  let dadosDir;
  try {
    dadosDir = raizDadosPadrao(env);
  } catch {
    dadosDir = undefined;
  }
  for (const nome of ["brapi", "banco"]) {
    let seg = null;
    try {
      seg = lerSegredo(nome, { env, dadosDir });
    } catch {
      seg = null; // arquivo invalido: o proprio coletor reclamara
    }
    if (!seg) continue;
    const v = seg.revelar();
    if (v.length >= 8) valores.push(v);
    if (nome === "banco") {
      try {
        const senha = decodeURIComponent(new URL(v).password);
        if (senha.length >= 8) valores.push(senha);
      } catch {
        // nao e URL: o valor inteiro ja entrou
      }
    }
  }
  return { valores: [...new Set(valores)], dadosDir };
}

const MAX_BYTES_VALOR = 20 * 1024 * 1024;
/** Procura os valores em todos os arquivos de um diretorio (ex.: .next, logs). Ausente = nada a varrer. */
export function scanPorValor(dir, valores, rotulo) {
  const findings = [];
  if (valores.length === 0) return findings;
  let entradas;
  try {
    entradas = readdirSync(dir, { withFileTypes: true });
  } catch {
    return findings;
  }
  for (const e of entradas) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      findings.push(...scanPorValor(full, valores, `${rotulo}/${e.name}`));
    } else if (e.isFile()) {
      try {
        if (statSync(full).size > MAX_BYTES_VALOR) continue;
        const texto = readFileSync(full, "utf8");
        if (valores.some((v) => texto.includes(v))) findings.push({ file: `${rotulo}/${e.name}`, pattern: "valor de segredo local (token ou senha do banco)" });
      } catch {
        // ilegivel: segue
      }
    }
  }
  return findings;
}

export function scanProject(root, opts = {}) {
  const valores = opts.valores ?? [];
  const findings = [];
  for (const file of walk(root, root)) {
    const rel = relative(root, file).split(sep).join("/");
    if (BINARY_EXT.has(extname(rel).toLowerCase())) continue;
    let text;
    try {
      if (statSync(file).size > MAX_BYTES) {
        findings.push({ file: rel, pattern: "arquivo acima de 2 MB NAO varrido (falha fechada)", skipped: true });
        continue;
      }
      text = readFileSync(file, "utf8");
    } catch {
      findings.push({ file: rel, pattern: "arquivo ilegivel NAO varrido (falha fechada)", skipped: true });
      continue;
    }
    const colon = /\.(ya?ml|json)$/i.test(rel);
    // Nunca imprime o conteudo: apenas arquivo e tipo do padrao.
    for (const h of new Set(scanText(text, { names: nameScanApplies(rel), colon }))) {
      findings.push({ file: rel, pattern: h });
    }
    if (valores.some((v) => text.includes(v))) findings.push({ file: rel, pattern: "valor de segredo local (token ou senha do banco)" });
  }
  return findings;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const rootArg = args.find((a) => !a.startsWith("--"));
  const root = resolve(rootArg ?? process.cwd());
  // Segredos locais so entram na busca por valor quando se varre o proprio repositorio (sem raiz explicita) ou com
  // --local: assim varreduras de pastas de teste nunca abrem o arquivo de segredo real.
  const { valores, dadosDir } = !rootArg || args.includes("--local") ? carregarValoresLocais() : { valores: [], dadosDir: undefined };
  const findings = scanProject(root, { valores });
  findings.push(...scanPorValor(join(root, ".next"), valores, ".next"));
  if (dadosDir) findings.push(...scanPorValor(join(dadosDir, "logs"), valores, "logs"));
  if (findings.length > 0) {
    console.error("check:secrets FALHOU: segredo no repositorio ou arquivo nao varrido:");
    for (const f of findings) console.error(`  - ${f.file}: ${f.pattern}`);
    if (findings.some((f) => f.skipped)) {
      console.error("AVISO: arquivos nao varridos contam como falha; reduza-os ou mova-os para fora do repositorio.");
    }
    process.exit(1);
  }
  console.log("check:secrets OK: nenhum segredo (chave service_role, chave secreta, token de fonte ou string de conexao) no repositorio.");
}
