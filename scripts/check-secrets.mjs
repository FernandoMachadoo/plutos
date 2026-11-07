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
// Limites conhecidos: nao detecta evasao (concatenacao, base64) nem varre o bundle
// (.next); chave publica (anon / sb_publishable_) e permitida. Nunca imprime valores.
// Uso: node scripts/check-secrets.mjs [raiz]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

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
];
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*/g;
// postgres(ql)://usuario:senha@host (senha literal; referencias inteiras como $VAR,
// ${VAR}, ${{ secrets.X }} e <x> sao aceitas; host local de desenvolvimento nao e segredo).
const DB_URL_RE = /postgres(?:ql)?:\/\/([^\s:@/'"`]+):([^\s@/'"`]+)@([^\s/'"`:?#]+)/gi;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "host.docker.internal"]);
// NOME=valor de variavel sensivel; "=" sempre, ":" so em yml/yaml/json.
// Referencias (${{ secrets.X }}, $VAR, process.env, import.meta) nao contam como valor.
const SENSITIVE_NAME =
  "(?:[A-Z0-9_]*(?:SERVICE_ROLE|SERVICE_KEY|SECRET_KEY)[A-Z0-9_]*|SUPABASE_DB_PASSWORD|SUPABASE_DB_URL|DATABASE_URL)";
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

export function scanProject(root) {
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
  }
  return findings;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(process.argv[2] ?? process.cwd());
  const findings = scanProject(root);
  if (findings.length > 0) {
    console.error("check:secrets FALHOU: segredo no repositorio ou arquivo nao varrido:");
    for (const f of findings) console.error(`  - ${f.file}: ${f.pattern}`);
    if (findings.some((f) => f.skipped)) {
      console.error("AVISO: arquivos nao varridos contam como falha; reduza-os ou mova-os para fora do repositorio.");
    }
    process.exit(1);
  }
  console.log("check:secrets OK: nenhum segredo (chave service_role, chave secreta ou string de conexao) no repositorio.");
}
