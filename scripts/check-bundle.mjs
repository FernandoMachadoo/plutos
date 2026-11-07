// Varre o build do Next (.next/static = bundle do navegador; .next/server = codigo do servidor
// e paginas prerenderizadas) em busca de segredo (controle C-04): nome ou valor de
// service_role, chave secreta no formato sb_secret_, string de conexao do banco com senha e JWT
// com role=service_role. Reaproveita os padroes de check-secrets.mjs. Rode APOS `npm run build`.
// Falha fechada (exit 1): diretorio ausente ou vazio (build nao executado), arquivo acima do
// limite ou ilegivel, ou qualquer achado. Nunca imprime valores: so arquivo e tipo do padrao.
// Limites: nao detecta evasao (concatenacao, base64) nem segredo sem formato conhecido.
// Uso: node scripts/check-bundle.mjs [diretorio-next]   (padrao: .next na raiz do projeto)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { scanText } from "./check-secrets.mjs";

const SUBDIRS = ["static", "server"];
const MAX_BYTES = 64 * 1024 * 1024;
const BINARY_EXT = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".bmp", ".ico",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".pdf", ".zip", ".gz", ".br", ".mp3", ".mp4", ".wasm",
]);

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile()) yield full;
  }
}

/** Varre `nextDir` e devolve { findings, scanned }. Achados: { file, pattern, skipped? }. */
export function scanBundle(nextDir) {
  const findings = [];
  let scanned = 0;
  for (const sub of SUBDIRS) {
    const dir = join(nextDir, sub);
    let ok = false;
    try {
      ok = statSync(dir).isDirectory();
    } catch {
      ok = false;
    }
    if (!ok) {
      findings.push({ file: `${sub}/`, pattern: "diretorio de build ausente (rode npm run build antes)", skipped: true });
      continue;
    }
    for (const file of walk(dir)) {
      const rel = relative(nextDir, file).split(sep).join("/");
      if (BINARY_EXT.has(extname(rel).toLowerCase())) continue;
      // Source maps do SERVIDOR embutem o codigo-fonte e os comentarios das bibliotecas
      // (ex.: a documentacao de @supabase/* cita service_role); nao sao servidos ao navegador e
      // o codigo compilado (.js) correspondente continua varrido. Maps em static/ sao varridos.
      if (sub === "server" && rel.endsWith(".map")) continue;
      let text;
      try {
        if (statSync(file).size > MAX_BYTES) {
          findings.push({ file: rel, pattern: "arquivo acima de 64 MB NAO varrido (falha fechada)", skipped: true });
          continue;
        }
        text = readFileSync(file, "utf8");
      } catch {
        findings.push({ file: rel, pattern: "arquivo ilegivel NAO varrido (falha fechada)", skipped: true });
        continue;
      }
      scanned += 1;
      for (const h of new Set(scanText(text, { names: true, colon: true }))) findings.push({ file: rel, pattern: h });
    }
  }
  if (scanned === 0 && findings.length === 0) {
    findings.push({ file: ".", pattern: "nenhum arquivo varrido (build vazio; falha fechada)", skipped: true });
  }
  return { findings, scanned };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const raiz = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const nextDir = resolve(process.argv[2] ?? join(raiz, ".next"));
  const { findings, scanned } = scanBundle(nextDir);
  if (findings.length > 0) {
    console.error("check:bundle FALHOU: segredo no build ou build nao varrido:");
    for (const f of findings) console.error(`  - ${f.file}: ${f.pattern}`);
    process.exit(1);
  }
  console.log(`check:bundle OK: ${scanned} arquivos de .next/static e .next/server varridos; nenhum segredo.`);
}
