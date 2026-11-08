"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useState } from "react";
import { ICONE } from "@/components/ui/icones";
import { atributoDoTema, COOKIE_TEMA, type Tema } from "@/lib/tema";

const PROXIMO: Record<Tema, Tema> = { auto: "claro", claro: "escuro", escuro: "auto" };
const ROTULO: Record<Tema, string> = { auto: "automático (segue o sistema)", claro: "claro", escuro: "escuro" };

/**
 * Alterna Automatico, Claro e Escuro. A escolha vai para um cookie (lido no servidor, sem piscar na
 * recarga) e para o atributo data-theme de <html>; so as variaveis CSS mudam.
 */
export function AlternarTema({ inicial }: { inicial: Tema }) {
  const [tema, setTema] = useState<Tema>(inicial);

  function alternar() {
    const novo = PROXIMO[tema];
    const atributo = atributoDoTema(novo);
    if (atributo) document.documentElement.setAttribute("data-theme", atributo);
    else document.documentElement.removeAttribute("data-theme");
    document.cookie = `${COOKIE_TEMA}=${novo}; Path=/; Max-Age=31536000; SameSite=Lax`;
    setTema(novo);
  }

  const Icone = tema === "claro" ? Sun : tema === "escuro" ? Moon : Monitor;
  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={`Tema ${ROTULO[tema]}. Alternar tema`}
      className="inline-flex size-11 items-center justify-center rounded-md text-foreground transition-colors duration-150 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Icone {...ICONE} />
    </button>
  );
}
