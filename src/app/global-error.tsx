"use client";

import "./globals.css";
import { MSG } from "@/modules/identidade/mensagens";

/** Ultimo recurso: falha no proprio layout raiz. Traz o seu <html> e nao depende do tema escolhido. */
export default function ErroGlobal({ retry }: { retry: () => void }) {
  return (
    <html lang="pt-BR">
      <body>
        <main className="mx-auto flex min-h-dvh max-w-[420px] flex-col justify-center gap-5 px-4">
          <title>Algo deu errado · PLUTOS</title>
          <h1 className="text-2xl font-[650]">Algo deu errado</h1>
          <p role="alert">{MSG.erroServidor}</p>
          <div>
            <button
              type="button"
              onClick={() => retry()}
              className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Tentar de novo
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
