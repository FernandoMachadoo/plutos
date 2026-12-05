import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * Capturas de tela da demonstracao para docs/capturas (npm run capturas). Reaproveita o servidor e o alvo local
 * dos E2E; fica fora da suite normal. Exige o banco semeado com npm run seed:demo:completo.
 */
export default defineConfig({
  ...base,
  testDir: "./tests/capturas",
  testMatch: /.*\.captura\.ts/,
  reporter: [["list"]],
  outputDir: "test-results/capturas",
});
