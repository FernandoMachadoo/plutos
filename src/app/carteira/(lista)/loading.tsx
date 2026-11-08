import { Carregando } from "@/components/carteira/carregando";

/** Carregamento de /carteira. As demais telas (novo, importar) tem o seu; o detalhe (`[id]`) nao tem, de proposito. */
export default function CarregandoCarteira() {
  return <Carregando atual="carteira" />;
}
