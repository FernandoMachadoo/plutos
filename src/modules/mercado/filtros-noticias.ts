import { ehCodigoValido, normalizarCodigo } from "./acompanhar";

/**
 * Filtros de /noticias (formulario GET, sem JavaScript). Tudo o que vem da URL e validado contra
 * listas fixas antes de chegar ao banco; o que nao reconhece cai no padrao.
 */
export const PERIODOS_NOTICIAS = [
  { valor: "24h", rotulo: "24 horas", extenso: "24 horas", horas: 24 },
  { valor: "72h", rotulo: "72 horas", extenso: "3 dias", horas: 72 },
  { valor: "7d", rotulo: "7 dias", extenso: "7 dias", horas: 168 },
  { valor: "30d", rotulo: "30 dias", extenso: "30 dias", horas: 720 },
] as const;
export type PeriodoNoticias = (typeof PERIODOS_NOTICIAS)[number]["valor"];

export const FONTES_FILTRO = [
  { valor: "todas", rotulo: "Todas", ids: null },
  { valor: "cvm", rotulo: "CVM", ids: ["cvm-ipe"] },
  { valor: "gdelt", rotulo: "GDELT", ids: ["gdelt"] },
  { valor: "sec", rotulo: "SEC", ids: ["sec-edgar"] },
] as const;
export type FonteFiltro = (typeof FONTES_FILTRO)[number]["valor"];

export interface FiltrosNoticias {
  /** null = nao informado (vale o padrao: meus ativos se ha ativos, senao todas). */
  escopo: "meus" | "todas" | null;
  ativo: string | null;
  periodo: PeriodoNoticias;
  fonte: FonteFiltro;
  antes: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

const um = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export function lerFiltrosNoticias(busca: Record<string, string | string[] | undefined>): FiltrosNoticias {
  const escopo = um(busca.escopo);
  const periodo = PERIODOS_NOTICIAS.find((p) => p.valor === um(busca.periodo))?.valor ?? "72h";
  const fonte = FONTES_FILTRO.find((f) => f.valor === um(busca.fonte))?.valor ?? "todas";
  const ativoBruto = normalizarCodigo(um(busca.ativo));
  const antes = um(busca.antes);
  return {
    escopo: escopo === "meus" || escopo === "todas" ? escopo : null,
    ativo: ehCodigoValido(ativoBruto) ? ativoBruto : null,
    periodo,
    fonte,
    antes: antes && ISO.test(antes) ? antes : null,
  };
}

/** Querystring estavel dos filtros (so o que difere do padrao), para os links de "Ver anteriores" e "Ampliar". */
export function consultaDosFiltros(f: FiltrosNoticias, trocas: Partial<FiltrosNoticias> = {}): string {
  const x = { ...f, ...trocas };
  const params = new URLSearchParams();
  if (x.escopo) params.set("escopo", x.escopo);
  if (x.ativo) params.set("ativo", x.ativo);
  if (x.periodo !== "72h") params.set("periodo", x.periodo);
  if (x.fonte !== "todas") params.set("fonte", x.fonte);
  if (x.antes) params.set("antes", x.antes);
  const s = params.toString();
  return s ? `?${s}` : "";
}

export const horasDoPeriodo = (p: PeriodoNoticias): number => PERIODOS_NOTICIAS.find((x) => x.valor === p)?.horas ?? 72;
export const idsDaFonte = (f: FonteFiltro): readonly string[] | null => FONTES_FILTRO.find((x) => x.valor === f)?.ids ?? null;
