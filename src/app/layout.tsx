import type { Metadata } from "next";
import { Inter } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Inter e baixada na compilacao e servida do proprio dominio (sem requisicao a terceiros em execucao).
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter", axes: ["opsz"] });

export const metadata: Metadata = {
  title: { default: "PLUTOS", template: "%s · PLUTOS" },
  description: "Apoio à decisão de investimento. Não é recomendação de investimento.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt-BR" className={inter.variable}>
      <body>
        <a
          href="#conteudo"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:text-foreground focus:shadow-float"
        >
          Pular para o conteúdo
        </a>
        {children}
      </body>
    </html>
  );
}
