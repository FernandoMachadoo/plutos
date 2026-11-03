import Link from "next/link";
import { Coluna } from "@/components/layout/coluna";
import { classesBotao } from "@/components/ui/botao";

export default function NaoEncontrada() {
  return (
    <Coluna titulo="Página não encontrada">
      <p>O endereço pode estar errado ou a página foi movida.</p>
      <p>
        <Link href="/" className={classesBotao("secundario")}>
          Voltar ao início
        </Link>
      </p>
    </Coluna>
  );
}
