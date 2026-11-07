import { defineConfig, devices } from "@playwright/test";

/**
 * E2E local do PLUTOS. Exige o Supabase local no ar (npx supabase start) e .env.local.
 * Nunca aponte para um ambiente remoto: os testes criam e apagam usuarios.
 */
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
    baseURL: "http://127.0.0.1:3000",
    trace: "on-first-retry",
    locale: "pt-BR",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
    url: "http://127.0.0.1:3000/entrar",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
