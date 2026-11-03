import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";

type ErroAuth = { status?: number; code?: string; name?: string; message?: string } | null;

export interface OpcoesFalso {
  usuario?: { id: string; email?: string } | null;
  erroGetUser?: ErroAuth;
  erroSignIn?: ErroAuth;
  erroUpdateUser?: ErroAuth;
  rpc?: Record<string, { data?: unknown; error?: { message?: string; code?: string } | null }>;
  erroInsert?: { code?: string; message?: string } | null;
}

/** Dublê do cliente Supabase com as chamadas que o modulo usa. Nenhuma rede. */
export function criarSupabaseFalso(opcoes: OpcoesFalso = {}) {
  const usuario = opcoes.usuario === undefined ? { id: "u1", email: "ana@exemplo.com" } : opcoes.usuario;

  const insert = vi.fn<(linha: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>>(
    async () => ({ error: opcoes.erroInsert ?? null }),
  );
  const from = vi.fn<(tabela: string) => { insert: typeof insert }>(() => ({ insert }));
  const rpc = vi.fn(async (nome: string) => {
    const r = opcoes.rpc?.[nome];
    return { data: r?.data ?? null, error: r?.error ?? null };
  });
  const auth = {
    getUser: vi.fn(async () => ({
      data: { user: opcoes.erroGetUser ? null : usuario },
      error: opcoes.erroGetUser ?? null,
    })),
    signInWithPassword: vi.fn<(c: { email: string; password: string }) => Promise<{ data: object; error: ErroAuth }>>(async () => ({
      data: {},
      error: opcoes.erroSignIn ?? null,
    })),
    updateUser: vi.fn<(a: { password: string }) => Promise<{ data: object; error: ErroAuth }>>(async () => ({
      data: {},
      error: opcoes.erroUpdateUser ?? null,
    })),
    signOut: vi.fn<(o?: { scope: string }) => Promise<{ error: null }>>(async () => ({ error: null })),
  };

  const cliente = { auth, from, rpc } as unknown as SupabaseClient;
  return { cliente, auth, from, rpc, insert };
}
