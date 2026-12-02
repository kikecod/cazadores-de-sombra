// Web Worker: ejecuta el modelo en Python dentro del navegador con Pyodide.
// Se usa cuando la página se publica como sitio estático (GitHub Pages),
// donde no existe servidor.py. Corre los mismos modelo.py y experimentos.py.

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
importScripts(PYODIDE + 'pyodide.js');

const APP = '/home/pyodide/app/';
const ARCHIVOS = [
  'modelo.py',
  'experimentos.py',
  'referencia_netlogo/Afluencia_Alta/Resumen_replicas.csv',
  'referencia_netlogo/Afluencia_Moderada/Resumen_replicas.csv',
];

// Misma interfaz que servidor.py, pero como funciones de Python.
const PUENTE = `
import sys, json, uuid
from collections import OrderedDict
sys.path.insert(0, ${JSON.stringify(APP)})
from modelo import Plaza, EXPERIMENTOS, NOMBRES_EXPERIMENTO, ENTRADAS, construir_terreno
from experimentos import ejecutar_experimentos

_sesiones = OrderedDict()

def _prob(v):
    return min(1.0, max(0.0, float(v)))

def api_info():
    return json.dumps({
        "entradas": [list(e) for e in ENTRADAS],
        "experimentos": [{"id": e, "nombre": NOMBRES_EXPERIMENTO[e],
                          "terreno": construir_terreno(e)} for e in EXPERIMENTOS]},
        ensure_ascii=False)

def api_setup(experimento, prob, semilla):
    plaza = Plaza(str(experimento), _prob(prob), int(semilla))
    sid = uuid.uuid4().hex
    _sesiones[sid] = plaza
    while len(_sesiones) > 4:
        _sesiones.popitem(last=False)
    return json.dumps({"sid": sid, "estado": plaza.estado(incluir_mapa=True)}, ensure_ascii=False)

def api_go(sid, prob):
    plaza = _sesiones.get(sid)
    if plaza is None:
        raise KeyError("Sesión expirada")
    plaza.prob_llegada = _prob(prob)
    generacion = plaza.go()
    if generacion is None:
        return json.dumps({"fin": True, "estado": plaza.estado()}, ensure_ascii=False)
    return json.dumps({"fin": False, "generacion": generacion}, ensure_ascii=False)

def api_experimentos(prob, replicas):
    r = ejecutar_experimentos(_prob(prob), max(2, min(100, int(replicas))), guardar=False)
    return json.dumps(r, ensure_ascii=False)
`;

let motor = null;

async function iniciar() {
  postMessage({ tipo: 'progreso', texto: 'Descargando Python para el navegador…' });
  const py = await loadPyodide({ indexURL: PYODIDE });
  postMessage({ tipo: 'progreso', texto: 'Cargando el modelo en Python…' });
  const base = new URL('../py/', self.location);
  for (const archivo of ARCHIVOS) {
    const r = await fetch(new URL(archivo, base));
    if (!r.ok) {
      if (archivo.endsWith('.csv')) continue;          // la referencia NetLogo es opcional
      throw new Error(`No se encontró ${archivo}`);
    }
    const destino = APP + archivo;
    py.FS.mkdirTree(destino.slice(0, destino.lastIndexOf('/')));
    py.FS.writeFile(destino, await r.text());
  }
  py.runPython(PUENTE);
  postMessage({ tipo: 'progreso', texto: 'Python listo' });
  return py;
}

onmessage = async (ev) => {
  const { id, tipo, args } = ev.data;
  try {
    if (!motor) motor = iniciar();
    const py = await motor;
    const funcion = py.globals.get('api_' + tipo);
    const texto = funcion(...args);
    funcion.destroy();
    postMessage({ id, ok: true, datos: JSON.parse(texto) });
  } catch (error) {
    const mensaje = String((error && error.message) || error);
    postMessage({ id, ok: false, error: mensaje, estado: mensaje.includes('Sesión expirada') ? 410 : 500 });
  }
};
