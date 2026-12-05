// npm run coleta:tick - UMA entrada, sem horario embutido (CR-10). A cada execucao decide o que esta devido e roda so isso.
//   node jobs/tick.mjs [--dry-run] [--forcar]
//     --dry-run  mostra o que seria executado; nenhuma requisicao externa e nenhuma gravacao
//     --forcar   repassa --forcar aos coletores devidos (ignora backoff, disjuntor e cursor/hash; NAO ignora cota nem termos)
// Codigos de saida: 0 ok/nada a fazer, 1 algum job falhou, 2 configuracao ou ambiente inseguro, 3 banco indisponivel,
// 10 parcial (algum job terminou com avisos). Saida estruturada (JSON por linha), sem tickers nem segredos.
import { pathToFileURL } from "node:url";
import { calcularPendencias, lerEstado } from "./agenda.mjs";
import { JOBS, rodarJob } from "./jobs.mjs";
import { carregarConfig } from "./lib/config.mjs";
import { criarContexto } from "./lib/contexto.mjs";
import { abrirBanco } from "./lib/db.mjs";
import { ErroColeta, ErroConfig, SAIDA, descreverErro } from "./lib/erros.mjs";
import { carregarFonte, fecharOrfas, interruptorLigado, lerUniverso, versaoColetor } from "./lib/execucao.mjs";
import { criarLogger } from "./lib/logger.mjs";

const ORDEM = ["catalogo", "cotacoes", "canario", "historico", "indicadores", "tesouro", "fundos", "noticias-ipe", "noticias-gdelt"];

export function lerOpcoes(argv) {
  const o = { dryRun: false, forcar: false };
  for (const a of argv) {
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--forcar") o.forcar = true;
    else throw new ErroConfig(`argumento desconhecido: ${a}`);
  }
  return o;
}

export function codigoDeSaida(resultados) {
  if (resultados.some((r) => r.status === "falha")) return SAIDA.FALHA;
  if (resultados.some((r) => r.status === "parcial")) return SAIDA.PARCIAL;
  return SAIDA.OK;
}

/**
 * @param {{env?: object, argv?: string[], deps?: {abrirBanco?: Function, agora?: () => Date, criarContexto?: Function, sleep?: Function, logger?: any, config?: any, resolver?: Function, testes?: any, universo?: Function}}} p
 */
export async function tick({ env = process.env, argv = [], deps = {} } = {}) {
  let logger = deps.logger ?? criarLogger({ nivel: "info" });
  let config;
  let opcoes;
  try {
    opcoes = lerOpcoes(argv);
    config = deps.config ?? carregarConfig(env, { exigirBanco: true });
  } catch (e) {
    const msg = e instanceof ErroConfig ? e.message : descreverErro(e).codigo;
    logger.erro("config_invalida", { erro_codigo: "config_invalida", msg });
    return { saida: SAIDA.CONFIG, resultados: [] };
  }
  logger = deps.logger ?? criarLogger({ nivel: config.nivelLog, dadosDir: config.dadosDir });
  for (const s of [config.segredos.brapi, config.segredos.banco]) if (s) logger.registrarSegredo(s);
  if (config.banco?.password) logger.registrarSegredo(config.banco.password);

  if (interruptorLigado(config.dadosDir)) {
    logger.aviso("interruptor", { erro_codigo: "interruptor_parar" });
    return { saida: SAIDA.OK, resultados: [] };
  }
  const versao = versaoColetor();
  const agora = deps.agora ?? (() => new Date());
  let db;
  try {
    db = await (deps.abrirBanco ?? abrirBanco)(config.banco);
  } catch (e) {
    logger.erro("banco_indisponivel", { erro_codigo: e instanceof ErroColeta ? e.codigo : "banco_indisponivel" });
    return { saida: SAIDA.BANCO, resultados: [] };
  }
  const resultados = [];
  try {
    if (!opcoes.dryRun) await fecharOrfas(db);
    const universo = deps.universo ? await deps.universo() : await lerUniverso(db);
    const ctx = (deps.criarContexto ?? criarContexto)({ db, config, logger, versao, agora, sleep: deps.sleep, resolver: deps.resolver, testes: deps.testes, universo: async () => universo });
    const brapi = await carregarFonte(db, "brapi");
    const estado = await lerEstado(db, agora(), universo, brapi);
    const devidos = new Map(calcularPendencias(estado).map((p) => [p.job, p.motivo]));
    logger.info("pendencias", { pendentes: devidos.size, modo: opcoes.dryRun ? "plano" : "gravar", motivo: [...devidos.keys()].join(",") });
    if (opcoes.dryRun) return { saida: SAIDA.OK, resultados: [], pendencias: [...devidos.entries()].map(([job, motivo]) => ({ job, motivo })) };

    const fila = ORDEM.filter((j) => devidos.has(j));
    for (let i = 0; i < fila.length; i++) {
      const job = fila[i];
      const r = await rodarJob({ ctx, job, forcar: opcoes.forcar });
      resultados.push(r);
      // o canario disparou: a passada completa roda agora, nao daqui a 30 min
      if (job === "canario" && r.extra?.mudou && !devidos.has("cotacoes")) {
        devidos.set("cotacoes", "canario");
        fila.splice(i + 1, 0, "cotacoes");
      }
    }
    return { saida: codigoDeSaida(resultados), resultados };
  } catch (e) {
    logger.erro("tick_falhou", { erro_codigo: descreverErro(e).codigo });
    return { saida: e instanceof ErroColeta && e.codigo === "banco_indisponivel" ? SAIDA.BANCO : SAIDA.FALHA, resultados };
  } finally {
    await db.fechar();
  }
}

export { JOBS };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  tick({ argv: process.argv.slice(2) }).then(
    (r) => process.exit(r.saida),
    () => {
      console.error(JSON.stringify({ nivel: "erro", evento: "tick_inesperado" }));
      process.exit(SAIDA.FALHA);
    },
  );
}
