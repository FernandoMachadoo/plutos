// Leitor de ZIP SEGURO (SEG-16). Opera em memoria sobre um Buffer; NUNCA extrai para disco e nunca usa o nome da
// entrada como caminho. Recusa: nome fora da allowlist (regex exata do dataset), '..', '/', '\', ':', letra de
// unidade, nomes reservados do Windows, duplicatas, links simbolicos, entradas criptografadas, Zip64/multi-disco,
// metodo de compressao diferente de stored/deflate, mais de `maxEntradas` entradas, soma descomprimida acima do
// teto, razao de compressao > 100:1 e tamanho DECLARADO diferente dos bytes REAIS (o fluxo aborta ao exceder).
import { Readable, Transform } from "node:stream";
import zlib from "node:zlib";
import { ErroColeta } from "./erros.mjs";

export const LIMITES_ZIP_PADRAO = Object.freeze({ maxEntradas: 20, maxRazao: 100, maxTotal: 600 * 1024 * 1024 });
const RESERVADOS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const invalido = () => new ErroColeta("zip_invalido");

function nomeSeguro(nome, permitido) {
  if (!permitido.test(nome)) return false;
  if (/[\\/:\0]/.test(nome) || nome.includes("..") || /^[A-Za-z]:/.test(nome) || RESERVADOS.test(nome)) return false;
  return true;
}

/**
 * Lista as entradas validadas. `permitido` e uma RegExp exata (ex.: /^inf_diario_fi_\d{6}\.csv$/).
 * @returns {Array<{nome: string, metodo: number, comprimido: number, tamanho: number, crc: number, inicio: number}>}
 */
export function listarZip(buf, permitido, limites = {}) {
  const lim = { ...LIMITES_ZIP_PADRAO, ...limites };
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw invalido();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw invalido();
  const disco = buf.readUInt16LE(eocd + 4);
  const discoCd = buf.readUInt16LE(eocd + 6);
  const nEntradas = buf.readUInt16LE(eocd + 10);
  const cdTamanho = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (disco !== 0 || discoCd !== 0) throw invalido();
  if (nEntradas === 0xffff || cdTamanho === 0xffffffff || cdOffset === 0xffffffff) throw invalido(); // Zip64
  if (nEntradas === 0 || nEntradas > lim.maxEntradas) throw invalido();
  if (cdOffset + cdTamanho > eocd) throw invalido();

  const entradas = [];
  const vistos = new Set();
  let pos = cdOffset;
  let total = 0;
  for (let i = 0; i < nEntradas; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) throw invalido();
    const feitoPor = buf.readUInt16LE(pos + 4);
    const flags = buf.readUInt16LE(pos + 8);
    const metodo = buf.readUInt16LE(pos + 10);
    const crc = buf.readUInt32LE(pos + 16);
    const comprimido = buf.readUInt32LE(pos + 20);
    const tamanho = buf.readUInt32LE(pos + 24);
    const nNome = buf.readUInt16LE(pos + 28);
    const nExtra = buf.readUInt16LE(pos + 30);
    const nComent = buf.readUInt16LE(pos + 32);
    const attrExt = buf.readUInt32LE(pos + 38);
    const offLocal = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nNome + nExtra + nComent > buf.length) throw invalido();
    const nome = buf.toString("latin1", pos + 46, pos + 46 + nNome);
    pos += 46 + nNome + nExtra + nComent;

    if (flags & 0x1 || flags & 0x40) throw invalido(); // criptografada
    if (metodo !== 0 && metodo !== 8) throw invalido();
    if (comprimido === 0xffffffff || tamanho === 0xffffffff || offLocal === 0xffffffff) throw invalido();
    if (feitoPor >> 8 === 3 && ((attrExt >>> 16) & 0o170000) === 0o120000) throw invalido(); // link simbolico
    if (!nomeSeguro(nome, permitido)) throw invalido();
    const chave = nome.toLowerCase();
    if (vistos.has(chave)) throw invalido();
    vistos.add(chave);
    if (metodo === 0 && comprimido !== tamanho) throw invalido();
    if (tamanho > 65536 && tamanho / Math.max(comprimido, 1) > lim.maxRazao) throw invalido();
    total += tamanho;
    if (total > lim.maxTotal) throw invalido();

    if (offLocal + 30 > buf.length || buf.readUInt32LE(offLocal) !== 0x04034b50) throw invalido();
    const inicio = offLocal + 30 + buf.readUInt16LE(offLocal + 26) + buf.readUInt16LE(offLocal + 28);
    if (inicio + comprimido > buf.length) throw invalido();
    entradas.push({ nome, metodo, comprimido, tamanho, crc, inicio });
  }
  return entradas;
}

/** Fluxo com os bytes da entrada; aborta se exceder o tamanho declarado, se faltar ou se o CRC nao bater. */
export function abrirEntradaZip(buf, entrada, { maxBytes = LIMITES_ZIP_PADRAO.maxTotal } = {}) {
  if (entrada.tamanho > maxBytes) throw invalido();
  const dados = buf.subarray(entrada.inicio, entrada.inicio + entrada.comprimido);
  let lido = 0;
  let crc = 0;
  const conferir = new Transform({
    transform(chunk, _enc, cb) {
      lido += chunk.length;
      if (lido > entrada.tamanho) return cb(invalido());
      crc = zlib.crc32(chunk, crc);
      cb(null, chunk);
    },
    flush(cb) {
      cb(lido !== entrada.tamanho || crc >>> 0 !== entrada.crc ? invalido() : null);
    },
  });
  const origem =
    entrada.metodo === 0
      ? Readable.from([dados])
      : Readable.from([dados]).pipe(zlib.createInflateRaw({ maxOutputLength: entrada.tamanho + 1 }));
  origem.on("error", (e) => conferir.destroy(e instanceof ErroColeta ? e : invalido()));
  return origem.pipe(conferir);
}
