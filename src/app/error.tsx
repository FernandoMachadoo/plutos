"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function Erro({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Algo deu errado" tentar={retry} />;
}
