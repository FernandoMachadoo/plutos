import { AnuncioCarregando, Bloco, BlocoCartoes } from "@/components/layout/esqueleto";

/** Carregamento de /fontes-e-avisos. A tela e publica ou logada: o esqueleto nao supoe nenhum dos dois shells. */
export default function CarregandoFontes() {
  return (
    <main id="conteudo" aria-busy="true" className="mx-auto flex min-h-dvh w-full max-w-[960px] flex-col gap-5 px-4 py-8 sm:px-8">
      <AnuncioCarregando />
      <Bloco className="h-8 w-56 rounded-md" />
      <Bloco className="h-[120px] rounded-lg" />
      <BlocoCartoes />
    </main>
  );
}
