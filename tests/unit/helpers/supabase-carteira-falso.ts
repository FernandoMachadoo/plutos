import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";

type Erro = { code?: string; message?: string; details?: string | null } | null;
export interface Resposta {
  data?: unknown;
  error?: Erro;
  /** Total devolvido quando a consulta pede `count`. */
  count?: number | null;
}

export interface ConsultaTabela {
  tabela: string;
  op: "select" | "insert" | "update" | "delete";
  filtros: [string, unknown][];
  payload?: unknown;
}

export interface ConfigCarteiraFalso {
  usuario?: { id: string } | null;
  /** rpc(nome, args) -> resposta. Sem entrada: { data: null, error: null }. */
  rpc?: Record<string, (args: unknown) => Resposta>;
  /** Resposta por tabela e operacao, ou funcao da consulta. */
  tabelas?: Record<string, Partial<Record<ConsultaTabela["op"], Resposta | ((q: ConsultaTabela) => Resposta)>>>;
}

/** Cliente Supabase falso com cadeia de consulta (select/eq/order/limit/insert/update/delete). Nenhuma rede. */
export function criarSupabaseCarteiraFalso(config: ConfigCarteiraFalso = {}) {
  const usuario = config.usuario === undefined ? { id: "11111111-1111-4111-8111-111111111111" } : config.usuario;
  const consultas: ConsultaTabela[] = [];
  const chamadasRpc: { nome: string; args: unknown }[] = [];

  const rpc = vi.fn(async (nome: string, args?: unknown) => {
    chamadasRpc.push({ nome, args });
    const r = config.rpc?.[nome]?.(args);
    return { data: r?.data ?? null, error: r?.error ?? null };
  });

  const from = vi.fn((tabela: string) => {
    const consulta: ConsultaTabela = { tabela, op: "select", filtros: [] };
    const cadeia = {
      select() {
        return cadeia;
      },
      eq(coluna: string, valor: unknown) {
        consulta.filtros.push([coluna, valor]);
        return cadeia;
      },
      order() {
        return cadeia;
      },
      limit() {
        return cadeia;
      },
      maybeSingle() {
        return cadeia;
      },
      insert(payload: unknown) {
        consulta.op = "insert";
        consulta.payload = payload;
        return cadeia;
      },
      update(payload: unknown) {
        consulta.op = "update";
        consulta.payload = payload;
        return cadeia;
      },
      delete() {
        consulta.op = "delete";
        return cadeia;
      },
      then(ok: (v: { data: unknown; error: Erro }) => unknown, falha?: (e: unknown) => unknown) {
        consultas.push({ ...consulta, filtros: [...consulta.filtros] });
        const h = config.tabelas?.[tabela]?.[consulta.op];
        const r = typeof h === "function" ? h(consulta) : h;
        return Promise.resolve({ data: r?.data ?? null, error: r?.error ?? null, count: r?.count ?? null }).then(ok, falha);
      },
    };
    return cadeia;
  });

  const auth = {
    getUser: vi.fn(async () => ({ data: { user: usuario }, error: usuario ? null : { message: "sem sessao" } })),
  };

  const cliente = { auth, from, rpc } as unknown as SupabaseClient;
  return { cliente, consultas, chamadasRpc, rpc, from, userId: usuario?.id };
}
