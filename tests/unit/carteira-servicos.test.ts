import { describe, expect, it } from "vitest";
import { MSG_CARTEIRA, falhaDeRegistro, mensagemApagar, mensagemDesfazer, mensagemErroLinhaBanco, mensagemImportacao } from "@/modules/carteira/mensagens";
import { agruparPosicoes, lerOrdenacao, ordenar, totalDoResumo } from "@/modules/carteira/painel";
import {
  apagarLancamento,
  apagarPosicao,
  desfazerImportacao,
  entradaDoFormulario,
  lerDetalhe,
  lerPainel,
  lerValorRendaFixa,
  registrarLancamento,
  salvarPrecoManual,
} from "@/modules/carteira/servicos";
import { MSG } from "@/modules/identidade/mensagens";
import { criarSupabaseCarteiraFalso } from "./helpers/supabase-carteira-falso";

const HOJE = "2026-11-07";
const ID = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const ID2 = "4a1b2c3d-6e5f-4a7b-9c8d-0e1f2a3b4c5d";

const compra = { classe: "acao", tipo: "compra", codigo: "petr4", data: "02/01/2026", quantidade: "100", preco_unitario: "10,00" };

describe("mapeamento de erros por CODIGO (nunca por texto)", () => {
  it("RB001 vira mensagem no campo quantidade", () => {
    expect(falhaDeRegistro({ code: "RB001", message: "qualquer coisa" })).toEqual({ campos: { quantidade: MSG_CARTEIRA.vendaAcima } });
  });

  it("RB002 usa details codigo:campo; campo desconhecido cai na mensagem geral", () => {
    expect(falhaDeRegistro({ code: "RB002", details: "formato_invalido:taxas" }).campos).toEqual({ taxas: MSG_CARTEIRA.regra });
    expect(falhaDeRegistro({ code: "RB002", details: "termos_divergentes:codigo" }).campos).toEqual({ codigo: MSG_CARTEIRA.termos });
    expect(falhaDeRegistro({ code: "RB002", details: "violacao_regra:operacao_valores_ck" })).toEqual({ erro: MSG_CARTEIRA.regra });
    expect(falhaDeRegistro({ code: "RB002", details: null })).toEqual({ erro: MSG_CARTEIRA.regra });
  });

  it("os demais codigos", () => {
    expect(falhaDeRegistro({ code: "42501" })).toEqual({ erro: MSG_CARTEIRA.acesso });
    expect(falhaDeRegistro({ code: "28000" })).toEqual({ erro: MSG.sessaoExpirada });
    expect(falhaDeRegistro({ code: "23505" }).campos).toEqual({ codigo: MSG_CARTEIRA.duplicado });
    expect(falhaDeRegistro({ code: "23514" })).toEqual({ erro: MSG_CARTEIRA.regra });
    expect(falhaDeRegistro({ message: "TypeError: fetch failed" })).toEqual({ erro: MSG.semConexao });
    expect(falhaDeRegistro({ code: "XX000", message: "RB001" })).toEqual({ erro: MSG.erroServidor });
  });

  it("apagar, desfazer e importar", () => {
    expect(mensagemApagar({ code: "RB001" })).toBe(MSG_CARTEIRA.apagarSustenta);
    expect(mensagemApagar({ code: "XX" })).toBe(MSG.erroServidor);
    expect(mensagemDesfazer({ code: "RB001" })).toBe(MSG_CARTEIRA.desfazerSustenta);
    expect(mensagemDesfazer({ code: "RB004" })).toBe(MSG_CARTEIRA.loteNaoEncontrado);
    expect(mensagemImportacao({ code: "RB003" })).toBe(MSG_CARTEIRA.loteInvalido);
    expect(mensagemErroLinhaBanco({ codigo: "venda_acima_da_quantidade", campo: "quantidade" })).toEqual({ campo: "quantidade", mensagem: MSG_CARTEIRA.vendaAcima });
    expect(mensagemErroLinhaBanco({ codigo: "campo_desconhecido", campo: "cpf" }).mensagem).not.toContain("cpf");
  });
});

describe("entradaDoFormulario", () => {
  it("so deixa passar campos conhecidos (nunca CPF, conta ou senha)", () => {
    const dados: Record<string, string> = { ...compra, cpf: "123", senha_corretora: "x", conta: "9" };
    const e = entradaDoFormulario((n) => dados[n]);
    expect(Object.keys(e).sort()).toEqual(["classe", "codigo", "data", "preco_unitario", "quantidade", "tipo"]);
  });

  it("Tesouro: operacao e modo viram o tipo", () => {
    const base: Record<string, string> = { classe: "tesouro", codigo: "T", data: "x", valor: "10", quantidade: "1", preco_unitario: "2" };
    expect(entradaDoFormulario((n) => ({ ...base, operacao: "aplicar", modo: "valor" })[n])).toMatchObject({ tipo: "aplicacao", valor: "10" });
    expect(entradaDoFormulario((n) => ({ ...base, operacao: "resgatar", modo: "valor" })[n]).quantidade).toBeUndefined();
    expect(entradaDoFormulario((n) => ({ ...base, operacao: "aplicar", modo: "quantidade" })[n])).toMatchObject({ tipo: "compra", quantidade: "1" });
    expect(entradaDoFormulario((n) => ({ ...base, operacao: "resgatar", modo: "quantidade" })[n]).tipo).toBe("venda");
    expect(entradaDoFormulario((n) => ({ ...base, operacao: "resgatar", modo: "quantidade" })[n]).valor).toBeUndefined();
  });
});

describe("registrarLancamento", () => {
  it("valida antes de chamar o banco e preserva o digitado", async () => {
    const f = criarSupabaseCarteiraFalso();
    const r = await registrarLancamento(f.cliente, { ...compra, quantidade: "0" }, HOJE);
    expect(r).toMatchObject({ ok: false, campos: { quantidade: expect.any(String) }, valores: { codigo: "petr4" } });
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("envia a linha normalizada, com decimais como string, a registrar_operacao", async () => {
    const f = criarSupabaseCarteiraFalso({ rpc: { registrar_operacao: () => ({ data: ID }) } });
    const r = await registrarLancamento(f.cliente, { ...compra, taxas: "4,90" }, HOJE);
    expect(r).toEqual({ ok: true });
    expect(f.chamadasRpc).toEqual([
      { nome: "registrar_operacao", args: { p_linha: { classe: "acao", codigo: "PETR4", tipo: "compra", data: "2026-01-02", quantidade: "100", preco_unitario: "10", taxas: "4.9" } } },
    ]);
  });

  it("venda acima da quantidade (RB001) volta no campo quantidade", async () => {
    const f = criarSupabaseCarteiraFalso({ rpc: { registrar_operacao: () => ({ error: { code: "RB001", message: "x" } }) } });
    const r = await registrarLancamento(f.cliente, { ...compra, tipo: "venda" }, HOJE);
    expect(r).toMatchObject({ ok: false, campos: { quantidade: MSG_CARTEIRA.vendaAcima }, valores: { tipo: "venda" } });
  });
});

describe("salvarPrecoManual (upsert em dois passos)", () => {
  it("insere quando nao existe preco naquela data", async () => {
    const f = criarSupabaseCarteiraFalso({ tabelas: { preco_manual: { select: { data: null } } } });
    const r = await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "05/11/2026", preco: "38,52" }, HOJE);
    expect(r).toEqual({ ok: true });
    const ins = f.consultas.find((c) => c.op === "insert");
    expect(ins?.payload).toEqual({ membro_id: f.userId, instrumento_id: ID, data_preco: "2026-11-05", preco: "38.52" });
  });

  it("atualiza o preco quando a data ja existe", async () => {
    const f = criarSupabaseCarteiraFalso({ tabelas: { preco_manual: { select: { data: { id: ID2 } } } } });
    const r = await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "2026-11-05", preco: "40" }, HOJE);
    expect(r).toEqual({ ok: true });
    expect(f.consultas.some((c) => c.op === "insert")).toBe(false);
    const upd = f.consultas.find((c) => c.op === "update");
    expect(upd?.payload).toEqual({ preco: "40" });
    expect(upd?.filtros).toContainEqual(["data_preco", "2026-11-05"]);
  });

  it("em corrida (23505 no insert) tenta atualizar", async () => {
    const f = criarSupabaseCarteiraFalso({ tabelas: { preco_manual: { insert: { error: { code: "23505" } } } } });
    expect(await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "2026-11-05", preco: "1" }, HOJE)).toEqual({ ok: true });
    expect(f.consultas.map((c) => c.op)).toEqual(["select", "insert", "update"]);
  });

  it("valida data futura, preco negativo e id invalido", async () => {
    const f = criarSupabaseCarteiraFalso();
    expect(await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "2026-12-01", preco: "1" }, HOJE)).toMatchObject({ ok: false, campos: { data: "A data não pode ser futura." } });
    expect(await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "2026-11-01", preco: "-1" }, HOJE)).toMatchObject({ ok: false, campos: { preco: expect.any(String) } });
    expect(await salvarPrecoManual(f.cliente, { instrumento_id: "x", data: "2026-11-01", preco: "1" }, HOJE)).toMatchObject({ ok: false, erro: MSG.erroServidor });
    expect(f.consultas).toHaveLength(0);
  });

  it("preco manual em renda fixa (RB002) vira erro no campo preco", async () => {
    const f = criarSupabaseCarteiraFalso({ tabelas: { preco_manual: { insert: { error: { code: "RB002" } } } } });
    const r = await salvarPrecoManual(f.cliente, { instrumento_id: ID, data: "2026-11-01", preco: "1" }, HOJE);
    expect(r).toMatchObject({ ok: false, campos: { preco: expect.stringContaining("renda fixa") } });
  });
});

describe("exclusoes e desfazer", () => {
  it("apaga lancamento; sem linha afetada diz que nao encontrou; RB001 explica", async () => {
    const ok = criarSupabaseCarteiraFalso({ tabelas: { operacao: { delete: { data: [{ id: ID }] } } } });
    expect(await apagarLancamento(ok.cliente, ID)).toEqual({ ok: true });
    expect(ok.consultas[0]?.filtros).toEqual([["id", ID]]);

    const vazio = criarSupabaseCarteiraFalso({ tabelas: { operacao: { delete: { data: [] } } } });
    expect(await apagarLancamento(vazio.cliente, ID)).toMatchObject({ ok: false });

    const rb = criarSupabaseCarteiraFalso({ tabelas: { operacao: { delete: { error: { code: "RB001" } } } } });
    expect(await apagarLancamento(rb.cliente, ID)).toEqual({ ok: false, erro: MSG_CARTEIRA.apagarSustenta });

    expect(await apagarLancamento(ok.cliente, "nao-uuid")).toMatchObject({ ok: false });
    const pos = criarSupabaseCarteiraFalso({ tabelas: { instrumento: { delete: { data: [{ id: ID }] } } } });
    expect(await apagarPosicao(pos.cliente, ID)).toEqual({ ok: true });
  });

  it("desfazer importacao: sucesso, RB001 e RB004", async () => {
    const ok = criarSupabaseCarteiraFalso({ rpc: { desfazer_importacao: () => ({ data: 9 }) } });
    expect(await desfazerImportacao(ok.cliente, ID)).toEqual({ ok: true, apagadas: 9 });
    expect(ok.chamadasRpc[0]).toEqual({ nome: "desfazer_importacao", args: { p_importacao_id: ID } });
    const rb = criarSupabaseCarteiraFalso({ rpc: { desfazer_importacao: () => ({ error: { code: "RB001" } }) } });
    expect(await desfazerImportacao(rb.cliente, ID)).toEqual({ ok: false, erro: MSG_CARTEIRA.desfazerSustenta });
    const nf = criarSupabaseCarteiraFalso({ rpc: { desfazer_importacao: () => ({ error: { code: "RB004" } }) } });
    expect(await desfazerImportacao(nf.cliente, ID)).toEqual({ ok: false, erro: MSG_CARTEIRA.loteNaoEncontrado });
  });
});

const posicao = (extra: Record<string, unknown>) => ({
  instrumento_id: ID, classe: "acao", codigo: "PETR4", nome: null, quantidade: 150, preco_medio: 11, custo: 1650,
  resultado_realizado: 0, valor_atual: 1800, resultado: 150, resultado_pct: 9.0909, fonte_valor: "preco_manual",
  data_valor: "2026-11-05", desatualizada: false, estimativa: false, vencido: false, encerrada: false, ...extra,
});
const resumo = (extra: Record<string, unknown>) => ({
  classe: "acao", total: false, n_posicoes: 1, n_sem_valor: 0, n_desatualizadas: 0, custo: 1650, custo_com_valor: 1650,
  valor_atual: 1800, resultado: 150, resultado_realizado: 0, ...extra,
});

describe("leituras", () => {
  it("lerPainel converte numeric em texto e chama as duas RPCs", async () => {
    const f = criarSupabaseCarteiraFalso({
      rpc: {
        resumo_carteira: () => ({ data: [resumo({}), resumo({ classe: null, total: true, valor_atual: 0.3 })] }),
        posicoes_carteira: () => ({ data: [posicao({})] }),
      },
    });
    const r = await lerPainel(f.cliente);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.painel.resumo[1]?.valor_atual).toBe("0.3");
    expect(r.painel.posicoes[0]?.valor_atual).toBe("1800");
    expect(f.chamadasRpc.map((c) => c.nome).sort()).toEqual(["posicoes_carteira", "resumo_carteira"]);
  });

  it("lerPainel falha fechado com erro do banco ou forma inesperada", async () => {
    const erro = criarSupabaseCarteiraFalso({ rpc: { resumo_carteira: () => ({ error: { code: "42501" } }), posicoes_carteira: () => ({ data: [] }) } });
    expect(await lerPainel(erro.cliente)).toEqual({ ok: false });
    const forma = criarSupabaseCarteiraFalso({ rpc: { resumo_carteira: () => ({ data: [{ lixo: 1 }] }), posicoes_carteira: () => ({ data: [] }) } });
    expect(await lerPainel(forma.cliente)).toEqual({ ok: false });
  });

  it("lerDetalhe: id invalido e instrumento inexistente (ou de outro membro) = nao encontrado", async () => {
    const f = criarSupabaseCarteiraFalso({ rpc: { posicoes_carteira: () => ({ data: [] }) } });
    expect(await lerDetalhe(f.cliente, "xyz")).toEqual({ ok: false, motivo: "nao-encontrado" });
    expect(await lerDetalhe(f.cliente, ID)).toEqual({ ok: false, motivo: "nao-encontrado" });
  });

  it("SEC-008: lerDetalhe pede o total exato e devolve totalOperacoes quando o servidor corta a lista", async () => {
    const instrumento = { id: ID, classe: "acao", codigo: "PETR4", nome: null, emissor: null, indexador: null, percentual_indexador_pct: null, taxa_aa_pct: null, vencimento: null };
    const op = { id: ID2, tipo: "compra", data_operacao: "2026-01-02", quantidade: 1, preco_unitario: 1, valor: null, taxas: 0, corretora: null, origem: "manual", importacao_id: null };
    const f = criarSupabaseCarteiraFalso({
      rpc: { posicoes_carteira: () => ({ data: [] }) },
      tabelas: {
        instrumento: { select: { data: instrumento } },
        operacao: { select: { data: [op], count: 1500 } },
        preco_manual: { select: { data: [] } },
      },
    });
    const r = await lerDetalhe(f.cliente, ID);
    expect(r.ok && r.detalhe.operacoes.length).toBe(1);
    expect(r.ok && r.detalhe.totalOperacoes).toBe(1500);

    const sem = criarSupabaseCarteiraFalso({
      rpc: { posicoes_carteira: () => ({ data: [] }) },
      tabelas: { instrumento: { select: { data: instrumento } }, operacao: { select: { data: [op] } }, preco_manual: { select: { data: [] } } },
    });
    const r2 = await lerDetalhe(sem.cliente, ID);
    expect(r2.ok && r2.detalhe.totalOperacoes).toBe(1);
  });

  it("lerValorRendaFixa devolve a primeira linha ou null", async () => {
    const linha = { valor_bruto: 10027.53, principal_liquido: 10000, data_calculo: "2026-03-09", vencido: false, estimativa: false, dados_ate: "2026-03-09", indexador: "cdi", percentual_indexador_pct: 110, taxa_aa_pct: null, vencimento: "2028-01-01" };
    const f = criarSupabaseCarteiraFalso({ rpc: { valor_renda_fixa: () => ({ data: [linha] }) } });
    expect((await lerValorRendaFixa(f.cliente, ID))?.valor_bruto).toBe("10027.53");
    const vazio = criarSupabaseCarteiraFalso({ rpc: { valor_renda_fixa: () => ({ data: [] }) } });
    expect(await lerValorRendaFixa(vazio.cliente, ID)).toBeNull();
  });
});

describe("ordenacao e agrupamento do painel", () => {
  const dados = {
    resumo: [resumo({}), resumo({ classe: "fii", valor_atual: 500 }), resumo({ classe: null, total: true, valor_atual: 2300 })],
    posicoes: [
      posicao({ instrumento_id: ID, codigo: "VALE3", valor_atual: 100 }),
      posicao({ instrumento_id: ID2, codigo: "ITUB4", valor_atual: null, resultado: null }),
      posicao({ instrumento_id: "5b2c3d4e-7f60-4b8c-8d9e-1f2a3b4c5d6e", codigo: "PETR4", valor_atual: 1800 }),
      posicao({ instrumento_id: "6c3d4e5f-8071-4c9d-9eaf-2a3b4c5d6e7f", codigo: "OLD4", encerrada: true, fonte_valor: "encerrada" }),
      posicao({ instrumento_id: "7d4e5f60-9182-4dae-8fb0-3b4c5d6e7f80", codigo: "HGLG11", classe: "fii", valor_atual: 500 }),
    ],
  };

  async function carregar() {
    const f = criarSupabaseCarteiraFalso({ rpc: { resumo_carteira: () => ({ data: dados.resumo }), posicoes_carteira: () => ({ data: dados.posicoes }) } });
    const r = await lerPainel(f.cliente);
    if (!r.ok) throw new Error("painel");
    return r.painel;
  }

  it("agrupa por classe com subtotal do servidor e separa encerradas", async () => {
    const p = await carregar();
    const { grupos, encerradas } = agruparPosicoes(p.posicoes, p.resumo, "ativo", "asc");
    expect(grupos.map((g) => g.classe)).toEqual(["acao", "fii"]);
    expect(grupos[0]?.resumo?.valor_atual).toBe("1800");
    expect(grupos[0]?.posicoes.map((x) => x.codigo)).toEqual(["ITUB4", "PETR4", "VALE3"]);
    expect(encerradas.map((x) => x.codigo)).toEqual(["OLD4"]);
    expect(totalDoResumo(p.resumo)?.valor_atual).toBe("2300");
  });

  it("ordena por valor (sem valor por ultimo) e por direcao", async () => {
    const p = await carregar();
    expect(ordenar(p.posicoes.filter((x) => x.classe === "acao" && !x.encerrada), "valor", "desc").map((x) => x.codigo)).toEqual(["PETR4", "VALE3", "ITUB4"]);
    expect(ordenar(p.posicoes.filter((x) => x.classe === "acao" && !x.encerrada), "valor", "asc").map((x) => x.codigo)).toEqual(["VALE3", "PETR4", "ITUB4"]);
    expect(lerOrdenacao("valor", "desc")).toEqual({ ordem: "valor", dir: "desc" });
    expect(lerOrdenacao("<script>", "x")).toEqual({ ordem: "ativo", dir: "asc" });
  });
});
