import { ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { Coluna } from "@/components/layout/coluna";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import { Mensagem } from "@/components/ui/aviso";
import { Botao } from "@/components/ui/botao";
import { ICONE } from "@/components/ui/icones";
import { excluirConta, sair } from "@/modules/identidade/acoes";
import { MSG } from "@/modules/identidade/mensagens";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Acesso suspenso" };

export default async function PaginaAcessoSuspenso() {
  await exigirRota("/acesso-suspenso");

  return (
    <Coluna titulo="Acesso suspenso">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-full bg-warn-bg text-warn">
        <ShieldAlert {...ICONE} size={28} />
      </span>
      <Mensagem tipo="info">{MSG.acessoEncerrado}</Mensagem>
      <p>Se você acha que isso é um engano, fale com o titular do grupo.</p>
      <form action={sair}>
        <Botao type="submit" variante="secundario">
          Sair
        </Botao>
      </form>
      <ExcluirConta acao={excluirConta} />
    </Coluna>
  );
}
