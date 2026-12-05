"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { Botao, classesBotao } from "@/components/ui/botao";
import { MSG } from "@/modules/identidade/mensagens";
import { Coluna } from "./coluna";

/**
 * Corpo comum das fronteiras de erro (error.tsx). Nunca exibe a mensagem nem a pilha do erro. "Tentar de novo"
 * usa o retry do Next, que busca os dados de novo no servidor; o foco vai para o botao.
 */
export function TelaDeErro({
  titulo,
  tentar,
  voltar = { href: "/", rotulo: "Voltar ao início" },
}: {
  titulo: string;
  tentar: () => void;
  voltar?: { href: string; rotulo: string };
}) {
  const botao = useRef<HTMLDivElement>(null);
  useEffect(() => {
    botao.current?.querySelector("button")?.focus();
  }, []);
  return (
    <Coluna titulo={titulo}>
      <p role="alert">{MSG.erroServidor}</p>
      <div ref={botao} className="flex flex-wrap items-center gap-3">
        <Botao onClick={tentar}>Tentar de novo</Botao>
        <Link href={voltar.href} className={classesBotao("secundario")}>
          {voltar.rotulo}
        </Link>
      </div>
    </Coluna>
  );
}
