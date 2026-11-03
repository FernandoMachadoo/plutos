import type { Metadata } from "next";
import { Botao } from "@/components/ui/botao";
import { Coluna } from "@/components/layout/coluna";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import { excluirConta, sair } from "@/modules/identidade/acoes";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Início" };

/** Area do app (placeholder do M0). So chega aqui quem o BANCO diz que e ativo e consentiu. */
export default async function Inicio() {
  await exigirRota("/");

  return (
    <Coluna titulo="PLUTOS">
      <p>Você está dentro. As telas de carteira, regras e sinais entram nas próximas etapas.</p>
      <form action={sair}>
        <Botao type="submit" variante="secundario">
          Sair
        </Botao>
      </form>
      <ExcluirConta acao={excluirConta} />
    </Coluna>
  );
}
