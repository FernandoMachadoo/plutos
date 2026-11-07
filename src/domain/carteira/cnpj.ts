/** Somente os digitos do texto. */
export function somenteDigitos(texto: string): string {
  return texto.replace(/\D/g, "");
}

function digitoVerificador(base: string, pesos: readonly number[]): number {
  let soma = 0;
  for (let i = 0; i < pesos.length; i++) soma += Number(base[i]) * (pesos[i] ?? 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

const PESOS_1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;
const PESOS_2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] as const;

/** CNPJ numerico (14 digitos) com digitos verificadores corretos. Rejeita sequencias iguais. */
export function cnpjValido(digitos: string): boolean {
  if (!/^\d{14}$/.test(digitos) || /^(\d)\1{13}$/.test(digitos)) return false;
  const d1 = digitoVerificador(digitos, PESOS_1);
  const d2 = digitoVerificador(digitos, PESOS_2);
  return d1 === Number(digitos[12]) && d2 === Number(digitos[13]);
}
