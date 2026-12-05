// Cliente HTTP seguro (SEG-01..SEG-10).
//  * Allowlist EXATA de host por cliente (uma fonte = um cliente), so https, porta 443, sem userinfo, sem chave na URL.
//  * O DNS e resolvido UMA vez por salto; TODOS os enderecos sao validados; a conexao vai para o IP validado
//    (host = IP, servername/Host = nome original), entao nao ha segunda resolucao (anti DNS rebinding).
//  * Redirecionamento manual (maximo 3 saltos), cada salto revalidado; Authorization nunca segue o redirecionamento.
//  * Tempos (conexao/cabecalhos/total), leitura em fluxo com teto de bytes DESCOMPRIMIDOS, tipos de conteudo permitidos.
//  * Retentativa so em GET idempotente: 429/5xx/timeout/rede, backoff exponencial com jitter, Retry-After respeitado.
// `permitirTestes` existe SO para os testes com servidor falso local (http em 127.0.0.1); nenhuma variavel de ambiente
// consegue ligar isso.
import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";
import zlib from "node:zlib";
import { ErroColeta } from "./erros.mjs";

export const TEMPOS_PADRAO = Object.freeze({ conexaoMs: 5000, cabecalhosMs: 10000, totalMs: 20000 });
export const MAX_SALTOS = 3;
const CHAVES_PROIBIDAS_NA_URL = new Set(["token", "apikey", "api_key", "key", "access_token", "auth", "authorization"]);

// ---------------------------------------------------------------- classificacao de IP
function ipv4Bytes(texto) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(texto);
  if (!m) return null;
  const b = m.slice(1).map((x) => (x.length > 1 && x.startsWith("0") ? NaN : Number(x)));
  return b.every((x) => x >= 0 && x <= 255) ? b : null;
}
const BLOQUEIOS_V4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15],
  ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4], ["168.63.129.16", 32], ["100.100.100.200", 32],
].map(([base, bits]) => [ipv4Int(ipv4Bytes(base)), bits]);
function ipv4Int(b) {
  return ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
}
function bloqueadoV4(b) {
  const n = ipv4Int(b);
  return BLOQUEIOS_V4.some(([base, bits]) => bits === 0 || (n >>> (32 - bits)) === (base >>> (32 - bits)));
}
function ipv6Grupos(ip) {
  let s = ip.split("%")[0].toLowerCase();
  const m = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) {
    const b = ipv4Bytes(m[1]);
    if (!b) return null;
    s = s.slice(0, -m[1].length) + ((b[0] << 8) | b[1]).toString(16) + ":" + ((b[2] << 8) | b[3]).toString(16);
  }
  const partes = s.split("::");
  if (partes.length > 2) return null;
  const cab = partes[0] ? partes[0].split(":") : [];
  const cauda = partes.length === 2 && partes[1] ? partes[1].split(":") : [];
  let grupos;
  if (partes.length === 1) {
    if (cab.length !== 8) return null;
    grupos = cab;
  } else {
    const falta = 8 - cab.length - cauda.length;
    if (falta < 1) return null;
    grupos = [...cab, ...Array(falta).fill("0"), ...cauda];
  }
  if (!grupos.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return grupos.map((g) => parseInt(g, 16));
}

/** null = endereco publico roteavel; texto = motivo do bloqueio. Qualquer coisa nao reconhecida e bloqueada. */
export function classificarIp(ip) {
  if (typeof ip !== "string") return "invalido";
  const tipo = net.isIP(ip.replace(/^\[|\]$/g, "").split("%")[0]);
  const limpo = ip.replace(/^\[|\]$/g, "");
  if (tipo === 4) {
    const b = ipv4Bytes(limpo);
    if (!b) return "invalido";
    return bloqueadoV4(b) ? "ipv4_nao_publico" : null;
  }
  if (tipo === 6) {
    const g = ipv6Grupos(limpo);
    if (!g) return "invalido";
    const embutido = [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255];
    const zeros = (ate) => g.slice(0, ate).every((x) => x === 0);
    if (zeros(8) || (zeros(7) && g[7] === 1)) return "ipv6_nao_especificado_ou_loopback";
    if (zeros(5) && g[5] === 0xffff) return bloqueadoV4(embutido) ? "ipv4_embutido_nao_publico" : "ipv4_mapeado_bloqueado";
    if (zeros(6)) return "ipv4_compativel";
    if (g[0] === 0x64 && g[1] === 0xff9b) return "nat64";
    if ((g[0] & 0xe000) !== 0x2000) return "ipv6_fora_do_unicast_global"; // fc00::/7, fe80::/10, ff00::/8, etc.
    if (g[0] === 0x2002) return "6to4";
    if (g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8 || (g[1] & 0xfff0) === 0x10)) return "ipv6_reservado";
    return null;
  }
  return "invalido";
}

// ---------------------------------------------------------------- validacao de URL
/**
 * @returns {URL}
 * @throws ErroColeta('url_recusada')
 */
export function validarUrlFonte(texto, hosts, { permitirTestes } = {}) {
  const recusa = () => new ErroColeta("url_recusada");
  if (typeof texto !== "string" || texto.length === 0 || texto.length > 2048 || /[\u0000- \u007f]/.test(texto)) throw recusa();
  let u;
  try {
    u = new URL(texto);
  } catch {
    throw recusa();
  }
  if (u.username !== "" || u.password !== "") throw recusa();
  if (permitirTestes) {
    if (u.protocol !== "http:" && u.protocol !== "https:") throw recusa();
    if (!permitirTestes.portas.includes(Number(u.port || (u.protocol === "https:" ? 443 : 80)))) throw recusa();
  } else {
    if (u.protocol !== "https:" || (u.port !== "" && u.port !== "443")) throw recusa();
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) !== 0) throw recusa();
  }
  if (!hosts.has(u.hostname)) throw recusa();
  for (const k of u.searchParams.keys()) if (CHAVES_PROIBIDAS_NA_URL.has(k.toLowerCase())) throw recusa();
  return u;
}

// ---------------------------------------------------------------- requisicao unica (um salto)
function cabecalhosUteis(h) {
  const pega = (n) => (typeof h[n] === "string" ? h[n] : undefined);
  return {
    "content-type": pega("content-type"),
    "content-length": pega("content-length"),
    "content-encoding": pega("content-encoding"),
    location: pega("location"),
    etag: pega("etag"),
    "last-modified": pega("last-modified"),
    "retry-after": pega("retry-after"),
  };
}

function umSalto({ u, ip, headers, maxBytes, tiposPermitidos, tempos }) {
  const lib = u.protocol === "http:" ? http : https;
  const literal = net.isIP(u.hostname.replace(/^\[|\]$/g, "")) !== 0;
  return new Promise((resolver, rejeitar) => {
    let acabou = false;
    const timers = [];
    const limpar = () => timers.forEach(clearTimeout);
    const fim = (fn, v) => {
      if (acabou) return;
      acabou = true;
      limpar();
      fn(v);
    };
    // rejeita JA (o fluxo ainda pode entregar dados ja em buffer) e derruba a conexao
    const abortar = (codigo) => {
      fim(rejeitar, new ErroColeta(codigo));
      req.destroy();
    };
    const req = lib.request({
      host: ip.address,
      family: ip.family,
      port: u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80,
      method: "GET",
      path: u.pathname + u.search,
      servername: literal ? undefined : u.hostname,
      headers: { ...headers, Host: u.host },
      agent: false,
      ...(u.protocol === "https:" ? { rejectUnauthorized: true, minVersion: "TLSv1.2" } : {}),
    });
    timers.push(setTimeout(() => abortar("timeout"), tempos.totalMs));
    const tCon = setTimeout(() => abortar("timeout"), tempos.conexaoMs);
    const tHdr = setTimeout(() => abortar("timeout"), tempos.cabecalhosMs);
    timers.push(tCon, tHdr);
    req.on("socket", (s) => {
      const pronto = () => clearTimeout(tCon);
      if (!s.connecting && !s.pending) pronto();
      else s.once(u.protocol === "https:" ? "secureConnect" : "connect", pronto);
    });
    req.on("error", (e) => fim(rejeitar, e instanceof ErroColeta ? e : new ErroColeta("rede")));
    req.on("response", (res) => {
      clearTimeout(tHdr);
      const status = res.statusCode ?? 0;
      const h = cabecalhosUteis(res.headers);
      if (status < 200 || status >= 300) {
        // o corpo de erro ou de redirecionamento nao e usado: derruba a conexao em vez de drenar (SEC-M2-02)
        res.on("error", () => {});
        fim(resolver, { status, headers: h, corpo: Buffer.alloc(0) });
        req.destroy();
        return;
      }
      const tipo = (h["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      if (tiposPermitidos && !tiposPermitidos.includes(tipo)) {
        res.resume();
        return abortar("tipo_inesperado");
      }
      const enc = (h["content-encoding"] ?? "identity").trim().toLowerCase();
      if (!["identity", "gzip", "deflate"].includes(enc)) return abortar("codificacao_inesperada");
      if (enc === "identity" && h["content-length"] && Number(h["content-length"]) > maxBytes) return abortar("corpo_grande");
      let fluxo = res;
      if (enc !== "identity") {
        fluxo = res.pipe(enc === "gzip" ? zlib.createGunzip() : zlib.createInflate());
        fluxo.on("error", () => abortar("parse"));
      }
      let brutos = 0;
      res.on("data", (c) => {
        brutos += c.length;
        if (brutos > maxBytes) abortar("corpo_grande");
      });
      const partes = [];
      let total = 0;
      fluxo.on("data", (c) => {
        total += c.length;
        if (total > maxBytes) return abortar("corpo_grande");
        partes.push(c);
      });
      fluxo.on("end", () => fim(resolver, { status, headers: h, corpo: Buffer.concat(partes) }));
      res.on("error", () => abortar("rede"));
    });
    req.end();
  });
}

function parseRetryAfter(valor, agora) {
  if (!valor) return null;
  if (/^\d{1,9}$/.test(valor.trim())) return Number(valor.trim());
  const t = Date.parse(valor);
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - agora()) / 1000)) : null;
}

/**
 * @param {{hosts: string[], userAgent: string, resolver?: (host: string) => Promise<Array<string | {address: string, family?: number}>>,
 *          tempos?: Partial<typeof TEMPOS_PADRAO>, permitirTestes?: {portas: number[], ips: string[]}, agora?: () => number}} opcoes
 */
export function criarClienteHttp({ hosts, userAgent, resolver, tempos = {}, permitirTestes, agora = () => Date.now() }) {
  const permitidos = new Set(hosts.map((h) => h.toLowerCase()));
  const t = { ...TEMPOS_PADRAO, ...tempos };
  const ipsDeTeste = new Set(permitirTestes?.ips ?? []);
  const resolverDns =
    resolver ??
    (async (host) => (await dns.promises.lookup(host, { all: true, verbatim: true })).map((x) => ({ address: x.address, family: x.family })));
  const filas = new Map(); // 1 requisicao simultanea por host (SEG-06)

  async function resolverValidar(u) {
    let lista;
    try {
      lista = await resolverDns(u.hostname.replace(/^\[|\]$/g, ""));
    } catch {
      throw new ErroColeta("rede");
    }
    const enderecos = lista.map((x) => (typeof x === "string" ? { address: x, family: net.isIP(x) } : { address: x.address, family: x.family ?? net.isIP(x.address) }));
    if (enderecos.length === 0 || enderecos.length > 16) throw new ErroColeta("rede");
    for (const e of enderecos) {
      if (ipsDeTeste.has(e.address)) continue;
      if (classificarIp(e.address) !== null) throw new ErroColeta("ip_bloqueado");
    }
    return enderecos[0];
  }

  async function obterSemFila(url, { headers = {}, authorization, maxBytes, tiposPermitidos, condicional } = {}) {
    if (!Number.isInteger(maxBytes) || maxBytes <= 0) throw new Error("maxBytes obrigatorio");
    let alvo = url;
    for (let salto = 0; ; salto++) {
      let u;
      try {
        u = validarUrlFonte(alvo, permitidos, { permitirTestes });
      } catch (e) {
        throw salto === 0 || !(e instanceof ErroColeta) ? e : new ErroColeta("redirecionamento_recusado");
      }
      const ip = await resolverValidar(u);
      const h = { Accept: headers.Accept ?? "*/*", "User-Agent": userAgent, "Accept-Encoding": "gzip" };
      if (salto === 0 && authorization && u.hostname === authorization.host) h.Authorization = `Bearer ${authorization.segredo.revelar()}`;
      if (salto === 0 && condicional?.etag) h["If-None-Match"] = condicional.etag;
      if (salto === 0 && condicional?.lastModified) h["If-Modified-Since"] = condicional.lastModified;
      const r = await umSalto({ u, ip, headers: h, maxBytes, tiposPermitidos, tempos: t });
      if (r.status >= 300 && r.status < 400 && r.status !== 304) {
        if (!r.headers.location || salto >= MAX_SALTOS) throw new ErroColeta("redirecionamento_recusado");
        try {
          alvo = new URL(r.headers.location, u).toString();
        } catch {
          throw new ErroColeta("redirecionamento_recusado");
        }
        continue;
      }
      return { ...r, url: u.toString() };
    }
  }

  return {
    /** GET com redirecionamentos validados. Devolve {status, headers, corpo}; 304 e 2xx sao sucesso, o resto vira ErroColeta. */
    async obter(url, opcoes = {}) {
      let host;
      try {
        host = new URL(url).hostname;
      } catch {
        throw new ErroColeta("url_recusada");
      }
      const anterior = filas.get(host) ?? Promise.resolve();
      const atual = anterior.catch(() => {}).then(async () => {
        const r = await obterSemFila(url, opcoes);
        if (r.status === 304 || (r.status >= 200 && r.status < 300)) return r;
        const s = r.status;
        if (s === 401) throw new ErroColeta("http_401");
        if (s === 403) throw new ErroColeta("http_403");
        if (s === 404) throw new ErroColeta("http_404");
        if (s === 429) throw new ErroColeta("http_429", { esperaS: parseRetryAfter(r.headers["retry-after"], agora) ?? 60 });
        if (s === 408 || s >= 500) throw new ErroColeta("http_5xx", { esperaS: parseRetryAfter(r.headers["retry-after"], agora) ?? undefined });
        throw new ErroColeta("http_outro");
      });
      filas.set(host, atual.catch(() => {}));
      return atual;
    },
  };
}

/**
 * Retentativa (SEG-10). `antes()` roda ANTES de cada tentativa (reserva de cota). Nunca repete 401/403/404/outros 4xx.
 * Retry-After acima de `esperaMaxS` (ou de 1 h) nao e esperado: o job termina como `pulada` e o proximo tick decide.
 */
export async function obterComRetentativa(cliente, url, opcoes, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), rand = Math.random, antes, maxRetentativas = 3, esperaMaxS = 120 } = {}) {
  for (let tentativa = 0; ; tentativa++) {
    if (antes) await antes();
    try {
      return await cliente.obter(url, opcoes);
    } catch (e) {
      if (!(e instanceof ErroColeta) || !["http_429", "http_5xx", "timeout", "rede"].includes(e.codigo) || tentativa >= maxRetentativas) throw e;
      if (e.esperaS != null && (e.esperaS > esperaMaxS || e.esperaS > 3600)) {
        throw new ErroColeta(e.codigo, { esperaS: e.esperaS, pulada: true });
      }
      const espera = e.esperaS != null ? e.esperaS * 1000 : Math.min(300000, 2000 * 2 ** tentativa) * (0.5 + 0.5 * rand());
      await sleep(espera);
    }
  }
}

/** User-Agent `PLUTOS/<versao> (+<contato>)`; o contato vem so do ambiente (SEG-09). */
export function montarUserAgent(versao, contato) {
  return contato ? `PLUTOS/${versao} (+${contato})` : `PLUTOS/${versao}`;
}
