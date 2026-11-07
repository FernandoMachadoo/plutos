import type { Metadata } from "next";
import { Coluna } from "@/components/layout/coluna";
import { FormEntrar } from "@/components/identidade/form-entrar";
import { Mensagem } from "@/components/ui/aviso";
import { entrar } from "@/modules/identidade/acoes";
import { textoDoAviso } from "@/modules/identidade/avisos-entrar";
import { MSG } from "@/modules/identidade/mensagens";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Entrar" };

export default async function PaginaEntrar({
  searchParams,
}: {
  searchParams: Promise<{ [chave: string]: string | string[] | undefined }>;
}) {
  const [situacao, params] = await Promise.all([exigirRota("/entrar"), searchParams]);
  const chave = typeof params.aviso === "string" ? params.aviso : undefined;
  // Somente chaves conhecidas viram texto: nada vindo da URL e exibido diretamente.
  const aviso = textoDoAviso(chave);

  return (
    <Coluna titulo="Entrar">
      {aviso ? <Mensagem tipo="info">{aviso}</Mensagem> : null}
      {situacao.tipo === "erro" ? <Mensagem tipo="erro">{MSG.erroServidor}</Mensagem> : null}
      <FormEntrar acao={entrar} />
    </Coluna>
  );
}
