import { describe, expect, it } from "vitest";
import { decidirRota, interpretarRespostaEstado, type SituacaoAcesso } from "@/modules/identidade/estado";

describe("decidirRota (decisao vem do estado do banco)", () => {
  const casos: Array<[string, SituacaoAcesso, string]> = [
    ["sem sessao vai para entrar", { tipo: "sem-sessao" }, "/entrar"],
    ["erro ao consultar o banco falha fechado, para entrar", { tipo: "erro" }, "/entrar"],
    ["autenticado sem linha de membro vai para acesso suspenso", { tipo: "sem-membro" }, "/acesso-suspenso"],
    ["inativo vai para acesso suspenso", { tipo: "membro", estado: { ativo: false, consentiu: true } }, "/acesso-suspenso"],
    [
      "inativo e sem consentimento: suspenso tem prioridade",
      { tipo: "membro", estado: { ativo: false, consentiu: false } },
      "/acesso-suspenso",
    ],
    ["ativo sem consentimento vai para consentimento", { tipo: "membro", estado: { ativo: true, consentiu: false } }, "/consentimento"],
    ["ativo com consentimento entra na area", { tipo: "membro", estado: { ativo: true, consentiu: true } }, "/"],
  ];

  it.each(casos)("%s", (_nome, situacao, esperado) => {
    expect(decidirRota(situacao)).toBe(esperado);
  });
});

describe("interpretarRespostaEstado (retorno da RPC meu_estado)", () => {
  it("aceita uma linha em array", () => {
    expect(interpretarRespostaEstado([{ ativo: true, consentiu: false }])).toEqual({
      tipo: "membro",
      estado: { ativo: true, consentiu: false },
    });
  });

  it("aceita objeto unico", () => {
    expect(interpretarRespostaEstado({ ativo: true, consentiu: true }).tipo).toBe("membro");
  });

  it("zero linhas significa sem membro", () => {
    expect(interpretarRespostaEstado([])).toEqual({ tipo: "sem-membro" });
  });

  it("mais de uma linha, null ou formato inesperado viram erro (falha fechada)", () => {
    expect(interpretarRespostaEstado([{ ativo: true, consentiu: true }, { ativo: true, consentiu: true }])).toEqual({
      tipo: "erro",
    });
    expect(interpretarRespostaEstado(null)).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado({ ativo: "true", consentiu: true })).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado([{ ativo: true }])).toEqual({ tipo: "erro" });
  });
});
