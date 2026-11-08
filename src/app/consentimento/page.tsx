import type { Metadata } from "next";
import { Coluna } from "@/components/layout/coluna";
import { FormConsentimento } from "@/components/identidade/form-consentimento";
import { Aviso } from "@/components/ui/aviso";
import { aceitarConsentimento } from "@/modules/identidade/acoes";
import { ITENS_TERMO, VERSAO_TERMO } from "@/modules/identidade/termo";
import { exigirRota } from "@/server/sessao";

export const metadata: Metadata = { title: "Como o PLUTOS trata os seus dados" };

export default async function PaginaConsentimento() {
  await exigirRota("/consentimento");

  return (
    <Coluna titulo="Como o PLUTOS trata os seus dados" largura="leitura">
      <p>
        O PLUTOS é um site privado de análise de investimentos da família. Ele não faz compras nem vendas: as ordens
        são feitas por você, na sua corretora.
      </p>
      <dl className="flex flex-col gap-3">
        {ITENS_TERMO.map((item) => (
          <div key={item.id} className="rounded-lg border border-border bg-surface p-4 shadow-card">
            <dt className="font-semibold">{item.titulo}</dt>
            <dd className="mt-1 text-fg-muted">{item.texto}</dd>
          </div>
        ))}
      </dl>
      <Aviso forma="completo" />
      <FormConsentimento acao={aceitarConsentimento} />
      <p className="text-fg-muted">Texto do termo, versão {VERSAO_TERMO}.</p>
    </Coluna>
  );
}
