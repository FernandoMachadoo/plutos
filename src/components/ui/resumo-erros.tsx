"use client";

import { useEffect, useRef } from "react";

export interface ErroDeCampo {
  idCampo: string;
  mensagem: string;
}

/**
 * Resumo de erros do formulario (ER-16): recebe o foco quando aparece e liga
 * cada item ao campo correspondente.
 */
export function ResumoErros({ erros }: { erros: readonly ErroDeCampo[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const assinatura = erros.map((e) => `${e.idCampo}:${e.mensagem}`).join("|");

  useEffect(() => {
    if (assinatura) ref.current?.focus();
  }, [assinatura]);

  if (erros.length === 0) return null;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="alert"
      className="rounded-md border border-destructive bg-destructive-bg p-3 text-destructive focus-visible:outline-2 focus-visible:outline-ring"
    >
      <p className="font-semibold">
        {erros.length === 1 ? "Corrija 1 campo para continuar." : `Corrija ${erros.length} campos para continuar.`}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {erros.map((e) => (
          <li key={e.idCampo}>
            <a href={`#${e.idCampo}`} className="underline">
              {e.mensagem}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
