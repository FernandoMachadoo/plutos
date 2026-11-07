import { execFileSync, execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";

/**
 * Apoio dos E2E. Tudo aponta para o ambiente LOCAL (Supabase em 127.0.0.1).
 * A chave de servico e lida de `supabase status` e fica so em memoria:
 * nunca e gravada nem impressa.
 */
const API = "http://127.0.0.1:54321";
const MAILPIT = "http://127.0.0.1:54324/api/v1";
const CONTAINER_DB = "supabase_db_plutos";

let chaveServico: string | undefined;

function lerChaveServico(): string {
  if (chaveServico) return chaveServico;
  const saida = execSync("npx supabase status -o json", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    windowsHide: true,
  });
  const json = JSON.parse(saida.slice(saida.indexOf("{"))) as Record<string, string>;
  const chave = json["SERVICE_ROLE_KEY"];
  if (!chave) throw new Error("SERVICE_ROLE_KEY ausente: o Supabase local esta no ar?");
  chaveServico = chave;
  return chave;
}

function cabecalhosAdmin(): Record<string, string> {
  const chave = lerChaveServico();
  return { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" };
}

/** Executa SQL no banco local (so leitura/escrita local, via container do Supabase). */
export function sql(consulta: string): string {
  return execFileSync(
    "docker",
    ["exec", CONTAINER_DB, "psql", "-U", "postgres", "-d", "postgres", "-tA", "-c", consulta],
    { encoding: "utf8", windowsHide: true },
  ).trim();
}

export function emailUnico(prefixo: string): string {
  return `${prefixo}-${randomBytes(4).toString("hex")}@e2e.plutos.test`;
}

export function senhaForte(): string {
  return `Plutos-E2E-${randomBytes(6).toString("hex")}`;
}

export async function convidar(email: string): Promise<string> {
  const resposta = await fetch(`${API}/auth/v1/invite`, {
    method: "POST",
    headers: cabecalhosAdmin(),
    body: JSON.stringify({ email }),
  });
  if (!resposta.ok) throw new Error(`convite falhou: HTTP ${resposta.status}`);
  const corpo = (await resposta.json()) as { id: string };
  return corpo.id;
}

export async function apagarUsuario(id: string): Promise<void> {
  // 404 = ja excluido (por exemplo, pelo proprio teste de exclusao).
  const resposta = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: cabecalhosAdmin() });
  if (resposta.ok || resposta.status === 404) return;
  // Defeito D-01 (T-0005): com a migracao da carteira, o DELETE pela API Admin do Auth devolve 500
  // ("permission denied for schema private"). A limpeza usa SQL local para nao deixar lixo; o defeito
  // tem teste proprio em carteira.spec.ts ("exclusao de usuario pela API Admin").
  sql(`delete from auth.users where id = '${id}'`);
}

/** Tenta a exclusao pela API Admin (sem fallback) e devolve o status HTTP. */
export async function apagarUsuarioPelaApiAdmin(id: string): Promise<number> {
  const resposta = await fetch(`${API}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: cabecalhosAdmin() });
  return resposta.status;
}

export async function usuarioExiste(id: string): Promise<boolean> {
  const resposta = await fetch(`${API}/auth/v1/admin/users/${id}`, { headers: cabecalhosAdmin() });
  return resposta.status === 200;
}

/** Le o link do convite no Mailpit (aguarda a chegada do e-mail). */
export async function linkDoConvite(email: string): Promise<string> {
  let link = "";
  await expect
    .poll(
      async () => {
        const busca = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${email}`)}`);
        const { messages } = (await busca.json()) as { messages?: { ID: string }[] };
        const id = messages?.[0]?.ID;
        if (!id) return "";
        const mensagem = (await (await fetch(`${MAILPIT}/message/${id}`)).json()) as { HTML?: string };
        const achado = /href="([^"]*\/auth\/confirm\?[^"]*)"/.exec(mensagem.HTML ?? "");
        link = achado?.[1]?.replaceAll("&amp;", "&") ?? "";
        return link;
      },
      { message: "e-mail de convite no Mailpit", timeout: 30_000 },
    )
    .not.toBe("");
  return link;
}

export interface Membro {
  id: string;
  email: string;
  senha: string;
}

/** Convida e abre o link: deixa a pagina em "Crie a sua senha". */
export async function convidarEAbrir(page: Page, prefixo: string): Promise<Membro> {
  const email = emailUnico(prefixo);
  const id = await convidar(email);
  const link = await linkDoConvite(email);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Crie a sua senha" })).toBeVisible();
  return { id, email, senha: senhaForte() };
}

export async function definirSenha(page: Page, senha: string): Promise<void> {
  await page.getByLabel("Nova senha").fill(senha);
  await page.getByLabel("Repita a senha").fill(senha);
  await page.getByRole("button", { name: "Salvar senha e continuar" }).click();
}

export async function consentir(page: Page): Promise<void> {
  await expect(page.getByRole("heading", { name: "Como o PLUTOS trata os seus dados" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Li e concordo com o tratamento/ }).check();
  await page.getByRole("checkbox", { name: /servidores que podem ficar fora do Brasil/ }).check();
  await page.getByRole("button", { name: "Aceitar e continuar" }).click();
}

/** Convite completo ate a area inicial. Devolve o membro (ativo e com consentimento). */
export async function criarMembroPronto(page: Page, prefixo: string): Promise<Membro> {
  const membro = await convidarEAbrir(page, prefixo);
  await definirSenha(page, membro.senha);
  await consentir(page);
  await expect(page.getByRole("heading", { name: "PLUTOS" })).toBeVisible();
  await expect(page.getByText("Você está dentro.")).toBeVisible();
  return membro;
}

export async function entrarComSenha(page: Page, email: string, senha: string): Promise<void> {
  await page.goto("/entrar");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(senha);
  await page.getByRole("button", { name: "Entrar" }).click();
}
