// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TabelaAcompanhamento } from "@/components/mercado/acompanhamento";
import { AtualizacaoMercado } from "@/components/mercado/atualizacao-mercado";
import { CartaoNoticia } from "@/components/mercado/cartao-noticia";
import { FiltrosNoticiasForm } from "@/components/mercado/filtros-noticias";
import { FormAcompanhar } from "@/components/mercado/form-acompanhar";
import { GraficoSerie } from "@/components/mercado/grafico-serie";
import { MedidorUso } from "@/components/mercado/medidor-uso";
import { ProcedenciaDetalhe } from "@/components/mercado/procedencia-detalhe";
import { SeloMercado } from "@/components/mercado/selo-mercado";
import { VariacaoPct } from "@/components/mercado/variacao-pct";
import { montarSerie, type PontoBanco } from "@/domain/mercado/grafico";
import { lerFiltrosNoticias } from "@/modules/mercado/filtros-noticias";
import type { NoticiaVista } from "@/modules/mercado/noticias";
import type { LinhaListaVista } from "@/modules/mercado/visao";

// A lista importa a server action de "parar": no jsdom basta um substituto.
vi.mock("@/modules/mercado/acoes", () => ({ pararDeAcompanharAcao: vi.fn() }));

afterEach(cleanup);
const nbsp = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ");

const ID_A = "3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b";
const ID_B = "7a1d2c3b-4e5f-4a6b-9c8d-0e1f2a3b4c5d";
const AGORA = new Date("2026-11-06T17:40:00Z");

describe("SeloMercado", () => {
  it("diz o estado em texto, com data-estado e o complemento so para leitor de tela", () => {
    const { container } = render(<SeloMercado selo={{ estado: "atrasado", tom: "alerta", forte: false, texto: "Atrasado: 11:00", textoExtra: "confira a fonte" }} />);
    const selo = container.querySelector("[data-estado='atrasado']")!;
    expect(selo).toHaveTextContent("Atrasado: 11:00 confira a fonte");
    expect(within(selo as HTMLElement).getByText("confira a fonte")).toHaveClass("sr-only");
    expect(selo.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("VariacaoPct", () => {
  it.each([
    ["1.23", "alta:", "+1,23%"],
    ["-0.56", "queda:", "−0,56%"],
    ["0.00", "sem variação:", "0,00%"],
  ])("%s tem leitura em texto e sinal (nunca so cor)", (valor, leitura, texto) => {
    const { container } = render(<VariacaoPct valor={valor} />);
    expect(screen.getByText(leitura)).toHaveClass("sr-only");
    expect(nbsp(container.textContent).replace(" %", "%")).toContain(texto);
  });

  it("sem valor mostra travessao", () => {
    const { container } = render(<VariacaoPct valor={null} />);
    expect(container).toHaveTextContent("—");
  });
});

describe("MedidorUso", () => {
  it("e um meter com valor limitado ao maximo e texto igual ao visivel", () => {
    render(<MedidorUso nome="Uso da cota" usado={120} limite={100} pct={120} texto="120 de 100 consultas" />);
    const meter = screen.getByRole("meter", { name: "Uso da cota" });
    expect(meter).toHaveAttribute("aria-valuenow", "100");
    expect(meter).toHaveAttribute("aria-valuemax", "100");
    expect(meter).toHaveAttribute("aria-valuetext", "120 de 100 consultas");
    expect(screen.getByText("120 de 100 consultas")).toBeInTheDocument();
  });
});

describe("ProcedenciaDetalhe e AtualizacaoMercado", () => {
  it("procedencia e uma lista de definicoes com link para a fonte", () => {
    render(<ProcedenciaDetalhe linhas={[{ rotulo: "Fonte", valor: "FonteTeste" }]} ancora="fe-teste" />);
    expect(screen.getByText("Fonte", { selector: "dt" })).toBeInTheDocument();
    expect(screen.getByText("FonteTeste", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Fontes e avisos/ })).toHaveAttribute("href", "/fontes-e-avisos#fonte-fe-teste");
  });

  it("so o titular recebe o link para o status", () => {
    const linha = { texto: "Mercado fechado.", tom: "neutro" as const };
    const { rerender } = render(<AtualizacaoMercado linha={linha} titular />);
    expect(screen.getByRole("link", { name: /Status das fontes/ })).toHaveAttribute("href", "/status");
    rerender(<AtualizacaoMercado linha={linha} titular={false} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});

function noticia(extra: Partial<NoticiaVista["noticia"]> = {}, vinculos: NoticiaVista["vinculos"] = []): NoticiaVista {
  return {
    noticia: {
      id: ID_A,
      url_canonica: "https://jornal-ficticio.example.com/demo/a",
      titulo: "Empresa inventada anuncia algo",
      veiculo: "Texto livre que nao aparece",
      idioma: "pt",
      publicado_em: "2026-11-06T16:00:00Z",
      coletado_em: "2026-11-06T17:00:00Z",
      fonte_id: "gdelt",
      tipo_conteudo: "noticia",
      ...extra,
    },
    vinculos,
    tom: null,
  };
}

describe("CartaoNoticia", () => {
  it("link externo seguro, veiculo vindo do host e sem leitura quando nao ha vinculo", () => {
    render(<CartaoNoticia item={noticia()} agora={AGORA} nomeFonte="GDELT" tomHabilitado={false} />);
    const link = screen.getByRole("link", { name: /Empresa inventada anuncia algo.*abre em nova aba/ });
    expect(link).toHaveAttribute("rel", "noopener noreferrer nofollow");
    expect(link).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByText("jornal-ficticio.example.com")).toBeInTheDocument();
    expect(screen.queryByText("Texto livre que nao aparece")).not.toBeInTheDocument();
    expect(screen.getByText("Resumo indisponível. Abra a matéria na fonte.")).toBeInTheDocument();
  });

  it("URL perigosa nao vira link e marcacao no titulo sai como texto", () => {
    const titulo = "<img src=x onerror=alert(1)> titulo";
    const { container } = render(<CartaoNoticia item={noticia({ url_canonica: "javascript:alert(1)", titulo })} agora={AGORA} nomeFonte="GDELT" tomHabilitado={false} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3 })).toHaveTextContent(titulo);
    expect(container.querySelector("img")).toBeNull();
  });

  it("so fonte oficial exibe Fato oficial; vinculo sugerido e dito em texto", () => {
    const vinculo = { noticia_id: ID_A, ativo_id: ID_B, motivo: "sugerido" as const, confianca: "baixa" as const, ativo: { codigo: "EXMP3", classe: "acao" } };
    const { rerender } = render(<CartaoNoticia item={noticia({ tipo_conteudo: "fato_oficial" }, [vinculo])} agora={AGORA} nomeFonte="GDELT" tomHabilitado={false} />);
    expect(screen.queryByText("Fato oficial")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /EXMP3\s*sugerido/ })).toHaveAttribute("href", "/ativos/EXMP3?de=noticias");
    expect(screen.getByText(/pode estar errada.*Esta ligação tem baixa confiança/)).toBeInTheDocument();
    rerender(<CartaoNoticia item={noticia({ tipo_conteudo: "fato_oficial", fonte_id: "cvm-ipe" })} agora={AGORA} nomeFonte="CVM" tomHabilitado={false} />);
    expect(screen.getByText("Fato oficial")).toBeInTheDocument();
  });

  it("titulo em outro idioma leva lang e etiqueta", () => {
    render(<CartaoNoticia item={noticia({ idioma: "en", titulo: "Sample headline" })} agora={AGORA} nomeFonte="GDELT" tomHabilitado={false} />);
    expect(screen.getByRole("heading", { level: 3 })).toHaveAttribute("lang", "en");
    expect(screen.getByText("Inglês")).toBeInTheDocument();
  });
});

const linha = (codigo: string, extra: Partial<LinhaListaVista> = {}): LinhaListaVista => ({
  origem: "adicionado",
  ativoId: ID_A,
  classe: "acao",
  codigo,
  nome: null,
  preco: "10.00",
  variacaoPct: "1.00",
  atualizacao: "Automática",
  selo: { estado: "atualizado", tom: "neutro", forte: false, texto: "FonteTeste" },
  ...extra,
});

describe("TabelaAcompanhamento", () => {
  it("separa as origens e so permite parar o que foi adicionado", () => {
    render(<TabelaAcompanhamento linhas={[linha("CART3", { origem: "carteira" }), linha("ADIC4")]} ordem="ativo" dir="asc" />);
    const tabela = screen.getByRole("table", { name: /Ativos que você acompanha/ });
    expect(within(tabela).getByRole("rowheader", { name: /CART3/ })).toBeInTheDocument();
    expect(within(tabela).getByRole("button", { name: "Parar de acompanhar: ADIC4" })).toBeInTheDocument();
    expect(within(tabela).queryByRole("button", { name: "Parar de acompanhar: CART3" })).not.toBeInTheDocument();
  });

  it("grupo de adicionados vazio orienta o proximo passo", () => {
    render(<TabelaAcompanhamento linhas={[linha("CART3", { origem: "carteira" })]} ordem="ativo" dir="asc" />);
    expect(screen.getAllByText("Você ainda não adicionou nenhum ativo. Use o campo acima.").length).toBeGreaterThan(0);
  });

  it("ordena pela variacao (sem dado por ultimo) e anuncia a ordem na coluna", () => {
    render(
      <TabelaAcompanhamento
        linhas={[linha("AAAA3", { variacaoPct: "-2.00" }), linha("BBBB3", { variacaoPct: null, preco: null }), linha("CCCC3", { variacaoPct: "3.00" })]}
        ordem="variacao"
        dir="desc"
      />,
    );
    const tabela = screen.getByRole("table");
    const codigos = within(tabela).getAllByRole("link", { name: /^[A-Z]{4}3$/ }).map((a) => a.textContent);
    expect(codigos).toEqual(["CCCC3", "AAAA3", "BBBB3"]);
    expect(within(tabela).getByRole("columnheader", { name: /Ordenar por variação no dia/ })).toHaveAttribute("aria-sort", "descending");
  });
});

describe("FormAcompanhar", () => {
  it("com o limite atingido o conjunto fica desabilitado", () => {
    render(<FormAcompanhar acao={vi.fn()} bloqueado />);
    expect(screen.getByRole("button", { name: "Acompanhar" })).toBeDisabled();
    expect(screen.getByLabelText("Código do ativo")).toBeDisabled();
  });

  it("erro do servidor vira resumo com foco e o valor digitado volta ao campo", async () => {
    const acao = vi.fn(async () => ({ erro: "Código inválido.", valor: "??" }));
    render(<FormAcompanhar acao={acao} bloqueado={false} />);
    await userEvent.type(screen.getByLabelText("Código do ativo"), "??");
    await userEvent.click(screen.getByRole("button", { name: "Acompanhar" }));
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveFocus();
    expect(within(alerta).getByRole("link", { name: "Código inválido." })).toHaveAttribute("href", "#ac-codigo");
    expect(screen.getByLabelText("Código do ativo")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Código do ativo")).toHaveValue("??");
  });
});

describe("FiltrosNoticiasForm", () => {
  it("e um formulario GET com os valores atuais e ids com prefixo", () => {
    const { container } = render(
      <FiltrosNoticiasForm prefixo="d" valores={lerFiltrosNoticias({ periodo: "7d", fonte: "cvm" })} escopoEfetivo="todas" codigos={["EXMP3"]} />,
    );
    const form = container.querySelector("form")!;
    expect(form).toHaveAttribute("method", "get");
    expect(form).toHaveAttribute("action", "/noticias");
    expect(screen.getByRole("radio", { name: "Todas" })).toBeChecked();
    expect(screen.getByLabelText("Período")).toHaveValue("7d");
    expect(screen.getByLabelText("Fonte")).toHaveValue("cvm");
    expect(screen.getByLabelText("Ativo")).toHaveAttribute("id", "d-ativo");
  });
});

const ponto = (data: string, fechamento: string, x: number, lacunaAntes = false): PontoBanco => ({ data, fechamento, x, y: 500, lacunaAntes, ajustado: false });
const serie = (pontos: PontoBanco[]) =>
  montarSerie(pontos, { codigo: "EXMP3", periodo: "desde-inicio", rotuloSerie: "Fechamento", totalPeriodo: pontos.length, truncada: false, fechados: new Set() })!;

describe("GraficoSerie", () => {
  it("desenho com nome e descricao, tabela equivalente e lacuna declarada", () => {
    const s = serie([ponto("2026-11-02", "10.00", 0), ponto("2026-11-05", "11.00", 1000, true)]);
    render(<GraficoSerie codigo="EXMP3" series={[s]} padrao="desde-inicio" linhas={null} historicoDesde="2026-11-02" fonteNome="FonteTeste" avisoAtraso="Há 1 pregão sem dado." />);
    expect(screen.getByRole("img", { name: "Fechamento de EXMP3 em todo o histórico" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Período do gráfico" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: /Fechamentos de EXMP3/, hidden: true })).toBeInTheDocument();
    expect(screen.getByText(/O PLUTOS não preenche dias sem coleta/)).toBeInTheDocument();
    expect(screen.getByText("Há 1 pregão sem dado.")).toBeInTheDocument();
  });

  it("com um unico ponto explica em vez de desenhar", () => {
    render(<GraficoSerie codigo="EXMP3" series={[serie([ponto("2026-11-05", "11.00", 500)])]} padrao="desde-inicio" linhas={null} historicoDesde="2026-11-05" fonteNome="FonteTeste" avisoAtraso={null} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText(/O gráfico aparece a partir de 2 pontos/)).toBeInTheDocument();
  });
});
