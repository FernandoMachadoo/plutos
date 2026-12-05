"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroCarteira({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar a carteira" tentar={retry} />;
}
