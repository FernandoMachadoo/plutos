// Alvo do Supabase LOCAL usado por testes e scripts de apoio. UNICO lugar onde ficam nomes e portas.
// Sem nenhuma variavel definida vale o stack padrao do repositorio (supabase/config.toml, projeto "plutos").
// Para apontar para outro stack LOCAL (ex.: um stack descartavel de QA com outras portas):
//   PLUTOS_TESTE_PROJETO     id do projeto Supabase; o conteiner do banco e supabase_db_<projeto>   (padrao plutos)
//   PLUTOS_TESTE_PORTA_API   porta da API (Kong)                                                    (padrao 54321)
//   PLUTOS_TESTE_PORTA_DB    porta do Postgres                                                      (padrao 54322)
//   PLUTOS_TESTE_PORTA_MAIL  porta do Mailpit                                                       (padrao 54324)
//   PLUTOS_TESTE_PORTA_APP   porta do app no E2E (o site_url do stack precisa combinar)             (padrao 3000)
//   PLUTOS_SUPABASE_WORKDIR  pasta que contem supabase/config.toml desse stack (para `supabase status`)
// O host NAO e configuravel: e sempre 127.0.0.1. Nada aqui aponta para fora da maquina.

const HOST = "127.0.0.1";

export const PADRAO = Object.freeze({ projeto: "plutos", portaApi: 54321, portaDb: 54322, portaMail: 54324, portaApp: 3000 });

function porta(env, nome, padrao) {
  const texto = String(env[nome] ?? "").trim();
  if (!texto) return padrao;
  const n = Number(texto);
  if (!/^\d{1,5}$/.test(texto) || n < 1 || n > 65535) throw new Error(`${nome} deve ser uma porta entre 1 e 65535`);
  return n;
}

/** Le e valida o alvo local a partir do ambiente. Lanca Error em valor invalido (falha fechada). */
export function alvoLocal(env = process.env) {
  const projeto = String(env.PLUTOS_TESTE_PROJETO ?? "").trim() || PADRAO.projeto;
  if (!/^[a-z0-9_-]{1,40}$/.test(projeto)) throw new Error("PLUTOS_TESTE_PROJETO invalido (use a-z, 0-9, _ e -)");
  const workdir = String(env.PLUTOS_SUPABASE_WORKDIR ?? "").trim() || null;
  // vai entre aspas numa linha de comando: recusa o que o shell interpretaria
  if (workdir && /["'`$%!&|<>^;\r\n]/.test(workdir)) throw new Error("PLUTOS_SUPABASE_WORKDIR com caractere nao permitido");
  const portaApi = porta(env, "PLUTOS_TESTE_PORTA_API", PADRAO.portaApi);
  const portaDb = porta(env, "PLUTOS_TESTE_PORTA_DB", PADRAO.portaDb);
  const portaMail = porta(env, "PLUTOS_TESTE_PORTA_MAIL", PADRAO.portaMail);
  const portaApp = porta(env, "PLUTOS_TESTE_PORTA_APP", PADRAO.portaApp);
  return Object.freeze({
    projeto,
    workdir,
    host: HOST,
    portaApi,
    portaDb,
    portaMail,
    portaApp,
    containerDb: `supabase_db_${projeto}`,
    urlApi: `http://${HOST}:${portaApi}`,
    urlMailpit: `http://${HOST}:${portaMail}/api/v1`,
    urlApp: `http://${HOST}:${portaApp}`,
    comandoStatus: `npx supabase status -o json${workdir ? ` --workdir "${workdir}"` : ""}`,
    padrao: projeto === PADRAO.projeto && portaApi === PADRAO.portaApi && !workdir,
  });
}
