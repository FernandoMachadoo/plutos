import {
  CalendarDays,
  CircleCheck,
  Clock,
  Hourglass,
  Info,
  KeyRound,
  PenLine,
  PowerOff,
  RefreshCw,
  SearchX,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { ICONE_PEQUENO } from "@/components/ui/icones";

/** O que o selo precisa para se desenhar: vem pronto das funcoes puras de dominio (frescor e estado da fonte). */
export interface SeloDados {
  estado: string;
  tom: "neutro" | "info" | "alerta";
  forte: boolean;
  texto: string;
  /** So para leitor de tela. */
  textoExtra?: string | undefined;
}

/**
 * Selo de procedencia e frescor do dado de mercado (m2-telas-mercado.md, secao 3.2). Mesmo tamanho do
 * selo do M1 (12 px, 500, icone de 14 px). O estado e dito por TEXTO, icone e peso; a cor e reforco.
 * `data-estado` serve ao E2E: nenhum teste le cor.
 */
const CLASSE_BASE = "inline-flex max-w-full items-start gap-1.5 text-xs font-medium leading-snug";

const CLASSE_TOM = {
  neutro: "text-fg-muted",
  info: "rounded-lg bg-info-bg px-2.5 py-0.5 text-info",
  alerta: "rounded-lg bg-warn-bg px-2.5 py-0.5 text-warn shadow-[inset_0_0_0_1px_var(--warn-line)]",
  alertaForte: "rounded-lg bg-warn-bg px-2.5 py-0.5 font-semibold text-warn shadow-[inset_0_0_0_1.5px_var(--warn)]",
} as const;

const ICONES: Record<string, LucideIcon> = {
  atualizado: RefreshCw,
  fechado: CalendarDays,
  atrasado: Clock,
  desatualizado: TriangleAlert,
  sem_cotacao: SearchX,
  sem_cobertura: Info,
  aguardando: Hourglass,
  preco_manual: PenLine,
  preco_manual_atrasado: Clock,
  em_dia: CircleCheck,
  atrasada: Clock,
  falhou: TriangleAlert,
  desligada: PowerOff,
  sem_chave: KeyRound,
};

export function SeloMercado({ selo, className = "" }: { selo: SeloDados; className?: string }) {
  const Icone = ICONES[selo.estado] ?? Info;
  const tom = selo.tom === "alerta" && selo.forte ? "alertaForte" : selo.tom;
  return (
    <span data-estado={selo.estado} className={`${CLASSE_BASE} ${CLASSE_TOM[tom]} ${className}`.trim()}>
      <Icone {...ICONE_PEQUENO} size={14} className="mt-px shrink-0" />
      <span>
        {selo.texto}
        {selo.textoExtra ? <span className="sr-only"> {selo.textoExtra}</span> : null}
      </span>
    </span>
  );
}
