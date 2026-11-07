"use client";

import { Coluna } from "@/components/layout/coluna";
import { Botao } from "@/components/ui/botao";
import { MSG } from "@/modules/identidade/mensagens";

export default function ErroCarteira({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Coluna titulo="Não foi possível carregar a carteira">
      <p role="alert">{MSG.erroServidor}</p>
      <div>
        <Botao onClick={reset}>Tentar de novo</Botao>
      </div>
    </Coluna>
  );
}
