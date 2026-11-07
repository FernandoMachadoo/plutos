import { describe, expect, it } from "vitest";
import { MAX_IMPORTACOES_POR_MINUTO, consumirImportacao } from "@/modules/carteira/limite-importacao";
import { MSG_CARTEIRA } from "@/modules/carteira/mensagens";
import { LimitadorTentativas } from "@/modules/identidade/limitador";

describe("limite de importacao por membro (SEC-007)", () => {
  function novo() {
    const relogio = { t: 1_000_000 };
    const limitador = new LimitadorTentativas({ maximo: MAX_IMPORTACOES_POR_MINUTO, janelaMs: 60_000, agora: () => relogio.t });
    return { relogio, limitador };
  }

  it("permite ate o maximo na janela e recusa a execucao seguinte com mensagem clara", () => {
    const { limitador } = novo();
    for (let i = 0; i < MAX_IMPORTACOES_POR_MINUTO; i++) expect(consumirImportacao("u1", limitador)).toBeNull();
    expect(consumirImportacao("u1", limitador)).toBe(MSG_CARTEIRA.importacoesDemais);
    expect(MSG_CARTEIRA.importacoesDemais).toContain("Aguarde");
  });

  it("o limite e por membro e libera depois da janela", () => {
    const { limitador, relogio } = novo();
    for (let i = 0; i < MAX_IMPORTACOES_POR_MINUTO; i++) consumirImportacao("u1", limitador);
    expect(consumirImportacao("u1", limitador)).not.toBeNull();
    expect(consumirImportacao("u2", limitador)).toBeNull();
    relogio.t += 60_001;
    expect(consumirImportacao("u1", limitador)).toBeNull();
  });
});
