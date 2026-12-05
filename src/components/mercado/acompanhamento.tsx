import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { Botao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { formatarMoeda } from "@/domain/carteira/formato";
import { pararDeAcompanharAcao } from "@/modules/mercado/acoes";
import { ordenarLista, type DirecaoLista, type LinhaListaVista, type OrdemLista } from "@/modules/mercado/visao";
import { SeloMercado } from "./selo-mercado";
import { VariacaoPct } from "./variacao-pct";

/** Lista de acompanhamento (m2-telas-mercado.md, 4.2 e 4.3): duas origens em grupos fixos, tabela >= 720 px, lista no celular. */
function CabecalhoOrdenavel({ rotulo, chave, ordem, dir, alinhar }: { rotulo: string; chave: OrdemLista; ordem: OrdemLista; dir: DirecaoLista; alinhar?: "right" }) {
  const ativo = ordem === chave;
  const proxima: DirecaoLista = ativo && dir === "asc" ? "desc" : "asc";
  return (
    <th
      scope="col"
      aria-sort={ativo ? (dir === "asc" ? "ascending" : "descending") : "none"}
      className={`px-4 text-xs font-semibold first:pl-5 ${alinhar === "right" ? "text-right" : "text-left"}`}
    >
      <Link
        href={`/acompanhar?ordem=${chave}&dir=${proxima}`}
        className={`inline-flex min-h-11 items-center gap-1 underline-offset-4 hover:text-foreground hover:underline ${ativo ? "text-foreground" : ""}`}
        aria-label={`Ordenar por ${rotulo.toLowerCase()}, ${proxima === "asc" ? "crescente" : "decrescente"}`}
      >
        {rotulo}
        {ativo ? dir === "asc" ? <ArrowUp {...ICONE_PEQUENO} size={14} /> : <ArrowDown {...ICONE_PEQUENO} size={14} /> : null}
      </Link>
    </th>
  );
}

function Codigo({ l }: { l: LinhaListaVista }) {
  return (
    <div className="grid justify-items-start gap-[3px]">
      <Link
        href={`/ativos/${encodeURIComponent(l.codigo)}?de=acompanhar`}
        className="cod font-[650] tracking-[0.01em] text-foreground underline decoration-border-strong decoration-1 underline-offset-4 hover:text-link hover:decoration-link"
      >
        {l.codigo}
      </Link>
      {l.nome && l.nome !== l.codigo ? <span className="text-[0.8125rem] font-normal text-fg-muted">{l.nome}</span> : null}
      <SeloMercado selo={l.selo} />
    </div>
  );
}

/** "Parar de acompanhar" e reversivel: sem dialogo. O nome acessivel inclui o codigo (WCAG 2.5.3: contem o texto visivel). */
function BotaoParar({ l }: { l: LinhaListaVista }) {
  if (!l.ativoId) return null;
  return (
    <form action={pararDeAcompanharAcao}>
      <input type="hidden" name="ativo_id" value={l.ativoId} />
      <input type="hidden" name="codigo" value={l.codigo} />
      <input type="hidden" name="classe" value={l.classe} />
      <Botao type="submit" variante="destrutivo-texto" className="lg:whitespace-nowrap" aria-label={`Parar de acompanhar: ${l.codigo}`}>
        Parar de acompanhar
      </Botao>
    </form>
  );
}

interface Grupo {
  id: "carteira" | "adicionados";
  titulo: string;
  linhas: LinhaListaVista[];
  vazio?: string;
}

function montarGrupos(linhas: readonly LinhaListaVista[], ordem: OrdemLista, dir: DirecaoLista): Grupo[] {
  const carteira = ordenarLista(linhas.filter((l) => l.origem === "carteira"), ordem, dir);
  const adicionados = ordenarLista(linhas.filter((l) => l.origem === "adicionado"), ordem, dir);
  const grupos: Grupo[] = [];
  if (carteira.length > 0) grupos.push({ id: "carteira", titulo: "Da sua carteira", linhas: carteira });
  if (adicionados.length > 0) grupos.push({ id: "adicionados", titulo: "Adicionados por você", linhas: adicionados });
  else if (carteira.length > 0) {
    grupos.push({ id: "adicionados", titulo: "Adicionados por você", linhas: [], vazio: "Você ainda não adicionou nenhum ativo. Use o campo acima." });
  }
  return grupos;
}

export function TabelaAcompanhamento({ linhas, ordem, dir }: { linhas: readonly LinhaListaVista[]; ordem: OrdemLista; dir: DirecaoLista }) {
  const grupos = montarGrupos(linhas, ordem, dir);
  return (
    <section aria-labelledby="titulo-lista" className="rounded-lg border border-border bg-surface shadow-card">
      <div className="flex items-baseline justify-between gap-3 px-5 pb-3 pt-5">
        <h2 id="titulo-lista" className="text-[1.0625rem] font-semibold tracking-[-0.005em]">
          Ativos que você acompanha
        </h2>
        <p className="text-[0.8125rem] text-fg-muted">Agrupados por origem</p>
      </div>

      {/* Celular (< 720 px): lista agrupada. Esquerda: codigo, nome e selo. Direita: cotacao e variacao. */}
      <div className="sm:hidden">
        {grupos.map((g) => (
          <section key={g.id} aria-label={g.titulo}>
            <h3 className="border-t border-border bg-surface-muted px-5 py-2.5 text-[0.8125rem] font-semibold text-fg-muted">
              {g.titulo} ({g.linhas.length})
            </h3>
            {g.vazio ? (
              <p className="border-t border-border px-5 py-3.5 text-sm text-fg-muted">{g.vazio}</p>
            ) : (
              <ul>
                {g.linhas.map((l) => (
                  <li key={`${l.classe}-${l.codigo}`} className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 border-t border-border px-5 py-3.5">
                    <Codigo l={l} />
                    <div className="grid content-start justify-items-end gap-0.5 text-sm">
                      <span className="num font-semibold">{formatarMoeda(l.preco)}</span>
                      <VariacaoPct valor={l.variacaoPct} />
                    </div>
                    <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 text-sm text-fg-muted">
                      <span>Atualização: {l.atualizacao}</span>
                      {l.origem === "adicionado" ? <BotaoParar l={l} /> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>

      {/* >= 720 px: tabela. */}
      <div className="relative hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-left text-sm">
          <caption className="sr-only">Ativos que você acompanha, agrupados por origem</caption>
          <thead>
            <tr className="border-y border-border bg-surface-muted text-fg-muted">
              <CabecalhoOrdenavel rotulo="Ativo" chave="ativo" ordem={ordem} dir={dir} />
              <th scope="col" className="whitespace-nowrap px-4 text-right text-xs font-semibold">Última cotação</th>
              <CabecalhoOrdenavel rotulo="Variação no dia" chave="variacao" ordem={ordem} dir={dir} alinhar="right" />
              <th scope="col" className="whitespace-nowrap px-4 text-left text-xs font-semibold">Atualização</th>
              <th scope="col" className="whitespace-nowrap py-2.5 pl-4 pr-5 text-right text-xs font-semibold">Ação</th>
            </tr>
          </thead>
          {grupos.map((g) => (
            <tbody key={g.id}>
              <tr>
                <th scope="rowgroup" colSpan={5} className="px-5 pb-2 pt-3.5 text-left text-[0.8125rem] font-semibold text-fg-muted">
                  {g.titulo} ({g.linhas.length})
                </th>
              </tr>
              {g.vazio ? (
                <tr className="border-t border-border">
                  <td colSpan={5} className="px-5 py-3.5 text-fg-muted">{g.vazio}</td>
                </tr>
              ) : (
                g.linhas.map((l) => (
                  <tr key={`${l.classe}-${l.codigo}`} className="border-t border-border align-top hover:bg-surface-muted">
                    <th scope="row" className="py-3 pl-5 pr-4 text-left font-normal">
                      <Codigo l={l} />
                    </th>
                    <td className="num px-4 py-3.5 text-right font-semibold">{formatarMoeda(l.preco)}</td>
                    <td className="px-4 py-3.5 text-right">
                      <VariacaoPct valor={l.variacaoPct} />
                    </td>
                    <td className="px-4 py-3.5">{l.atualizacao}</td>
                    <td className="py-2 pl-4 pr-5 text-right">
                      {l.origem === "adicionado" ? (
                        <div className="flex justify-end">
                          <BotaoParar l={l} />
                        </div>
                      ) : (
                        <span className="text-fg-subtle">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}
