import { ExternalLink, FileText, MessageSquareQuote, Newspaper, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { ICONE_PEQUENO } from "@/components/ui/icones";
import { formatarDataHora, formatarIdade, lerInstante, minutosEntre } from "@/domain/mercado/formato";
import {
  chipIdioma,
  fraseDoVinculo,
  frasesTom,
  rotuloDoConteudo,
  textoConfianca,
  urlSegura,
  veiculoDaUrl,
  type RotuloConteudo,
} from "@/domain/mercado/noticias";
import type { NoticiaVista } from "@/modules/mercado/noticias";

const ICONE_ROTULO: Record<RotuloConteudo, LucideIcon> = { "Fato oficial": FileText, Notícia: Newspaper, Opinião: MessageSquareQuote };
const CLASSE_ROTULO: Record<RotuloConteudo, string> = {
  "Fato oficial": "bg-ink text-ink-foreground [&>svg]:text-brass",
  Notícia: "bg-surface-muted text-fg-muted",
  Opinião: "bg-info-bg text-info",
};

/** Rotulo de conteudo (H-17.5): classificacao, nao alerta. Texto e icone distintos; nunca warn, up ou down. */
export function RotuloConteudoPilula({ rotulo }: { rotulo: RotuloConteudo }) {
  const Icone = ICONE_ROTULO[rotulo];
  return (
    <span className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ${CLASSE_ROTULO[rotulo]}`}>
      <Icone {...ICONE_PEQUENO} size={14} />
      {rotulo}
    </span>
  );
}

/** Rodape da fonte: documentos oficiais citam a base; os demais, o veiculo de origem e a regra dos titulos. */
function rodape(fonteId: string, nomeFonte: string, coletada: string | null): string {
  const oficial = fonteId === "cvm-ipe" ? "Fonte: CVM, dados abertos (ODbL)" : fonteId === "sec-edgar" ? "Fonte: SEC (EDGAR)" : null;
  if (oficial) return [coletada ? `Coletada ${coletada}` : null, oficial].filter(Boolean).join(" · ");
  return [`${coletada ? `Coletada ${coletada} ` : ""}via ${nomeFonte}`, "Títulos e links pertencem aos veículos indicados."].join(" · ");
}

/**
 * Cartao de noticia (m2-telas-mercado.md, 7.3). Titulo e host sao texto de terceiros: o React os escapa e
 * nada aqui usa HTML bruto. O link so existe se a URL passar em `urlSegura` (SEG-31) e leva
 * rel="noopener noreferrer nofollow" e referrerPolicy="no-referrer" (SEG-32).
 */
export function CartaoNoticia({
  item,
  agora,
  nomeFonte,
  tomHabilitado,
}: {
  item: NoticiaVista;
  agora: Date;
  nomeFonte: string;
  tomHabilitado: boolean;
}) {
  const { noticia, vinculos, tom } = item;
  const rotulo = rotuloDoConteudo(noticia.tipo_conteudo, noticia.fonte_id);
  const url = urlSegura(noticia.url_canonica);
  const publicado = lerInstante(noticia.publicado_em);
  const coletado = lerInstante(noticia.coletado_em);
  const chip = chipIdioma(noticia.idioma);
  const veiculo = veiculoDaUrl(noticia.url_canonica);
  const idTitulo = `n-${noticia.id}`;
  const fraseTom = frasesTom(tom, noticia.idioma, tomHabilitado);
  const lang = noticia.idioma === "pt" ? undefined : noticia.idioma;
  const temLeitura = vinculos.length > 0 || fraseTom !== null;

  return (
    <article aria-labelledby={idTitulo} className="grid gap-3 rounded-lg border border-border bg-surface p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-fg-muted">
        <RotuloConteudoPilula rotulo={rotulo} />
        {veiculo ? <span>{veiculo}</span> : null}
        {publicado ? (
          <span>
            Publicada em <time dateTime={publicado.toISOString()}>{formatarDataHora(publicado)}</time>
          </span>
        ) : null}
        {chip ? <span className="rounded-md border border-border px-2 py-0.5 text-xs">{chip}</span> : null}
      </div>

      <h3 id={idTitulo} {...(lang ? { lang } : {})} className="text-[1.0625rem] font-semibold leading-snug">
        {url ? (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            referrerPolicy="no-referrer"
            className="inline-flex min-h-11 items-center gap-2 text-foreground underline-offset-4 hover:underline focus-visible:underline"
          >
            <span>
              {noticia.titulo}
              <span className="sr-only"> (abre em nova aba)</span>
            </span>
            <ExternalLink {...ICONE_PEQUENO} size={14} className="shrink-0 text-fg-muted" />
          </a>
        ) : (
          noticia.titulo
        )}
      </h3>

      {vinculos.length > 0 ? (
        <p className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-fg-muted">
          <span>Ativos:</span>
          {vinculos.map((v) =>
            v.ativo ? (
              <Link
                key={v.ativo_id}
                href={`/ativos/${encodeURIComponent(v.ativo.codigo)}?de=noticias`}
                className="cod inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border-strong px-2.5 font-semibold text-foreground hover:bg-surface-muted"
              >
                {v.ativo.codigo}
                {v.motivo === "sugerido" ? (
                    <span className="text-xs font-normal text-fg-muted">sugerido</span>
                ) : null}
              </Link>
            ) : null,
          )}
        </p>
      ) : null}

      <div className="rounded-md bg-surface-muted p-3 text-sm">
        {temLeitura ? (
          <>
            <p className="text-[0.8125rem] font-semibold text-fg-muted">Leitura do PLUTOS · gerada por regras automáticas</p>
            {vinculos.length > 0 ? (
              <ul className="mt-1.5 flex flex-col gap-1">
                {vinculos.map((v) => (
                  <li key={v.ativo_id}>
                    {fraseDoVinculo({ codigo: v.ativo?.codigo ?? "o ativo", motivo: v.motivo, fonteId: noticia.fonte_id })}{" "}
                    {textoConfianca(v.confianca)}
                    {v.confianca === "baixa" ? " Esta ligação tem baixa confiança." : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            {fraseTom ? <p className="mt-1.5">{fraseTom}</p> : null}
          </>
        ) : (
          <p className="text-fg-muted">Resumo indisponível. Abra a matéria na fonte.</p>
        )}
      </div>

      <p className="text-xs text-fg-muted">
        {rodape(noticia.fonte_id, nomeFonte, coletado ? formatarIdade(minutosEntre(coletado, agora)) : null)}
      </p>
    </article>
  );
}
