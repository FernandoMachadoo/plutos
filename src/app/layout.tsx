import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { atributoDoTema, COOKIE_TEMA, lerTema } from "@/lib/tema";
import "./globals.css";

// Inter e baixada na compilacao e servida do proprio dominio (sem requisicao a terceiros em execucao).
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter", axes: ["opsz"] });

export const metadata: Metadata = {
  title: { default: "PLUTOS", template: "%s · PLUTOS" },
  description: "Apoio à decisão de investimento. Não é recomendação de investimento.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#09121e" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Tema fixado pelo usuario (cookie) e aplicado no servidor: a pagina ja chega no tema certo, sem piscar.
  const tema = lerTema((await cookies()).get(COOKIE_TEMA)?.value);
  return (
    <html lang="pt-BR" className={inter.variable} data-theme={atributoDoTema(tema)}>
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
