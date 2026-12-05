"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroNoticias({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar as notícias" tentar={retry} />;
}
