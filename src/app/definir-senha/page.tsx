import type { Metadata } from "next";
import Link from "next/link";
import { Coluna } from "@/components/layout/coluna";
import { FormDefinirSenha } from "@/components/identidade/form-definir-senha";
import { Mensagem } from "@/components/ui/aviso";
import { classesBotao } from "@/components/ui/botao";
import { definirSenha } from "@/modules/identidade/acoes";
import { MSG } from "@/modules/identidade/mensagens";
import { obterSituacao } from "@/server/sessao";

export const metadata: Metadata = { title: "Criar senha" };

/** Destino do link de convite (apos /auth/confirm criar a sessao). */
export default async function PaginaDefinirSenha() {
  const situacao = await obterSituacao();

  if (situacao.tipo === "sem-sessao") {
    return (
      <Coluna titulo="Criar senha">
        <Mensagem tipo="erro">{MSG.conviteInvalido}</Mensagem>
        <p>
          <Link href="/entrar" className={classesBotao("secundario")}>
            Voltar para entrar
          </Link>
        </p>
      </Coluna>
    );
  }

  return (
    <Coluna titulo="Crie a sua senha">
      <p>Falta pouco. Defina uma senha para entrar no PLUTOS. Depois você verá como o PLUTOS trata os seus dados.</p>
      <FormDefinirSenha acao={definirSenha} />
    </Coluna>
  );
}
