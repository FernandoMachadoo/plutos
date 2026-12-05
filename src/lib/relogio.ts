/**
 * Relogio injetavel para os testes E2E (m2-telas-mercado.md, secao 10): o "agora" das telas de mercado
 * pode ser fixado por um cookie, SOMENTE fora de producao. Em producao (NODE_ENV=production) o cookie
 * e ignorado e vale sempre o relogio real. Funcao pura: o cookie e o ambiente chegam por argumento.
 */
export const COOKIE_RELOGIO_TESTE = "plutos_agora_teste";

const INSTANTE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;

export function resolverAgora(cookie: string | undefined, ambiente: string | undefined, real: Date = new Date()): Date {
  if (ambiente === "production" || !cookie || !INSTANTE_ISO.test(cookie)) return real;
  const fixo = new Date(cookie);
  return Number.isNaN(fixo.getTime()) ? real : fixo;
}
