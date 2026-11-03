// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { FormConsentimento } from "@/components/identidade/form-consentimento";
import { FormEntrar } from "@/components/identidade/form-entrar";
import { ExcluirConta } from "@/components/identidade/excluir-conta";
import type { EstadoForm } from "@/modules/identidade/acoes";
import { MSG } from "@/modules/identidade/mensagens";

afterEach(cleanup);

const acaoNula = async (): Promise<EstadoForm> => null;

describe("FormEntrar", () => {
  it("tem rotulos associados e botao Mostrar que alterna o tipo do campo", async () => {
    const usuario = userEvent.setup();
    render(<FormEntrar acao={acaoNula} />);
    const senha = screen.getByLabelText("Senha");
    expect(screen.getByLabelText("E-mail")).toHaveAttribute("type", "email");
    expect(senha).toHaveAttribute("type", "password");
    await usuario.click(screen.getByRole("button", { name: "Mostrar" }));
    expect(senha).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Ocultar" })).toHaveAttribute("aria-pressed", "true");
  });

  it("mostra a mensagem generica de login e preserva o e-mail digitado", async () => {
    const usuario = userEvent.setup();
    const acao = async (): Promise<EstadoForm> => ({
      ok: false,
      erro: MSG.loginIncorreto,
      valores: { email: "ana@exemplo.com" },
    });
    render(<FormEntrar acao={acao} />);
    await usuario.type(screen.getByLabelText("E-mail"), "ana@exemplo.com");
    await usuario.type(screen.getByLabelText("Senha"), "errada");
    await usuario.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha incorretos.");
    expect(screen.getByLabelText("E-mail")).toHaveValue("ana@exemplo.com");
  });

  it("liga o erro de campo ao input (aria-invalid e aria-describedby) e mostra resumo com link", async () => {
    const usuario = userEvent.setup();
    const acao = async (): Promise<EstadoForm> => ({
      ok: false,
      campos: { email: "Informe um e-mail válido." },
      valores: { email: "x" },
    });
    render(<FormEntrar acao={acao} />);
    await usuario.click(screen.getByRole("button", { name: "Entrar" }));
    const campo = await screen.findByLabelText("E-mail");
    expect(campo).toHaveAttribute("aria-invalid", "true");
    expect(campo).toHaveAccessibleDescription("Informe um e-mail válido.");
    expect(screen.getByRole("link", { name: "Informe um e-mail válido." })).toHaveAttribute("href", "#email");
  });
});

describe("FormConsentimento", () => {
  it("caixas comecam desmarcadas e o botao esta sempre habilitado", () => {
    render(<FormConsentimento acao={acaoNula} />);
    for (const caixa of screen.getAllByRole("checkbox")) expect(caixa).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Aceitar e continuar" })).toBeEnabled();
  });

  it("mostra erro junto da caixa nao marcada (CO-14)", async () => {
    const usuario = userEvent.setup();
    const acao = async (): Promise<EstadoForm> => ({ ok: false, campos: { tratamento: MSG.marcarCaixa } });
    render(<FormConsentimento acao={acao} />);
    await usuario.click(screen.getByRole("button", { name: "Aceitar e continuar" }));
    const caixa = await screen.findByRole("checkbox", { name: /Li e concordo/ });
    expect(caixa).toHaveAttribute("aria-invalid", "true");
    expect(caixa).toHaveAccessibleDescription(MSG.marcarCaixa);
  });

  it("'Não aceito' explica a consequencia sem criar acesso (CO-15)", async () => {
    const usuario = userEvent.setup();
    render(<FormConsentimento acao={acaoNula} />);
    await usuario.click(screen.getByRole("button", { name: "Não aceito" }));
    expect(screen.getByRole("status")).toHaveTextContent("Sem o seu consentimento o PLUTOS não pode criar o acesso");
  });
});

describe("ExcluirConta", () => {
  it("so mostra o formulario de senha depois de o usuario pedir, e permite cancelar", async () => {
    const usuario = userEvent.setup();
    render(<ExcluirConta acao={acaoNula} />);
    expect(screen.queryByLabelText(/senha/i)).not.toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Excluir minha conta e meus dados" }));
    expect(screen.getByLabelText("Digite sua senha para confirmar")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /não será possível recuperar/ })).not.toBeChecked();
    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByLabelText(/senha/i)).not.toBeInTheDocument();
  });

  it("exibe a mensagem de erro devolvida pelo servidor (ex.: unico titular)", async () => {
    const usuario = userEvent.setup();
    const texto = "Você é o único titular do grupo, então a conta não pode ser excluída agora.";
    const acao = async (): Promise<EstadoForm> => ({ ok: false, erro: texto });
    render(<ExcluirConta acao={acao} />);
    await usuario.click(screen.getByRole("button", { name: "Excluir minha conta e meus dados" }));
    await usuario.type(screen.getByLabelText("Digite sua senha para confirmar"), "x");
    await usuario.click(screen.getByRole("checkbox"));
    await usuario.click(screen.getByRole("button", { name: "Excluir meus dados" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(texto);
  });
});
