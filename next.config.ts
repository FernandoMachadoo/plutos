import type { NextConfig } from "next";

const emProducao = process.env.NODE_ENV === "production";

const cabecalhosSeguranca = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // frame-ancestors e base-uri/form-action sao seguros sem nonce. Uma CSP completa
  // de scripts (com nonce por requisicao) fica como pendencia de endurecimento.
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  ...(emProducao ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Importacao de CSV: o arquivo (ate 1 MB) viaja em uma Server Action; o padrao do Next e 1 MB no total.
  experimental: { serverActions: { bodySizeLimit: "1.5mb" } },
  async headers() {
    return [{ source: "/(.*)", headers: cabecalhosSeguranca }];
  },
};

export default nextConfig;
