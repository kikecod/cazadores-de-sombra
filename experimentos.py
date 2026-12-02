"""
CAZADORES DE SOMBRA - Experimentos (equivale a `ejecutar-experimentos`).

10 réplicas por configuración, semillas 101..110 repetidas en las cinco
configuraciones. Exporta los mismos dos CSV que el modelo NetLogo:

    Resumen_replicas.csv    (una fila por réplica)
    Evolucion_replicas.csv  (una fila por generación de cada réplica)

Uso por consola:
    python3 experimentos.py --prob 1.0
    python3 experimentos.py --prob 0.5 --replicas 10
"""

from __future__ import annotations

import argparse
import csv
import statistics
import time
from pathlib import Path

from modelo import (EXPERIMENTOS, GENERACIONES, NOMBRES_EXPERIMENTO, Plaza)

RAIZ = Path(__file__).resolve().parent
CARPETA_RESULTADOS = RAIZ / "resultados"
# Resultados exportados por NetLogo (para comparar la traducción): primero la
# copia incluida en el proyecto y, si no está, la carpeta original de NetLogo.
CARPETAS_NETLOGO = (RAIZ / "referencia_netlogo",
                    RAIZ.parent / "Cazadores de sombra" / "Resultados")

ENCABEZADO_RESUMEN = ("Experimento,Replica,Semilla,Probabilidad,Ingresadas,"
                      "Completadas,Abandonos,En_curso,Exito_pct,Balance")
ENCABEZADO_SERIES = ("Experimento,Replica,Semilla,Generacion,Hora,Fase,"
                     "Ingresadas,Completadas,Abandonos,Abandonos_intervalo,"
                     "Presentes,Personas_sol,Personas_sombra,Sombra_total,"
                     "Uso_sombra_pct,Centro_x,Balance")

METRICAS = ("ingresadas", "completadas", "abandonos", "en_curso", "exito")


def num(valor: float, decimales: int = 4) -> str:
    """Imita `precision` de NetLogo: 87.5, 84.2105, 100, -1."""
    if isinstance(valor, int):
        return str(valor)
    texto = f"{round(valor, decimales):.{decimales}f}".rstrip("0").rstrip(".")
    return "0" if texto in ("-0", "") else texto


def fila_tiempo(p: Plaza, replica: int) -> str:
    return ",".join([
        p.experimento, str(replica), str(p.semilla), str(p.ticks),
        p.hora_actual, p.fase_solar, str(p.ingresadas), str(p.completadas),
        str(p.abandonos), str(p.abandonos_intervalo), str(p.presentes),
        str(p.personas_sol), str(p.personas_sombra), str(p.sombra_total),
        num(p.uso_sombra), num(p.centro_x), str(p.balance_personas),
    ])


def nombre_carpeta(prob: float) -> str:
    if abs(prob - 1.0) < 1e-9:
        return "Afluencia_Alta"
    if abs(prob - 0.5) < 1e-9:
        return "Afluencia_Moderada"
    return f"Afluencia_p{num(prob, 2).replace('.', '_')}"


def _estadisticos(valores: list[float]) -> dict:
    return {
        "media": statistics.fmean(valores),
        "de": statistics.stdev(valores) if len(valores) > 1 else 0.0,
        "min": min(valores),
        "max": max(valores),
    }


def cargar_referencia_netlogo(prob: float) -> dict | None:
    """Promedios por configuración del Resumen_replicas.csv de NetLogo
    con la misma probabilidad de llegada (si existe)."""
    archivos = [a for c in CARPETAS_NETLOGO if c.is_dir()
                for a in sorted(c.glob("*/Resumen_replicas.csv"))]
    for archivo in archivos:
        try:
            with archivo.open(newline="", encoding="utf-8-sig") as f:
                filas = list(csv.DictReader(f))
        except OSError:
            continue
        if not filas or abs(float(filas[0]["Probabilidad"]) - prob) > 1e-9:
            continue
        referencia = {}
        for exp in EXPERIMENTOS:
            sel = [r for r in filas if r["Experimento"] == exp]
            if not sel:
                continue
            referencia[exp] = {
                "ingresadas": _estadisticos([float(r["Ingresadas"]) for r in sel]),
                "completadas": _estadisticos([float(r["Completadas"]) for r in sel]),
                "abandonos": _estadisticos([float(r["Abandonos"]) for r in sel]),
                "en_curso": _estadisticos([float(r["En_curso"]) for r in sel]),
                "exito": _estadisticos([float(r["Exito_pct"]) for r in sel]),
                "replicas": len(sel),
            }
        return {"carpeta": archivo.parent.name, "configuraciones": referencia}
    return None


def ejecutar_experimentos(prob_llegada: float = 1.0, replicas: int = 10,
                          semilla_base: int = 100, guardar: bool = True,
                          progreso=None) -> dict:
    """Ejecuta todas las configuraciones y devuelve resumen + series medias."""
    inicio = time.perf_counter()
    filas_resumen: list[str] = []
    filas_series: list[str] = []
    resultados: dict[str, dict] = {}
    total = len(EXPERIMENTOS) * replicas
    hechas = 0

    for exp in EXPERIMENTOS:
        metricas = {m: [] for m in METRICAS}
        # Series medias por generación (0..24)
        acumulado = {k: [0.0] * (GENERACIONES + 1) for k in
                     ("presentes", "personas_sol", "personas_sombra",
                      "abandonos", "completadas", "uso_sombra", "sombra_total")}
        for replica in range(1, replicas + 1):
            p = Plaza(exp, prob_llegada, semilla_base + replica)
            filas_series.append(fila_tiempo(p, replica))
            _acumular(acumulado, p)
            for _ in range(GENERACIONES):
                p.go(registrar=False)
                filas_series.append(fila_tiempo(p, replica))
                _acumular(acumulado, p)
            filas_resumen.append(",".join([
                exp, str(replica), str(p.semilla), num(prob_llegada),
                str(p.ingresadas), str(p.completadas), str(p.abandonos),
                str(p.presentes), num(p.tasa_exito), str(p.balance_personas),
            ]))
            metricas["ingresadas"].append(p.ingresadas)
            metricas["completadas"].append(p.completadas)
            metricas["abandonos"].append(p.abandonos)
            metricas["en_curso"].append(p.presentes)
            metricas["exito"].append(p.tasa_exito)
            hechas += 1
            if progreso:
                progreso(hechas, total)
        resultados[exp] = {
            "nombre": NOMBRES_EXPERIMENTO[exp],
            **{m: _estadisticos(v) for m, v in metricas.items()},
            "replicas_exito": metricas["exito"],
            "series": {k: [round(v / replicas, 3) for v in serie]
                       for k, serie in acumulado.items()},
        }

    texto_resumen = ENCABEZADO_RESUMEN + "\n" + "\n".join(filas_resumen) + "\n"
    texto_series = ENCABEZADO_SERIES + "\n" + "\n".join(filas_series) + "\n"
    carpeta = None
    if guardar:
        carpeta = CARPETA_RESULTADOS / nombre_carpeta(prob_llegada)
        carpeta.mkdir(parents=True, exist_ok=True)
        (carpeta / "Resumen_replicas.csv").write_text(texto_resumen, encoding="utf-8")
        (carpeta / "Evolucion_replicas.csv").write_text(texto_series, encoding="utf-8")

    return {
        "prob_llegada": prob_llegada,
        "replicas": replicas,
        "semillas": [semilla_base + r for r in range(1, replicas + 1)],
        "configuraciones": resultados,
        "netlogo": cargar_referencia_netlogo(prob_llegada),
        "carpeta": str(carpeta.relative_to(RAIZ)) if carpeta else None,
        "segundos": round(time.perf_counter() - inicio, 2),
        "csv": {"Resumen_replicas.csv": texto_resumen,
                "Evolucion_replicas.csv": texto_series},
    }


def _acumular(acumulado: dict, p: Plaza) -> None:
    t = p.ticks
    acumulado["presentes"][t] += p.presentes
    acumulado["personas_sol"][t] += p.personas_sol
    acumulado["personas_sombra"][t] += p.personas_sombra
    acumulado["abandonos"][t] += p.abandonos
    acumulado["completadas"][t] += p.completadas
    acumulado["uso_sombra"][t] += p.uso_sombra
    acumulado["sombra_total"][t] += p.sombra_total


def _imprimir(resultado: dict) -> None:
    ref = (resultado["netlogo"] or {}).get("configuraciones", {})
    print(f"\nProbabilidad de llegada: {resultado['prob_llegada']}  "
          f"réplicas: {resultado['replicas']}  ({resultado['segundos']} s)")
    print(f"{'Exp':<4} {'Ingresadas':>11} {'Completadas':>12} {'Abandonos':>10}"
          f" {'En curso':>9} {'Éxito %':>14} {'NetLogo éxito %':>16}")
    for exp, r in resultado["configuraciones"].items():
        nl = ref.get(exp, {}).get("exito")
        nl_txt = f"{nl['media']:6.2f} ± {nl['de']:4.2f}" if nl else "—"
        print(f"{exp:<4} {r['ingresadas']['media']:11.1f} {r['completadas']['media']:12.1f}"
              f" {r['abandonos']['media']:10.1f} {r['en_curso']['media']:9.1f}"
              f" {r['exito']['media']:7.2f} ± {r['exito']['de']:4.2f} {nl_txt:>16}")
    if resultado["carpeta"]:
        print(f"\nCSV guardados en: {resultado['carpeta']}/")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Ejecuta todos los experimentos")
    parser.add_argument("--prob", type=float, default=1.0, help="prob-llegada (0..1)")
    parser.add_argument("--replicas", type=int, default=10)
    parser.add_argument("--semilla-base", type=int, default=100)
    parser.add_argument("--no-guardar", action="store_true")
    args = parser.parse_args()
    _imprimir(ejecutar_experimentos(args.prob, args.replicas, args.semilla_base,
                                    guardar=not args.no_guardar))
