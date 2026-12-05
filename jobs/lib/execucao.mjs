// Ciclo de vida de uma execucao: trava por job, portao da fonte (habilitada + termos revisados, lidos do banco a CADA
// execucao: SEG-66), interruptor de emergencia, registro em execucao_coleta, tratamento de erro com resumo seguro
// e marcas persistentes de backoff/disjuntor/ritmo (em coleta_cursor, sem migracao nova).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ErroColeta, descreverErro } from "./erros.mjs";
import { resolverDentro } from "./arquivos.mjs";
import { dataSaoPaulo } from "./calendario.mjs";

export const JOB_FONTE = Object.freeze({
  catalogo: null,
  cotacoes: "brapi",
  canario: "brapi",
  historico: "brapi",
  indicadores: "bcb-sgs",
  tesouro: "tesouro",
  fundos: "cvm-informe",
  "noticias-ipe": "cvm-ipe",
  "noticias-gdelt": "gdelt",
  cotahist: "b3-cotahist-arquivo",
});

const JOBS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Versao do coletor: serie + hash do codigo de jobs/ (SEG-56: registrada em execucao_coleta.versao_coletor). */
export function versaoColetor(base = JOBS_DIR) {
  const h = createHash("sha256");
  const arquivos = [];
  const andar = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) andar(p);
      else if (e.name.endsWith(".mjs")) arquivos.push(p);
    }
  };
  andar(base);
  for (const p of arquivos.sort()) {
    h.update(relative(base, p).split(sep).join("/"));
    h.update(readFileSync(p));
  }
  return `m2.0+${h.digest("hex").slice(0, 12)}`;
}

export async function carregarFonte(db, id) {
  const r = await db.query(
    `select id, habilitada, termos_revisados, requer_chave, cobertura, ativos_cobertos, classes_cobertas,
            cota_limite, cota_periodo, prioridade
       from public.fonte where id = $1`,
    [id],
  );
  return r.rows[0] ?? null;
}

export const fonteLiberada = (f) => Boolean(f && f.habilitada === true && f.termos_revisados === true);

// ---------------------------------------------------------------- marcas persistentes (coleta_cursor)
export async function lerCursor(db, fonteId, recurso) {
  const r = await db.query(
    "select etag, last_modified, tamanho, hash, atualizado_em from public.coleta_cursor where fonte_id = $1 and recurso = $2",
    [fonteId, recurso],
  );
  return r.rows[0] ?? null;
}
export async function gravarCursor(db, fonteId, recurso, { etag = null, last_modified = null, tamanho = null, hash = null } = {}) {
  await db.query(
    `insert into public.coleta_cursor (fonte_id, recurso, etag, last_modified, tamanho, hash, atualizado_em)
     values ($1, $2, $3, $4, $5, $6, now())
     on conflict (fonte_id, recurso) do update
       set etag = excluded.etag, last_modified = excluded.last_modified, tamanho = excluded.tamanho,
           hash = excluded.hash, atualizado_em = now()`,
    [fonteId, recurso, etag, last_modified, tamanho, hash],
  );
}
/** Marca numerica (epoch em segundos ou AAAAMMDD) guardada em coleta_cursor.tamanho. */
export const gravarMarca = (db, fonteId, recurso, valor) => gravarCursor(db, fonteId, recurso, { tamanho: valor });
export async function lerMarca(db, fonteId, recurso) {
  const c = await lerCursor(db, fonteId, recurso);
  return c?.tamanho == null ? null : Number(c.tamanho);
}
export const aaaammdd = (agora) => Number(dataSaoPaulo(agora).replaceAll("-", ""));

/** SEG-11: depois de um 429 o ritmo da fonte cai pela metade no resto do dia. */
export async function fatorRitmo(db, fonteId, agora) {
  return (await lerMarca(db, fonteId, "ritmo")) === aaaammdd(agora) ? 2 : 1;
}

// ---------------------------------------------------------------- execucao
function interruptorLigado(dadosDir) {
  if (!dadosDir) return false;
  try {
    return existsSync(resolverDentro(dadosDir, "PARAR"));
  } catch {
    return false;
  }
}
export { interruptorLigado };

/** Fecha execucoes presas (processo morto) ha mais de 30 minutos. */
export async function fecharOrfas(db) {
  const r = await db.query(
    `update public.execucao_coleta
        set status = 'falha', fim = now(), erro_codigo = 'orfa', erro_resumo = 'execucao anterior interrompida (processo encerrado)'
      where status = 'em_andamento' and inicio < now() - interval '30 minutes'`,
  );
  return r.rowCount ?? 0;
}

/**
 * Executa `fn(ctx)` sob trava, portao e registro. Nunca lanca por falha do coletor: devolve o resultado.
 * @param {{db: any, job: string, fonteId: string|null, gatilho?: 'agendador'|'manual', logger: any, config: any,
 *          versao: string, modo?: 'gravar'|'validar'|'plano', forcar?: boolean, agora?: () => Date,
 *          fn: (ctx: any) => Promise<{itens?: number, requisicoes?: number, parcial?: boolean, extra?: any}>,
 *          carregarFonte?: typeof carregarFonte, exigirFonte?: boolean}} p
 */
export async function executarJob(p) {
  const { db, job, fonteId, logger, config, versao, fn } = p;
  const gatilho = p.gatilho ?? "agendador";
  const modo = p.modo ?? "gravar";
  const agora = p.agora ?? (() => new Date());
  const lerFonte = p.carregarFonte ?? carregarFonte;
  const inicio = Date.now();
  let execId = null;
  const gravar = modo !== "plano";

  const registrar = async (status, extra = {}) => {
    const out = { job, status, itens: extra.itens ?? 0, requisicoes: extra.requisicoes ?? 0, erro_codigo: extra.erro_codigo ?? null, extra: extra.extra };
    logger.info("execucao", {
      job, fonte: fonteId ?? undefined, status, itens: out.itens, requisicoes: out.requisicoes,
      erro_codigo: out.erro_codigo ?? undefined, duracao_ms: Date.now() - inicio, modo,
    });
    return out;
  };
  const registrarSemEntrada = async (codigo, status = "pulada") => {
    // falha antes de obter a trava ou de ler a fonte: grava a linha se o modo permite
    if (gravar) {
      await db.query(
        `insert into public.execucao_coleta (job, fonte_id, fim, status, erro_codigo, erro_resumo, gatilho, versao_coletor)
         values ($1, $2, now(), $3, $4, $5, $6, $7)`,
        [job, fonteId, status, codigo, descreverErro(new ErroColeta(codigo)).resumo, gatilho, versao],
      );
    }
    return registrar(status, { erro_codigo: codigo });
  };

  if (interruptorLigado(config.dadosDir)) return registrarSemEntrada("interruptor_parar");

  let travou = false;
  try {
    travou = await db.tentarTravar(job);
    if (!travou) return await registrarSemEntrada("lock_ocupado");
    if (p.pre) {
      // verificacao previa do coletor (ex.: importador manual desligado): registrada como pulada, antes do portao da fonte
      try {
        await p.pre();
      } catch (e) {
        return await registrarSemEntrada(descreverErro(e).codigo);
      }
    }

    let fonte = null;
    if (fonteId) {
      fonte = await lerFonte(db, fonteId);
      if (!fonteLiberada(fonte)) return await registrarSemEntrada("fonte_desabilitada");
    }

    if (gravar) {
      const r = await db.query(
        `insert into public.execucao_coleta (job, fonte_id, gatilho, versao_coletor) values ($1, $2, $3, $4) returning id`,
        [job, fonteId, gatilho, versao],
      );
      execId = r.rows[0].id;
    }
    let status = "ok";
    let codigo = null;
    let itens = 0;
    let requisicoes = 0;
    let extra;
    try {
      const res = await fn({ fonte, modo, agora });
      itens = res?.itens ?? 0;
      requisicoes = res?.requisicoes ?? 0;
      extra = res?.extra;
      if (res?.parcial) {
        status = "parcial";
        codigo = res.codigoParcial ?? null;
      }
    } catch (e) {
      const d = descreverErro(e);
      codigo = d.codigo;
      status = e instanceof ErroColeta && (e.pulada || ["sem_pendencia", "ja_importado", "importador_desligado", "fonte_sem_chave", "backoff_ativo", "disjuntor_aberto", "cota_esgotada"].includes(e.codigo)) ? "pulada" : "falha";
      requisicoes = e?.requisicoes ?? 0;
      itens = e?.itens ?? 0;
      if (gravar && fonteId) await marcarPosFalha(db, fonteId, e, agora());
    }
    if (gravar && execId !== null) {
      await db.query(
        `update public.execucao_coleta
            set fim = now(), status = $2, itens = $3, requisicoes = $4, erro_codigo = $5, erro_resumo = $6
          where id = $1`,
        [execId, status, itens, requisicoes, codigo, codigo ? descreverErro(new ErroColeta(codigo)).resumo : null],
      );
    }
    return await registrar(status, { itens, requisicoes, erro_codigo: codigo, extra });
  } catch (e) {
    // falha do proprio banco no meio do registro: nao ha como gravar; devolve falha sem detalhes
    logger.erro("execucao_sem_registro", { job, erro_codigo: descreverErro(e).codigo });
    return { job, status: "falha", itens: 0, requisicoes: 0, erro_codigo: descreverErro(e).codigo };
  } finally {
    if (travou) {
      try {
        await db.destravar(job);
      } catch {
        // a trava e de sessao: some quando a conexao fechar
      }
    }
  }
}

/** 429 -> backoff e ritmo reduzido; 401/403 -> disjuntor de 24 h (SEG-10, SEG-11). */
async function marcarPosFalha(db, fonteId, e, agora) {
  if (!(e instanceof ErroColeta)) return;
  const epoch = Math.floor(agora.getTime() / 1000);
  if (e.codigo === "http_429") {
    await gravarMarca(db, fonteId, "backoff", epoch + Math.min(e.esperaS ?? 600, 3600));
    await gravarMarca(db, fonteId, "ritmo", aaaammdd(agora));
  } else if (e.codigo === "http_401" || e.codigo === "http_403") {
    await gravarMarca(db, fonteId, "disjuntor", epoch + 24 * 3600);
  }
}

/** Para uso direto dos coletores: lanca ErroColeta se houver backoff/disjuntor vigente (a menos que `forcar`). */
export async function exigirSemBloqueio(db, fonteId, agora, forcar = false) {
  if (forcar) return;
  const epoch = Math.floor(agora.getTime() / 1000);
  if (((await lerMarca(db, fonteId, "disjuntor")) ?? 0) > epoch) throw new ErroColeta("disjuntor_aberto", { pulada: true });
  if (((await lerMarca(db, fonteId, "backoff")) ?? 0) > epoch) throw new ErroColeta("backoff_ativo", { pulada: true });
}

// ---------------------------------------------------------------- catalogo
const RE_RV = /^[A-Z0-9]{4,10}$/;
/**
 * Garante `ativo` (situacao 'pendente') para cada item do universo e o alias de ticker. E o UNICO ponto que cria
 * ativo; os adaptadores de cotacao nunca criam (SEG-25). Respeita o teto de ativos pendentes (private.limites_mercado).
 */
export async function sincronizarCatalogo(db, universo, { tetoPendentes = 200 } = {}) {
  const itens = universo.filter((u) => (["acao", "fii", "etf", "bdr"].includes(u.classe) && RE_RV.test(u.codigo)) || (u.classe === "fundo" && /^\d{14}$/.test(u.codigo)));
  if (itens.length === 0) return { criados: 0 };
  const pend = await db.query("select count(*)::int as n from public.ativo where situacao = 'pendente'");
  // teto cheio: ativos pedidos pela lista nao entram, mas os da CARTEIRA continuam sendo cadastrados, para uma lista
  // lotada de pendentes nao impedir a cotacao do que alguem possui (SEC-M2-05)
  const cheio = pend.rows[0].n >= tetoPendentes;
  const aCriar = cheio ? itens.filter((i) => i.origem === "carteira") : itens;
  if (aCriar.length === 0) return { criados: 0, truncado: true };
  const r = await db.query(
    `insert into public.ativo (classe, codigo, situacao)
     select u.classe, u.codigo, 'pendente' from unnest($1::text[], $2::text[]) as u(classe, codigo)
      where u.classe <> 'fundo' or private.cnpj_valido(u.codigo)
     on conflict (classe, codigo) do nothing`,
    [aCriar.map((i) => i.classe), aCriar.map((i) => i.codigo)],
  );
  await db.query(
    `insert into public.ativo_alias (ativo_id, termo, tipo)
     select a.id, a.codigo, 'ticker' from public.ativo a
      where a.classe in ('acao', 'fii', 'etf', 'bdr')
        and not exists (select 1 from public.ativo_alias x where x.ativo_id = a.id and x.termo = a.codigo)
     on conflict do nothing`,
  );
  return cheio ? { criados: r.rowCount ?? 0, truncado: true } : { criados: r.rowCount ?? 0 };
}

export async function lerUniverso(db) {
  const r = await db.query("select classe, codigo, origem from private.universo_coleta()");
  return r.rows;
}

