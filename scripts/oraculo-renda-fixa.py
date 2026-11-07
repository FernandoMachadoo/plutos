"""Oraculo independente da curva de renda fixa (H-10.3). Uso: py -I scripts/oraculo-renda-fixa.py

Reimplementa em Python (decimal de 60 digitos) as formulas de private.fator_renda_fixa e
imprime os 5 casos documentados em TASKS/T-0005-plutos-m1-carteira. Nao e usado em producao
nem no CI; serve para conferir os valores esperados dos testes pgTAP 09_renda_fixa.
"""
from datetime import date, timedelta
from decimal import Decimal, getcontext

getcontext().prec = 60

# Feriados nacionais usados pelo calendario (mesmos da migracao), apenas 2026.
FERIADOS_2026 = {
    date(2026, 1, 1), date(2026, 2, 16), date(2026, 2, 17), date(2026, 4, 3), date(2026, 4, 21),
    date(2026, 5, 1), date(2026, 6, 4), date(2026, 9, 7), date(2026, 10, 12), date(2026, 11, 2),
    date(2026, 11, 15), date(2026, 11, 20), date(2026, 12, 25),
}


def du(ini: date, fim: date) -> int:
    """Dias uteis em [ini, fim): inclui o inicio, exclui o fim."""
    n, d = 0, ini
    while d < fim:
        if d.weekday() < 5 and d not in FERIADOS_2026:
            n += 1
        d += timedelta(days=1)
    return n


def fator_pre(taxa_pct: str, ini: date, fim: date) -> Decimal:
    return (Decimal(1) + Decimal(taxa_pct) / 100) ** (Decimal(du(ini, fim)) / 252)


def fator_pos(cdi_pct_dia: str, pct_indexador: str, ini: date, fim: date) -> Decimal:
    dia = Decimal(1) + Decimal(cdi_pct_dia) / 100 * Decimal(pct_indexador) / 100
    return dia ** du(ini, fim)


def q2(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"))


def mostrar(nome: str, principal: str, fator: Decimal) -> None:
    v = Decimal(principal) * fator
    print(f"{nome}: fator={fator:.14f} valor={v:.8f} arredondado={q2(v)}")


if __name__ == "__main__":
    # Caso 1: CDB pos-fixado 110% do CDI, CDI 0,05% a.d., 5 du (02/03/2026 a 09/03/2026)
    mostrar("C1", "10000", fator_pos("0.05", "110", date(2026, 3, 2), date(2026, 3, 9)))
    # Caso 2: prefixado 12% a.a., 20 du (02/03/2026 a 30/03/2026)
    mostrar("C2", "10000", fator_pre("12", date(2026, 3, 2), date(2026, 3, 30)))
    # Caso 3: IPCA + 6% a.a., IPCA de marco 0,50%, 22 du (02/03/2026 a 01/04/2026), fracao do mes = 22/22 = 1
    f3 = (Decimal("1.005") ** 1) * fator_pre("6", date(2026, 3, 2), date(2026, 4, 1))
    mostrar("C3", "10000", f3)
    # Caso 4: periodo com feriado (Sexta-feira Santa 03/04/2026): 30/03 a 06/04, 4 du, prefixado 10%
    mostrar("C4", "20000", fator_pre("10", date(2026, 3, 30), date(2026, 4, 6)))
    print("C4 sem calendario (5 du):", q2(Decimal("20000") * (Decimal("1.1") ** (Decimal(5) / 252))))
    # Caso 5: vencido: CDB pre 10%, aplicado 02/01/2026, vencimento 02/03/2026, consulta em 01/06/2026
    mostrar("C5", "10000", fator_pre("10", date(2026, 1, 2), date(2026, 3, 2)))
    print("du C5:", du(date(2026, 1, 2), date(2026, 3, 2)), "du C4:", du(date(2026, 3, 30), date(2026, 4, 6)))
    # Extra: IPCA com abril (9/20 do mes) estimado pelo ultimo valor conhecido (0,50%)
    f6 = Decimal("1.005") * (Decimal("1.005") ** (Decimal(9) / 20)) * fator_pre("6", date(2026, 3, 2), date(2026, 4, 15))
    print("du abril:", du(date(2026, 4, 1), date(2026, 5, 1)), "du 1/4-15/4:", du(date(2026, 4, 1), date(2026, 4, 15)))
    mostrar("C6(extra, estimativa)", "10000", f6)
