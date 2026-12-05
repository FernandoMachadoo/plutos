// Regressao do defeito D-01 (T-0005): excluir usuario pela API Admin do Auth devolvia 500
// ("permission denied for schema private") por causa do gatilho de saldo da carteira.
//   node scripts/verificar-exclusao-admin-auth.mjs
// Somente LOCAL (Supabase em 127.0.0.1 + contêiner supabase_db_*); recusa o resto como carregar-series-bcb.mjs.
//  1. pgTAP como superusuario local: SET ROLE supabase_auth_admin + DELETE em auth.users com carteira completa
//     (scripts/sql/exclusao-admin-auth.test.sql). O `supabase test db` roda como postgres, que nao assume esse papel.
//  2. HTTP real: convida um usuario no Auth local, semeia carteira completa por SQL, DELETE /auth/v1/admin/users/<id>
//     com a chave de servico e espera 200; confere que nada sobrou; repete para um usuario sem carteira.
// A chave de servico vem de `npx supabase status -o json`, fica so em memoria e nunca e impressa.
import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alvoLocal } from "./alvo-local.mjs";
import { assegurarBancoLocal } from "./carregar-series-bcb.mjs";

const ALVO = alvoLocal();
const CONTAINER = ALVO.containerDb;
const ARQUIVO_SQL = fileURLToPath(new URL("./sql/exclusao-admin-auth.test.sql", import.meta.url));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function executarReal(cmd, args, input) {
  return spawnSync(cmd, args, { input, encoding: "utf8", timeout: 120000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
}

function psql(sql, { executar = executarReal, usuario = "supabase_admin" } = {}) {
  const r = executar(
    "docker",
    ["exec", "-i", CONTAINER, "psql", "-U", usuario, "-d", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-f", "-"],
    sql,
  );
  return { status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
}

/** Conta ok / not ok de uma saida TAP. */
export function resumirTap(saida) {
  const linhas = saida.split(/\r?\n/);
  const plano = linhas.find((l) => /^1\.\.\d+$/.test(l));
  return {
    planejados: plano ? Number(plano.slice(3)) : 0,
    ok: linhas.filter((l) => /^ok \d+/.test(l)).length,
    falhas: linhas.filter((l) => /^not ok \d+/.test(l)),
  };
}

function semearCarteira(id) {
  if (!UUID.test(id)) throw new Error("id invalido");
  return `
do $$
declare v_m uuid := '${id}'; v_inst uuid; v_cdb uuid; v_imp uuid;
begin
  insert into public.consentimento (membro_id, versao_termo) values (v_m, '1');
  insert into public.importacao (membro_id, hash_arquivo, linhas_total, linhas_novas, linhas_existentes)
    values (v_m, repeat('c', 64), 2, 2, 0) returning id into v_imp;
  insert into public.instrumento (membro_id, classe, codigo) values (v_m, 'acao', 'PETR4') returning id into v_inst;
  insert into public.instrumento (membro_id, classe, codigo, indexador, percentual_indexador_pct, vencimento)
    values (v_m, 'cdb', 'CDB-X', 'cdi', 110, '2030-01-01') returning id into v_cdb;
  insert into public.operacao (membro_id, instrumento_id, importacao_id, tipo, data_operacao, quantidade, preco_unitario, origem, hash_linha)
    values (v_m, v_inst, v_imp, 'compra', '2026-03-02', 100, 10, 'csv', repeat('c', 64));
  insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, valor) values (v_m, v_cdb, 'aplicacao', '2026-03-02', 1000);
  insert into public.operacao (membro_id, instrumento_id, tipo, data_operacao, quantidade, preco_unitario)
    values (v_m, v_inst, 'venda', '2026-03-10', 40, 12);
  insert into public.preco_manual (membro_id, instrumento_id, data_preco, preco) values (v_m, v_inst, '2026-03-03', 11);
  insert into public.mapeamento_csv (membro_id, layout_hash, mapeamento) values (v_m, repeat('c', 64), '{"data":"Data"}');
end $$;`;
}

function linhasDoMembro(id) {
  if (!UUID.test(id)) throw new Error("id invalido");
  const r = psql(
    `select (select count(*) from public.operacao where membro_id='${id}') + (select count(*) from public.instrumento where membro_id='${id}')
          + (select count(*) from public.preco_manual where membro_id='${id}') + (select count(*) from public.importacao where membro_id='${id}')
          + (select count(*) from public.mapeamento_csv where membro_id='${id}') + (select count(*) from public.membro where id='${id}')
          + (select count(*) from auth.users where id='${id}');`,
  );
  return Number(r.stdout.trim());
}

function lerAmbiente() {
  const saida = execSync(ALVO.comandoStatus, {encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const json = JSON.parse(saida.slice(saida.indexOf("{")));
  const api = new URL(json.API_URL);
  if (!["127.0.0.1", "localhost"].includes(api.hostname)) throw new Error("recusado: a API do Supabase nao e local");
  if (!json.SERVICE_ROLE_KEY) throw new Error("chave de servico ausente: o Supabase local esta no ar?");
  return { api: api.origin, chave: json.SERVICE_ROLE_KEY };
}

export async function main(deps = {}) {
  const executar = deps.executar ?? executarReal;
  const log = deps.log ?? ((m) => console.log(m));
  const { endpoint } = assegurarBancoLocal({ env: process.env, container: CONTAINER, executar });
  log(`Docker: ${endpoint}; contêiner ${CONTAINER}.`);

  // 1. pgTAP como superusuario local
  const tap = psql(readFileSync(ARQUIVO_SQL, "utf8"), { executar });
  const r = resumirTap(tap.stdout);
  log(`pgTAP (SET ROLE supabase_auth_admin): ${r.ok}/${r.planejados} ok, ${r.falhas.length} falha(s).`);
  if (tap.status !== 0 || r.planejados === 0 || r.ok !== r.planejados || r.falhas.length > 0) {
    for (const f of r.falhas) log(`  ${f}`);
    throw new Error(`teste pgTAP falhou (psql status ${tap.status}): ${tap.stderr.split(/\r?\n/)[0] ?? ""}`.slice(0, 300));
  }

  // 2. HTTP real na API Admin do Auth local
  const { api, chave } = lerAmbiente();
  const cab = { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" };
  const criados = [];
  try {
    for (const [rotulo, comCarteira] of [["com carteira completa", true], ["sem carteira", false]]) {
      const email = `d01-${randomBytes(4).toString("hex")}@e2e.plutos.test`;
      const conv = await fetch(`${api}/auth/v1/invite`, { method: "POST", headers: cab, body: JSON.stringify({ email }), signal: AbortSignal.timeout(30000) });
      if (!conv.ok) throw new Error(`convite falhou: HTTP ${conv.status}`);
      const { id } = await conv.json();
      criados.push(id);
      if (comCarteira) {
        const s = psql(semearCarteira(id), { executar });
        if (s.status !== 0) throw new Error("semeadura da carteira falhou");
        if (linhasDoMembro(id) < 10) throw new Error("semeadura incompleta");
      }
      const del = await fetch(`${api}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: cab, signal: AbortSignal.timeout(30000) });
      log(`DELETE /auth/v1/admin/users/<id> (${rotulo}): HTTP ${del.status}`);
      if (del.status !== 200) throw new Error(`D-01: esperado HTTP 200, obtido ${del.status}`);
      const restante = linhasDoMembro(id);
      if (restante !== 0) throw new Error(`D-01: sobraram ${restante} linhas do membro apos a exclusao`);
      const de = await fetch(`${api}/auth/v1/admin/users/${id}`, { headers: cab, signal: AbortSignal.timeout(30000) });
      if (de.status !== 404) throw new Error(`usuario ainda existe na API (HTTP ${de.status})`);
      log(`  ${rotulo}: 0 linhas restantes; GET do usuario excluido = 404.`);
      criados.pop();
    }
  } finally {
    for (const id of criados) {
      if (UUID.test(id)) psql(`delete from auth.users where id = '${id}';`, { executar }); // limpeza local
    }
  }
  log("verificacao concluida: exclusao pela API Admin do Auth funciona.");
  return 0;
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
