"""Oraculo independente da renda fixa com as series REAIS do BCB (CDI, Selic, IPCA) e o calendario do banco.

Uso (le dois arquivos exportados do banco local; nao acessa rede nem banco):
  docker exec supabase_db_plutos psql -U supabase_admin -d postgres -X -q -At -F "|" \
    -c "select 'S', serie, data_ref, valor from public.serie_indice union all select 'F', 'feriado', data, 0 from public.feriado" > entrada.txt
  py -I scripts/oraculo-renda-fixa-series.py entrada.txt

Mesma convencao do banco (decimal de 60 digitos, implementacao independente em Python):
 - dias uteis em [a, b); fim = min(data de consulta, vencimento);
 - CDI/Selic: produto de (1 + taxa_dia/100 x pct/100) por linha da serie com a <= data_ref < b;
   estimativa quando ha menos linhas do que dias uteis;
 - IPCA: produto por mes de (1 + ipca)^(fracao de du do mes) x (1 + taxa)^(du/252); mes sem IPCA = estimativa.
Imprime: caso|valor|estimativa  (mesmas chaves de scripts/verificar-renda-fixa-series-reais.sql).
"""
import sys
from datetime import date, timedelta
from decimal import Decimal, getcontext

getcontext().prec = 60


def carregar(caminho):
    series, feriados = {}, set()
    with open(caminho, encoding="utf-8") as f:
        for linha in f:
            partes = linha.strip().split("|")
            if len(partes) != 4:
                continue
            tipo, nome, data, valor = partes
            d = date.fromisoformat(data)
            if tipo == "S":
                series.setdefault(nome, {})[d] = Decimal(valor)
            elif tipo == "F":
                feriados.add(d)
    return series, feriados


def main(caminho):
    series, feriados = carregar(caminho)

    def util(d):
        return d.weekday() < 5 and d not in feriados

    def du(a, b):
        n, d = 0, a
        while d < b:
            n += util(d)
            d += timedelta(days=1)
        return n

    def fator_pre(taxa, a, b):
        return (1 + Decimal(taxa) / 100) ** (Decimal(du(a, b)) / 252)

    def fator_pos(nome, pct, a, b):
        f, n, d = Decimal(1), 0, a
        while d < b:
            v = series[nome].get(d)
            if v is not None:
                f *= 1 + v / 100 * Decimal(pct) / 100
                n += 1
            d += timedelta(days=1)
        return f, n < du(a, b)

    def prox_mes(m):
        return date(m.year + (m.month == 12), m.month % 12 + 1, 1)

    def fator_ipca(taxa, a, b):
        est, logico = False, Decimal(1)
        m = date(a.year, a.month, 1)
        while m < b:
            p = prox_mes(m)
            frac = Decimal(du(max(a, m), min(b, p))) / Decimal(du(m, p))
            v = series["ipca"].get(m)
            if v is None:
                est = True
                anteriores = [k for k in series["ipca"] if k < m]
                v = series["ipca"][max(anteriores)] if anteriores else Decimal(0)
            logico *= (1 + v / 100) ** frac
            m = p
        return logico * fator_pre(taxa, a, b), est

    def q2(x):
        return x.quantize(Decimal("0.01"))

    def mostrar(caso, principal, fator, est):
        print(f"{caso}|{q2(Decimal(principal) * fator)}|{'t' if est else 'f'}")

    D = date.fromisoformat
    f, e = fator_pos("cdi", 110, D("2026-03-02"), D("2026-03-09")); mostrar("C1", 10000, f, e)
    mostrar("C2", 10000, fator_pre(12, D("2026-03-02"), D("2026-03-30")), False)
    f, e = fator_ipca(6, D("2026-03-02"), D("2026-04-01")); mostrar("C3", 10000, f, e)
    mostrar("C4", 20000, fator_pre(10, D("2026-03-30"), D("2026-04-06")), False)
    mostrar("C5", 10000, fator_pre(10, D("2026-01-02"), D("2026-03-02")), False)  # vence em 02/03: congela
    f, e = fator_pos("cdi", 110, D("2026-03-02"), D("2026-11-05")); mostrar("X1a", 10000, f, e)
    f, e = fator_pos("cdi", 110, D("2026-03-02"), D("2026-11-09")); mostrar("X1b", 10000, f, e)
    f, e = fator_pos("selic", 100, D("2026-03-02"), D("2026-11-06")); mostrar("X3", 10000, f, e)
    f, e = fator_ipca(6, D("2026-03-02"), D("2026-09-15")); mostrar("X4a", 10000, f, e)
    f, e = fator_ipca(6, D("2026-03-02"), D("2026-11-07")); mostrar("X4b", 10000, f, e)


if __name__ == "__main__":
    main(sys.argv[1])
