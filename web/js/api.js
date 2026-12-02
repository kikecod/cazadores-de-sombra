// Acceso al modelo en Python.
//  · Con servidor.py (uso local): peticiones HTTP a /api/...
//  · Sin servidor (GitHub Pages u otro hosting estático): el mismo modelo
//    corre en el navegador con Pyodide, dentro de un Web Worker.

export const motor = { modo: null, onProgreso: null };

let deteccion = null;
let infoServidor = null;

function detectar() {
  if (!deteccion) {
    deteccion = (async () => {
      if (location.hostname.endsWith('github.io')) {   // hosting estático: no hay servidor
        motor.modo = 'navegador';
        return motor.modo;
      }
      try {
        const r = await fetch('api/info', { cache: 'no-store' });
        if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
          infoServidor = await r.json();
          motor.modo = 'servidor';
          return motor.modo;
        }
      } catch { /* sin servidor */ }
      motor.modo = 'navegador';
      return motor.modo;
    })();
  }
  return deteccion;
}

async function pedir(ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: cuerpo ? 'POST' : 'GET',
    headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const error = new Error(datos.error || `Error ${r.status}`);
    error.estado = r.status;
    throw error;
  }
  return datos;
}

let trabajador = null;
let siguienteId = 1;
const pendientes = new Map();

function llamarPython(tipo, args) {
  if (!trabajador) {
    trabajador = new Worker(new URL('./motor_python.js', import.meta.url));
    trabajador.onmessage = (ev) => {
      const m = ev.data;
      if (m.tipo === 'progreso') { motor.onProgreso?.(m.texto); return; }
      const p = pendientes.get(m.id);
      if (!p) return;
      pendientes.delete(m.id);
      if (m.ok) p.resolve(m.datos);
      else {
        const error = new Error(m.error);
        error.estado = m.estado;
        p.reject(error);
      }
    };
    trabajador.onerror = () => {
      for (const p of pendientes.values()) p.reject(new Error('No se pudo iniciar Python en el navegador'));
      pendientes.clear();
    };
  }
  return new Promise((resolve, reject) => {
    const id = siguienteId++;
    pendientes.set(id, { resolve, reject });
    trabajador.postMessage({ id, tipo, args });
  });
}

const enServidor = async () => (await detectar()) === 'servidor';

export const api = {
  info: async () => ((await enServidor()) ? infoServidor : llamarPython('info', [])),
  setup: async (experimento, prob_llegada, semilla) => ((await enServidor())
    ? pedir('api/setup', { experimento, prob_llegada, semilla })
    : llamarPython('setup', [experimento, prob_llegada, semilla])),
  go: async (sid, prob_llegada) => ((await enServidor())
    ? pedir('api/go', { sid, prob_llegada })
    : llamarPython('go', [sid, prob_llegada])),
  experimentos: async (prob_llegada, replicas) => ((await enServidor())
    ? pedir('api/experimentos', { prob_llegada, replicas })
    : llamarPython('experimentos', [prob_llegada, replicas])),
};
