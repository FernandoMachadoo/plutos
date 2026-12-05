// Logger estruturado (SEG-43). JSON por linha. Campos em LISTA DE PERMISSAO: qualquer outro e descartado
// (nunca URL com query, cabecalhos, corpo, tickers do universo ou dado de membro). Toda string passa pela
// redacao por VALOR (segredos registrados) e por PADRAO (Bearer, URL de banco com senha, CR/LF neutralizados).
import { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { resolverDentro } from "./arquivos.mjs";

const CAMPOS = new Set([
  "job", "fonte", "status", "itens", "requisicoes", "rejeitados", "erro_codigo", "msg", "duracao_ms", "gatilho",
  "modo", "pendentes", "cota_pct", "cota_nivel", "versao", "execucao_id", "motivo", "espera_s", "tentativa",
]);
const NIVEIS = { debug: 10, info: 20, aviso: 30, erro: 40 };
const PADROES = [
  [/bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***"],
  [/postgres(?:ql)?:\/\/[^\s@/]*@/gi, "postgres://***@"],
  [/([?&](?:token|apikey|api_key|key)=)[^&\s]+/gi, "$1***"],
];

export const ROTACAO = Object.freeze({ maxBytes: 10 * 1024 * 1024, arquivos: 5, retencaoDias: 30 });

export function criarRedator() {
  const valores = new Set();
  return {
    registrar(valor) {
      const v = typeof valor === "string" ? valor : valor?.revelar?.();
      if (typeof v === "string" && v.length >= 8) valores.add(v);
    },
    redigir(texto) {
      let t = String(texto);
      for (const v of valores) t = t.split(v).join("***");
      for (const [re, sub] of PADROES) t = t.replace(re, sub);
      return t.replace(/[\r\n\u2028\u2029]+/g, " ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
    },
  };
}

/** Escrita em arquivo com rotacao por tamanho; `dadosDir` ausente = sem arquivo (CR-3). Nunca lanca. */
function criarArquivoRotativo(dadosDir, agora, fs = { appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync }) {
  if (!dadosDir) return () => {};
  let pronto = false;
  let caminho;
  let dir;
  const preparar = () => {
    dir = resolverDentro(dadosDir, "logs");
    fs.mkdirSync(dir, { recursive: true });
    caminho = resolverDentro(dadosDir, "logs/coleta.log");
    pronto = true;
  };
  const rotacionar = () => {
    for (let i = ROTACAO.arquivos - 1; i >= 1; i--) {
      const de = `${caminho}.${i}`;
      if (fs.existsSync(de)) {
        if (i === ROTACAO.arquivos - 1) fs.rmSync(de, { force: true });
        else fs.renameSync(de, `${caminho}.${i + 1}`);
      }
    }
    fs.renameSync(caminho, `${caminho}.1`);
    const limite = agora().getTime() - ROTACAO.retencaoDias * 86400000;
    for (const nome of fs.readdirSync(dir)) {
      if (!/^coleta\.log\.\d+$/.test(nome)) continue;
      const p = resolverDentro(dadosDir, `logs/${nome}`);
      if (fs.statSync(p).mtimeMs < limite) fs.rmSync(p, { force: true });
    }
  };
  return (linha) => {
    try {
      if (!pronto) preparar();
      if (fs.existsSync(caminho) && fs.statSync(caminho).size + linha.length > ROTACAO.maxBytes) rotacionar();
      fs.appendFileSync(caminho, linha + "\n", "utf8");
    } catch {
      // log em arquivo e melhor esforco; stdout continua valendo
    }
  };
}

/**
 * @param {{nivel?: string, saida?: (nivel: string, linha: string) => void, dadosDir?: string, agora?: () => Date, redator?: ReturnType<typeof criarRedator>}} [opcoes]
 */
export function criarLogger({ nivel = "info", saida, dadosDir, agora = () => new Date(), redator = criarRedator() } = {}) {
  const minimo = NIVEIS[nivel] ?? NIVEIS.info;
  const emitirPadrao = (n, linha) => (n === "erro" || n === "aviso" ? process.stderr : process.stdout).write(linha + "\n");
  const emitir = saida ?? emitirPadrao;
  const arquivo = criarArquivoRotativo(dadosDir, agora);
  function log(n, evento, campos = {}) {
    if ((NIVEIS[n] ?? 0) < minimo) return;
    const reg = { ts: agora().toISOString(), nivel: n, evento: redator.redigir(evento) };
    for (const [k, v] of Object.entries(campos)) {
      if (!CAMPOS.has(k) || v === undefined || v === null) continue;
      reg[k] = typeof v === "string" ? redator.redigir(v) : typeof v === "number" || typeof v === "boolean" ? v : redator.redigir(String(v));
    }
    const linha = JSON.stringify(reg);
    emitir(n, linha);
    arquivo(linha);
  }
  return {
    registrarSegredo: (v) => redator.registrar(v),
    redigir: (t) => redator.redigir(t),
    debug: (e, c) => log("debug", e, c),
    info: (e, c) => log("info", e, c),
    aviso: (e, c) => log("aviso", e, c),
    erro: (e, c) => log("erro", e, c),
  };
}
