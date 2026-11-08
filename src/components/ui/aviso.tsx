import { CircleAlert, Info } from "lucide-react";
import Link from "next/link";
import { AVISO_COMPACTO, AVISO_COMPLETO } from "@/lib/avisos";
import { ICONE_PEQUENO } from "./icones";

/** Aviso fixo (conteudo-e-avisos.md, secao 2). Nao recolhivel nem dispensavel. */
export function Aviso({ forma }: { forma: "completo" | "compacto" }) {
  const completo = forma === "completo";
  return (
    <aside
      aria-label="Aviso"
      className={`flex gap-3 rounded-md bg-surface-muted p-4 text-foreground ${completo ? "text-[0.9375rem]" : "text-[0.8125rem]"}`}
    >
      <Info {...ICONE_PEQUENO} className="mt-0.5 shrink-0 text-fg-muted" />
      <p>
        <strong className="font-semibold">Aviso. </strong>
        {completo ? AVISO_COMPLETO : AVISO_COMPACTO}{" "}
        {completo ? null : (
          <Link href="/fontes-e-avisos" className="text-link underline underline-offset-2">
            Aviso completo
          </Link>
        )}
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
  const erro = tipo === "erro";
  return (
    <div
      role={erro ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-md border-l-[3px] p-3 ${
        erro ? "border-destructive bg-destructive-bg text-destructive" : "border-info bg-info-bg text-foreground"
      }`}
    >
      {erro ? (
        <CircleAlert {...ICONE_PEQUENO} className="mt-0.5 shrink-0" />
      ) : (
        <Info {...ICONE_PEQUENO} className="mt-0.5 shrink-0 text-info" />
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}
