// Convierte una generación calculada por Python (llegadas, 10 subpasos,
// salidas) en cuadros interpolados para cualquier instante u ∈ [0, 1].
//
//   0.00 – 0.12  llegadas: entran caminando desde fuera de la plaza
//   0.12 – 0.82  los 10 subpasos de movimiento síncrono
//   0.82 – 1.00  salidas (completadas / abandonos) y cambio de sombras

export const ANCHO = 20;
export const FIN_LLEGADA = 0.12;
export const FIN_MOVIMIENTO = 0.82;
export const INICIO_CAMBIO_SOMBRA = 0.84;

const suavizar = (t) => t * t * (3 - 2 * t);
const facilitar = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const limitar = (t) => Math.max(0, Math.min(1, t));

function puntoExterior(x, y) {
  if (x === 0) return [-1.3, y];
  if (x === ANCHO - 1) return [ANCHO + 0.3, y];
  if (y === 0) return [x, -1.3];
  return [x, ANCHO + 0.3];
}

export function prepararGeneracion(previo, generacion) {
  const inicio = new Map(previo.personas.map(([id, x, y, c]) => [id, [x, y, c]]));
  const llegadas = new Map(generacion.llegadas.map(([id, x, y]) => [id, [x, y]]));
  const exterior = new Map();
  const inicioMovimiento = new Map(inicio);
  for (const [id, [x, y]] of llegadas) {
    exterior.set(id, puntoExterior(x, y));
    inicioMovimiento.set(id, [x, y, 0]);
  }
  const subpasos = generacion.subpasos.map(
    (s) => new Map(s.map(([id, x, y, c]) => [id, [x, y, c]]))
  );
  const salidas = new Map(generacion.salidas.map(([id, x, y, t]) => [id, { x, y, tipo: t }]));
  return {
    tick0: previo.tick,
    inicio,
    llegadas,
    exterior,
    inicioMovimiento,
    subpasos,
    salidas,
    sombraA: previo.sombra,
    sombraB: generacion.estado.sombra,
    estadoFinal: generacion.estado,
  };
}

export function componerCuadro(P, u) {
  const personas = [];
  const sA = P.sombraA;
  let mezcla = 0;

  if (u < FIN_LLEGADA) {
    const p = facilitar(u / FIN_LLEGADA);
    for (const [id, [x, y, c]] of P.inicio) {
      personas.push({ id, x, y, calor: c, alpha: 1, escala: 1, sombra: sA[y * ANCHO + x] === 1, movimiento: 0 });
    }
    for (const [id, [x, y]] of P.llegadas) {
      const [fx, fy] = P.exterior.get(id);
      personas.push({
        id, x: fx + (x - fx) * p, y: fy + (y - fy) * p, calor: 0,
        alpha: Math.min(1, p * 1.6), escala: 0.7 + 0.3 * p,
        sombra: sA[y * ANCHO + x] === 1, movimiento: 1,
      });
    }
  } else if (u < FIN_MOVIMIENTO) {
    const n = P.subpasos.length;
    const s = ((u - FIN_LLEGADA) / (FIN_MOVIMIENTO - FIN_LLEGADA)) * n;
    const k = Math.min(n - 1, Math.floor(s));
    const f = facilitar(s - k);
    const desde = k === 0 ? P.inicioMovimiento : P.subpasos[k - 1];
    const hasta = P.subpasos[k];
    for (const [id, [x1, y1, c1]] of hasta) {
      const d = desde.get(id) || [x1, y1, c1];
      const se_mueve = d[0] !== x1 || d[1] !== y1;
      personas.push({
        id,
        x: d[0] + (x1 - d[0]) * f,
        y: d[1] + (y1 - d[1]) * f,
        calor: d[2] + (c1 - d[2]) * f,
        alpha: 1, escala: 1,
        sombra: sA[y1 * ANCHO + x1] === 1,
        movimiento: se_mueve ? Math.sin(Math.PI * f) : 0,
      });
    }
  } else {
    const e = limitar((u - FIN_MOVIMIENTO) / (1 - FIN_MOVIMIENTO));
    mezcla = suavizar(limitar((u - INICIO_CAMBIO_SOMBRA) / (1 - INICIO_CAMBIO_SOMBRA)));
    const sombraVista = mezcla > 0.5 ? P.sombraB : sA;
    const final = P.subpasos[P.subpasos.length - 1];
    for (const [id, [x, y, c]] of final) {
      const salida = P.salidas.get(id);
      const enSombra = sombraVista[y * ANCHO + x] === 1;
      if (salida) {
        const t = suavizar(e);
        personas.push({ id, x, y, calor: c, alpha: 1 - t, escala: 1 - 0.35 * t, sombra: enSombra, salida: salida.tipo, movimiento: 0 });
      } else {
        personas.push({ id, x, y, calor: c, alpha: 1, escala: 1, sombra: enSombra, movimiento: 0 });
      }
    }
  }

  return {
    personas,
    sombraA: sA,
    sombraB: P.sombraB,
    mezcla,
    instante: P.tick0 + mezcla,
    tiempo: P.tick0 + u,
  };
}

export function cuadroEstatico(estado) {
  return {
    personas: estado.personas.map(([id, x, y, c]) => ({
      id, x, y, calor: c, alpha: 1, escala: 1,
      sombra: estado.sombra[y * ANCHO + x] === 1, movimiento: 0,
    })),
    sombraA: estado.sombra,
    sombraB: estado.sombra,
    mezcla: 0,
    instante: estado.tick,
    tiempo: estado.tick,
  };
}
