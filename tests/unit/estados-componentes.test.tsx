// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import ErroAcompanhar from "@/app/acompanhar/error";
import ErroAtivo from "@/app/ativos/[codigo]/error";
import ErroCarteira from "@/app/carteira/error";
import CarregandoConsentimento from "@/app/consentimento/loading";
import CarregandoEntrar from "@/app/entrar/loading";
import ErroGeral from "@/app/error";
import ErroFontes from "@/app/fontes-e-avisos/error";
import CarregandoFontes from "@/app/fontes-e-avisos/loading";
import ErroNoticias from "@/app/noticias/error";
import CarregandoNoticias from "@/app/noticias/loading";
import ErroStatus from "@/app/status/error";
import CarregandoStatus from "@/app/status/loading";
import { FaixaDemonstracao } from "@/components/layout/faixa-demonstracao";
import { classesBotao } from "@/components/ui/botao";
import { MSG } from "@/modules/identidade/mensagens";

// O shell logado tem um Server Component assincrono (menu) que o jsdom nao renderiza.
vi.mock("@/components/layout/nav-principal", () => ({ NavPrincipal: () => <nav aria-label="Principal" /> }));
vi.mock("@/components/layout/usuario", () => ({ Usuario: () => null }));
vi.mock("@/components/layout/aviso-demonstracao", () => ({ AvisoDemonstracao: () => null }));

afterEach(cleanup);

describe("estados de carregando", () => {
  it.each([
    ["entrar", CarregandoEntrar],
    ["consentimento", CarregandoConsentimento],
    ["noticias", CarregandoNoticias],
    ["status", CarregandoStatus],
    ["fontes e avisos", CarregandoFontes],
  ])("%s anuncia, marca aria-busy, nao tem h1 e os blocos sao decorativos", (_nome, Carregando) => {
    const { container } = render(<Carregando />);
    expect(screen.getByRole("status")).toHaveTextContent(/Carregando/);
    expect(screen.getByRole("main")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
    const blocos = container.querySelectorAll(".esqueleto");
    expect(blocos.length).toBeGreaterThan(0);
    for (const b of blocos) expect(b.closest("[aria-hidden='true']")).not.toBeNull();
  });
});

describe("estados de erro (error.tsx)", () => {
  it.each([
    ["Algo deu errado", ErroGeral],
    ["Não foi possível carregar a carteira", ErroCarteira],
    ["Não foi possível carregar as notícias", ErroNoticias],
    ["Não foi possível carregar a lista de acompanhamento", ErroAcompanhar],
    ["Não foi possível carregar o status das fontes", ErroStatus],
    ["Não foi possível carregar este ativo", ErroAtivo],
    ["Não foi possível carregar as fontes e avisos", ErroFontes],
  ])("%s: mensagem generica, foco no botao e nova busca ao tentar de novo", async (titulo, Erro) => {
    const retry = vi.fn();
    const props = { error: new Error("detalhe-interno-secreto"), retry };
    const { container } = render(<Erro {...props} />);
    expect(screen.getByRole("heading", { level: 1, name: titulo })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(MSG.erroServidor);
    expect(container).not.toHaveTextContent("detalhe-interno-secreto");
    const botao = screen.getByRole("button", { name: "Tentar de novo" });
    expect(botao).toHaveFocus();
    await userEvent.click(botao);
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("contorno dos botoes", () => {
  it.each(["primario", "secundario", "fantasma", "destrutivo", "destrutivo-texto"] as const)("%s declara uma unica cor de borda", (variante) => {
    const cores = classesBotao(variante).split(/\s+/).filter((c) => /^border-(transparent|border-strong|destructive)$/.test(c));
    expect(cores).toHaveLength(1);
    expect(cores[0]).toBe(variante === "secundario" ? "border-border-strong" : variante === "destrutivo" ? "border-destructive" : "border-transparent");
  });
});

describe("faixa de demonstracao", () => {
  it("diz em texto que os dados sao ficticios", () => {
    render(<FaixaDemonstracao />);
    expect(screen.getByRole("note")).toHaveTextContent("Demonstração com dados fictícios.");
  });
});
