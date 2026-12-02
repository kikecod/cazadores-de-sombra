"""
CAZADORES DE SOMBRA - Autómata celular (traducción a Python del modelo NetLogo).

Cada método de la clase `Plaza` corresponde a un procedimiento del archivo
Cazadores_de_Sombra_AC.nlogo y conserva sus reglas:

    setup                 -> Plaza.setup()
    configurar-arboles    -> construir_terreno()
    actualizar-sombras    -> Plaza.actualizar_sombras()
    registrar-llegadas    -> Plaza.registrar_llegadas()
    propagar-atraccion    -> Plaza.propagar_atraccion()
    mover-personas        -> Plaza.mover_personas()
    actualizar-calor      -> Plaza.actualizar_calor()
    registrar-salidas     -> Plaza.registrar_salidas()
    go                    -> Plaza.go()

Igual que en NetLogo, los visitantes NO son agentes: son un estado de la celda
(ocupado?, calor, permanencia, duracion). La única variable añadida es
`persona`, un número que viaja con la celda para que la página web pueda
animar el desplazamiento; no interviene en ninguna regla.

Solo usa la biblioteca estándar de Python.
"""

from __future__ import annotations

import random

# ---------------------------------------------------------------------------
# Constantes del mundo (0..19 en ambos ejes, sin wrapping)
# ---------------------------------------------------------------------------

ANCHO = 20
ALTO = 20
N = ANCHO * ALTO

SUELO = 0
ARBOL = 4
EDIFICIO = 5

PASOS_MOVIMIENTO = 10                 # oportunidades de movimiento por generación
UMBRAL_CALOR = 4 * PASOS_MOVIMIENTO   # 40 unidades internas = C de 4
GENERACIONES = 24                     # 10:00 a 16:00, 15 minutos cada una
SIN_ALCANZAR = 999                    # distancia-sombra no alcanzada

EXPERIMENTOS = ("1", "2", "3a", "3b", "3c")

NOMBRES_EXPERIMENTO = {
    "1": "Sin árboles",
    "2": "Árboles dispersos",
    "3a": "Árboles agrupados",
    "3b": "Árboles alineados",
    "3c": "Árboles al borde este",
}

# Cuatro accesos, uno por lado.
ENTRADAS = ((0, 10), (19, 10), (10, 0), (10, 19))

# Distribuciones fijas y reproducibles de árboles (configurar-arboles).
ARBOLES = {
    "1": [],
    "2": [(3, 3), (3, 12), (5, 16), (6, 7), (8, 13),
          (11, 4), (12, 16), (14, 9), (16, 3), (17, 14)],
    "3a": [(x, y) for x in (8, 9) for y in range(8, 13)],
    "3b": [(10, y) for y in range(5, 15)],
    "3c": [(18, y) for y in range(5, 15)],
}


def indice(x: int, y: int) -> int:
    return y * ANCHO + x


def coordenadas(i: int) -> tuple[int, int]:
    return i % ANCHO, i // ANCHO


def _vecinos4(i: int) -> tuple[int, ...]:
    """neighbors4 de NetLogo sin wrapping (bordes fijos)."""
    x, y = coordenadas(i)
    vecinos = []
    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        nx, ny = x + dx, y + dy
        if 0 <= nx < ANCHO and 0 <= ny < ALTO:
            vecinos.append(indice(nx, ny))
    return tuple(vecinos)


VECINOS4 = tuple(_vecinos4(i) for i in range(N))


def construir_terreno(experimento: str) -> list[int]:
    """Edificios fijos + árboles de la configuración elegida."""
    if experimento not in ARBOLES:
        raise ValueError(f"Experimento desconocido: {experimento!r}")
    terreno = [SUELO] * N
    # Cuatro edificios de seis celdas cada uno.
    for y in range(ALTO):
        if 2 <= y <= 7 or 12 <= y <= 17:
            terreno[indice(0, y)] = EDIFICIO
            terreno[indice(19, y)] = EDIFICIO
    for x, y in ARBOLES[experimento]:
        terreno[indice(x, y)] = ARBOL
    return terreno


def fase_de(instante: int) -> str:
    if instante < 6:
        return "Manana"
    if instante < 14:
        return "Mediodia"
    return "Tarde"


def hora_de(instante: int) -> str:
    minutos = 600 + 15 * instante
    hh, mm = divmod(minutos, 60)
    return f"{hh}:00" if mm == 0 else f"{hh}:{mm}"


class Plaza:
    """Estado completo del autómata celular."""

    def __init__(self, experimento: str = "2", prob_llegada: float = 1.0,
                 semilla: int = 42):
        if experimento not in EXPERIMENTOS:
            raise ValueError(f"Experimento desconocido: {experimento!r}")
        self.experimento = experimento
        self.prob_llegada = float(prob_llegada)
        self.semilla = int(semilla)
        self.setup()

    # ------------------------------------------------------------------
    # 1. Condiciones iniciales
    # ------------------------------------------------------------------
    def setup(self) -> None:
        self.rng = random.Random(self.semilla)       # random-seed semilla
        self.ticks = 0
        self.ingresadas = 0
        self.completadas = 0
        self.abandonos = 0
        self.abandonos_intervalo = 0
        self._siguiente_persona = 1

        self.terreno = construir_terreno(self.experimento)
        self.suelo = [i for i in range(N) if self.terreno[i] == SUELO]
        self.entrada = [False] * N
        for x, y in ENTRADAS:
            self.entrada[indice(x, y)] = True
        self.entradas = [indice(x, y) for x, y in ENTRADAS]

        self.ocupado = [False] * N
        self.calor = [0] * N
        self.permanencia = [0] * N
        self.duracion = [0] * N
        self.persona = [0] * N          # solo para la animación web
        self.sombra = [False] * N
        self.distancia_sombra = [SIN_ALCANZAR] * N

        self.actualizar_sombras(0)

    # ------------------------------------------------------------------
    # 3. Sombra local: mirar hacia el sol (radio máximo de 3)
    # ------------------------------------------------------------------
    def actualizar_sombras(self, instante: int) -> None:
        terreno = self.terreno
        sombra = [False] * N
        mediodia = 6 <= instante < 14
        sentido = -1 if instante >= 14 else 1   # mañana: sol al este
        for i in self.suelo:
            if mediodia:
                # Mediodía: sombra a distancia 1, Von Neumann.
                sombra[i] = any(terreno[j] != SUELO for j in VECINOS4[i])
            else:
                x, y = coordenadas(i)
                for d in (1, 2, 3):
                    ox = x + sentido * d
                    if 0 <= ox < ANCHO:                 # patch-at != nobody
                        tipo = terreno[indice(ox, y)]
                        if tipo == EDIFICIO or (tipo == ARBOL and d <= 2):
                            sombra[i] = True
                            break
        self.sombra = sombra

    # ------------------------------------------------------------------
    # 4. Llegadas. Se admiten solo en accesos libres.
    # ------------------------------------------------------------------
    def registrar_llegadas(self) -> list[list[int]]:
        llegadas = []
        orden = list(self.entradas)
        self.rng.shuffle(orden)                  # ask: orden aleatorio
        for i in orden:
            if self.terreno[i] == SUELO and not self.ocupado[i]:
                if self.rng.random() < self.prob_llegada:
                    self.ocupado[i] = True
                    self.calor[i] = 0
                    self.permanencia[i] = 0
                    self.duracion[i] = 4 + self.rng.randrange(9)   # 4 + random 9
                    self.persona[i] = self._siguiente_persona
                    self._siguiente_persona += 1
                    self.ingresadas += 1
                    x, y = coordenadas(i)
                    llegadas.append([self.persona[i], x, y])
        return llegadas

    # ------------------------------------------------------------------
    # 5. Campo de atracción: onda local desde las sombras libres.
    # ------------------------------------------------------------------
    def propagar_atraccion(self) -> None:
        terreno, ocupado, sombra = self.terreno, self.ocupado, self.sombra
        dist = [SIN_ALCANZAR] * N
        frontera = [i for i in self.suelo if sombra[i] and not ocupado[i]]
        for i in frontera:
            dist[i] = 0
        nivel = 0
        while frontera:
            nivel += 1
            nueva = []
            for i in frontera:
                for j in VECINOS4[i]:
                    if terreno[j] == SUELO and dist[j] == SIN_ALCANZAR:
                        dist[j] = nivel
                        nueva.append(j)
            frontera = nueva
        self.distancia_sombra = dist

    # ------------------------------------------------------------------
    # 6. Movimiento síncrono con resolución de conflictos.
    # ------------------------------------------------------------------
    def mover_personas(self) -> None:
        ocupado, sombra, terreno = self.ocupado, self.sombra, self.terreno
        al_sol = [i for i in self.suelo if ocupado[i] and not sombra[i]]
        if not al_sol:
            return                                   # stop
        self.propagar_atraccion()
        dist = self.distancia_sombra
        rng = self.rng

        # Fase A: intenciones, leyendo la ocupación anterior.
        # min-one-of elige al azar entre empates.
        candidatos_por_destino: dict[int, list[int]] = {}
        for i in al_sol:
            libres = [j for j in VECINOS4[i]
                      if terreno[j] == SUELO and not ocupado[j]]
            if libres:
                minimo = min(dist[j] for j in libres)
                mejores = [j for j in libres if dist[j] == minimo]
                destino = mejores[0] if len(mejores) == 1 else rng.choice(mejores)
                candidatos_por_destino.setdefault(destino, []).append(i)

        # Fase B: cada destino libre escoge a un único ganador.
        elegidos = []
        for destino, candidatos in candidatos_por_destino.items():
            origen = candidatos[0] if len(candidatos) == 1 else rng.choice(candidatos)
            elegidos.append((destino, origen))

        # Fase C: transferir la persona y sus variables al destino.
        for destino, origen in elegidos:
            ocupado[destino] = True
            self.calor[destino] = self.calor[origen]
            self.permanencia[destino] = self.permanencia[origen]
            self.duracion[destino] = self.duracion[origen]
            self.persona[destino] = self.persona[origen]
            self._liberar_celda(origen)

    # ------------------------------------------------------------------
    # 7. Calor y salidas
    # ------------------------------------------------------------------
    def actualizar_calor(self) -> None:
        for i in self.suelo:
            if self.ocupado[i]:
                if self.sombra[i]:
                    self.calor[i] = max(0, self.calor[i] - 1)
                else:
                    self.calor[i] += 1

    def registrar_salidas(self) -> list[list]:
        salidas = []
        for i in self.suelo:
            if not self.ocupado[i]:
                continue
            self.permanencia[i] += 1
            tipo = None
            if self.calor[i] >= UMBRAL_CALOR:
                self.abandonos += 1
                self.abandonos_intervalo += 1
                tipo = "a"
            elif self.permanencia[i] >= self.duracion[i]:
                self.completadas += 1
                tipo = "c"
            if tipo:
                x, y = coordenadas(i)
                salidas.append([self.persona[i], x, y, tipo])
                self._liberar_celda(i)
        return salidas

    def _liberar_celda(self, i: int) -> None:
        self.ocupado[i] = False
        self.calor[i] = 0
        self.permanencia[i] = 0
        self.duracion[i] = 0
        self.persona[i] = 0

    # ------------------------------------------------------------------
    # 8. Una generación = un intervalo de 15 minutos.
    # ------------------------------------------------------------------
    def go(self, registrar: bool = True) -> dict | None:
        """Avanza una generación. Si `registrar` es True devuelve los
        sub-pasos para animarlos en la web."""
        if self.ticks >= GENERACIONES:
            return None
        self.abandonos_intervalo = 0
        llegadas = self.registrar_llegadas()
        subpasos = []
        for _ in range(PASOS_MOVIMIENTO):
            self.mover_personas()
            self.actualizar_calor()
            if registrar:
                subpasos.append(self.personas())
        salidas = self.registrar_salidas()
        # Preparar la vista para el nuevo instante (incluido 16:00).
        self.actualizar_sombras(self.ticks + 1)
        self.ticks += 1
        if not registrar:
            return None
        return {
            "llegadas": llegadas,
            "subpasos": subpasos,
            "salidas": salidas,
            "estado": self.estado(),
        }

    # ------------------------------------------------------------------
    # 10. Indicadores (reporters)
    # ------------------------------------------------------------------
    @property
    def hora_actual(self) -> str:
        return hora_de(self.ticks)

    @property
    def fase_solar(self) -> str:
        return fase_de(self.ticks)

    @property
    def presentes(self) -> int:
        return sum(self.ocupado)

    @property
    def personas_sol(self) -> int:
        return sum(1 for i in self.suelo if self.ocupado[i] and not self.sombra[i])

    @property
    def personas_sombra(self) -> int:
        return sum(1 for i in self.suelo if self.ocupado[i] and self.sombra[i])

    @property
    def sombra_total(self) -> int:
        return sum(1 for i in self.suelo if self.sombra[i])

    @property
    def tasa_exito(self) -> float:
        resueltas = self.completadas + self.abandonos
        return 0.0 if resueltas == 0 else 100 * self.completadas / resueltas

    @property
    def uso_sombra(self) -> float:
        total = self.sombra_total
        return 0.0 if total == 0 else 100 * self.personas_sombra / total

    @property
    def balance_personas(self) -> int:
        return self.ingresadas - self.completadas - self.abandonos - self.presentes

    @property
    def centro_x(self) -> float:
        xs = [i % ANCHO for i in range(N) if self.ocupado[i]]
        return -1 if not xs else sum(xs) / len(xs)

    @property
    def estado_simulacion(self) -> str:
        return "Finalizado" if self.ticks >= GENERACIONES else "En curso"

    # ------------------------------------------------------------------
    # Serialización para la web
    # ------------------------------------------------------------------
    def personas(self) -> list[list[int]]:
        """[id, x, y, calor] de cada celda ocupada."""
        return [[self.persona[i], i % ANCHO, i // ANCHO, self.calor[i]]
                for i in range(N) if self.ocupado[i]]

    def indicadores(self) -> dict:
        return {
            "ingresadas": self.ingresadas,
            "completadas": self.completadas,
            "abandonos": self.abandonos,
            "abandonos_intervalo": self.abandonos_intervalo,
            "presentes": self.presentes,
            "personas_sol": self.personas_sol,
            "personas_sombra": self.personas_sombra,
            "sombra_total": self.sombra_total,
            "uso_sombra": round(self.uso_sombra, 2),
            "tasa_exito": round(self.tasa_exito, 2),
            "centro_x": round(self.centro_x, 4),
            "balance": self.balance_personas,
        }

    def estado(self, incluir_mapa: bool = False) -> dict:
        datos = {
            "tick": self.ticks,
            "hora": self.hora_actual,
            "fase": self.fase_solar,
            "estado": self.estado_simulacion,
            "sombra": [1 if s else 0 for s in self.sombra],
            "personas": self.personas(),
            "indicadores": self.indicadores(),
        }
        if incluir_mapa:
            datos["terreno"] = self.terreno
            datos["entradas"] = [list(e) for e in ENTRADAS]
            datos["ancho"] = ANCHO
            datos["alto"] = ALTO
            datos["experimento"] = self.experimento
            datos["semilla"] = self.semilla
            datos["umbral_calor"] = UMBRAL_CALOR
            datos["pasos_movimiento"] = PASOS_MOVIMIENTO
            datos["generaciones"] = GENERACIONES
        return datos


if __name__ == "__main__":
    # Prueba rápida por consola: una jornada completa.
    plaza = Plaza("2", 1.0, 42)
    print(f"Experimento {plaza.experimento}  semilla {plaza.semilla}")
    print(" Gen  Hora   Fase      Pres  Sol  Sombra  Ingr  Comp  Aband  Éxito%")
    while True:
        print(f"{plaza.ticks:4d}  {plaza.hora_actual:>5}  {plaza.fase_solar:<8}"
              f"  {plaza.presentes:4d} {plaza.personas_sol:4d} {plaza.personas_sombra:6d}"
              f"  {plaza.ingresadas:4d}  {plaza.completadas:4d}  {plaza.abandonos:5d}"
              f"  {plaza.tasa_exito:6.2f}")
        if plaza.ticks >= GENERACIONES:
            break
        plaza.go(registrar=False)
