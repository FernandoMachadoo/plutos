// Comandos manuais de coleta (npm run coleta:brapi | series | tesouro | fundos | noticias | cotahist).
//   node jobs/cli.mjs <brapi|series|tesouro|fundos|noticias|cotahist> [opcoes]
//     --dry-run     plano apenas: nenhuma requisicao externa e nenhuma gravacao
//     --sem-gravar  baixa (se a fonte for aberta) e valida, sem gravar nos dados de mercado
//     --forcar      ignora backoff, disjuntor e cursor/hash (nao ignora cota, termos nem a chave do importador)
//     brapi:   --canario (so o ticker canario) | --historico (fechamentos) | --ticker XXXX9 (um ativo)
//     cotahist: --arquivo COTAHIST_A2025.ZIP  (arquivo em <PLUTOS_DADOS_DIR>/entrada, baixado por voce)
// Mesmos codigos de saida do tick (0 ok, 1 falha, 2 configuracao, 3 banco, 10 parcial).
import { pathToFileURL } from "node:url";
import { JOBS, rodarJob } from "./jobs.mjs";
import { carregarConfig } from "./lib/config.mjs";
import { criarContexto } from "./lib/contexto.mjs";
import { abrirBanco } from "./lib/db.mjs";
import { ErroColeta, ErroConfig, SAIDA, descreverErro } from "./lib/erros.mjs";
import { versaoColetor } from "./lib/execucao.mjs";
import { criarLogger } from "./lib/logger.mjs";
import { codigoDeSaida } from "./tick.mjs";

const COMANDOS = {
  brapi: ["cotacoes"],
  series: ["indicadores"],
  tesouro: ["tesouro"],
  fundos: ["fundos"],
  noticias: ["noticias-ipe", "noticias-gdelt"],
  cotahist: ["cotahist"],
};

export function lerArgumentos(argv) {
  const [comando, ...resto] = argv;
  if (!COMANDOS[comando]) throw new ErroConfig(`comando desconhecido; use: ${Object.keys(COMANDOS).join(", ")}`);
  const o = { comando, dryRun: false, semGravar: false, forcar: false, canario: false, historico: false, ticker: null, arquivo: null };
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i];
    if (a === "--dry-run") o.dryRun = true;
    else if (a === "--sem-gravar") o.semGravar = true;
    else if (a === "--forcar") o.forcar = true;
    else if (a === "--canario" && comando === "brapi") o.canario = true;
    else if (a === "--historico" && comando === "brapi") o.historico = true;
    else if (a === "--ticker" && comando === "brapi") o.ticker = resto[++i] ?? "";
    else if (a === "--arquivo" && comando === "cotahist") o.arquivo = resto[++i] ?? "";
    else throw new ErroConfig(`argumento desconhecido: ${a}`);
  }
  if (o.ticker !== null && !/^[A-Z]{4}[0-9]{1,2}$/.test(o.ticker)) throw new ErroConfig("--ticker invalido");
  if (o.canario && o.historico) throw new ErroConfig("--canario e --historico nao combinam");
  if (comando === "cotahist" && !o.arquivo) throw new ErroConfig("cotahist exige --arquivo NOME");
  return o;
}

export async function executarComando({ env = process.env, argv, deps = {} }) {
  let logger = deps.logger ?? criarLogger({ nivel: "info" });
  let o;
  let config;
  try {
    o = lerArgumentos(argv);
    config = deps.config ?? carregarConfig(env, { exigirBanco: true });
  } catch (e) {
    logger.erro("config_invalida", { erro_codigo: "config_invalida", msg: e instanceof ErroConfig ? e.message : descreverErro(e).codigo });
    return SAIDA.CONFIG;
  }
  logger = deps.logger ?? criarLogger({ nivel: config.nivelLog, dadosDir: config.dadosDir });
  for (const s of [config.segredos.brapi, config.segredos.banco]) if (s) logger.registrarSegredo(s);
  if (config.banco?.password) logger.registrarSegredo(config.banco.password);

  let db;
  try {
    db = await (deps.abrirBanco ?? abrirBanco)(config.banco);
  } catch {
    logger.erro("banco_indisponivel", { erro_codigo: "banco_indisponivel" });
    return SAIDA.BANCO;
  }
  try {
    const ctx = (deps.criarContexto ?? criarContexto)({ db, config, logger, versao: versaoColetor(), agora: deps.agora, sleep: deps.sleep, resolver: deps.resolver, testes: deps.testes });
    const modo = o.dryRun ? "plano" : o.semGravar ? "validar" : "gravar";
    let jobs = COMANDOS[o.comando];
    if (o.canario) jobs = ["canario"];
    if (o.historico) jobs = ["historico"];
    const resultados = [];
    for (const job of jobs) {
      if (!JOBS.includes(job)) continue;
      const opcoes = {};
      if (o.ticker) opcoes.apenas = [o.ticker];
      if (o.arquivo) opcoes.arquivo = o.arquivo;
      resultados.push(await rodarJob({ ctx, job, gatilho: "manual", modo, forcar: o.forcar, opcoes }));
    }
    return codigoDeSaida(resultados);
  } catch (e) {
    logger.erro("comando_falhou", { erro_codigo: descreverErro(e).codigo });
    return e instanceof ErroColeta && e.codigo === "banco_indisponivel" ? SAIDA.BANCO : SAIDA.FALHA;
  } finally {
    await db.fechar();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  executarComando({ argv: process.argv.slice(2) }).then(
    (c) => process.exit(c),
    () => {
      console.error(JSON.stringify({ nivel: "erro", evento: "comando_inesperado" }));
      process.exit(SAIDA.FALHA);
    },
  );
}
