/** Preferencia de tema do usuario: "auto" segue o sistema; "claro" e "escuro" fixam. Cookie nao sensivel. */
export const COOKIE_TEMA = "plutos-tema";
export type Tema = "auto" | "claro" | "escuro";

export function lerTema(valor: string | undefined): Tema {
  return valor === "claro" || valor === "escuro" ? valor : "auto";
}

/** Valor do atributo data-theme em <html>; "auto" nao define o atributo (vale a preferencia do sistema). */
export function atributoDoTema(tema: Tema): "light" | "dark" | undefined {
  return tema === "claro" ? "light" : tema === "escuro" ? "dark" : undefined;
}
