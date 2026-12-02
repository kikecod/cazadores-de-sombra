"""
CAZADORES DE SOMBRA - Figuras y resumen del informe.

Lee los CSV que exporta experimentos.py y genera en resultados/:

    Resumen_experimentos.csv        medias y desviaciones por configuración
    figuras/evolucion_exp1.png      plaza del experimento 1 a las 10:30, 12:00 y 14:30
    figuras/evolucion_exp2.png      plaza del experimento 2 a las 10:30, 12:00 y 14:30
    figuras/evolucion_exp3.png      experimentos 3a, 3b y 3c al mediodía
    figuras/exito_por_configuracion.png
    figuras/abandonos_por_hora.png
    figuras/centro_ocupacion.png

Uso:
    python3 experimentos.py --prob 0.5
    python3 experimentos.py --prob 1.0
    python3 figuras.py

Requiere matplotlib (pip install matplotlib). El modelo no lo necesita.
"""

from __future__ import annotations

import csv
import statistics
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.colors import ListedColormap  # noqa: E402

from modelo import ANCHO, ALTO, ENTRADAS, EXPERIMENTOS, NOMBRES_EXPERIMENTO, Plaza, hora_de  # noqa: E402

RAIZ = Path(__file__).resolve().parent
RESULTADOS = RAIZ / "resultados"
FIGURAS = RESULTADOS / "figuras"
NIVELES = (("Afluencia_Moderada", 0.5, "Moderada (p = 0,5)"),
           ("Afluencia_Alta", 1.0, "Alta (p = 1)"))

# Colores de los seis estados (iguales a la vista 2D y a NetLogo)
COLORES_ESTADO = ["#EEDAAA", "#829BB4", "#DC4637", "#3778D2", "#2D8246", "#414750"]
# Paleta categórica validada para daltonismo (una por configuración)
COLOR_CFG = {"1": "#2a78d6", "2": "#eb6834", "3a": "#1baf7a", "3b": "#eda100", "3c": "#e87ba4"}
TINTA, TINTA2, REJILLA = "#0b0b0b", "#52514e", "#e1e0d9"

from matplotlib import font_manager  # noqa: E402

_DISPONIBLES = {f.name for f in font_manager.fontManager.ttflist}
FUENTE = next((f for f in ("Calibri", "Carlito", "Helvetica Neue", "Helvetica", "Arial")
               if f in _DISPONIBLES), "DejaVu Sans")

plt.rcParams.update({
    "font.family": FUENTE,
    "font.size": 10, "axes.edgecolor": "#c3c2b7", "axes.labelcolor": TINTA2,
    "xtick.color": TINTA2, "ytick.color": TINTA2, "axes.titlecolor": TINTA,
    "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": REJILLA, "grid.linewidth": 0.8,
    "legend.frameon": False, "savefig.dpi": 200, "savefig.bbox": "tight",
})


def nombre_corto(exp: str) -> str:
    n = NOMBRES_EXPERIMENTO[exp].replace("Árboles ", "")
    return n[0].upper() + n[1:]


def leer(carpeta: str, archivo: str) -> list[dict]:
    with open(RESULTADOS / carpeta / archivo, encoding="utf-8") as f:
        return list(csv.DictReader(f))


# ----------------------------------------------------------------------
# Resumen por configuración
# ----------------------------------------------------------------------
def abandonos_por_generacion(series: list[dict], exp: str) -> list[float]:
    """Abandonos promedio por jornada en cada generación 1..24."""
    sel = [r for r in series if r["Experimento"] == exp]
    replicas = len({r["Replica"] for r in sel})
    tot = [0.0] * 25
    for r in sel:
        tot[int(r["Generacion"])] += int(r["Abandonos_intervalo"])
    return [v / replicas for v in tot]


def resumen() -> list[dict]:
    filas = []
    for carpeta, prob, _ in NIVELES:
        res = leer(carpeta, "Resumen_replicas.csv")
        series = leer(carpeta, "Evolucion_replicas.csv")
        for exp in EXPERIMENTOS:
            sel = [r for r in res if r["Experimento"] == exp]
            col = lambda c: [float(r[c]) for r in sel]
            ab = abandonos_por_generacion(series, exp)
            pico = max(range(1, 25), key=lambda g: (ab[g], -g))
            filas.append({
                "Probabilidad": prob, "Experimento": exp, "Replicas": len(sel),
                "Ingresadas": round(statistics.fmean(col("Ingresadas")), 2),
                "Completadas": round(statistics.fmean(col("Completadas")), 2),
                "Abandonos": round(statistics.fmean(col("Abandonos")), 2),
                "Abandonos_de": round(statistics.stdev(col("Abandonos")), 2),
                "En_curso": round(statistics.fmean(col("En_curso")), 2),
                "Exito_pct": round(statistics.fmean(col("Exito_pct")), 2),
                "Exito_de": round(statistics.stdev(col("Exito_pct")), 2),
                "Hora_pico_abandonos": hora_de(pico) if ab[pico] > 0 else "-",
            })
    with open(RESULTADOS / "Resumen_experimentos.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(filas[0]))
        w.writeheader()
        w.writerows(filas)
    return filas


# ----------------------------------------------------------------------
# Imágenes de la plaza (estados celulares)
# ----------------------------------------------------------------------
def estados(p: Plaza) -> list[list[int]]:
    m = [[0] * ANCHO for _ in range(ALTO)]
    for i in range(ANCHO * ALTO):
        x, y = i % ANCHO, i // ANCHO
        t = p.terreno[i]
        m[y][x] = t if t else 2 * p.ocupado[i] + p.sombra[i]
    return m


def dibujar_plaza(ax, p: Plaza, titulo: str) -> None:
    ax.imshow(estados(p), cmap=ListedColormap(COLORES_ESTADO), vmin=0, vmax=5,
              origin="lower", interpolation="nearest")
    for k in range(1, ANCHO):
        ax.axhline(k - 0.5, color="#9b9b91", lw=0.4)
        ax.axvline(k - 0.5, color="#9b9b91", lw=0.4)
    for x, y in ENTRADAS:
        ax.text(x, y, "+", ha="center", va="center", fontsize=9, fontweight="bold", color="black")
    ax.set_xticks([])
    ax.set_yticks([])
    ax.grid(False)
    for s in ax.spines.values():
        s.set_visible(True)
        s.set_color("#9b9b91")
    ax.set_title(titulo, fontsize=10, pad=6)


def plaza_en(exp: str, generacion: int, semilla: int = 101, prob: float = 1.0) -> Plaza:
    p = Plaza(exp, prob, semilla)
    while p.ticks < generacion:
        p.go(registrar=False)
    return p


def leyenda_estados(fig) -> None:
    from matplotlib.patches import Patch
    nombres = ["Suelo al sol", "Suelo en sombra", "Persona al sol",
               "Persona en sombra", "Árbol", "Edificio"]
    fig.legend(handles=[Patch(facecolor=c, edgecolor="#9b9b91", label=n)
                        for c, n in zip(COLORES_ESTADO, nombres)],
               loc="lower center", ncol=6, fontsize=8.5, bbox_to_anchor=(0.5, 0.0))


def figura_evolucion(exp: str, archivo: str) -> None:
    fig, axes = plt.subplots(1, 3, figsize=(9.2, 3.55))
    for ax, g in zip(axes, (2, 8, 18)):
        p = plaza_en(exp, g)
        dibujar_plaza(ax, p, f"{hora_de(g)} · G{g} · {p.presentes} personas")
    fig.suptitle(f"Experimento {exp}: {NOMBRES_EXPERIMENTO[exp].lower()} (semilla 101, p = 1)",
                 fontsize=11, color=TINTA, y=1.0)
    leyenda_estados(fig)
    fig.subplots_adjust(bottom=0.1, wspace=0.08)
    fig.savefig(FIGURAS / archivo)
    plt.close(fig)


def figura_experimento3() -> None:
    fig, axes = plt.subplots(1, 3, figsize=(9.2, 3.55))
    for ax, exp in zip(axes, ("3a", "3b", "3c")):
        p = plaza_en(exp, 8)
        dibujar_plaza(ax, p, f"{exp} · {nombre_corto(exp)} · 12:00")
    fig.suptitle("Experimento 3: distribuciones de árboles al mediodía (G8, semilla 101, p = 1)",
                 fontsize=11, color=TINTA, y=1.0)
    leyenda_estados(fig)
    fig.subplots_adjust(bottom=0.1, wspace=0.08)
    fig.savefig(FIGURAS / "evolucion_exp3.png")
    plt.close(fig)


# ----------------------------------------------------------------------
# Gráficos de resultados
# ----------------------------------------------------------------------
def figura_exito(filas: list[dict]) -> None:
    fig, ax = plt.subplots(figsize=(8, 3.4))
    ancho = 0.36
    colores = {0.5: "#86b6ef", 1.0: "#1c5cab"}
    for k, (_, prob, etiqueta) in enumerate(NIVELES):
        sel = [f for f in filas if f["Probabilidad"] == prob]
        xs = [i + (k - 0.5) * ancho for i in range(len(sel))]
        ax.bar(xs, [f["Exito_pct"] for f in sel], ancho * 0.94, color=colores[prob],
               yerr=[f["Exito_de"] for f in sel], capsize=3,
               error_kw={"elinewidth": 1, "ecolor": TINTA2}, label=f"Afluencia {etiqueta.lower()}")
    ax.set_xticks(range(len(EXPERIMENTOS)))
    ax.set_xticklabels([f"{e}\n{nombre_corto(e)}" for e in EXPERIMENTOS])
    ax.set_ylabel("Visitas exitosas (%)")
    ax.set_ylim(0, 105)
    ax.grid(axis="x", visible=False)
    ax.legend(loc="lower center", ncol=2, bbox_to_anchor=(0.5, 1.0))
    fig.savefig(FIGURAS / "exito_por_configuracion.png")
    plt.close(fig)


def figura_abandonos_hora() -> None:
    fig, axes = plt.subplots(1, 2, figsize=(9.2, 3.4))
    horas = [f"{h}–{h + 1}" for h in range(10, 16)]
    for ax, (carpeta, _, etiqueta) in zip(axes, NIVELES):
        series = leer(carpeta, "Evolucion_replicas.csv")
        for exp in EXPERIMENTOS:
            ab = abandonos_por_generacion(series, exp)
            por_hora = [sum(ab[4 * h + 1: 4 * h + 5]) for h in range(6)]
            ax.plot(horas, por_hora, marker="o", ms=4.5, lw=2, color=COLOR_CFG[exp],
                    label=f"{exp} · {nombre_corto(exp)}")
        ax.set_title(f"Afluencia {etiqueta.lower()}", fontsize=10)
        ax.set_xlabel("Hora del día")
        ax.grid(axis="x", visible=False)
    axes[0].set_ylabel("Abandonos por jornada")
    axes[1].legend(loc="upper left", fontsize=8.5)
    fig.subplots_adjust(wspace=0.22)
    fig.savefig(FIGURAS / "abandonos_por_hora.png")
    plt.close(fig)


def figura_centro() -> None:
    series = leer("Afluencia_Alta", "Evolucion_replicas.csv")
    fig, ax = plt.subplots(figsize=(8, 3.3))
    t = [10 + 0.25 * g for g in range(25)]
    for exp in EXPERIMENTOS:
        medias = []
        for g in range(25):
            v = [float(r["Centro_x"]) for r in series
                 if r["Experimento"] == exp and int(r["Generacion"]) == g and float(r["Centro_x"]) >= 0]
            medias.append(statistics.fmean(v) if v else float("nan"))
        ax.plot(t, medias, lw=2, color=COLOR_CFG[exp],
                label=f"{exp} · {nombre_corto(exp)}")
    for corte in (11.5, 13.5):
        ax.axvline(corte, color="#898781", lw=1, ls="--")
    ax.set_xticks(range(10, 17))
    ax.set_xticklabels([f"{h}:00" for h in range(10, 17)])
    ax.set_ylim(0, 19)
    ax.set_yticks([0, 5, 10, 15, 19])
    ax.set_yticklabels(["0 · oeste", "5", "10", "15", "19 · este"])
    ax.set_ylabel("Centro de ocupación (x)")
    ax.legend(loc="lower left", ncol=3, fontsize=8.5)
    ax.grid(axis="x", visible=False)
    fig.savefig(FIGURAS / "centro_ocupacion.png")
    plt.close(fig)


def main() -> None:
    for carpeta, _, _ in NIVELES:
        if not (RESULTADOS / carpeta / "Evolucion_replicas.csv").exists():
            raise SystemExit(f"Falta resultados/{carpeta}/. Ejecuta antes experimentos.py.")
    FIGURAS.mkdir(parents=True, exist_ok=True)
    filas = resumen()
    figura_evolucion("1", "evolucion_exp1.png")
    figura_evolucion("2", "evolucion_exp2.png")
    figura_experimento3()
    figura_exito(filas)
    figura_abandonos_hora()
    figura_centro()
    print("Resumen y figuras guardados en", RESULTADOS.relative_to(RAIZ))


if __name__ == "__main__":
    main()
