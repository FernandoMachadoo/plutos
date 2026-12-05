import Link from "next/link";
import { Botao, classesBotao } from "@/components/ui/botao";
import { GrupoRadio, Selecao } from "@/components/ui/selecao";
import { FONTES_FILTRO, PERIODOS_NOTICIAS, type FiltrosNoticias } from "@/modules/mercado/filtros-noticias";

/**
 * Filtros das noticias (m2-telas-mercado.md, 7.4): formulario GET, sem JavaScript. O `prefixo` evita ids
 * repetidos quando o mesmo formulario aparece no celular (dentro de um details) e no desktop.
 */
export function FiltrosNoticiasForm({
  prefixo,
  valores,
  escopoEfetivo,
  codigos,
}: {
  prefixo: string;
  valores: FiltrosNoticias;
  escopoEfetivo: "meus" | "todas";
  codigos: readonly string[];
}) {
  return (
    <form method="get" action="/noticias" className="flex flex-col gap-4">
      <fieldset className="flex min-w-0 flex-col gap-4 border-0 p-0">
        <legend className="sr-only">Filtros</legend>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[auto_repeat(3,minmax(0,1fr))] lg:items-end">
          <GrupoRadio
            id={`${prefixo}-escopo`}
            legenda="Escopo"
            name="escopo"
            defaultValue={escopoEfetivo}
            opcoes={[
              { valor: "meus", rotulo: "Meus ativos" },
              { valor: "todas", rotulo: "Todas" },
            ]}
          />
          <Selecao id={`${prefixo}-ativo`} name="ativo" rotulo="Ativo" defaultValue={valores.ativo ?? ""}>
            <option value="">Qualquer</option>
            {codigos.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Selecao>
          <Selecao id={`${prefixo}-periodo`} name="periodo" rotulo="Período" defaultValue={valores.periodo}>
            {PERIODOS_NOTICIAS.map((p) => (
              <option key={p.valor} value={p.valor}>
                {p.rotulo}
              </option>
            ))}
          </Selecao>
          <Selecao id={`${prefixo}-fonte`} name="fonte" rotulo="Fonte" defaultValue={valores.fonte}>
            {FONTES_FILTRO.map((f) => (
              <option key={f.valor} value={f.valor}>
                {f.rotulo}
              </option>
            ))}
          </Selecao>
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3">
        <Botao type="submit" variante="secundario">
          Aplicar filtros
        </Botao>
        <Link href="/noticias" className={classesBotao("fantasma")}>
          Limpar filtros
        </Link>
      </div>
    </form>
  );
}
