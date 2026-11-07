import { describe, expect, it } from "vitest";
import { LIMITE_BYTES, LIMITE_COLUNAS, LIMITE_NOME_COLUNA } from "@/domain/carteira/csv";
import { modeloCsv } from "@/domain/carteira/importacao";
import { analisarArquivo, gerarPrevia, validarArquivo, type OpcoesPrevia } from "@/modules/carteira/importacao";
import { MSG_CARTEIRA } from "@/modules/carteira/mensagens";
import { criarSupabaseCarteiraFalso, type ConfigCarteiraFalso } from "./helpers/supabase-carteira-falso";

const HOJE = "2026-11-07";
const LOTE = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const bytes = (t: string) => new TextEncoder().encode(t);
const opcoes = (extra: Partial<OpcoesPrevia> = {}): OpcoesPrevia => ({ confirmar: false, excluidas: [], salvarMapeamento: false, userId: "u1", hoje: HOJE, ...extra });

const CAB = "data;tipo;classe;codigo;quantidade;preco_unitario;valor;taxas";
const MODELO = { data: "data", tipo: "tipo", classe: "classe", codigo: "codigo", quantidade: "quantidade", preco_unitario: "preco_unitario", valor: "valor", taxas: "taxas" };

function banco(extra: Partial<NonNullable<ConfigCarteiraFalso["rpc"]>> = {}) {
  return criarSupabaseCarteiraFalso({
    rpc: {
      importar_operacoes: (args) => {
        const a = args as { p_linhas: unknown[]; p_confirmar: boolean };
        return { data: { confirmada: a.p_confirmar, importacao_id: a.p_confirmar ? LOTE : null, novas: a.p_linhas.length, existentes: 0, erros: [] } };
      },
      ...extra,
    },
  });
}

type ArgsImportar = { p_hash_arquivo: string; p_linhas: Record<string, unknown>[]; p_confirmar: boolean; p_ignoradas: number };
const argsImportar = (f: ReturnType<typeof banco>) => f.chamadasRpc.find((c) => c.nome === "importar_operacoes")?.args as ArgsImportar;

describe("validarArquivo", () => {
  it("recusa vazio, acima de 1 MB e extensao trocada antes de ler", () => {
    expect(validarArquivo("a.csv", 0)).toBe(MSG_CARTEIRA.nadaEncontrado);
    expect(validarArquivo("a.csv", LIMITE_BYTES + 1)).toBe(MSG_CARTEIRA.arquivoGrande);
    expect(validarArquivo("a.xlsx", 10)).toContain("CSV");
    expect(validarArquivo("A.CSV", LIMITE_BYTES)).toBeNull();
  });
});

describe("analisarArquivo", () => {
  it("reconhece o modelo PLUTOS sem mapeamento manual (H-07.2) e descarta colunas privadas (H-06.3)", async () => {
    const f = criarSupabaseCarteiraFalso();
    const r = await analisarArquivo(f.cliente, bytes(`${CAB};CPF;Conta\n2026-01-02;compra;acao;PETR4;10;5;;;123.456.789-00;555-1\n`), "a.csv");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.faltando).toEqual([]);
    expect(r.privadas).toEqual(["CPF", "Conta"]);
    expect(r.colunas.map((c) => c.original)).not.toContain("CPF");
    // O conteudo das colunas privadas nunca volta, nem como amostra.
    expect(JSON.stringify(r)).not.toContain("123.456.789-00");
    expect(JSON.stringify(r)).not.toContain("555-1");
    expect(r.origemMapeamento).toBe("automatico");
  });

  it("pede mapeamento quando o cabecalho e outro e reaplica o mapeamento salvo do layout", async () => {
    const arquivo = bytes("Dia;Operação;Papel;Ativo;Qtd\n02/01/2026;compra;acao;PETR4;10\n");
    const sem = criarSupabaseCarteiraFalso();
    const r1 = await analisarArquivo(sem.cliente, arquivo, "a.csv");
    expect(r1.ok && r1.faltando).toEqual(["data", "tipo", "classe", "codigo"]);

    const salvo = criarSupabaseCarteiraFalso({
      tabelas: { mapeamento_csv: { select: { data: { mapeamento: { data: "dia", tipo: "operacao", classe: "papel", codigo: "ativo", quantidade: "qtd", cpf: "x" } } } } },
    });
    const r2 = await analisarArquivo(salvo.cliente, arquivo, "a.csv");
    expect(r2.ok && r2.faltando).toEqual([]);
    expect(r2.ok && r2.origemMapeamento).toBe("salvo");
    expect(r2.ok && r2.mapeamento).toEqual({ data: "dia", tipo: "operacao", classe: "papel", codigo: "ativo", quantidade: "qtd" });
  });

  it("recusa binario, vazio e acima de 2.000 linhas", async () => {
    const f = criarSupabaseCarteiraFalso();
    expect(await analisarArquivo(f.cliente, new Uint8Array([0x50, 0x4b, 0, 0]), "a.csv")).toEqual({ ok: false, erro: MSG_CARTEIRA.arquivoIlegivel });
    expect(await analisarArquivo(f.cliente, bytes(`${CAB}\n\n`), "a.csv")).toEqual({ ok: false, erro: MSG_CARTEIRA.nadaEncontrado });
    const linhas = Array.from({ length: 2001 }, () => "2026-01-02;compra;acao;PETR4;1;1;;").join("\n");
    expect(await analisarArquivo(f.cliente, bytes(`${CAB}\n${linhas}`), "a.csv")).toEqual({ ok: false, erro: MSG_CARTEIRA.linhasDemais });
    const ok2000 = Array.from({ length: 2000 }, () => "2026-01-02;compra;acao;PETR4;1;1;;").join("\n");
    expect((await analisarArquivo(f.cliente, bytes(`${CAB}\n${ok2000}`), "a.csv")).ok).toBe(true);
  });

  it("SEC-002: limita as colunas do cabecalho (50), ignorando as vazias do fim", async () => {
    const f = criarSupabaseCarteiraFalso();
    const cabecalho = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`).join(";");
    const linhaDados = (n: number) => Array.from({ length: n }, () => "x").join(";");

    const no50 = await analisarArquivo(f.cliente, bytes(`${cabecalho(LIMITE_COLUNAS)}\n${linhaDados(LIMITE_COLUNAS)}\n`), "a.csv");
    expect(no50.ok && no50.colunas.length).toBe(50);
    expect(await analisarArquivo(f.cliente, bytes(`${cabecalho(LIMITE_COLUNAS + 1)}\n${linhaDados(LIMITE_COLUNAS + 1)}\n`), "a.csv")).toEqual({
      ok: false,
      erro: MSG_CARTEIRA.colunasDemais,
    });

    // Colunas vazias no fim (sobra de exportacao do Excel) nao contam.
    const comSobra = await analisarArquivo(f.cliente, bytes(`${cabecalho(3)}${";".repeat(200)}\n1;2;3\n`), "a.csv");
    expect(comSobra.ok && comSobra.colunas.length).toBe(3);
  });

  it("SEC-002: 1 MB de separadores nao amplifica a resposta", async () => {
    const f = criarSupabaseCarteiraFalso();
    // Quase 1 MB de virgulas depois de um unico nome: a resposta tem 1 coluna, nao centenas de milhares.
    const soVirgulas = await analisarArquivo(f.cliente, bytes(`a${",".repeat(LIMITE_BYTES - 100)}\nx\n`), "a.csv");
    expect(soVirgulas.ok && soVirgulas.colunas.length).toBe(1);
    // Centenas de milhares de nomes nao vazios: recusado, sem montar a lista.
    const muitos = await analisarArquivo(f.cliente, bytes(`${"a,".repeat(LIMITE_BYTES / 2 - 10)}a\nx\n`), "a.csv");
    expect(muitos).toEqual({ ok: false, erro: MSG_CARTEIRA.colunasDemais });
  });

  it("SEC-002: nome de coluna gigante e truncado antes de voltar ao navegador", async () => {
    const f = criarSupabaseCarteiraFalso();
    const r = await analisarArquivo(f.cliente, bytes(`${"n".repeat(5000)};tipo\n1;2\n`), "a.csv");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.colunas[0]?.original.length).toBe(LIMITE_NOME_COLUNA);
  });

  it("aspas abertas e acusada com a linha", async () => {
    const f = criarSupabaseCarteiraFalso();
    const r = await analisarArquivo(f.cliente, bytes(`${CAB}\n2026-01-02;"compra;acao\n`), "a.csv");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toContain("linha 2");
  });
});

describe("gerarPrevia", () => {
  it("monta a linha enviada ao banco so com as chaves permitidas, com hash_linha e numero da linha (Windows-1252, virgula decimal)", async () => {
    const f = banco();
    // "Operação" nao esta no modelo; o cabecalho e o do modelo, e o corpo tem ç em Windows-1252.
    const texto = `${CAB};corretora\n02/01/2026;compra;acao;petr4;100;35,20;;4,90;Corretora Nação\n`;
    const bytes1252 = new Uint8Array([...texto].map((c) => c.charCodeAt(0) & 0xff));
    const r = await gerarPrevia(f.cliente, bytes1252, "a.csv", { ...MODELO, corretora: "corretora" }, opcoes());
    expect(r.ok).toBe(true);
    const a = argsImportar(f);
    expect(a.p_confirmar).toBe(false);
    expect(a.p_hash_arquivo).toMatch(/^[0-9a-f]{64}$/);
    expect(a.p_linhas).toHaveLength(1);
    const linha = a.p_linhas[0] as Record<string, unknown>;
    expect(linha).toMatchObject({ linha: 2, classe: "acao", codigo: "PETR4", tipo: "compra", data: "2026-01-02", quantidade: "100", preco_unitario: "35.2", taxas: "4.9", corretora: "Corretora Nação" });
    expect(String(linha.hash_linha)).toMatch(/^[0-9a-f]{64}$/);
    const permitidas = ["linha", "classe", "codigo", "nome", "tipo", "data", "quantidade", "preco_unitario", "valor", "taxas", "corretora", "emissor", "indexador", "percentual_indexador", "taxa", "vencimento", "hash_linha"];
    expect(Object.keys(linha).every((k) => permitidas.includes(k))).toBe(true);
  });

  it("o modelo PLUTOS e reconhecido 100% e sem erros (H-07.2)", async () => {
    const f = banco();
    const r = await gerarPrevia(f.cliente, bytes(modeloCsv()), "modelo.csv", { data: "data", tipo: "tipo", classe: "classe", codigo: "codigo", quantidade: "quantidade", preco_unitario: "preco_unitario", valor: "valor", taxas: "taxas", corretora: "corretora", nome: "nome", emissor: "emissor", indexador: "indexador", percentual_indexador: "percentual_indexador", taxa: "taxa", vencimento: "vencimento", moeda: "moeda" }, opcoes({ hoje: "2026-11-07" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contagem).toMatchObject({ lidas: 11, prontas: 11, comErro: 0 });
    expect(argsImportar(f).p_linhas).toHaveLength(11);
  });

  it("separa prontas, erros por linha (com numero do arquivo e motivo) e ignoradas; erros e ignoradas nao vao ao banco", async () => {
    const f = banco();
    const csv = [
      CAB,
      "2026-01-02;compra;acao;PETR4;10;5;;", // 2 pronta
      "2026-01-03;compra;acao;VALE3;;5;;", // 3 sem quantidade
      "", // 4 em branco
      "2026-01-04;provento;acao;PETR4;;;1;", // 5 fora do M1
      "2099-01-01;compra;acao;ITUB4;1;1;;", // 6 data futura
      "# comentario;;;", // 7
      "2026-01-05;compra;acao;BBAS3;1;1;;", // 8 pronta
    ].join("\n");
    const r = await gerarPrevia(f.cliente, bytes(csv), "a.csv", MODELO, opcoes());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contagem).toEqual({ lidas: 5, prontas: 2, comErro: 2, ignoradas: 1 });
    expect(r.linhas.find((l) => l.numero === 3)).toMatchObject({ situacao: "erro", mensagens: [{ campo: "quantidade" }] });
    expect(r.linhas.find((l) => l.numero === 5)).toMatchObject({ situacao: "ignorada", mensagens: [{ mensagem: "Tipo não suportado nesta versão." }] });
    expect(r.linhas.find((l) => l.numero === 6)?.mensagens[0]?.mensagem).toBe("A data não pode ser futura.");
    const a = argsImportar(f);
    expect(a.p_linhas.map((l) => l.linha)).toEqual([2, 8]);
    // 1 em branco + 1 comentario + 1 fora do M1 = 3 ignoradas
    expect(a.p_ignoradas).toBe(3);
  });

  it("colunas de privacidade nunca chegam ao banco, mesmo se o mapeamento tentar usa-las", async () => {
    const f = banco();
    const csv = `${CAB};CPF\n2026-01-02;compra;acao;PETR4;10;5;;;123.456.789-00\n`;
    const r = await gerarPrevia(f.cliente, bytes(csv), "a.csv", { ...MODELO, nome: "cpf" }, opcoes());
    expect(r.ok && r.privadas).toEqual(["CPF"]);
    expect(JSON.stringify(f.chamadasRpc)).not.toContain("123.456.789-00");
  });

  it("hash_linha: reenviar o arquivo da o mesmo hash; linhas identicas ganham ocorrencias diferentes (#n)", async () => {
    const csv = `${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n2026-01-02;compra;acao;PETR4;10;5,0;;\n`;
    const f1 = banco();
    const f2 = banco();
    await gerarPrevia(f1.cliente, bytes(csv), "a.csv", MODELO, opcoes());
    await gerarPrevia(f2.cliente, bytes(csv), "a.csv", MODELO, opcoes());
    const [a, b] = argsImportar(f1).p_linhas;
    expect(a?.hash_linha).not.toBe(b?.hash_linha);
    expect(argsImportar(f2).p_linhas.map((l) => l.hash_linha)).toEqual([a?.hash_linha, b?.hash_linha]);
  });

  it("deixar uma linha de fora nao muda o hash das demais", async () => {
    const csv = `${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n2026-01-02;compra;acao;PETR4;10;5;;\n`;
    const completo = banco();
    const parcial = banco();
    await gerarPrevia(completo.cliente, bytes(csv), "a.csv", MODELO, opcoes());
    await gerarPrevia(parcial.cliente, bytes(csv), "a.csv", MODELO, opcoes({ excluidas: [2] }));
    expect(argsImportar(parcial).p_linhas).toHaveLength(1);
    expect(argsImportar(parcial).p_linhas[0]?.hash_linha).toBe(argsImportar(completo).p_linhas[1]?.hash_linha);
    expect(argsImportar(parcial).p_ignoradas).toBe(1);
  });

  it("exige as colunas obrigatorias no mapeamento e recusa moeda diferente de BRL", async () => {
    const f = banco();
    const sem = await gerarPrevia(f.cliente, bytes(`${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n`), "a.csv", { data: "data" }, opcoes());
    expect(sem).toMatchObject({ ok: false });
    const csv = `${CAB};moeda\n2026-01-02;compra;acao;PETR4;10;5;;;USD\n2026-01-02;compra;acao;VALE3;10;5;;;BRL\n`;
    const r = await gerarPrevia(f.cliente, bytes(csv), "a.csv", { ...MODELO, moeda: "moeda" }, opcoes());
    expect(r.ok && r.linhas.map((l) => l.situacao)).toEqual(["erro", "pronta"]);
  });

  it("erros do banco viram erro na linha correspondente (por linha informada e por indice)", async () => {
    const f = banco({
      importar_operacoes: () => ({
        data: {
          confirmada: false, importacao_id: null, novas: 0, existentes: 0,
          erros: [{ indice: 1, linha: 2, codigo: "venda_acima_da_quantidade", campo: "quantidade" }, { indice: 1, linha: null, codigo: "termos_divergentes", campo: "codigo" }],
        },
      }),
    });
    const csv = `${CAB}\n2026-01-02;venda;acao;PETR4;10;5;;\n`;
    const r = await gerarPrevia(f.cliente, bytes(csv), "a.csv", MODELO, opcoes());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.linhas[0]?.situacao).toBe("erro");
    expect(r.linhas[0]?.mensagens.map((m) => m.mensagem)).toContain(MSG_CARTEIRA.vendaAcima);
    expect(r.linhas[0]?.mensagens.map((m) => m.mensagem)).toContain(MSG_CARTEIRA.termos);
  });

  it("confirmar: recusa com erro local nao deixado de fora; com a linha de fora, confirma e devolve o lote", async () => {
    const csv = `${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n2026-01-03;compra;acao;VALE3;;5;;\n`;
    const f = banco();
    const recusa = await gerarPrevia(f.cliente, bytes(csv), "a.csv", MODELO, opcoes({ confirmar: true }));
    expect(recusa.ok).toBe(false);
    expect(f.chamadasRpc).toHaveLength(0);

    const ok = await gerarPrevia(f.cliente, bytes(csv), "a.csv", MODELO, opcoes({ confirmar: true, excluidas: [3] }));
    expect(ok).toMatchObject({ ok: true, confirmada: true, importacaoId: LOTE, banco: { novas: 1, existentes: 0 } });
    expect(argsImportar(f).p_confirmar).toBe(true);
  });

  it("confirmar com erro do banco: nada salvo, estado mantido (ok=false com previa)", async () => {
    const f = banco({
      importar_operacoes: () => ({ data: { confirmada: false, importacao_id: null, novas: 0, existentes: 0, erros: [{ indice: 1, linha: 2, codigo: "venda_acima_da_quantidade", campo: "quantidade" }] } }),
    });
    const r = await gerarPrevia(f.cliente, bytes(`${CAB}\n2026-01-02;venda;acao;PETR4;10;5;;\n`), "a.csv", MODELO, opcoes({ confirmar: true }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.erro).toContain("Nada foi salvo");
      expect(r.previa?.linhas[0]?.situacao).toBe("erro");
    }
  });

  it("reimportacao: 0 novas e N existentes, sem lote", async () => {
    const f = banco({ importar_operacoes: () => ({ data: { confirmada: true, importacao_id: null, novas: 0, existentes: 2, erros: [] } }) });
    const r = await gerarPrevia(f.cliente, bytes(`${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n2026-01-03;compra;acao;VALE3;1;5;;\n`), "a.csv", MODELO, opcoes({ confirmar: true }));
    expect(r).toMatchObject({ ok: true, importacaoId: null, banco: { novas: 0, existentes: 2 } });
  });

  it("falhas do banco: RB003, 42501 e resposta fora do contrato", async () => {
    const csv = bytes(`${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n`);
    const rb3 = banco({ importar_operacoes: () => ({ error: { code: "RB003" } }) });
    expect(await gerarPrevia(rb3.cliente, csv, "a.csv", MODELO, opcoes())).toMatchObject({ ok: false, erro: MSG_CARTEIRA.loteInvalido });
    const acesso = banco({ importar_operacoes: () => ({ error: { code: "42501" } }) });
    expect(await gerarPrevia(acesso.cliente, csv, "a.csv", MODELO, opcoes())).toMatchObject({ ok: false, erro: MSG_CARTEIRA.acesso });
    const lixo = banco({ importar_operacoes: () => ({ data: { x: 1 } }) });
    expect((await gerarPrevia(lixo.cliente, csv, "a.csv", MODELO, opcoes())).ok).toBe(false);
  });

  it("sem linhas prontas nao chama o banco", async () => {
    const f = banco();
    const r = await gerarPrevia(f.cliente, bytes(`${CAB}\n2026-01-03;compra;acao;VALE3;;5;;\n`), "a.csv", MODELO, opcoes());
    expect(r.ok).toBe(false);
    expect(f.chamadasRpc).toHaveLength(0);
  });

  it("salva o mapeamento (so cabecalhos) apenas na previa e em dois passos", async () => {
    const f = banco();
    f.cliente.from("mapeamento_csv"); // sanity: fake responde
    await gerarPrevia(f.cliente, bytes(`${CAB}\n2026-01-02;compra;acao;PETR4;10;5;;\n`), "a.csv", MODELO, opcoes({ salvarMapeamento: true }));
    const ins = f.consultas.find((c) => c.tabela === "mapeamento_csv" && c.op === "insert");
    expect(ins?.payload).toMatchObject({ membro_id: "u1", mapeamento: MODELO });
    expect(JSON.stringify(ins?.payload)).not.toContain("PETR4");
  });
});
