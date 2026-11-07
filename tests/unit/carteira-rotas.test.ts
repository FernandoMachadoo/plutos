import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const app = join(process.cwd(), "src", "app", "carteira");

describe("D-05: o detalhe do ativo responde 404 de verdade", () => {
  // Um loading.tsx acima da pagina abre o streaming (status 200) antes de notFound() rodar.
  it("nenhum loading.tsx cobre carteira/[id] (nem na raiz de carteira nem no proprio segmento)", () => {
    expect(existsSync(join(app, "loading.tsx"))).toBe(false);
    expect(existsSync(join(app, "[id]", "loading.tsx"))).toBe(false);
    expect(existsSync(join(app, "[id]", "page.tsx"))).toBe(true);
  });

  it("as demais telas da carteira mantem o seu estado de carregamento", () => {
    expect(existsSync(join(app, "(lista)", "loading.tsx"))).toBe(true);
    expect(existsSync(join(app, "(lista)", "page.tsx"))).toBe(true);
    expect(existsSync(join(app, "novo", "loading.tsx"))).toBe(true);
    expect(existsSync(join(app, "importar", "loading.tsx"))).toBe(true);
  });
});
