"use client";

import { Check, CircleAlert, CircleCheck, FileSpreadsheet, Minus, ShieldCheck, Upload } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { LIMITE_BYTES } from "@/domain/carteira/csv";
import { formatarData, formatarMoeda, formatarPrecoUnitario, formatarQuantidade } from "@/domain/carteira/formato";
import { COLUNAS_MODELO, COLUNAS_OBRIGATORIAS, DESCRICAO_COLUNA, type ColunaModelo, type Mapeamento } from "@/domain/carteira/importacao";
import { Mensagem } from "@/components/ui/aviso";
import { ICONE, ICONE_PEQUENO } from "@/components/ui/icones";
import { Botao, classesBotao } from "@/components/ui/botao";
import { Selecao } from "@/components/ui/selecao";
import { ConfirmarExclusao } from "@/components/carteira/confirmar-exclusao";
import type { EstadoCarteira } from "@/modules/carteira/acoes";
import type { Previa, ResultadoAnalise, ResultadoPrevia } from "@/modules/carteira/importacao";

type AcaoArquivo<R> = (dados: FormData) => Promise<R>;
type AcaoEstado = (anterior: EstadoCarteira, dados: FormData) => Promise<EstadoCarteira>;

export interface AcoesImportacao {
  analisar: AcaoArquivo<ResultadoAnalise>;
  previa: AcaoArquivo<ResultadoPrevia>;
  confirmar: AcaoArquivo<ResultadoPrevia>;
  desfazer: AcaoEstado;
}

type AnaliseOk = Extract<ResultadoAnalise, { ok: true }>;
type Etapa = "arquivo" | "mapear" | "revisar" | "resultado";

const ETAPAS: { id: Etapa; rotulo: string }[] = [
  { id: "arquivo", rotulo: "Arquivo" },
  { id: "revisar", rotulo: "Revisar" },
  { id: "resultado", rotulo: "Resultado" },
];

function montarDados(arquivo: File, mapeamento: Mapeamento, extra: Record<string, string> = {}): FormData {
  const fd = new FormData();
  fd.set("arquivo", arquivo);
  fd.set("mapeamento", JSON.stringify(mapeamento));
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  return fd;
}

const ROTULO_TIPO: Record<string, string> = { compra: "Compra", venda: "Venda", aplicacao: "Aplicação", resgate: "Resgate" };
const ROTULO_SITUACAO = { pronta: "Pronta", erro: "Erro", ignorada: "Ignorada" } as const;

const semAssinatura = () => () => {};
/** false no servidor e na hidratacao; true depois que o React assumiu a pagina (sem efeito nem estado extra). */
function useHidratado(): boolean {
  return useSyncExternalStore(semAssinatura, () => true, () => false);
}

/**
 * Importacao de CSV (H-06/H-07): arquivo -> (mapeamento) -> previa -> confirmacao -> resultado.
 * O arquivo fica so na memoria do navegador e e reenviado a cada passo; o servidor o processa e descarta.
 */
export function ImportadorCsv({ acoes }: { acoes: AcoesImportacao }) {
  const [etapa, setEtapa] = useState<Etapa>("arquivo");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [analise, setAnalise] = useState<AnaliseOk | null>(null);
  const [mapeamento, setMapeamento] = useState<Mapeamento>({});
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [fora, setFora] = useState<ReadonlySet<number>>(new Set());
  const [soProblemas, setSoProblemas] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Falha transitoria (deadlock): guarda como repetir o mesmo passo sem pedir o arquivo de novo.
  const [repetir, setRepetir] = useState<(() => void) | null>(null);
  const [pendente, iniciar] = useTransition();
  const entrada = useRef<HTMLInputElement>(null);
  const idErro = useId();
  // Antes da hidratacao o evento de troca do input se perderia (D-06): o campo e o botao ficam desabilitados ate la.
  const hidratado = useHidratado();

  const passo = etapa === "mapear" ? "arquivo" : etapa;

  function aoEscolher(ev: React.ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0] ?? null;
    setArquivo(f);
    setErro(null);
    if (f && f.size > LIMITE_BYTES) setErro("O arquivo passa de 1 MB. Envie um período menor.");
  }

  function lerArquivo() {
    if (!arquivo) {
      setErro("Escolha um arquivo CSV.");
      entrada.current?.focus();
      return;
    }
    if (arquivo.size > LIMITE_BYTES) return;
    setErro(null);
    iniciar(async () => {
      const r = await acoes.analisar(montarDados(arquivo, {}));
      if (!r.ok) return setErro(r.erro);
      setAnalise(r);
      setMapeamento(r.mapeamento);
      if (r.faltando.length > 0) setEtapa("mapear");
      else await rodarPrevia(arquivo, r.mapeamento, false);
    });
  }

  async function rodarPrevia(f: File, m: Mapeamento, salvar: boolean, excluidas: ReadonlySet<number> = new Set()) {
    setRepetir(null);
    const r = await acoes.previa(montarDados(f, m, { salvar_mapeamento: salvar ? "1" : "0", excluidas: JSON.stringify([...excluidas]) }));
    if (!r.ok) {
      setErro(r.erro);
      if (r.repetir) setRepetir(() => () => iniciar(() => { setErro(null); return rodarPrevia(f, m, salvar, excluidas); }));
      if (r.previa) {
        setPrevia(r.previa);
        setEtapa("revisar");
      }
      return;
    }
    setPrevia(r);
    setSoProblemas(r.linhas.length > 100);
    setFora(excluidas);
    setEtapa("revisar");
  }

  function continuarMapeamento() {
    const faltando = COLUNAS_OBRIGATORIAS.filter((c) => !mapeamento[c]);
    if (!arquivo || faltando.length > 0) {
      setErro(`Indique a coluna de: ${faltando.join(", ")}.`);
      return;
    }
    setErro(null);
    iniciar(() => rodarPrevia(arquivo, mapeamento, true));
  }

  function confirmar() {
    if (!arquivo) return;
    setErro(null);
    setRepetir(null);
    iniciar(async () => {
      const r = await acoes.confirmar(montarDados(arquivo, mapeamento, { excluidas: JSON.stringify([...fora]) }));
      if (!r.ok) {
        setErro(r.erro);
        if (r.repetir) setRepetir(() => confirmar);
        if (r.previa) setPrevia(r.previa);
        return;
      }
      setPrevia(r);
      setEtapa("resultado");
    });
  }

  function alternar(numero: number) {
    setFora((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(numero)) novo.add(numero);
      return novo;
    });
  }

  function deixarErrosDeFora() {
    if (!previa) return;
    setFora((atual) => new Set([...atual, ...previa.linhas.filter((l) => l.situacao === "erro").map((l) => l.numero)]));
  }

  function recomecar() {
    setEtapa("arquivo");
    setArquivo(null);
    setAnalise(null);
    setPrevia(null);
    setFora(new Set());
    setErro(null);
    setRepetir(null);
    if (entrada.current) entrada.current.value = "";
  }

  const errosPendentes = previa ? previa.linhas.filter((l) => l.situacao === "erro" && !fora.has(l.numero)).length : 0;
  const errosGerais = previa?.errosGerais ?? [];
  const bloqueado = errosPendentes > 0 || errosGerais.length > 0;
  const aImportar = previa ? previa.linhas.filter((l) => l.situacao === "pronta" && !fora.has(l.numero)).length : 0;

  return (
    <div className="flex max-w-5xl flex-col gap-6" data-hidratado={hidratado}>
      <ol className="flex items-center gap-2 sm:gap-3" aria-label="Etapas da importação">
        {ETAPAS.map((e, i) => {
          const indice = ETAPAS.findIndex((x) => x.id === passo);
          const feito = i < indice;
          const atual = i === indice;
          return (
            <li key={e.id} aria-current={atual ? "step" : undefined} className="flex items-center gap-2 sm:gap-3">
              {i > 0 ? <span aria-hidden="true" className={`h-px w-6 sm:w-12 ${feito || atual ? "bg-primary" : "bg-border-strong"}`} /> : null}
              <span className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`grid size-7 shrink-0 place-items-center rounded-full text-[0.8125rem] font-bold ${
                    atual ? "bg-primary text-primary-foreground" : feito ? "bg-selected text-primary" : "bg-surface-muted text-fg-muted"
                  }`}
                >
                  {feito ? <Check {...ICONE_PEQUENO} /> : i + 1}
                </span>
                <span className={`text-sm ${atual ? "font-semibold" : "text-fg-muted max-sm:sr-only"}`}>{e.rotulo}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {erro ? (
        <div id={idErro} role="alert" className="flex items-start gap-3 rounded-md border-l-[3px] border-destructive bg-destructive-bg p-3 text-destructive">
          <CircleAlert {...ICONE_PEQUENO} className="mt-0.5 shrink-0" />
          <p>{erro}</p>
        </div>
      ) : null}
      {erro && repetir ? (
        <div>
          <Botao variante="secundario" onClick={repetir} disabled={pendente} aria-disabled={pendente}>
            Tentar novamente
          </Botao>
        </div>
      ) : null}

      {etapa === "arquivo" || etapa === "mapear" ? (
        <section aria-labelledby="titulo-arquivo" className="flex max-w-2xl flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:p-6">
          <h2 id="titulo-arquivo" className="text-[1.0625rem] font-semibold">1. Arquivo</h2>
          <div className="flex items-start gap-3 rounded-md bg-info-bg p-4">
            <ShieldCheck {...ICONE} className="mt-0.5 shrink-0 text-info" />
            <p>
            O PLUTOS lê o arquivo para extrair ativos, quantidades, preços e datas. O arquivo não é guardado: é processado e descartado. Não inclua CPF, número de conta nem senha; o PLUTOS não se conecta à corretora.
            </p>
          </div>
          <p className="text-fg-muted">
            Aceitamos arquivos CSV de até 1 MB e 2.000 linhas, separados por ponto e vírgula ou vírgula, em UTF-8 ou Windows-1252.{" "}
            <a href="/carteira/importar/modelo" download className="text-link underline">
              Baixar modelo de planilha
            </a>
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor="arquivo-csv" className="text-[0.875rem] font-semibold">Arquivo CSV</label>
            <div className="relative flex min-h-40 flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-border-strong bg-surface-muted px-4 py-6 text-center transition-colors duration-150 has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring">
              {arquivo ? (
                <>
                  <FileSpreadsheet {...ICONE} size={28} className="text-primary" />
                  <p className="font-semibold">{arquivo.name}</p>
                  <p className="text-[0.8125rem] text-fg-muted">{Math.max(1, Math.round(arquivo.size / 1024))} KB. Escolha outro arquivo para trocar.</p>
                </>
              ) : (
                <>
                  <Upload {...ICONE} size={28} className="text-primary" />
                  <p className="font-semibold">Escolha um arquivo CSV ou solte aqui</p>
                  <p className="text-[0.8125rem] text-fg-muted">CSV de até 1 MB e 2.000 linhas, vírgula ou ponto e vírgula</p>
                </>
              )}
              <input
                ref={entrada}
                id="arquivo-csv"
                type="file"
                accept=".csv,.txt,text/csv"
                onChange={aoEscolher}
                disabled={!hidratado}
                aria-describedby={erro ? idErro : undefined}
                className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
            </div>
          </div>
          {etapa === "arquivo" ? (
            <div>
              <Botao onClick={lerArquivo} disabled={pendente || !hidratado} aria-disabled={pendente || !hidratado}>
                {pendente ? "Lendo…" : "Ler arquivo"}
              </Botao>
            </div>
          ) : null}
        </section>
      ) : null}

      {etapa === "mapear" && analise ? (
        <section aria-labelledby="titulo-mapear" className="flex max-w-2xl flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:p-6">
          <h2 id="titulo-mapear" className="text-[1.0625rem] font-semibold">Mapear colunas</h2>
          <p>Diga ao PLUTOS o que é cada coluna. Escolha, para cada campo, a coluna do seu arquivo. O PLUTOS lembra a escolha para a próxima importação.</p>
          {analise.privadas.length > 0 ? <Mensagem tipo="info">Colunas ignoradas por privacidade: {analise.privadas.join(", ")}.</Mensagem> : null}
          <form
            noValidate
            onSubmit={(ev) => {
              ev.preventDefault();
              continuarMapeamento();
            }}
            className="flex flex-col gap-4"
          >
            {COLUNAS_MODELO.map((campo) => (
              <Selecao
                key={campo}
                id={`map-${campo}`}
                name={`map-${campo}`}
                rotulo={`${campo}${COLUNAS_OBRIGATORIAS.includes(campo) ? " (obrigatório)" : ""}`}
                ajuda={DESCRICAO_COLUNA[campo]}
                value={mapeamento[campo] ?? ""}
                onChange={(ev) => {
                  const { value } = ev.target;
                  setMapeamento((m) => {
                    const novo = { ...m };
                    if (value) novo[campo as ColunaModelo] = value;
                    else delete novo[campo as ColunaModelo];
                    return novo;
                  });
                }}
              >
                <option value="">(não usar)</option>
                {analise.colunas.map((c) => (
                  <option key={c.normalizado} value={c.normalizado}>
                    {c.original}
                    {c.amostra.length > 0 ? ` — ex.: ${c.amostra.filter(Boolean).join(" | ")}` : ""}
                  </option>
                ))}
              </Selecao>
            ))}
            <div className="flex gap-3">
              <Botao type="submit" disabled={pendente} aria-disabled={pendente}>
                {pendente ? "Gerando prévia…" : "Continuar para a prévia"}
              </Botao>
              <Botao variante="secundario" onClick={recomecar}>
                Escolher outro arquivo
              </Botao>
            </div>
          </form>
        </section>
      ) : null}

      {etapa === "revisar" && previa ? (
        <section aria-labelledby="titulo-revisar" className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:p-6">
          <h2 id="titulo-revisar" className="text-[1.0625rem] font-semibold">2. Revisar</h2>
          <div aria-live="polite" className="flex flex-col gap-1">
            <p>
              {previa.contagem.lidas} linhas lidas: {previa.contagem.prontas} prontas, {previa.contagem.comErro} com erro e {previa.contagem.ignoradas} ignoradas.
            </p>
            {previa.banco ? (
              <p>
                Se você confirmar: {previa.banco.novas} novas, {previa.banco.existentes} já existentes. Nada foi salvo ainda.
              </p>
            ) : null}
            {errosGerais.map((m) => (
              <p key={m} role="alert" className="font-medium text-destructive">
                {m}
              </p>
            ))}
            {errosPendentes > 0 ? (
              <p className="text-destructive">
                {errosPendentes} {errosPendentes === 1 ? "linha com erro precisa ser corrigida" : "linhas com erro precisam ser corrigidas"} no arquivo (e o arquivo enviado de novo) ou deixada de fora.
              </p>
            ) : null}
          </div>
          {previa.privadas.length > 0 ? <Mensagem tipo="info">Colunas ignoradas por privacidade: {previa.privadas.join(", ")}.</Mensagem> : null}

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex min-h-11 cursor-pointer items-center gap-2">
              <input type="checkbox" className="size-5 cursor-pointer accent-primary" checked={soProblemas} onChange={(ev) => setSoProblemas(ev.target.checked)} />
              Mostrar só erros e ignoradas
            </label>
            {errosPendentes > 0 ? (
              <Botao variante="secundario" onClick={deixarErrosDeFora}>
                Deixar de fora todas as linhas com erro
              </Botao>
            ) : null}
          </div>

          <div className="relative max-h-[32rem] overflow-auto rounded-md border border-border">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Prévia das linhas do arquivo</caption>
              <thead className="sticky top-0 bg-surface-muted text-xs font-semibold text-fg-muted">
                <tr className="border-b border-border">
                  <th scope="col" className="px-3 py-2.5 text-left">Linha</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Situação</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Operação</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Ativo</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Quantidade</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Preço</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Valor</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Observações</th>
                  <th scope="col" className="px-3 py-2.5 text-left">Deixar de fora</th>
                </tr>
              </thead>
              <tbody>
                {previa.linhas
                  .filter((l) => !soProblemas || l.situacao !== "pronta")
                  .map((l) => (
                    <tr key={l.numero} className={`border-t border-border align-top first:border-t-0 ${l.situacao === "erro" ? "bg-down-bg" : ""}`}>
                      <th scope="row" className={`num px-3 py-2.5 text-left font-normal ${l.situacao === "erro" ? "shadow-[inset_3px_0_0_var(--destructive)]" : ""}`}>{l.numero}</th>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 font-medium ${
                            l.situacao === "erro" ? "text-destructive" : l.situacao === "pronta" ? "text-up" : "text-fg-muted"
                          }`}
                        >
                          {l.situacao === "erro" ? <CircleAlert {...ICONE_PEQUENO} /> : l.situacao === "pronta" ? <CircleCheck {...ICONE_PEQUENO} /> : <Minus {...ICONE_PEQUENO} />}
                          <span>{ROTULO_SITUACAO[l.situacao]}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {l.resumo ? `${ROTULO_TIPO[l.resumo.tipo] ?? l.resumo.tipo} · ${formatarData(l.resumo.data)}` : "—"}
                      </td>
                      <td className="px-3 py-2.5">{l.resumo?.codigo ?? "—"}</td>
                      <td className="num px-3 py-2.5 text-right">{l.resumo?.quantidade ? formatarQuantidade(l.resumo.quantidade) : "—"}</td>
                      <td className="num px-3 py-2.5 text-right">{l.resumo?.preco ? formatarPrecoUnitario(l.resumo.preco) : "—"}</td>
                      <td className="num px-3 py-2.5 text-right">{l.resumo?.valor ? formatarMoeda(l.resumo.valor) : "—"}</td>
                      <td className="px-3 py-2.5">
                        {l.mensagens.length === 0 ? "—" : (
                          <ul className="list-disc pl-4">
                            {l.mensagens.map((m, i) => (
                              <li key={i}>{m.campo ? `${m.campo}: ` : ""}{m.mensagem}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-1 py-0">
                        {l.situacao === "ignorada" ? (
                          <span className="px-2">—</span>
                        ) : (
                          <span className="grid size-11 place-items-center">
                            <input
                              type="checkbox"
                              className="size-5 cursor-pointer accent-primary"
                              checked={fora.has(l.numero)}
                              onChange={() => alternar(l.numero)}
                              aria-label={`Deixar a linha ${l.numero} de fora`}
                            />
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap gap-3">
            <Botao onClick={confirmar} disabled={pendente || bloqueado || aImportar === 0} aria-disabled={pendente || bloqueado || aImportar === 0}>
              {pendente ? "Salvando…" : `Salvar ${aImportar} ${aImportar === 1 ? "lançamento" : "lançamentos"}`}
            </Botao>
            <Botao variante="secundario" onClick={recomecar}>
              Escolher outro arquivo
            </Botao>
          </div>
        </section>
      ) : null}

      {etapa === "resultado" && previa ? (
        <section aria-labelledby="titulo-resultado" className="flex max-w-2xl flex-col gap-4 rounded-lg border border-border bg-surface p-5 shadow-card sm:p-6">
          <h2 id="titulo-resultado" className="text-[1.0625rem] font-semibold">3. Resultado</h2>
          <div className="flex items-start gap-3 rounded-md border-l-[3px] border-up bg-up-bg p-3 text-foreground">
            <CircleCheck {...ICONE_PEQUENO} className="mt-0.5 shrink-0 text-up" />
            <p role="status">
              Importação concluída: {previa.banco?.novas ?? 0} novas, {previa.banco?.existentes ?? 0} já existentes
              {previa.importacaoId ? "." : ". Nada foi alterado: todas as linhas já estavam na sua carteira."}
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-3">
            <Link href="/carteira" className={classesBotao("primario")}>
              Ver carteira
            </Link>
            {previa.importacaoId ? (
              <ConfirmarExclusao
                acao={acoes.desfazer}
                id={previa.importacaoId}
                rotulo="Desfazer importação"
                rotuloConfirmar="Desfazer"
                pergunta="Desfazer esta importação? Os lançamentos deste arquivo serão apagados."
              />
            ) : null}
            <Botao variante="secundario" onClick={recomecar}>
              Importar outro arquivo
            </Botao>
          </div>
        </section>
      ) : null}
    </div>
  );
}
