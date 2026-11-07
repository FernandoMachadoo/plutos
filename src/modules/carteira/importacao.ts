import type { SupabaseClient } from "@supabase/supabase-js";
import {
  LIMITE_BYTES,
  LIMITE_COLUNAS,
  LIMITE_LINHAS,
  LIMITE_NOME_COLUNA,
  decodificarArquivo,
  detectarSeparador,
  parsearCsv,
  semVaziasNoFim,
  type Registro,
  type Separador,
} from "@/domain/carteira/csv";
import {
  COLUNAS_MODELO,
  TIPOS_NAO_SUPORTADOS,
  camposObrigatoriosSemColuna,
  chaveDeLinha,
  hashLayout,
  hashLinha,
  lerColunas,
  mapeamentoAutomatico,
  normalizarTexto,
  sanearMapeamento,
  sha256Hex,
  type ColunaArquivo,
  type ColunaModelo,
  type LinhaOperacao,
  type Mapeamento,
} from "@/domain/carteira/importacao";
import { MSG } from "@/modules/identidade/mensagens";
import { CODIGO_LIMITE_IMPORTACAO, MSG_CARTEIRA, ehDeadlock, mensagemErroLinhaBanco, mensagemImportacao } from "./mensagens";
import { resultadoImportarSchema } from "./tipos";
import { MSG_CAMPO, criarSchemaLinha, errosDaLinha } from "./validacao";

/** Importacao de CSV. Sem Next.js: recebe bytes e o cliente Supabase. O arquivo nunca e guardado. */

export interface MensagemLinha {
  campo?: string;
  mensagem: string;
}

export interface LinhaPrevia {
  numero: number;
  situacao: "pronta" | "erro" | "ignorada";
  resumo?: { data: string; tipo: string; classe: string; codigo: string; quantidade?: string; preco?: string; valor?: string };
  mensagens: MensagemLinha[];
}

export interface ColunaVisivel {
  normalizado: string;
  original: string;
  amostra: string[];
}

export interface Analise {
  colunas: ColunaVisivel[];
  privadas: string[];
  mapeamento: Mapeamento;
  faltando: ColunaModelo[];
  origemMapeamento: "salvo" | "automatico" | "misto";
  totalLinhas: number;
  codificacao: string;
  separador: Separador;
}

export type ResultadoAnalise = ({ ok: true } & Analise) | { ok: false; erro: string };

export interface Previa {
  hashArquivo: string;
  linhas: LinhaPrevia[];
  contagem: { lidas: number; prontas: number; comErro: number; ignoradas: number };
  banco: { novas: number; existentes: number } | null;
  confirmada: boolean;
  importacaoId: string | null;
  privadas: string[];
  /** Erros do lote inteiro (nao de uma linha), como o limite de lancamentos. Qualquer um bloqueia a confirmacao. */
  errosGerais: string[];
}

/** `repetir`: falha transitoria (deadlock); o mesmo pedido pode ser repetido com o mesmo arquivo. */
export type ResultadoPrevia = ({ ok: true } & Previa) | { ok: false; erro: string; previa?: Previa; repetir?: boolean };

interface Lido {
  colunas: ColunaArquivo[];
  dados: Registro[];
  codificacao: string;
  separador: Separador;
  layout: string;
}

const EXTENSOES = [".csv", ".txt"];

/** Recusa antes de ler o conteudo: tamanho e extensao. */
export function validarArquivo(nome: string, tamanho: number): string | null {
  if (tamanho === 0) return MSG_CARTEIRA.nadaEncontrado;
  if (tamanho > LIMITE_BYTES) return MSG_CARTEIRA.arquivoGrande;
  const minusculo = nome.toLowerCase();
  if (!EXTENSOES.some((e) => minusculo.endsWith(e))) return "Envie um arquivo CSV (extensão .csv).";
  return null;
}

const eBranca = (r: Registro) => r.celulas.every((c) => c.trim() === "");
const eComentario = (r: Registro) => (r.celulas[0] ?? "").trimStart().startsWith("#");

async function ler(bytes: Uint8Array, nome: string): Promise<{ ok: true; lido: Lido } | { ok: false; erro: string }> {
  const recusa = validarArquivo(nome, bytes.byteLength);
  if (recusa) return { ok: false, erro: recusa };
  const dec = decodificarArquivo(bytes);
  if (!dec.ok) return { ok: false, erro: MSG_CARTEIRA.arquivoIlegivel };
  const separador = detectarSeparador(dec.texto);
  const parse = parsearCsv(dec.texto, separador);
  if (!parse.ok) return { ok: false, erro: `Aspas abertas na linha ${parse.linha}. ${MSG_CARTEIRA.arquivoIlegivel}` };
  const cabecalhoIdx = parse.registros.findIndex((r) => !eBranca(r) && !eComentario(r));
  const cabecalho = parse.registros[cabecalhoIdx];
  if (!cabecalho) return { ok: false, erro: MSG_CARTEIRA.nadaEncontrado };
  const dados = parse.registros.slice(cabecalhoIdx + 1);
  const comConteudo = dados.filter((r) => !eBranca(r) && !eComentario(r)).length;
  if (comConteudo === 0) return { ok: false, erro: MSG_CARTEIRA.nadaEncontrado };
  if (comConteudo > LIMITE_LINHAS) return { ok: false, erro: MSG_CARTEIRA.linhasDemais };
  const celulasCabecalho = semVaziasNoFim(cabecalho.celulas);
  if (celulasCabecalho.length > LIMITE_COLUNAS) return { ok: false, erro: MSG_CARTEIRA.colunasDemais };
  // Nomes truncados antes de normalizar: um cabecalho gigante nao vira resposta gigante.
  const colunas = lerColunas(celulasCabecalho.map((c) => c.slice(0, LIMITE_NOME_COLUNA)));
  return { ok: true, lido: { colunas, dados, codificacao: dec.codificacao, separador, layout: await hashLayout(colunas) } };
}

export async function analisarArquivo(
  supabase: SupabaseClient,
  bytes: Uint8Array,
  nome: string,
): Promise<ResultadoAnalise> {
  const r = await ler(bytes, nome);
  if (!r.ok) return r;
  const { lido } = r;

  // Mapeamento salvo para este layout (H-06.2), completado pelo reconhecimento automatico.
  const { data: salvo } = await supabase.from("mapeamento_csv").select("mapeamento").eq("layout_hash", lido.layout).maybeSingle();
  const doBanco = sanearMapeamento(salvo?.mapeamento, lido.colunas);
  const automatico = mapeamentoAutomatico(lido.colunas);
  const mapeamento: Mapeamento = { ...automatico, ...doBanco };
  const usouSalvo = Object.keys(doBanco).length > 0;
  const usouAuto = COLUNAS_MODELO.some((c) => automatico[c] !== undefined && doBanco[c] === undefined);

  const visiveis = lido.colunas.filter((c) => !c.privada);
  const amostrar = lido.dados.filter((d) => !eBranca(d) && !eComentario(d)).slice(0, 2);
  return {
    ok: true,
    colunas: visiveis.map((c) => ({
      normalizado: c.normalizado,
      original: c.original,
      amostra: amostrar.map((d) => (d.celulas[c.indice] ?? "").slice(0, 30)),
    })),
    privadas: lido.colunas.filter((c) => c.privada).map((c) => c.original),
    mapeamento,
    faltando: camposObrigatoriosSemColuna(mapeamento),
    origemMapeamento: usouSalvo && usouAuto ? "misto" : usouSalvo ? "salvo" : "automatico",
    totalLinhas: lido.dados.filter((d) => !eBranca(d) && !eComentario(d)).length,
    codificacao: lido.codificacao,
    separador: lido.separador,
  };
}

interface Processada extends LinhaPrevia {
  enviar?: LinhaOperacao & { linha: number; hash_linha: string };
}

function resumoDe(l: LinhaOperacao): NonNullable<LinhaPrevia["resumo"]> {
  const r: NonNullable<LinhaPrevia["resumo"]> = { data: l.data, tipo: l.tipo, classe: l.classe, codigo: l.codigo };
  if (l.quantidade) r.quantidade = l.quantidade;
  if (l.preco_unitario) r.preco = l.preco_unitario;
  if (l.valor) r.valor = l.valor;
  return r;
}

/** Valida cada linha (zod) e calcula hash_linha. A ocorrencia `n` conta antes de qualquer exclusao. */
export async function processarLinhas(lido: Lido, mapeamento: Mapeamento, hoje: string): Promise<Processada[]> {
  const schema = criarSchemaLinha("csv", hoje);
  const indice = new Map<ColunaModelo, number>();
  for (const campo of COLUNAS_MODELO) {
    const alvo = mapeamento[campo];
    const col = alvo === undefined ? undefined : lido.colunas.find((c) => !c.privada && c.normalizado === alvo);
    if (col) indice.set(campo, col.indice);
  }

  const saida: Processada[] = [];
  const ocorrencias = new Map<string, number>();
  for (const reg of lido.dados) {
    if (eBranca(reg) || eComentario(reg)) continue;
    const celula = (campo: ColunaModelo) => {
      const i = indice.get(campo);
      return i === undefined ? undefined : (reg.celulas[i] ?? "").trim();
    };

    const tipoBruto = celula("tipo");
    if (tipoBruto && TIPOS_NAO_SUPORTADOS.includes(normalizarTexto(tipoBruto))) {
      saida.push({ numero: reg.linha, situacao: "ignorada", mensagens: [{ campo: "tipo", mensagem: "Tipo não suportado nesta versão." }] });
      continue;
    }
    const moeda = celula("moeda");
    if (moeda && moeda.toUpperCase() !== "BRL") {
      saida.push({ numero: reg.linha, situacao: "erro", mensagens: [{ campo: "moeda", mensagem: MSG_CAMPO.moeda }] });
      continue;
    }

    const bruto: Record<string, string | undefined> = {};
    for (const campo of COLUNAS_MODELO) {
      if (campo !== "moeda") bruto[campo] = celula(campo);
    }
    const analise = schema.safeParse(bruto);
    if (!analise.success) {
      saida.push({ numero: reg.linha, situacao: "erro", mensagens: errosDaLinha(analise.error) });
      continue;
    }
    const chave = chaveDeLinha(analise.data);
    const n = (ocorrencias.get(chave) ?? 0) + 1;
    ocorrencias.set(chave, n);
    saida.push({
      numero: reg.linha,
      situacao: "pronta",
      resumo: resumoDe(analise.data),
      mensagens: [],
      enviar: { ...analise.data, linha: reg.linha, hash_linha: await hashLinha(chave, n) },
    });
  }
  return saida;
}

export interface OpcoesPrevia {
  confirmar: boolean;
  /** Numeros de linha que o membro deixou de fora. */
  excluidas: readonly number[];
  salvarMapeamento: boolean;
  userId: string;
  hoje: string;
}

async function gravarMapeamento(supabase: SupabaseClient, userId: string, layout: string, mapeamento: Mapeamento): Promise<void> {
  // Grants por coluna impedem o upsert do PostgREST (ele atualizaria membro_id): selecionar e depois atualizar ou inserir.
  const { data: existente, error } = await supabase.from("mapeamento_csv").select("id").eq("layout_hash", layout).maybeSingle();
  if (error) return;
  if (existente) {
    await supabase.from("mapeamento_csv").update({ mapeamento, atualizado_em: new Date().toISOString() }).eq("layout_hash", layout);
  } else {
    await supabase.from("mapeamento_csv").insert({ membro_id: userId, layout_hash: layout, mapeamento });
  }
}

export async function gerarPrevia(
  supabase: SupabaseClient,
  bytes: Uint8Array,
  nome: string,
  mapeamentoBruto: unknown,
  opcoes: OpcoesPrevia,
): Promise<ResultadoPrevia> {
  const r = await ler(bytes, nome);
  if (!r.ok) return r;
  const { lido } = r;
  const mapeamento = sanearMapeamento(mapeamentoBruto, lido.colunas);
  const faltando = camposObrigatoriosSemColuna(mapeamento);
  if (faltando.length > 0) return { ok: false, erro: `Indique a coluna de: ${faltando.join(", ")}.` };

  const processadas = await processarLinhas(lido, mapeamento, opcoes.hoje);
  const hashArquivo = await sha256Hex(bytes);
  const privadas = lido.colunas.filter((c) => c.privada).map((c) => c.original);
  const deFora = new Set(opcoes.excluidas);

  const prontas = processadas.filter((p) => p.situacao === "pronta" && !deFora.has(p.numero));
  const localErros = processadas.filter((p) => p.situacao === "erro" && !deFora.has(p.numero));
  const ignoradas = processadas.filter((p) => p.situacao === "ignorada").length + (lido.dados.length - processadas.length);

  const errosGerais: string[] = [];
  const montar = (extra: Partial<Previa>): Previa => {
    const linhas: LinhaPrevia[] = processadas.map(({ numero, situacao, resumo, mensagens }) => ({ numero, situacao, resumo, mensagens }));
    return {
      hashArquivo,
      linhas,
      contagem: {
        lidas: processadas.length,
        prontas: linhas.filter((l) => l.situacao === "pronta").length,
        comErro: linhas.filter((l) => l.situacao === "erro").length,
        ignoradas: linhas.filter((l) => l.situacao === "ignorada").length,
      },
      banco: null,
      confirmada: false,
      importacaoId: null,
      privadas,
      errosGerais: [...errosGerais],
      ...extra,
    };
  };

  if (opcoes.confirmar && localErros.length > 0) {
    return { ok: false, erro: "Corrija o arquivo ou deixe de fora as linhas com erro antes de confirmar.", previa: montar({}) };
  }
  if (prontas.length === 0) {
    return { ok: false, erro: processadas.length === 0 ? MSG_CARTEIRA.nadaEncontrado : MSG_CARTEIRA.semNovas, previa: montar({}) };
  }

  const { data, error } = await supabase.rpc("importar_operacoes", {
    p_hash_arquivo: hashArquivo,
    p_linhas: prontas.map((p) => p.enviar),
    p_confirmar: opcoes.confirmar,
    p_ignoradas: Math.min(2000, ignoradas + deFora.size),
  });
  if (error) return { ok: false, erro: mensagemImportacao(error), previa: montar({}), ...(ehDeadlock(error) ? { repetir: true } : {}) };
  const analise = resultadoImportarSchema.safeParse(data);
  if (!analise.success) return { ok: false, erro: MSG.erroServidor, previa: montar({}) };
  const res = analise.data;

  // Erros do banco viram erro na linha correspondente (campo `linha` enviado; senao pelo indice).
  for (const e of res.erros) {
    if (e.codigo === CODIGO_LIMITE_IMPORTACAO) {
      const { mensagem } = mensagemErroLinhaBanco({ codigo: e.codigo, campo: null });
      if (!errosGerais.includes(mensagem)) errosGerais.push(mensagem);
      continue;
    }
    const numero = e.linha !== null && e.linha !== undefined ? Number(e.linha) : prontas[e.indice - 1]?.numero;
    const alvo = processadas.find((p) => p.numero === numero);
    if (!alvo) continue;
    const { campo, mensagem } = mensagemErroLinhaBanco({ codigo: e.codigo, campo: e.campo ?? null });
    alvo.situacao = "erro";
    alvo.mensagens.push(campo ? { campo, mensagem } : { mensagem });
  }

  if (opcoes.salvarMapeamento && !opcoes.confirmar) await gravarMapeamento(supabase, opcoes.userId, lido.layout, mapeamento);

  const previa = montar({
    banco: { novas: res.novas, existentes: res.existentes },
    confirmada: res.confirmada,
    importacaoId: res.importacao_id,
  });
  if (opcoes.confirmar && !res.confirmada) {
    if (errosGerais[0]) return { ok: false, erro: errosGerais[0], previa };
    return { ok: false, erro: "Nada foi salvo: o cadastro recusou parte das linhas. Veja os erros abaixo.", previa };
  }
  return { ok: true, ...previa };
}
