import { z } from "zod";
import { cnpjValido, somenteDigitos } from "@/domain/carteira/cnpj";
import { CLASSES, INDEXADORES, ehRendaFixa, ehRendaVariavel, type Classe } from "@/domain/carteira/classes";
import { compararDecimais, ehZero, normalizarDecimal, type MotivoDecimal } from "@/domain/carteira/decimal";
import type { LinhaOperacao } from "@/domain/carteira/importacao";
import { normalizarTexto } from "@/domain/carteira/importacao";

/** Mensagens de campo (conteudo-e-avisos.md: ER-12, ER-13, ER-14, CA-06, CA-08). */
export const MSG_CAMPO = {
  obrigatorio: "Preencha este campo.",
  data: "Use o formato dd/mm/aaaa.",
  dataFutura: "A data não pode ser futura.",
  dataAntiga: "Use uma data a partir de 01/01/2000.",
  numero: "Informe um número maior que zero.",
  numeroNaoNegativo: "Informe um número igual ou maior que zero.",
  formatoNumero: "Use só números, com vírgula nos decimais (por exemplo, 1234,56).",
  ambiguo: "Use vírgula nos decimais e não use ponto de milhar (por exemplo, 1234,56).",
  casas: "Use no máximo 10 casas decimais.",
  grande: "Esse número é grande demais.",
  negativo: "Não use valores negativos. Para uma saída, registre uma venda ou um resgate.",
  classe: "Escolha o tipo de ativo.",
  tipo: "Escolha a operação.",
  tipoClasse: "Esta operação não vale para este tipo de ativo.",
  codigoAcao: "Use o código da bolsa, com 4 a 10 letras ou números (por exemplo, PETR4).",
  cnpj: "O CNPJ não é válido. Confira os 14 dígitos.",
  codigoLivre: "Use de 1 a 40 caracteres, sem espaços nas pontas.",
  indexador: "Escolha o indexador.",
  percentual: "Informe o percentual do indexador (por exemplo, 110).",
  taxa: "Informe a taxa ao ano (por exemplo, 12,5).",
  vencimento: "Informe o vencimento no formato dd/mm/aaaa.",
  naoSeAplica: "Este campo não se aplica a este tipo de ativo.",
  valorOuQuantidade: "Informe o valor total ou a quantidade com o preço unitário, não os dois.",
  moeda: "Só reais (BRL) são aceitos.",
  texto: "Use texto simples, sem caracteres de controle.",
} as const;

const MOTIVO_DECIMAL: Record<Exclude<MotivoDecimal, "vazio">, string> = {
  negativo: MSG_CAMPO.negativo,
  formato: MSG_CAMPO.formatoNumero,
  casas: MSG_CAMPO.casas,
  grande: MSG_CAMPO.grande,
  ambiguo: MSG_CAMPO.ambiguo,
};

export type OrigemEntrada = "csv" | "formulario";

/** Data de hoje em America/Sao_Paulo (aaaa-mm-dd), o mesmo fuso do banco. */
export function hojeSaoPaulo(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/** "dd/mm/aaaa" ou "aaaa-mm-dd" -> "aaaa-mm-dd" se for dia real do calendario; senao null. */
export function normalizarData(entrada: string): string | null {
  const s = entrada.trim();
  let a: string | undefined;
  let m: string | undefined;
  let d: string | undefined;
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (br) [, d, m, a] = br;
  else if (iso) [, a, m, d] = iso;
  else return null;
  const ano = Number(a);
  const mes = Number(m);
  const dia = Number(d);
  const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  if (mes < 1 || mes > 12 || dia < 1 || dia > diasNoMes) return null;
  return `${a}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

const SEM_CONTROLE = /^[^\u0000-\u001f\u007f]*$/;

function texto(max: number) {
  return z
    .string()
    .optional()
    .transform((v, ctx) => {
      const t = v?.trim() ?? "";
      if (t === "") return undefined;
      if (t.length > max) {
        ctx.addIssue({ code: "custom", message: `Use no máximo ${max} caracteres.` });
        return z.NEVER;
      }
      if (!SEM_CONTROLE.test(t)) {
        ctx.addIssue({ code: "custom", message: MSG_CAMPO.texto });
        return z.NEVER;
      }
      return t;
    });
}

function decimal(origem: OrigemEntrada) {
  return z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === "") return undefined;
      const r = normalizarDecimal(v, { pontoAmbiguo: origem === "csv" ? "decimal" : "erro" });
      if (r.ok) return r.valor;
      ctx.addIssue({ code: "custom", message: r.motivo === "vazio" ? MSG_CAMPO.obrigatorio : MOTIVO_DECIMAL[r.motivo] });
      return z.NEVER;
    });
}

function data(obrigatoria: boolean, hoje: string, futuraProibida: boolean) {
  return z
    .string()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v.trim() === "") {
        if (obrigatoria) ctx.addIssue({ code: "custom", message: MSG_CAMPO.obrigatorio });
        return undefined;
      }
      const iso = normalizarData(v);
      if (!iso) {
        ctx.addIssue({ code: "custom", message: MSG_CAMPO.data });
        return z.NEVER;
      }
      if (iso < "2000-01-01") {
        ctx.addIssue({ code: "custom", message: MSG_CAMPO.dataAntiga });
        return z.NEVER;
      }
      if (futuraProibida && iso > hoje) {
        ctx.addIssue({ code: "custom", message: MSG_CAMPO.dataFutura });
        return z.NEVER;
      }
      return iso;
    });
}

const enumNormalizado = <T extends string>(valores: readonly T[], mensagem: string) =>
  z
    .string()
    .optional()
    .transform((v, ctx): T => {
      const n = v === undefined ? "" : normalizarTexto(v);
      const achado = valores.find((x) => x === n);
      if (achado === undefined) {
        ctx.addIssue({ code: "custom", message: n === "" ? MSG_CAMPO.obrigatorio : mensagem });
        return z.NEVER;
      }
      return achado;
    });

const TIPOS_ACEITOS = ["compra", "venda", "aplicacao", "resgate"] as const;

/**
 * Schema de UMA linha (formulario ou CSV). Entrada: textos como o usuario digitou.
 * Saida: LinhaOperacao com decimais e datas canonicos. `.strict()`: chave desconhecida e erro.
 * As mesmas regras valem nos dois caminhos; o banco as aplica de novo (defesa em profundidade).
 */
export function criarSchemaLinha(origem: OrigemEntrada, hoje: string) {
  const bruto = z
    .object({
      classe: enumNormalizado<Classe>(CLASSES, MSG_CAMPO.classe),
      tipo: enumNormalizado(TIPOS_ACEITOS, MSG_CAMPO.tipo),
      codigo: z.string().optional(),
      nome: texto(120),
      data: data(true, hoje, true),
      quantidade: decimal(origem),
      preco_unitario: decimal(origem),
      valor: decimal(origem),
      taxas: decimal(origem),
      corretora: texto(80),
      emissor: texto(80),
      indexador: z.string().optional(),
      percentual_indexador: decimal(origem),
      taxa: decimal(origem),
      vencimento: data(false, hoje, false),
    })
    .strict();

  return bruto.superRefine((v, ctx) => {
    const erro = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });

    // Codigo por classe.
    const codigoBruto = (v.codigo ?? "").trim();
    if (codigoBruto === "") erro("codigo", MSG_CAMPO.obrigatorio);
    else if (ehRendaVariavel(v.classe)) {
      if (!/^[A-Za-z0-9]{4,10}$/.test(codigoBruto)) erro("codigo", MSG_CAMPO.codigoAcao);
    } else if (v.classe === "fundo") {
      if (!cnpjValido(somenteDigitos(codigoBruto))) erro("codigo", MSG_CAMPO.cnpj);
    } else if (codigoBruto.length > 40 || !SEM_CONTROLE.test(codigoBruto)) {
      erro("codigo", MSG_CAMPO.codigoLivre);
    }

    // Tipo por classe.
    const compraVenda = v.tipo === "compra" || v.tipo === "venda";
    const aplicResg = v.tipo === "aplicacao" || v.tipo === "resgate";
    if (v.classe === "cdb" || v.classe === "lci" || v.classe === "lca") {
      if (!aplicResg) erro("tipo", MSG_CAMPO.tipoClasse);
    } else if (v.classe !== "tesouro" && !compraVenda) erro("tipo", MSG_CAMPO.tipoClasse);

    // Quantidade x preco OU valor.
    const temQtd = v.quantidade !== undefined;
    const temPreco = v.preco_unitario !== undefined;
    const temValor = v.valor !== undefined;
    const positivo = (campo: "quantidade" | "valor", texto: string | undefined) => {
      if (texto !== undefined && ehZero(texto)) erro(campo, MSG_CAMPO.numero);
    };
    const exigeQtdEPreco = () => {
      if (!temQtd) erro("quantidade", MSG_CAMPO.obrigatorio);
      positivo("quantidade", v.quantidade);
      if (!temPreco) erro("preco_unitario", MSG_CAMPO.obrigatorio);
    };
    if (v.classe === "cdb" || v.classe === "lci" || v.classe === "lca") {
      if (!temValor) erro("valor", MSG_CAMPO.obrigatorio);
      positivo("valor", v.valor);
      if (temQtd) erro("quantidade", MSG_CAMPO.naoSeAplica);
      if (temPreco) erro("preco_unitario", MSG_CAMPO.naoSeAplica);
    } else if (v.classe === "tesouro") {
      if (temValor && (temQtd || temPreco)) erro("valor", MSG_CAMPO.valorOuQuantidade);
      else if (temValor) {
        positivo("valor", v.valor);
        if (!aplicResg) erro("tipo", "Com o valor total, use aplicação ou resgate.");
      } else if (!temQtd && !temPreco) erro("valor", MSG_CAMPO.valorOuQuantidade);
      else {
        exigeQtdEPreco();
        if (!compraVenda) erro("tipo", "Com quantidade e preço, use compra ou venda.");
      }
    } else {
      if (temValor) erro("valor", MSG_CAMPO.naoSeAplica);
      exigeQtdEPreco();
    }

    // Precisao das colunas do banco: valor e taxas numeric(20,2); percentual e taxa numeric(9,4).
    const casasAte = (campo: string, texto: string | undefined, max: number) => {
      if (texto !== undefined && (texto.split(".")[1]?.length ?? 0) > max) erro(campo, `Use no máximo ${max} casas decimais.`);
    };
    casasAte("valor", v.valor, 2);
    casasAte("taxas", v.taxas, 2);
    casasAte("percentual_indexador", v.percentual_indexador, 4);
    casasAte("taxa", v.taxa, 4);

    // Termos de renda fixa; nas demais classes eles nao existem.
    const termos = { emissor: v.emissor, indexador: v.indexador?.trim() || undefined, percentual_indexador: v.percentual_indexador, taxa: v.taxa, vencimento: v.vencimento };
    if (!ehRendaFixa(v.classe)) {
      for (const [campo, valor] of Object.entries(termos)) {
        if (valor !== undefined) erro(campo, MSG_CAMPO.naoSeAplica);
      }
      return;
    }
    if (v.classe === "tesouro" && v.emissor !== undefined) erro("emissor", MSG_CAMPO.naoSeAplica);
    const indexador = termos.indexador === undefined ? undefined : normalizarTexto(termos.indexador);
    if (indexador === undefined || !(INDEXADORES as readonly string[]).includes(indexador)) {
      erro("indexador", indexador === undefined ? MSG_CAMPO.obrigatorio : MSG_CAMPO.indexador);
    } else if (indexador === "cdi" || indexador === "selic") {
      if (v.percentual_indexador === undefined) erro("percentual_indexador", MSG_CAMPO.percentual);
      else if (ehZero(v.percentual_indexador) || (compararDecimais(v.percentual_indexador, "1000") ?? 0) > 0) erro("percentual_indexador", "Use um percentual maior que 0 e até 1000.");
      if (v.taxa !== undefined) erro("taxa", MSG_CAMPO.naoSeAplica);
    } else {
      if (v.taxa === undefined) erro("taxa", MSG_CAMPO.taxa);
      else if ((compararDecimais(v.taxa, "1000") ?? 0) > 0) erro("taxa", "Use uma taxa de 0 a 1000.");
      if (v.percentual_indexador !== undefined) erro("percentual_indexador", MSG_CAMPO.naoSeAplica);
    }
    if (v.vencimento === undefined) erro("vencimento", MSG_CAMPO.vencimento);
  }).transform((v): LinhaOperacao => {
    const indexador = v.indexador?.trim() ? normalizarTexto(v.indexador) : undefined;
    const base: LinhaOperacao = {
      classe: v.classe,
      codigo: normalizarCodigo(v.classe, (v.codigo ?? "").trim()),
      tipo: v.tipo,
      data: v.data ?? "",
    };
    const opcionais: Partial<Record<keyof LinhaOperacao, string | undefined>> = {
      nome: v.nome,
      quantidade: v.quantidade,
      preco_unitario: v.preco_unitario,
      valor: v.valor,
      taxas: v.taxas,
      corretora: v.corretora,
      emissor: v.emissor,
      indexador,
      percentual_indexador: v.percentual_indexador,
      taxa: v.taxa,
      vencimento: v.vencimento,
    };
    for (const [chave, valor] of Object.entries(opcionais)) {
      if (valor !== undefined) (base as unknown as Record<string, string>)[chave] = valor;
    }
    return base;
  });
}

function normalizarCodigo(classe: Classe, codigo: string): string {
  if (ehRendaVariavel(classe)) return codigo.toUpperCase();
  if (classe === "fundo") return somenteDigitos(codigo);
  return codigo;
}

export type SchemaLinha = ReturnType<typeof criarSchemaLinha>;

/** Primeiro erro por campo de um ZodError. */
export function errosDaLinha(erro: z.ZodError): { campo: string; mensagem: string }[] {
  const vistos = new Set<string>();
  const saida: { campo: string; mensagem: string }[] = [];
  for (const issue of erro.issues) {
    const campo = issue.code === "unrecognized_keys" ? String(issue.keys[0] ?? "linha") : String(issue.path[0] ?? "linha");
    if (vistos.has(campo)) continue;
    vistos.add(campo);
    saida.push({ campo, mensagem: issue.code === "unrecognized_keys" ? MSG_CAMPO.naoSeAplica : issue.message });
  }
  return saida;
}
