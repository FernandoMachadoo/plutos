import { LogOut } from "lucide-react";
import { cookies } from "next/headers";
import { Botao } from "@/components/ui/botao";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { COOKIE_TEMA, lerTema } from "@/lib/tema";
import { sair } from "@/modules/identidade/acoes";
import { obterEmailDaSessao } from "@/server/sessao";
import { AlternarTema } from "./alternar-tema";

/**
 * Conta na barra superior: avatar com a inicial, e-mail (so texto, lido no servidor) e "Sair".
 * Este e o UNICO botao "Sair" das telas logadas (no celular, so o icone, com aria-label).
 */
export async function Usuario() {
  const email = await obterEmailDaSessao();
  const tema = lerTema((await cookies()).get(COOKIE_TEMA)?.value);
  return (
    <>
      <AlternarTema inicial={tema} />
      {email ? (
        <div className="flex items-center gap-2.5 pr-1">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-selected text-[0.8125rem] font-bold text-primary"
          >
            {email.charAt(0).toUpperCase()}
          </span>
          <span className="sr-only sm:not-sr-only sm:max-w-[220px] sm:truncate sm:text-[0.8125rem] sm:text-fg-muted">{email}</span>
        </div>
      ) : null}
      <form action={sair}>
        <Botao type="submit" variante="secundario" aria-label="Sair" className="w-11 px-0 sm:w-auto sm:px-3.5">
          <LogOut {...ICONE_PEQUENO} />
          <span className="hidden sm:inline">Sair</span>
        </Botao>
      </form>
    </>
  );
}
