// Ponte tipada (any) para os modulos .mjs dos coletores, mais utilitarios de teste: servidor HTTP falso local,
// construtor de ZIP (inclusive malicioso), relogio fixo e banco de integracao ISOLADO em transacao com rollback.
// Todos os dados sao SINTETICOS (SEG-64). Nada aqui chama a internet nem le segredos reais.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import zlib from "node:zlib";
import { alvoLocal } from "../../scripts/alvo-local.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as erros from "../../jobs/lib/erros.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as rede from "../../jobs/lib/rede.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as config from "../../jobs/lib/config.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as segredo from "../../jobs/lib/segredo.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as arquivos from "../../jobs/lib/arquivos.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as logger from "../../jobs/lib/logger.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as zip from "../../jobs/lib/zip.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as texto from "../../jobs/lib/texto.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as vinculo from "../../jobs/lib/vinculo.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as cota from "../../jobs/lib/cota.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as calendario from "../../jobs/lib/calendario.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as execucao from "../../jobs/lib/execucao.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as contexto from "../../jobs/lib/contexto.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as dbmod from "../../jobs/lib/db.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as agenda from "../../jobs/agenda.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as jobs from "../../jobs/jobs.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as tickmod from "../../jobs/tick.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as climod from "../../jobs/cli.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as brapi from "../../jobs/coletores/brapi.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as bcb from "../../jobs/coletores/bcb.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as tesouro from "../../jobs/coletores/tesouro.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as informe from "../../jobs/coletores/cvm-informe.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as ipe from "../../jobs/coletores/noticias-ipe.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as gdelt from "../../jobs/coletores/gdelt.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as cotahist from "../../jobs/coletores/cotahist.mjs";
// @ts-expect-error modulo .mjs sem tipos
import * as fontes from "../../jobs/coletores/fontes.mjs";

export { erros, rede, config, segredo, arquivos, logger, zip, texto, vinculo, cota, calendario, execucao, contexto, dbmod, agenda, jobs, tickmod, climod, brapi, bcb, tesouro, informe, ipe, gdelt, cotahist, fontes };

// ---------------------------------------------------------------- servidor HTTP falso
export type Manipulador = (req: IncomingMessage, res: ServerResponse, n: number) => void | Promise<void>;
export interface Servidor {
  url: string;
  porta: number;
  conexoes: number;
  requisicoes: Array<{ url: string; headers: IncomingMessage["headers"] }>;
  fechar: () => Promise<void>;
}
export async function iniciarServidor(manipulador: Manipulador): Promise<Servidor> {
  const estado = { conexoes: 0, requisicoes: [] as Servidor["requisicoes"] };
  const srv = createServer((req, res) => {
    estado.requisicoes.push({ url: req.url ?? "", headers: req.headers });
    void manipulador(req, res, estado.requisicoes.length);
  });
  srv.on("connection", (s) => {
    estado.conexoes++;
    s.unref();
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const porta = (srv.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${porta}`,
    porta,
    get conexoes() {
      return estado.conexoes;
    },
    requisicoes: estado.requisicoes,
    fechar: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }),
  };
}
export const json = (res: ServerResponse, corpo: unknown, status = 200, extra: Record<string, string> = {}) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", ...extra });
  res.end(typeof corpo === "string" ? corpo : JSON.stringify(corpo));
};
export const bytes = (res: ServerResponse, corpo: Buffer, tipo: string, status = 200, extra: Record<string, string> = {}) => {
  res.writeHead(status, { "Content-Type": tipo, ...extra });
  res.end(corpo);
};

/** Opcoes de `testes` para criarContexto / criarClienteHttp: servidor local em 127.0.0.1. */
export const testesDe = (s: Servidor, bases: Record<string, string> = {}) => ({
  portas: [s.porta],
  ips: ["127.0.0.1"],
  bases: Object.fromEntries(Object.keys(fontes.FONTES).map((k) => [k, bases[k] ?? s.url])),
});
export const resolverLocal = async () => ["127.0.0.1"];

// ---------------------------------------------------------------- ZIP sintetico (inclusive malicioso)
export interface EntradaZip {
  nome: string;
  dados: Buffer | string;
  /** tamanho descomprimido DECLARADO (mente de proposito se diferente do real) */
  declarado?: number;
  metodo?: 0 | 8;
  flags?: number;
  feitoPor?: number;
  attrExterno?: number;
  /** dados ja comprimidos (para bombas): substitui a compressao automatica */
  comprimido?: Buffer;
}
export function construirZip(entradas: EntradaZip[]): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let offset = 0;
  for (const e of entradas) {
    const bruto = Buffer.isBuffer(e.dados) ? e.dados : Buffer.from(e.dados, "utf8");
    const metodo = e.metodo ?? 8;
    const comp = e.comprimido ?? (metodo === 8 ? zlib.deflateRawSync(bruto) : bruto);
    const nome = Buffer.from(e.nome, "latin1");
    const crc = zlib.crc32(bruto) >>> 0;
    const declarado = e.declarado ?? bruto.length;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(e.flags ?? 0, 6); lh.writeUInt16LE(metodo, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(declarado, 22); lh.writeUInt16LE(nome.length, 26);
    const local = Buffer.concat([lh, nome, comp]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(e.feitoPor ?? 20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(e.flags ?? 0, 8);
    ch.writeUInt16LE(metodo, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(declarado, 24);
    ch.writeUInt16LE(nome.length, 28); ch.writeUInt32LE(e.attrExterno ?? 0, 38); ch.writeUInt32LE(offset, 42);
    centrais.push(Buffer.concat([ch, nome]));
    locais.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(centrais);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entradas.length, 8); eocd.writeUInt16LE(entradas.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locais, cd, eocd]);
}

// ---------------------------------------------------------------- relogio e logger de teste
/** 2026-11-06 (sexta, pregao) as 17:00 em Brasilia = 20:00 UTC. */
export const SEXTA_17H = new Date("2026-11-06T20:00:00Z");
export function loggerCaptura(nivel = "debug") {
  const linhas: string[] = [];
  const l = logger.criarLogger({ nivel, saida: (_n: string, linha: string) => linhas.push(linha), agora: () => SEXTA_17H });
  return { logger: l, linhas };
}
export const semEspera = async () => {};

// ---------------------------------------------------------------- banco de integracao isolado
const OPCOES_PG = {
  // supabase_admin: superusuario do Postgres LOCAL do Supabase (o papel `postgres` nao pode fazer SET ROLE job_coleta)
  host: alvoLocal().host, port: alvoLocal().portaDb, user: "supabase_admin", password: "postgres", database: "postgres",
  connectionTimeoutMillis: 2000, ssl: false,
};
let disponivel: boolean | null = null;
/** true se o Supabase local responde (as suites de integracao se pulam sem ele). */
export async function bancoLocalDisponivel(): Promise<boolean> {
  if (disponivel !== null) return disponivel;
  try {
    const db = await dbmod.abrirBanco(OPCOES_PG);
    const r = await db.query("select count(*)::int as n from pg_roles where rolname = 'job_coleta'");
    const existeMigracao = await db.query("select to_regclass('public.fonte_consumo') is not null as ok");
    await db.fechar();
    disponivel = r.rows[0].n === 1 && existeMigracao.rows[0].ok === true;
  } catch {
    disponivel = false;
  }
  return disponivel;
}

/** Conexao dos coletores (.mjs, sem tipos): linhas de SQL tem colunas livres. O unico `any` fica neste alias. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type BancoSemTipo = any;
export interface BancoIsolado {
  db: BancoSemTipo;
  encerrar: () => Promise<void>;
}
/**
 * Conexao como superusuario LOCAL + SET ROLE job_coleta (testa os grants e a RLS REAIS sem o ALTER ROLE ... LOGIN da etapa
 * A-3) dentro de UMA transacao externa que termina em ROLLBACK: nada do teste chega ao banco compartilhado.
 * `transacao()` vira SAVEPOINT. `now()` e constante dentro da transacao (os gatilhos de "nunca regride" tratam
 * a repeticao como no-op).
 */
export async function abrirBancoIsolado(): Promise<BancoIsolado> {
  const base = await dbmod.abrirBanco(OPCOES_PG, { papelDeTeste: "job_coleta" });
  await base.query("begin");
  // Os arquivos de teste rodam em paralelo contra o MESMO banco, com transacoes longas que tocam as mesmas linhas:
  // esta trava (solta no rollback) poe as transacoes isoladas em fila e evita deadlock. Consequencia: feche uma
  // antes de abrir outra no mesmo teste.
  await base.query("select pg_advisory_xact_lock(hashtext('plutos-teste:banco-isolado'))");
  let n = 0;
  const db: BancoSemTipo = {
    ...base,
    async transacao(fn: (d: BancoSemTipo) => Promise<unknown>) {
      const sp = `sp_teste_${++n}`;
      await base.query(`savepoint ${sp}`);
      try {
        const r = await fn(db);
        await base.query(`release savepoint ${sp}`);
        return r;
      } catch (e) {
        await base.query(`rollback to savepoint ${sp}`);
        throw e;
      }
    },
    fechar: async () => {},
  };
  let encerrado = false;
  return {
    db,
    async encerrar() {
      if (encerrado) return;
      encerrado = true;
      try {
        await base.query("rollback");
      } finally {
        await base.fechar();
      }
    },
  };
}
/** Como `abrirBancoIsolado`, mas ja devolve a fonte `brapi` simulada com cota propria (nao toca o contador real). */
export const fonteBrapiTeste = (extra: Record<string, unknown> = {}) => ({
  id: "brapi", habilitada: true, termos_revisados: true, requer_chave: true, cobertura: "ampla", ativos_cobertos: null,
  classes_cobertas: ["acao", "fii", "etf", "bdr"], cota_limite: 15000, cota_periodo: "mes", prioridade: 80, ...extra,
});

/** CNPJ valido (14 digitos) para fundos sinteticos. */
export function cnpjValido(base12: string): string {
  const calc = (d: string, pesos: number[]) => {
    const s = d.split("").reduce((a, c, i) => a + Number(c) * pesos[i]!, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(base12 + d1, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base12}${d1}${d2}`;
}

/** Sessao independente (superusuario local, sem papel e sem transacao): para segurar uma trava de sessao em teste. */
export async function abrirSessaoExtra() {
  return dbmod.abrirBanco(OPCOES_PG);
}
/** Executa `fn` como superusuario local (RESET ROLE) e volta ao papel job_coleta. */
export async function comoSuperusuario<T>(db: BancoSemTipo,fn: () => Promise<T>): Promise<T> {
  await db.query("reset role");
  try {
    return await fn();
  } finally {
    await db.query("set role job_coleta");
  }
}
