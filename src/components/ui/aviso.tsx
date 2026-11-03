import Link from "next/link";
import { AVISO_COMPACTO, AVISO_COMPLETO } from "@/lib/avisos";

/** Aviso fixo (conteudo-e-avisos.md, secao 2). Nao recolhivel nem dispensavel. */
export function Aviso({ forma }: { forma: "completo" | "compacto" }) {
  return (
    <aside aria-label="Aviso" className="rounded-lg border border-border bg-surface-muted p-3">
      <p className="text-sm text-foreground">
        <strong className="font-semibold">Aviso. </strong>
        {forma === "completo" ? AVISO_COMPLETO : AVISO_COMPACTO}{" "}
        {forma === "compacto" ? (
          <Link href="/fontes-e-avisos" className="text-link underline">
            Aviso completo
          </Link>
        ) : null}
      </p>
    </aside>
  );
}

/** Mensagem de erro ou informacao de pagina, anunciada por leitores de tela. */
export function Mensagem({
  tipo,
  children,
}: {
  tipo: "erro" | "info";
  children: React.ReactNode;
}) {
  const classes =
    tipo === "erro"
      ? "border-destructive bg-destructive-bg text-destructive"
      : "border-border bg-surface-muted text-foreground";
  return (
    <p role={tipo === "erro" ? "alert" : "status"} className={`rounded-md border p-3 ${classes}`}>
      {children}
    </p>
  );
}
