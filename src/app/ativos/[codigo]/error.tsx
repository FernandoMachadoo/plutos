"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroAtivo({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar este ativo" tentar={retry} voltar={{ href: "/acompanhar", rotulo: "Lista de acompanhamento" }} />;
}
