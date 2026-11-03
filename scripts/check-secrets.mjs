// Falha (exit 1) se a chave secreta do Supabase (service_role) aparecer no
// codigo ou na configuracao do app web. Controle C-04 / conciliacao N1.
// Uso: node scripts/check-secrets.mjs [raiz]
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Alvos do app web: codigo, publico e configuracao. jobs/, supabase/, scripts/
// e tests/ ficam de fora de proposito (jobs usam a chave nos segredos do GitHub).
const SCAN_DIRS = ["src", "public"];
const SCAN_FILES = [
  "next.config.ts",
  "next.config.js",
  "next.config.mjs",
  "vercel.json",
  "middleware.ts",
  ".env.example",
  "package.json",
];
const EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".env", ".md", ".html", ".txt", ".yml", ".yaml", ""]);
const MAX_BYTES = 2 * 1024 * 1024;

const TEXT_PATTERNS = [
  { name: "SUPABASE_SERVICE_ROLE", re: /SUPABASE_SERVICE_ROLE/i },
  { name: "service_role", re: /service_role/i },
  { name: "sb_secret_ (chave secreta no formato novo)", re: /sb_secret_[A-Za-z0-9_-]{16,}/ },
];
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]*/g;

function jwtIsServiceRole(payloadB64) {
  try {
    const json = Buffer.from(payloadB64, "base64url").toString("utf8");
    return JSON.parse(json).role === "service_role";
  } catch {
    return false;
  }
}

export function scanText(text) {
  const hits = [];
  for (const p of TEXT_PATTERNS) {
    if (p.re.test(text)) hits.push(p.name);
  }
  for (const m of text.matchAll(JWT_RE)) {
    if (jwtIsServiceRole(m[1])) hits.push("JWT com role=service_role");
  }
  return hits;
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

export function scanProject(root) {
  const files = [];
  for (const d of SCAN_DIRS) {
    const p = join(root, d);
    if (existsSync(p) && statSync(p).isDirectory()) files.push(...walk(p));
  }
  for (const f of SCAN_FILES) {
    const p = join(root, f);
    if (existsSync(p)) files.push(p);
  }
  const findings = [];
  for (const file of files) {
    const dot = file.lastIndexOf(".");
    const ext = dot > file.lastIndexOf("\\") && dot > file.lastIndexOf("/") ? file.slice(dot) : "";
    if (!EXTENSIONS.has(ext) || statSync(file).size > MAX_BYTES) continue;
    const hits = scanText(readFileSync(file, "utf8"));
    // Nunca imprime o conteudo: apenas arquivo e tipo do padrao.
    for (const h of new Set(hits)) findings.push({ file: relative(root, file), pattern: h });
  }
  return findings;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(process.argv[2] ?? process.cwd());
  const findings = scanProject(root);
  if (findings.length > 0) {
    console.error("check:secrets FALHOU: chave secreta do Supabase no app web:");
    for (const f of findings) console.error(`  - ${f.file}: ${f.pattern}`);
    process.exit(1);
  }
  console.log("check:secrets OK: nenhuma chave service_role no codigo ou na configuracao do app.");
}
