// Prova de concorrencia do SEC-003 (T-0005): duas vendas SIMULTANEAS do mesmo instrumento, em duas sessoes psql
// reais, nao podem deixar o saldo negativo.
//   node scripts/verificar-concorrencia-saldo.mjs
// Somente LOCAL (mesma guarda de carregar-series-bcb.mjs). Cenario: o membro compra 10; a sessao A vende 10 e
// segura a transacao aberta por ~3 s; 1 s depois a sessao B tenta vender os mesmos 10.
//   Com a trava (migracao 20261107180000): B ESPERA o COMMIT de A, ve a venda dela e falha com RB001.
//   Sem a trava (migracao 4 sozinha):      B passa na hora e o saldo final fica em -10 (defeito).
// Os dados de teste usam um usuario proprio e sao apagados no fim (cascata).
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { alvoLocal } from "./alvo-local.mjs";
import { assegurarBancoLocal } from "./carregar-series-bcb.mjs";

const CONTAINER = alvoLocal().containerDb;
const MEMBRO = "f9000000-0000-0000-0000-0000000000f9";
const INSTRUMENTO = "f9000000-0000-0000-0000-0000000000a9";

function executarReal(cmd, args, input) {
  return spawnSync(cmd, args, { input, encoding: "utf8", timeout: 120000, windowsHide: true });
}

function psqlSync(sql, executar = executarReal) {
  const r = executar(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
    sql,
  );
  if (r.status !== 0) throw new Error(`psql falhou: ${String(r.stderr ?? "").split(/\r?\n/)[0]?.slice(0, 200)}`);
  return String(r.stdout ?? "").trim();
}

/** Sessao psql assincrona (docker exec) que executa `sql` como o membro de teste (papel authenticated). */
function sessao(nome, sql) {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const p = spawn(
      "docker",
      ["exec", "-i", CONTAINER, "psql", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
      { windowsHide: true },
    );
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (codigo) => resolve({ nome, codigo, out, err, ms: Date.now() - t0 }));
    p.stdin.end(sql);
  });
}

const venda = (dormir) => `
\\set VERBOSITY verbose
begin;
select set_config('request.jwt.claims', '{"sub":"${MEMBRO}","role":"authenticated"}', true);
set local role authenticated;
insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
  values ('${MEMBRO}', '${INSTRUMENTO}', 'venda', '2026-03-10', 10, 6);
${dormir ? `select pg_sleep(${dormir});` : ""}
commit;
`;

export async function main(deps = {}) {
  const executar = deps.executar ?? executarReal;
  const log = deps.log ?? ((m) => console.log(m));
  assegurarBancoLocal({ env: process.env, container: CONTAINER, executar });

  psqlSync(`
    insert into auth.users (id, aud, role, email, invited_at) values ('${MEMBRO}', 'authenticated', 'authenticated', 'conc@teste.local', now());
    insert into public.consentimento (membro_id, versao_termo) values ('${MEMBRO}', '1');
    insert into public.instrumento (id, membro_id, classe, codigo) values ('${INSTRUMENTO}', '${MEMBRO}', 'acao', 'VALE3');
    insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
      values ('${MEMBRO}', '${INSTRUMENTO}', 'compra', '2026-03-02', 10, 5);`, executar);
  try {
    const a = sessao("A", venda(3));
    await new Promise((r) => setTimeout(r, 1000));
    const b = sessao("B", venda(0));
    const [ra, rb] = await Promise.all([a, b]);
    const saldo = Number(
      psqlSync(`select coalesce(sum(case tipo when 'compra' then quantidade else -quantidade end), 0)
                  from public.operacao where instrumento_id = '${INSTRUMENTO}';`, executar),
    );
    const falhouRB001 = (r) => r.codigo !== 0 && /RB001/.test(r.err);
    log(`Sessao A (vende 10 e segura 3 s): ${ra.codigo === 0 ? "COMMIT" : "ERRO"} em ${ra.ms} ms.`);
    log(`Sessao B (vende 10 depois de 1 s): ${rb.codigo === 0 ? "COMMIT" : falhouRB001(rb) ? "RB001 (saldo)" : "ERRO"} em ${rb.ms} ms.`);
    log(`Saldo final: ${saldo}.`);
    const problemas = [];
    if (ra.codigo !== 0) problemas.push("a sessao A deveria ter confirmado");
    if (rb.codigo === 0) problemas.push("a sessao B confirmou uma venda sem saldo (defeito SEC-003)");
    else if (!falhouRB001(rb)) problemas.push("a sessao B falhou por outro motivo que nao RB001");
    if (saldo < 0) problemas.push(`saldo final negativo (${saldo})`);
    if (rb.ms < 1500) problemas.push(`a sessao B nao esperou a A (${rb.ms} ms): sem serializacao`);
    if (problemas.length > 0) throw new Error(problemas.join("; "));
    log("SEC-003 ok: a segunda venda esperou o COMMIT da primeira, enxergou-a e foi recusada (RB001); saldo final 0.");
    return 0;
  } finally {
    psqlSync(`delete from auth.users where id = '${MEMBRO}';`, executar); // limpeza local (cascata)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (c) => process.exit(c),
    (e) => {
      console.error(`ERRO: ${e instanceof Error ? e.message : "falha desconhecida"}`);
      process.exit(1);
    },
  );
}
