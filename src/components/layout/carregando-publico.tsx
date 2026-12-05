import { Coluna } from "./coluna";
import { AnuncioCarregando, Bloco } from "./esqueleto";

/** Carregamento das telas publicas (entrar, consentimento, definir senha, acesso suspenso): campos e botao. */
export function CarregandoPublico({ largura = "estreita" }: { largura?: "estreita" | "leitura" }) {
  return (
    <Coluna titulo="" largura={largura} carregando>
      <AnuncioCarregando />
      <Bloco className="h-11 rounded-md" />
      <Bloco className="h-11 rounded-md" />
      <Bloco className="h-11 w-32 rounded-md" />
    </Coluna>
  );
}
