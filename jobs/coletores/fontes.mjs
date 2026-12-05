// Catalogo de fontes: hosts PERMITIDOS (allowlist exata, SEG-01), limites de tamanho/tempo (SEG-06/07) e tipos de
// conteudo aceitos. Nenhum host da B3 aparece aqui (SEG-21: o COTAHIST nunca e baixado pelo codigo).
// Os valores numericos sao provisorios (CS-1) e devem ser calibrados no TS-1 com as respostas reais.
const MB = 1024 * 1024;

export const FONTES = Object.freeze({
  brapi: Object.freeze({
    hosts: ["brapi.dev"], base: "https://brapi.dev", maxBytes: 512 * 1024, tipos: ["application/json"],
    tempos: { totalMs: 20000 },
  }),
  "bcb-sgs": Object.freeze({
    hosts: ["api.bcb.gov.br"], base: "https://api.bcb.gov.br", maxBytes: 5 * MB, tipos: ["application/json"],
    tempos: { totalMs: 30000 },
  }),
  tesouro: Object.freeze({
    hosts: ["www.tesourotransparente.gov.br"], base: "https://www.tesourotransparente.gov.br", maxBytes: 30 * MB,
    tipos: ["text/csv", "application/csv", "application/octet-stream", "text/plain", "application/vnd.ms-excel"],
    tempos: { totalMs: 120000 },
  }),
  "cvm-informe": Object.freeze({
    hosts: ["dados.cvm.gov.br"], base: "https://dados.cvm.gov.br", maxBytes: 80 * MB,
    tipos: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], tempos: { totalMs: 180000 },
  }),
  "cvm-ipe": Object.freeze({
    hosts: ["dados.cvm.gov.br"], base: "https://dados.cvm.gov.br", maxBytes: 60 * MB,
    tipos: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], tempos: { totalMs: 180000 },
  }),
  // GDELT: o handshake TLS medido em 2026-12-04 passou de 11 s; com o padrao (conexao 5 s) toda consulta expirava.
  gdelt: Object.freeze({
    hosts: ["api.gdeltproject.org"], base: "https://api.gdeltproject.org", maxBytes: 1 * MB, tipos: ["application/json"],
    tempos: { conexaoMs: 20000, cabecalhosMs: 30000, totalMs: 40000 },
  }),
});

/** Hosts de LINK aceitos em itens oficiais (SEG-38): o link de um `fato_oficial` precisa estar aqui. */
export const HOSTS_LINK_OFICIAL = Object.freeze({
  "cvm-ipe": ["www.rad.cvm.gov.br", "www.cvm.gov.br", "dados.cvm.gov.br", "sistemas.cvm.gov.br"],
});
