// Importador MANUAL do COTAHIST da B3. A B3 PROIBE a coleta automatizada (inclusive por IA) e limita o uso a
// consulta pessoal: este modulo NUNCA baixa nada (nenhum host da B3 existe no codigo) e so le um arquivo que o
// proprio usuario colocou em <PLUTOS_DADOS_DIR>/entrada. Desligado por padrao: exige PLUTOS_COTAHIST_ATIVO=1
// E a fonte `b3-cotahist-arquivo` habilitada com termos revisados no banco (A-8).
// Seguranca: nome do arquivo em allowlist, caminho resolvido dentro de entrada/ sem links, tetos de tamanho,
// ZIP so em memoria (zip slip/bomba: lib/zip.mjs), validacao de cabecalho/rodape/contagem, precos em aritmetica
// inteira (centavos -> texto), plausibilidade (SEG-23) e idempotencia por sha256 do arquivo (coleta_cursor).
// Layout: registro de 245 posicoes (tipo 00 cabecalho, 01 cotacao, 99 rodape com a contagem). NC: conforme a
// especificacao publica lembrada de memoria; NAO conferido com um arquivo real. Valide com `--sem-gravar`.
import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ErroColeta } from "../lib/erros.mjs";
import { dataSaoPaulo } from "../lib/calendario.mjs";
import { resolverDentro } from "../lib/arquivos.mjs";
import { gravarCursor, lerCursor } from "../lib/execucao.mjs";
import { abrirEntradaZip, listarZip } from "../lib/zip.mjs";
import { linhasDe } from "../lib/texto.mjs";
import { mapaAtivos } from "./comum.mjs";

export const FONTE = "b3-cotahist-arquivo";
export const NOME_PERMITIDO = /^COTAHIST_[ADM]\d{4,8}\.(TXT|ZIP)$/i;
export const LIMITES = Object.freeze({ comprimido: 200 * 1024 * 1024, descomprimido: 600 * 1024 * 1024, toleranciaLinhasRuins: 0.001 });
export const AVISO_TERMOS =
  "AVISO: arquivo baixado MANUALMENTE por voce no site da B3. A B3 veda a coleta automatizada e limita o uso a consulta pessoal; nao repasse nem publique estes dados.";
const TAMANHO_REGISTRO = 245;
const LOTE = 1000;

const campo = (l, ini, fim) => l.substring(ini - 1, fim);
/** "0000000012345" (13 digitos, 2 casas) -> "123.45" sem usar ponto flutuante. null se invalido. */
export function centavosParaTexto(digitos) {
  if (!/^\d{1,18}$/.test(digitos)) return null;
  const n = BigInt(digitos);
  return `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
}
const dataAaaammdd = (t) => {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.toISOString().slice(0, 10) === `${m[1]}-${m[2]}-${m[3]}` ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

/** @returns {{tipo: '00'|'99'|'01', ...}|{tipo:'curta'}|{tipo:'outro'}} */
export function interpretarRegistro(linha) {
  if (linha.length !== TAMANHO_REGISTRO) return { tipo: "curta" };
  const tipo = campo(linha, 1, 2);
  if (tipo === "00") return { tipo, nome: campo(linha, 3, 15).trim(), geracao: dataAaaammdd(campo(linha, 24, 31)) };
  if (tipo === "99") return { tipo, total: /^\d{11}$/.test(campo(linha, 32, 42)) ? Number(campo(linha, 32, 42)) : null };
  if (tipo !== "01") return { tipo: "outro" };
  const preco = (ini, fim) => {
    const t = centavosParaTexto(campo(linha, ini, fim));
    return t === null || Number(t) === 0 ? null : t;
  };
  const qtd = campo(linha, 153, 170);
  return {
    tipo,
    data: dataAaaammdd(campo(linha, 3, 10)),
    codbdi: campo(linha, 11, 12),
    codigo: campo(linha, 13, 24).trim(),
    mercado: campo(linha, 25, 27),
    abertura: preco(57, 69),
    maxima: preco(70, 82),
    minima: preco(83, 95),
    fechamento: preco(109, 121),
    volume: /^\d{1,18}$/.test(qtd) ? String(BigInt(qtd)) : null,
  };
}

function plausivel(r, hoje) {
  const n = (t) => (t === null ? null : Number(t));
  const [o, h, l, c] = [n(r.abertura), n(r.maxima), n(r.minima), n(r.fechamento)];
  if (!r.data || r.data > hoje || r.data < "1986-01-01" || c === null || !(c > 0 && c < 1e7)) return false;
  if ([o, h, l].some((x) => x !== null && !(x > 0 && x < 1e7))) return false;
  if (h !== null && l !== null && l > h) return false;
  if (l !== null && (c < l || (o !== null && o < l))) return false;
  if (h !== null && (c > h || (o !== null && o > h))) return false;
  return r.volume === null || r.volume.length <= 24;
}

/**
 * Le o fluxo de linhas do COTAHIST e devolve as cotacoes dos codigos do catalogo.
 * Rejeita o ARQUIVO (ErroColeta 'arquivo_invalido') se faltar cabecalho/rodape, a contagem nao bater ou mais de 0,1% das linhas forem ruins.
 */
export async function lerCotahist(fluxo, codigos, hoje) {
  let total = 0;
  let ruins = 0;
  let cabecalho = false;
  let rodape = null;
  const linhas = [];
  let rejeitadas = 0;
  for await (const linha of linhasDe(fluxo, { encoding: "latin1", maxLinha: 1024 })) {
    total++;
    const r = interpretarRegistro(linha);
    if (r.tipo === "curta") { ruins++; continue; }
    if (r.tipo === "00") { if (total !== 1 || !/^COTAHIST\.\d{4}$/.test(r.nome) && !/^COTAHIST\./.test(r.nome)) throw new ErroColeta("arquivo_invalido"); cabecalho = true; continue; }
    if (r.tipo === "99") { rodape = r.total; continue; }
    if (r.tipo !== "01" || r.mercado !== "010" || !codigos.has(r.codigo)) continue;
    if (!plausivel(r, hoje)) { rejeitadas++; continue; }
    linhas.push(r);
  }
  if (!cabecalho || rodape === null || rodape !== total || ruins / Math.max(total, 1) > LIMITES.toleranciaLinhasRuins) throw new ErroColeta("arquivo_invalido");
  return { linhas, rejeitadas, ruins, total };
}

async function hashDoArquivo(caminho) {
  const h = createHash("sha256");
  for await (const c of createReadStream(caminho)) h.update(c);
  return h.digest("hex");
}

/**
 * A allowlist ignora caixa, mas so o disco do Windows tambem ignora. No Linux procuramos o nome real em entrada/
 * sem distinguir caixa; o nome encontrado difere do pedido apenas na caixa, entao continua dentro da allowlist.
 */
function nomeNoDisco(dadosDir, nome) {
  try {
    return readdirSync(join(dadosDir, "entrada")).find((f) => f.toLowerCase() === nome.toLowerCase()) ?? nome;
  } catch {
    return nome; // entrada/ ausente: o lstat abaixo reporta arquivo_ausente
  }
}

/** Abre o arquivo do usuario (TXT ou ZIP) como fluxo de bytes, aplicando todos os limites. */
export function abrirArquivo(dadosDir, nome) {
  if (typeof nome !== "string" || !NOME_PERMITIDO.test(nome)) throw new ErroColeta("arquivo_invalido");
  const caminho = resolverDentro(dadosDir, `entrada/${nomeNoDisco(dadosDir, nome)}`);
  let st;
  try {
    st = lstatSync(caminho);
  } catch {
    throw new ErroColeta("arquivo_ausente");
  }
  if (!st.isFile() || st.isSymbolicLink()) throw new ErroColeta("arquivo_invalido");
  const zip = /\.zip$/i.test(nome);
  if (st.size > (zip ? LIMITES.comprimido : LIMITES.descomprimido)) throw new ErroColeta("arquivo_invalido");
  if (!zip) return { caminho, fluxo: () => createReadStream(caminho) };
  const buf = readFileSync(caminho);
  const entradas = listarZip(buf, /^COTAHIST_[ADM]\d{4,8}\.TXT$/i, { maxEntradas: 3, maxTotal: LIMITES.descomprimido });
  if (entradas.length !== 1) throw new ErroColeta("zip_invalido");
  return { caminho, fluxo: () => abrirEntradaZip(buf, entradas[0], { maxBytes: LIMITES.descomprimido }) };
}

/** Verificacao previa (antes do portao da fonte, SEG-21): o importador so abre arquivo se a chave estiver ligada. */
export function exigirImportadorLigado(config) {
  if (!config.cotahistAtivo) throw new ErroColeta("importador_desligado");
}

export async function importarCotahist(ctx, { modo, arquivo, forcar = false }) {
  const { db, config } = ctx;
  exigirImportadorLigado(config);
  ctx.logger.aviso("aviso_termos_b3", { msg: AVISO_TERMOS });
  const hoje = dataSaoPaulo(ctx.agora());
  const { caminho, fluxo } = abrirArquivo(config.dadosDir, arquivo);
  const hash = await hashDoArquivo(caminho);
  const recurso = `arquivo:${arquivo.toUpperCase()}`;
  const cursor = await lerCursor(db, FONTE, recurso);
  if (!forcar && cursor?.hash === hash) throw new ErroColeta("ja_importado");

  const ativos = await mapaAtivos(db, ["acao", "fii", "etf", "bdr"]);
  const porCodigo = new Map(ativos.map((a) => [a.codigo, a.id]));
  const r = await lerCotahist(fluxo(), new Set(porCodigo.keys()), hoje);
  if (modo !== "gravar") return { itens: 0, requisicoes: 0, extra: { linhas: r.linhas.length, rejeitadas: r.rejeitadas, total: r.total } };

  // calendario: so datas de pregao segundo o banco (private.dias_pregao, em blocos de ate ~8 anos)
  const datas = [...new Set(r.linhas.map((x) => x.data))].sort();
  const pregao = new Set();
  if (datas.length) {
    for (let ini = new Date(`${datas[0]}T00:00:00Z`); ini <= new Date(`${datas[datas.length - 1]}T00:00:00Z`); ini = new Date(ini.getTime() + 3000 * 86400000)) {
      const fim = new Date(Math.min(ini.getTime() + 2999 * 86400000, new Date(`${datas[datas.length - 1]}T00:00:00Z`).getTime()));
      const rs = await db.query("select d::text as d from private.dias_pregao($1::date, $2::date) as d", [ini.toISOString().slice(0, 10), fim.toISOString().slice(0, 10)]);
      rs.rows.forEach((x) => pregao.add(x.d));
    }
  }
  const validas = r.linhas.filter((x) => pregao.has(x.data)).sort((a, b) => a.data.localeCompare(b.data));
  let rejeitadas = r.rejeitadas + (r.linhas.length - validas.length);
  let itens = 0;
  for (let i = 0; i < validas.length; i += LOTE) {
    const l = validas.slice(i, i + LOTE);
    const res = await db.transacao((tx) =>
      tx.query(
        `with r as (
           insert into public.cotacao_historico
             (ativo_id, data, fonte_id, abertura, maxima, minima, fechamento, volume, ajustado, origem, coletado_em)
           select x.ativo, x.data, $8::text, x.abertura, x.maxima, x.minima, x.fechamento, x.volume, false, 'importacao_arquivo', now()
             from unnest($1::uuid[], $2::date[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[])
                  as x(ativo, data, abertura, maxima, minima, fechamento, volume)
           on conflict (ativo_id, data, fonte_id) do update
             set abertura = excluded.abertura, maxima = excluded.maxima, minima = excluded.minima,
                 fechamento = excluded.fechamento, volume = excluded.volume, origem = excluded.origem, coletado_em = excluded.coletado_em
             where excluded.coletado_em > public.cotacao_historico.coletado_em
           returning 1)
         select count(*)::int as n from r`,
        [l.map((x) => porCodigo.get(x.codigo)), l.map((x) => x.data), l.map((x) => x.abertura), l.map((x) => x.maxima), l.map((x) => x.minima), l.map((x) => x.fechamento), l.map((x) => x.volume), FONTE],
      ),
    );
    itens += res.rows[0].n;
  }
  rejeitadas += validas.length - itens; // quarentena de saltos (trigger) e no-ops
  await gravarCursor(db, FONTE, recurso, { tamanho: r.total, hash });
  return { itens, requisicoes: 0, parcial: rejeitadas > 0, codigoParcial: rejeitadas > 0 ? "validacao" : null, extra: { rejeitadas } };
}
