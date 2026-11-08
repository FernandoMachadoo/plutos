"use client";

import { useState, type InputHTMLAttributes } from "react";
import { Botao } from "./botao";
import { Campo } from "./campo";

interface CampoSenhaProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "type"> {
  id: string;
  name: string;
  rotulo: string;
  erro?: string | undefined;
  ajuda?: string | undefined;
}

/** Campo de senha com "Mostrar"; colar e gerenciadores de senha permitidos (WCAG 3.3.8). */
export function CampoSenha(props: CampoSenhaProps) {
  const [visivel, setVisivel] = useState(false);
  return (
    <Campo
      {...props}
      type={visivel ? "text" : "password"}
      acessorio={
        <Botao
          variante="secundario"
          aria-pressed={visivel}
          aria-controls={props.id}
          onClick={() => setVisivel((v) => !v)}
          className="shrink-0"
        >
          {visivel ? "Ocultar" : "Mostrar"}
        </Botao>
      }
    />
  );
}
