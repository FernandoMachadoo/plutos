"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroStatus({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar o status das fontes" tentar={retry} />;
}
