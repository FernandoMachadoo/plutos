import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // "server-only" lanca erro fora do bundler do Next.js; nos testes e neutro.
      "server-only": fileURLToPath(new URL("./tests/unit/helpers/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    // Testes de componente pedem jsdom com o comentario "@vitest-environment jsdom".
    environment: "node",
  },
});
