export interface AlvoLocal {
  readonly projeto: string;
  readonly workdir: string | null;
  readonly host: string;
  readonly portaApi: number;
  readonly portaDb: number;
  readonly portaMail: number;
  readonly portaApp: number;
  readonly containerDb: string;
  readonly urlApi: string;
  readonly urlMailpit: string;
  readonly urlApp: string;
  readonly comandoStatus: string;
  readonly padrao: boolean;
}
export const PADRAO: Readonly<{ projeto: string; portaApi: number; portaDb: number; portaMail: number; portaApp: number }>;
export function alvoLocal(env?: Record<string, string | undefined>): AlvoLocal;
