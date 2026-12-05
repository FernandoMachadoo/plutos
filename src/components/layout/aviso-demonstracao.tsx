import { ehDemonstracao } from "@/server/demonstracao";
import { FaixaDemonstracao } from "./faixa-demonstracao";

/** Mostra a faixa so quando a instalacao (ou a conta) e de demonstracao. */
export async function AvisoDemonstracao() {
  return (await ehDemonstracao()) ? <FaixaDemonstracao /> : null;
}
