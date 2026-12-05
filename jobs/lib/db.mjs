// Conexao com o banco (driver `pg`). Uma conexao curta por execucao; parametros sempre via $1..$n (SEG-26).
// Em producao a URL aponta para o papel job_coleta (config.mjs recusa outro usuario). Nos TESTES DE INTEGRACAO o
// banco local e acessado como `postgres` e a sessao assume o papel com `SET ROLE job_coleta` (opcao `papelDeTeste`):
// os grants e a RLS reais sao exercitados sem precisar do ALTER ROLE ... LOGIN (etapa A-3, que exige aprovacao).
// Diferenca: SET ROLE nao aplica os limites do papel (statement_timeout etc.), que valem so no login real.
import pg from "pg";
import { ErroColeta } from "./erros.mjs";

// numeric/bigint chegam como TEXTO (sem perda de precisao); datas viram string ISO
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(1700, (v) => v); // numeric
pg.types.setTypeParser(20, (v) => v); // int8

/**
 * @param {object} opcoesPg opcoes explicitas do driver (config.banco)
 * @param {{papelDeTeste?: string}} [extra]
 */
export async function abrirBanco(opcoesPg, { papelDeTeste } = {}) {
  const client = new pg.Client(opcoesPg);
  client.on("error", () => {}); // erro assincrono da conexao nao deve derrubar o processo; a proxima query falha
  try {
    await client.connect();
    if (papelDeTeste) {
      if (papelDeTeste === "job_coleta") await client.query("set role job_coleta");
      else if (papelDeTeste === "job_manutencao") await client.query("set role job_manutencao");
      else throw new Error("papel de teste invalido");
    }
  } catch {
    try {
      await client.end();
    } catch {
      // ignora
    }
    throw new ErroColeta("banco_indisponivel");
  }
  let transacaoAberta = false;
  const db = {
    async query(texto, params = []) {
      if (typeof texto !== "string") throw new Error("SQL deve ser texto fixo");
      return client.query(texto, params);
    },
    /** Executa `fn(db)` em transacao curta; reverte em qualquer excecao. Nao aninha. */
    async transacao(fn) {
      if (transacaoAberta) throw new Error("transacao aninhada");
      transacaoAberta = true;
      await client.query("begin");
      try {
        const r = await fn(db);
        await client.query("commit");
        return r;
      } catch (e) {
        try {
          await client.query("rollback");
        } catch {
          // conexao pode ja estar perdida
        }
        throw e;
      } finally {
        transacaoAberta = false;
      }
    },
    /** Trava de sessao por job (SEG-27). Devolve true se obteve. */
    async tentarTravar(job) {
      const r = await client.query("select pg_try_advisory_lock(hashtext($1)) as ok", [`coleta:${job}`]);
      return r.rows[0].ok === true;
    },
    async destravar(job) {
      await client.query("select pg_advisory_unlock(hashtext($1))", [`coleta:${job}`]);
    },
    async fechar() {
      try {
        await client.end();
      } catch {
        // ignora
      }
    },
  };
  return db;
}
