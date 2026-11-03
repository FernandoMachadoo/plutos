/**
 * Limitador de tentativas em memoria, janela deslizante simples.
 *
 * LIMITACAO: o estado vive no processo. Em hospedagem serverless (Vercel) cada
 * instancia tem o seu contador, entao o limite vale "por instancia". E uma
 * camada de atrito complementar; o limite autoritativo e o do proprio Supabase
 * Auth (rate limits de sign-in no config do projeto). Um limitador
 * compartilhado exigiria armazenamento externo (fora do escopo do MVP).
 */
export type Relogio = () => number;

export interface OpcoesLimitador {
  maximo: number;
  janelaMs: number;
  capacidade?: number;
  agora?: Relogio;
}

export class LimitadorTentativas {
  private readonly falhas = new Map<string, number[]>();
  private readonly maximo: number;
  private readonly janelaMs: number;
  private readonly capacidade: number;
  private readonly agora: Relogio;

  constructor(opcoes: OpcoesLimitador) {
    this.maximo = opcoes.maximo;
    this.janelaMs = opcoes.janelaMs;
    this.capacidade = opcoes.capacidade ?? 10_000;
    this.agora = opcoes.agora ?? Date.now;
  }

  private recentes(chave: string): number[] {
    const limite = this.agora() - this.janelaMs;
    const lista = (this.falhas.get(chave) ?? []).filter((t) => t > limite);
    if (lista.length === 0) this.falhas.delete(chave);
    else this.falhas.set(chave, lista);
    return lista;
  }

  /** true se a chave ja esgotou as tentativas na janela. */
  bloqueado(chave: string): boolean {
    return this.recentes(chave).length >= this.maximo;
  }

  registrarFalha(chave: string): void {
    const lista = this.recentes(chave);
    lista.push(this.agora());
    this.falhas.set(chave, lista);
    this.podar();
  }

  limpar(chave: string): void {
    this.falhas.delete(chave);
  }

  private podar(): void {
    if (this.falhas.size <= this.capacidade) return;
    // Remove as chaves mais antigas (ordem de insercao do Map).
    const excesso = this.falhas.size - this.capacidade;
    let removidas = 0;
    for (const chave of this.falhas.keys()) {
      this.falhas.delete(chave);
      removidas += 1;
      if (removidas >= excesso) break;
    }
  }
}

const CINCO_MINUTOS = 5 * 60 * 1000;

/** Limitadores do processo: por e-mail (5) e por IP (20) em 5 minutos. */
export const limitePorEmail = new LimitadorTentativas({ maximo: 5, janelaMs: CINCO_MINUTOS });
export const limitePorIp = new LimitadorTentativas({ maximo: 20, janelaMs: CINCO_MINUTOS });
