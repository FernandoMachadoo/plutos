"use client";

import { Coluna } from "@/components/layout/coluna";
import { Botao } from "@/components/ui/botao";
import { MSG } from "@/modules/identidade/mensagens";

export default function Erro({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Coluna titulo="Algo deu errado">
      <p role="alert">{MSG.erroServidor}</p>
      <div>
        <Botao onClick={reset}>Tentar de novo</Botao>
      </div>
    </Coluna>
  );
}
