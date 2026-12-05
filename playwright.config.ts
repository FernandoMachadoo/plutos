import { execSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";
import { alvoLocal } from "./scripts/alvo-local.mjs";

/**
 * E2E local do PLUTOS. Exige o Supabase local no ar (npx supabase start) e .env.local.
 * Nunca aponte para um ambiente remoto: os testes criam e apagam usuarios.
 * Outro stack LOCAL: variaveis PLUTOS_TESTE_* e PLUTOS_SUPABASE_WORKDIR (ver scripts/alvo-local.mjs).
 */
const alvo = alvoLocal();

/** Fora do stack padrao o app precisa apontar para o MESMO stack dos testes (o ambiente vence o .env.local). */
function ambienteDoApp(): Record<string, string> | undefined {
  if (alvo.padrao) return undefined;
  const saida = execSync(alvo.comandoStatus, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const anon = (JSON.parse(saida.slice(saida.indexOf("{"))) as Record<string, string>)["ANON_KEY"];
  if (!anon) throw new Error("ANON_KEY ausente em `supabase status`: o stack local escolhido esta no ar?");
  return { NEXT_PUBLIC_SUPABASE_URL: alvo.urlApi, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon };
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: {
    baseURL: alvo.urlApp,
    trace: "on-first-retry",
    locale: "pt-BR",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run dev -- --hostname ${alvo.host} --port ${alvo.portaApp}`,
    url: `${alvo.urlApp}/entrar`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: ambienteDoApp(),
  },
});
