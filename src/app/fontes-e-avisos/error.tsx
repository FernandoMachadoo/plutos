"use client";

import { TelaDeErro } from "@/components/layout/tela-de-erro";

export default function ErroFontes({ retry }: { retry: () => void }) {
  return <TelaDeErro titulo="Não foi possível carregar as fontes e avisos" tentar={retry} />;
}
