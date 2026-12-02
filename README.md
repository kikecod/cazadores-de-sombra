# Cazadores de Sombra — versión Python

Traducción a Python del modelo NetLogo `Cazadores_de_Sombra_AC.nlogo`
(autómata celular 20 × 20), con una página web que anima la simulación en 3D
con sombras proyectadas en tiempo real.

No requiere instalar nada: solo Python 3.9 o superior (biblioteca estándar).

## Versión en línea

**https://kikecod.github.io/cazadores-de-sombra/**

En GitHub Pages no hay servidor Python: la página descarga `modelo.py` y
`experimentos.py` y los ejecuta en el navegador con
[Pyodide](https://pyodide.org) (Python compilado a WebAssembly). La primera
carga tarda unos segundos; los resultados son idénticos a los de Python en la
computadora. El flujo `.github/workflows/pages.yml` publica la página en cada
`push` a `main`.

## Cómo ejecutarlo

```bash
cd "cazadores de sombra py"
python3 servidor.py
```

Se abre el navegador en `http://localhost:8000`. Si ese puerto está ocupado,
el servidor usa el siguiente libre y lo muestra en la consola.
Para detenerlo: `Ctrl + C`.

### Solo por consola (sin página web)

```bash
python3 modelo.py                      # una jornada del experimento 2, semilla 42
python3 experimentos.py --prob 1.0     # 5 configuraciones × 10 réplicas (afluencia alta)
python3 experimentos.py --prob 0.5     # afluencia moderada
```

Los CSV se guardan en `resultados/Afluencia_Alta/` o `resultados/Afluencia_Moderada/`
con el mismo formato que exporta NetLogo (`Resumen_replicas.csv` y
`Evolucion_replicas.csv`).

### Figuras del informe

Después de ejecutar los dos niveles de afluencia:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt     # Matplotlib, solo para las figuras
.venv/bin/python figuras.py
```

Genera `resultados/Resumen_experimentos.csv` y las figuras en `resultados/figuras/`.

## Archivos

| Archivo | Contenido |
|---|---|
| `modelo.py` | El autómata celular. Cada método corresponde a un procedimiento NetLogo (`setup`, `actualizar-sombras`, `registrar-llegadas`, `propagar-atraccion`, `mover-personas`, `actualizar-calor`, `registrar-salidas`, `go`). |
| `experimentos.py` | Equivale a `ejecutar-experimentos`: réplicas con semillas 101–110 y exportación CSV. Compara con los resultados de NetLogo que hay en `../Cazadores de sombra/Resultados/`. |
| `servidor.py` | Servidor web local. Python calcula cada generación y la página solo la dibuja. |
| `figuras.py` | Resumen comparativo y figuras del informe (requiere Matplotlib). |
| `web/` | Página web (estilo Fluent de Microsoft): vista 3D con Three.js, vista 2D idéntica a NetLogo y gráficos con Chart.js. Las librerías están en `web/vendor/`, así que funciona sin internet. |

## La página

- **Simulación**: elige el experimento (1, 2, 3a, 3b, 3c), la probabilidad de
  llegada y la semilla. *Iniciar/Pausar*, *Siguiente* (una generación) e
  *Inicializar*, igual que en NetLogo. Atajos: `Espacio` iniciar/pausar,
  `→` siguiente, `R` inicializar.
- **3D realista**: el sol sigue las fases del modelo. En la mañana está al este
  a 45°, así que un edificio de 3 pisos proyecta exactamente 3 celdas de sombra
  y un árbol 2. Al mediodía está casi en el cenit y en la tarde al oeste.
  El tinte azul del suelo marca las celdas que el modelo considera en sombra.
  El anillo bajo cada persona muestra su índice de calor (amarillo → rojo).
- **2D celular**: mismos colores y cuadrícula que la vista de NetLogo.
- **Experimentos**: ejecuta las 50 réplicas (≈ 1 s), muestra media ± desviación
  estándar y compara el % de éxito con los resultados de NetLogo.
- **Modelo**: descripción del modelo, reglas y supuestos.

## Nota sobre la reproducibilidad

Las reglas son las mismas, pero el generador aleatorio de Python no es el de
NetLogo: con la misma semilla las corridas individuales no son idénticas. Las
medias por configuración sí coinciden dentro de la variación entre réplicas
(ver la pestaña *Experimentos*).
