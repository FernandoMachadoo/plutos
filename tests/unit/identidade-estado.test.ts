import { describe, expect, it } from "vitest";
import { decidirRota, interpretarRespostaEstado, type SituacaoAcesso } from "@/modules/identidade/estado";
import { VERSAO_TERMO } from "@/modules/identidade/termo";

const T = VERSAO_TERMO;

describe("decidirRota (decisao vem do estado do banco)", () => {
  const casos: Array<[string, SituacaoAcesso, string]> = [
    ["sem sessao vai para entrar", { tipo: "sem-sessao" }, "/entrar"],
    ["erro ao consultar o banco falha fechado, para entrar", { tipo: "erro" }, "/entrar"],
    ["autenticado sem linha de membro vai para acesso suspenso", { tipo: "sem-membro" }, "/acesso-suspenso"],
    [
      "inativo vai para acesso suspenso",
      { tipo: "membro", estado: { ativo: false, consentiu: true, termo_vigente: T } },
      "/acesso-suspenso",
    ],
    [
      "inativo e sem consentimento: suspenso tem prioridade",
      { tipo: "membro", estado: { ativo: false, consentiu: false, termo_vigente: T } },
      "/acesso-suspenso",
    ],
    [
      "ativo sem consentimento da versao vigente vai para consentimento",
      { tipo: "membro", estado: { ativo: true, consentiu: false, termo_vigente: T } },
      "/consentimento",
    ],
    [
      "ativo com consentimento entra na area",
      { tipo: "membro", estado: { ativo: true, consentiu: true, termo_vigente: T } },
      "/",
    ],
    [
      "termo vigente no banco diferente do do app: consentimento pendente (falha fechada)",
      { tipo: "membro", estado: { ativo: true, consentiu: true, termo_vigente: T + "-outra" } },
      "/consentimento",
    ],
    [
      "termo divergente nao esconde acesso suspenso",
      { tipo: "membro", estado: { ativo: false, consentiu: true, termo_vigente: T + "-outra" } },
      "/acesso-suspenso",
    ],
  ];

  it.each(casos)("%s", (_nome, situacao, esperado) => {
    expect(decidirRota(situacao)).toBe(esperado);
  });
});

describe("interpretarRespostaEstado (retorno da RPC meu_estado)", () => {
  const linha = { ativo: true, consentiu: true, termo_vigente: T };

  it("aceita uma linha em array", () => {
    expect(interpretarRespostaEstado([{ ...linha, consentiu: false }])).toEqual({
      tipo: "membro",
      estado: { ativo: true, consentiu: false, termo_vigente: T },
    });
  });

  it("aceita objeto unico", () => {
    expect(interpretarRespostaEstado(linha).tipo).toBe("membro");
  });

  it("zero linhas significa sem membro", () => {
    expect(interpretarRespostaEstado([])).toEqual({ tipo: "sem-membro" });
  });

  it("mais de uma linha, null ou formato inesperado viram erro (falha fechada)", () => {
    expect(interpretarRespostaEstado([linha, linha])).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado(null)).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado({ ...linha, ativo: "true" })).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado([{ ativo: true }])).toEqual({ tipo: "erro" });
  });

  it("sem termo_vigente ou com tipo errado vira erro (falha fechada)", () => {
    expect(interpretarRespostaEstado([{ ativo: true, consentiu: true }])).toEqual({ tipo: "erro" });
    expect(interpretarRespostaEstado([{ ...linha, termo_vigente: 1 }])).toEqual({ tipo: "erro" });
  });

  it("termo divergente: interpreta como membro e a rota resultante e consentimento", () => {
    const s = interpretarRespostaEstado([{ ...linha, termo_vigente: T + "-outra" }]);
    expect(s.tipo).toBe("membro");
    expect(decidirRota(s)).toBe("/consentimento");
  });
});
