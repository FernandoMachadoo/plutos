// Contexto entregue aos coletores: banco, configuracao, logger, relogio, fabrica de clientes HTTP por fonte e o
// universo. Tudo injetavel nos testes (cliente com servidor falso, relogio fixo, sleep sem espera).
import { FONTES } from "../coletores/fontes.mjs";
import { criarClienteHttp, montarUserAgent, obterComRetentativa } from "./rede.mjs";
import { lerUniverso } from "./execucao.mjs";

/**
 * @param {{db: any, config: any, logger: any, versao: string, agora?: () => Date, sleep?: (ms: number) => Promise<void>,
 *          rand?: () => number, resolver?: Function, testes?: {portas: number[], ips: string[], bases: Record<string,string>},
 *          universo?: () => Promise<Array<{classe: string, codigo: string, origem: string}>>}} p
 */
export function criarContexto({ db, config, logger, versao, agora = () => new Date(), sleep, rand, resolver, testes, universo }) {
  const ua = montarUserAgent(versao.split("+")[0], config.contato);
  const dormir = sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const clientes = new Map();
  const cliente = (fonteId) => {
    const def = FONTES[fonteId];
    if (!def) throw new Error(`fonte sem catalogo: ${fonteId}`);
    if (!clientes.has(fonteId)) {
      clientes.set(
        fonteId,
        criarClienteHttp({
          hosts: testes ? ["127.0.0.1"] : def.hosts,
          userAgent: ua,
          resolver,
          tempos: def.tempos,
          permitirTestes: testes ? { portas: testes.portas, ips: testes.ips } : undefined,
          agora: () => agora().getTime(),
        }),
      );
    }
    return clientes.get(fonteId);
  };
  return {
    db,
    config,
    logger,
    versao,
    agora,
    sleep: dormir,
    /** GET seguro da fonte, com retentativa e `antes` (reserva de cota por tentativa). */
    async obter(fonteId, url, opcoes = {}, { antes, retry } = {}) {
      const def = FONTES[fonteId];
      return obterComRetentativa(
        cliente(fonteId),
        url,
        { maxBytes: def.maxBytes, tiposPermitidos: def.tipos, ...opcoes },
        { sleep: dormir, rand, antes, ...retry },
      );
    },
    /** URL base da fonte (nos testes aponta para o servidor falso). */
    base: (fonteId) => testes?.bases?.[fonteId] ?? FONTES[fonteId].base,
    universo: universo ?? (() => lerUniverso(db)),
  };
}
