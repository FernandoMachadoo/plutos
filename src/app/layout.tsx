import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Aviso } from "@/components/ui/aviso";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "PLUTOS", template: "%s · PLUTOS" },
  description: "Apoio à decisão de investimento. Não é recomendação de investimento.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="flex min-h-dvh flex-col">
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-md focus:bg-surface focus:p-3 focus:underline"
        >
          Pular para o conteúdo
        </a>
        {children}
        <footer className="mx-auto w-full max-w-xl px-4 pb-8">
          <Aviso forma="compacto" />
        </footer>
      </body>
    </html>
  );
}
