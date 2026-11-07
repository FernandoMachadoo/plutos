"use client";

import Link from "next/link";
import { useId, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { LIMITE_BYTES } from "@/domain/carteira/csv";
import { formatarData, formatarMoeda, formatarPrecoUnitario, formatarQuantidade } from "@/domain/carteira/formato";
import { COLUNAS_MODELO, COLUNAS_OBRIGATORIAS, DESCRICAO_COLUNA, type ColunaModelo, type Mapeamento } from "@/domain/carteira/importacao";
import { Mensagem } from "@/components/ui/aviso";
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
      <ol className="flex flex-wrap gap-x-6 gap-y-1" aria-label="Etapas da importação">
        {ETAPAS.map((e, i) => (
          <li key={e.id} aria-current={passo === e.id ? "step" : undefined} className={passo === e.id ? "font-semibold" : "text-fg-muted"}>
            {i + 1}. {e.rotulo}
          </li>
        ))}
      </ol>

      {erro ? (
        <p id={idErro} role="alert" className="rounded-md border border-destructive bg-destructive-bg p-3 text-destructive">
          {erro}
        </p>
      ) : null}
      {erro && repetir ? (
        <div>
          <Botao variante="secundario" onClick={repetir} disabled={pendente} aria-disabled={pendente}>
            Tentar novamente
          </Botao>
        </div>
      ) : null}

      {etapa === "arquivo" || etapa === "mapear" ? (
        <section aria-labelledby="titulo-arquivo" className="flex max-w-2xl flex-col gap-4">
          <h2 id="titulo-arquivo" className="text-lg font-semibold">1. Arquivo</h2>
          <p>
            O PLUTOS lê o arquivo para extrair ativos, quantidades, preços e datas. O arquivo não é guardado: é processado e descartado. Não inclua CPF, número de conta nem senha; o PLUTOS não se conecta à corretora.
          </p>
          <p className="text-fg-muted">
            Aceitamos arquivos CSV de até 1 MB e 2.000 linhas, separados por ponto e vírgula ou vírgula, em UTF-8 ou Windows-1252.{" "}
            <a href="/carteira/importar/modelo" download className="text-link underline">
              Baixar modelo de planilha
            </a>
          </p>
          <div className="flex flex-col gap-1">
            <label htmlFor="arquivo-csv" className="font-semibold">Arquivo CSV</label>
            <input
              ref={entrada}
              id="arquivo-csv"
              type="file"
              accept=".csv,.txt,text/csv"
              onChange={aoEscolher}
              disabled={!hidratado}
              aria-describedby={erro ? idErro : undefined}
              className="min-h-11 w-full rounded-md border border-border-strong bg-surface p-2 text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            />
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
        <section aria-labelledby="titulo-mapear" className="flex max-w-2xl flex-col gap-4">
          <h2 id="titulo-mapear" className="text-lg font-semibold">Mapear colunas</h2>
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
        <section aria-labelledby="titulo-revisar" className="flex flex-col gap-4">
          <h2 id="titulo-revisar" className="text-lg font-semibold">2. Revisar</h2>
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
              <p key={m} role="alert" className="text-destructive">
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
            <label className="flex min-h-11 items-center gap-2">
              <input type="checkbox" className="size-5 accent-primary" checked={soProblemas} onChange={(ev) => setSoProblemas(ev.target.checked)} />
              Mostrar só erros e ignoradas
            </label>
            {errosPendentes > 0 ? (
              <Botao variante="secundario" onClick={deixarErrosDeFora}>
                Deixar de fora todas as linhas com erro
              </Botao>
            ) : null}
          </div>

          <div className="relative max-h-[32rem] overflow-auto">
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Prévia das linhas do arquivo</caption>
              <thead className="sticky top-0 bg-background">
                <tr className="border-b border-border-strong">
                  <th scope="col" className="py-2 pr-3">Linha</th>
                  <th scope="col" className="py-2 pr-3">Situação</th>
                  <th scope="col" className="py-2 pr-3">Operação</th>
                  <th scope="col" className="py-2 pr-3">Ativo</th>
                  <th scope="col" className="py-2 pr-3 text-right">Quantidade</th>
                  <th scope="col" className="py-2 pr-3 text-right">Preço</th>
                  <th scope="col" className="py-2 pr-3 text-right">Valor</th>
                  <th scope="col" className="py-2 pr-3">Observações</th>
                  <th scope="col" className="py-2">Deixar de fora</th>
                </tr>
              </thead>
              <tbody>
                {previa.linhas
                  .filter((l) => !soProblemas || l.situacao !== "pronta")
                  .map((l) => (
                    <tr key={l.numero} className="border-b border-border align-top">
                      <th scope="row" className="py-2 pr-3 text-left font-normal tabular-nums">{l.numero}</th>
                      <td className="py-2 pr-3">
                        <span className={l.situacao === "erro" ? "font-semibold text-destructive" : ""}>{ROTULO_SITUACAO[l.situacao]}</span>
                      </td>
                      <td className="py-2 pr-3">
                        {l.resumo ? `${ROTULO_TIPO[l.resumo.tipo] ?? l.resumo.tipo} · ${formatarData(l.resumo.data)}` : "—"}
                      </td>
                      <td className="py-2 pr-3">{l.resumo?.codigo ?? "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{l.resumo?.quantidade ? formatarQuantidade(l.resumo.quantidade) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{l.resumo?.preco ? formatarPrecoUnitario(l.resumo.preco) : "—"}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{l.resumo?.valor ? formatarMoeda(l.resumo.valor) : "—"}</td>
                      <td className="py-2 pr-3">
                        {l.mensagens.length === 0 ? "—" : (
                          <ul className="list-disc pl-4">
                            {l.mensagens.map((m, i) => (
                              <li key={i}>{m.campo ? `${m.campo}: ` : ""}{m.mensagem}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="py-2">
                        {l.situacao === "ignorada" ? (
                          "—"
                        ) : (
                          <input
                            type="checkbox"
                            className="size-5 accent-primary"
                            checked={fora.has(l.numero)}
                            onChange={() => alternar(l.numero)}
                            aria-label={`Deixar a linha ${l.numero} de fora`}
                          />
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
        <section aria-labelledby="titulo-resultado" className="flex max-w-2xl flex-col gap-4">
          <h2 id="titulo-resultado" className="text-lg font-semibold">3. Resultado</h2>
          <p role="status">
            Importação concluída: {previa.banco?.novas ?? 0} novas, {previa.banco?.existentes ?? 0} já existentes
            {previa.importacaoId ? "." : ". Nada foi alterado: todas as linhas já estavam na sua carteira."}
          </p>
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
