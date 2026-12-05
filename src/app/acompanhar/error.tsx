"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroAcompanhar({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar a lista de acompanhamento" tentar={retry} />;
}
