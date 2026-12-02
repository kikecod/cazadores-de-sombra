// Controlador principal: une la interfaz, el servidor Python y las vistas.

import { Escena3D } from './escena3d.js';
import { Vista2D } from './vista2d.js';
import { api, motor } from './api.js';
import { prepararGeneracion, componerCuadro, cuadroEstatico, FIN_MOVIMIENTO } from './animacion.js';
import { GraficosSimulacion } from './graficos.js';
import { iniciarExperimentos } from './experimentos.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const DURACION_GENERACION_MS = 2600;   // a velocidad 1×
const GENERACIONES = 24;
const FASE_TEXTO = {
  Manana: 'Mañana · sol al este',
  Mediodia: 'Mediodía · sol en lo alto',
  Tarde: 'Tarde · sol al oeste',
};
const NOMBRES_CORTOS = { '1': 'Sin árboles', '2': 'Dispersos', '3a': 'Agrupados', '3b': 'Alineados', '3c': 'Borde este' };

const est = {
  config: { experimento: '2', prob: 1, semilla: 42 },
  sid: null,
  actual: null,
  anim: null,
  cuadroEstatico: null,
  reproduciendo: false,
  pidiendo: false,
  velocidad: 1,
  vista: '3d',
  token: 0,
};

// ------------------------------------------------------------------ vistas
const escenario = $('#escenario');
let escena3d = null;
try {
  escena3d = new Escena3D($('#lienzo3d'), escenario);
} catch (e) {
  console.error(e);
  est.vista = '2d';
}
const vista2d = new Vista2D($('#lienzo2d'));
const graficos = new GraficosSimulacion();
const experimentos = iniciarExperimentos(avisar);

const vistaActiva = () => (est.vista === '3d' && escena3d ? escena3d : vista2d);

// Mensajes mientras Python se carga en el navegador (modo sin servidor)
motor.onProgreso = (texto) => { $('#cargando span').textContent = texto; };

function mostrarModo() {
  const etiqueta = $('.etiqueta-python');
  const navegador = motor.modo === 'navegador';
  etiqueta.lastChild.textContent = navegador ? ' Python en el navegador' : ' Modelo Python';
  etiqueta.title = navegador
    ? 'El modelo en Python (modelo.py) se ejecuta en este navegador con Pyodide'
    : 'Cada generación se calcula en Python (servidor.py)';
}

// ------------------------------------------------------------------ utilidades
let temporizadorToast;
function avisar(texto, error = false) {
  const t = $('#toast');
  t.textContent = texto;
  t.classList.toggle('error', error);
  t.classList.add('visible');
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => t.classList.remove('visible'), error ? 6000 : 4200);
}

function conexion(ok) {
  const p = $('#punto-conexion');
  p.classList.toggle('ok', ok);
  p.classList.toggle('error', !ok);
}

const fmt = (v, d = 0) => Number(v).toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });

function animarNumero(el, valor, decimales = 0) {
  const desde = Number(el.dataset.v ?? 0);
  el.dataset.v = valor;
  if (desde === valor) { el.textContent = fmt(valor, decimales); return; }
  const id = (el._anim = (el._anim || 0) + 1);
  const t0 = performance.now();
  const paso = (t) => {
    if (el._anim !== id) return;
    const k = Math.max(0, Math.min(1, (t - t0) / 450));   // el primer cuadro puede llegar antes que t0
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(desde + (valor - desde) * e, decimales);
    if (k < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
  const caja = el.closest('.kpi-valor, .kpi-grande');
  if (caja) { caja.classList.remove('destello'); void caja.offsetWidth; caja.classList.add('destello'); }
}

// ------------------------------------------------------------------ tarjetas de experimento
function dibujarMinimapa(canvas, terreno, entradas) {
  const lado = 120, c = lado / 20;
  canvas.width = canvas.height = lado;
  const g = canvas.getContext('2d');
  for (let i = 0; i < 400; i++) {
    const x = i % 20, y = Math.floor(i / 20);
    g.fillStyle = terreno[i] === 4 ? 'rgb(45,130,70)' : terreno[i] === 5 ? 'rgb(65,71,80)' : 'rgb(238,218,170)';
    g.fillRect(x * c, (19 - y) * c, c, c);
  }
  g.fillStyle = '#0f6cbd';
  for (const [x, y] of entradas) g.fillRect(x * c + 1, (19 - y) * c + 1, c - 2, c - 2);
}

async function crearTarjetas() {
  const contenedor = $('#tarjetas-exp');
  let info;
  try {
    info = await api.info();
  } catch {
    info = null;
  }
  const lista = info?.experimentos || Object.keys(NOMBRES_CORTOS).map((id) => ({ id, nombre: NOMBRES_CORTOS[id] }));
  contenedor.innerHTML = '';
  for (const e of lista) {
    const b = document.createElement('button');
    b.className = 'tarjeta-exp';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', e.id === est.config.experimento);
    b.title = `Experimento ${e.id}: ${e.nombre}`;
    const cv = document.createElement('canvas');
    if (e.terreno) dibujarMinimapa(cv, e.terreno, info.entradas);
    b.append(cv);
    b.insertAdjacentHTML('beforeend', `<b>Exp. ${e.id}</b><span>${NOMBRES_CORTOS[e.id] || e.nombre}</span>`);
    b.addEventListener('click', () => {
      if (est.config.experimento === e.id) return;
      est.config.experimento = e.id;
      $$('.tarjeta-exp').forEach((x) => x.setAttribute('aria-checked', x === b));
      inicializar();
    });
    contenedor.append(b);
  }
}

// ------------------------------------------------------------------ simulación
async function inicializar() {
  const token = ++est.token;
  est.reproduciendo = false;
  est.anim = null;
  est.pidiendo = false;
  actualizarBotones();
  try {
    const r = await api.setup(est.config.experimento, est.config.prob, est.config.semilla);
    if (token !== est.token) return;
    est.sid = r.sid;
    est.actual = r.estado;
    est.cuadroEstatico = null;
    const mapa = { terreno: r.estado.terreno, entradas: r.estado.entradas };
    escena3d?.establecerPlaza(mapa);
    vista2d.establecerPlaza(mapa);
    graficos.reiniciar();
    graficos.agregar(est.actual);
    actualizarIndicadores(est.actual);
    actualizarBotones();
    $('#cargando').classList.add('oculto');
    conexion(true);
    mostrarModo();
  } catch (e) {
    if (token !== est.token) return;
    conexion(false);
    if (motor.modo === 'navegador') {
      $('#cargando span').textContent = 'No se pudo cargar Python en el navegador';
      avisar('No se pudo cargar el modelo en Python: ' + e.message, true);
    } else {
      $('#cargando span').textContent = 'No se pudo conectar con el servidor Python';
      avisar('No hay conexión con el modelo. Ejecuta: python3 servidor.py', true);
    }
  }
}

async function avanzar() {
  if (est.anim || est.pidiendo || !est.sid || !est.actual) return;
  if (est.actual.tick >= GENERACIONES) {
    est.reproduciendo = false;
    actualizarBotones();
    return;
  }
  const token = est.token;
  est.pidiendo = true;
  try {
    const r = await api.go(est.sid, est.config.prob);
    if (token !== est.token) return;
    conexion(true);
    if (r.fin) {
      est.reproduciendo = false;
      actualizarBotones();
      return;
    }
    est.anim = { P: prepararGeneracion(est.actual, r.generacion), u: 0, efectos: false };
  } catch (e) {
    if (token !== est.token) return;
    est.reproduciendo = false;
    actualizarBotones();
    if (e.estado === 410) {
      avisar('La sesión del modelo expiró; se reinicia la simulación.', true);
      inicializar();
    } else {
      conexion(false);
      avisar('Error del servidor Python: ' + e.message, true);
    }
  } finally {
    if (token === est.token) est.pidiendo = false;
  }
}

function terminarGeneracion() {
  const a = est.anim;
  est.anim = null;
  est.actual = a.P.estadoFinal;
  est.cuadroEstatico = null;
  actualizarIndicadores(est.actual);
  graficos.agregar(est.actual);
  if (est.actual.tick >= GENERACIONES) {
    est.reproduciendo = false;
    const i = est.actual.indicadores;
    avisar(`Jornada finalizada: ${i.ingresadas} visitantes, ${i.completadas} visitas completadas, ${i.abandonos} abandonos (${fmt(i.tasa_exito, 2)} % de éxito).`);
  }
  actualizarBotones();
  if (est.reproduciendo) avanzar();
}

async function alternarReproduccion() {
  if (!est.actual) return;
  if (est.reproduciendo) {
    est.reproduciendo = false;          // termina la generación en curso, como NetLogo
  } else {
    if (est.actual.tick >= GENERACIONES) await inicializar();
    est.reproduciendo = true;
    avanzar();
  }
  actualizarBotones();
}

function siguientePaso() {
  if (!est.reproduciendo) avanzar();
}

// ------------------------------------------------------------------ interfaz
function actualizarBotones() {
  const play = $('#btn-play');
  const tick = est.actual?.tick ?? 0;
  const fin = tick >= GENERACIONES;
  play.classList.toggle('reproduciendo', est.reproduciendo);
  play.querySelector('span').textContent = est.reproduciendo ? 'Pausar' : fin ? 'Repetir jornada' : tick > 0 ? 'Continuar' : 'Iniciar';
  $('#btn-paso').disabled = est.reproduciendo || fin;

  const insignia = $('#hud-estado');
  insignia.className = 'insignia insignia-estado';
  let texto = 'Listo';
  if (fin) { texto = 'Finalizado'; insignia.classList.add('finalizado'); }
  else if (est.reproduciendo) { texto = 'En curso'; insignia.classList.add('en-curso'); }
  else if (tick > 0) texto = 'En pausa';
  insignia.innerHTML = `<i></i>${texto}`;
}

function actualizarIndicadores(estado) {
  const ind = estado.indicadores;
  for (const clave of ['presentes', 'personas_sol', 'personas_sombra', 'sombra_total', 'ingresadas', 'completadas', 'abandonos']) {
    animarNumero($(`#k-${clave}`), ind[clave]);
  }
  animarNumero($('#k-uso_sombra'), ind.uso_sombra, 1);
  animarNumero($('#k-tasa_exito'), ind.tasa_exito, ind.tasa_exito % 1 ? 1 : 0);
  $('#k-completadas2').textContent = ind.completadas;
  $('#k-abandonos2').textContent = ind.abandonos;
  const resueltas = ind.completadas + ind.abandonos;
  $('#medidor-exito').style.strokeDashoffset = 163.36 * (1 - (resueltas ? ind.tasa_exito / 100 : 0));
}

const hud = { hora: '', fase: '', gen: '', progreso: -1 };
function actualizarHUD(tiempo) {
  const t = Math.max(0, Math.min(GENERACIONES, tiempo));
  const minutos = 600 + 15 * t;
  const hora = `${Math.floor(minutos / 60)}:${String(Math.floor(minutos % 60)).padStart(2, '0')}`;
  if (hora !== hud.hora) { hud.hora = hora; $('#hud-hora').textContent = hora; }
  const instante = Math.floor(t + 1e-6);
  const fase = instante < 6 ? 'Manana' : instante < 14 ? 'Mediodia' : 'Tarde';
  if (fase !== hud.fase) {
    hud.fase = fase;
    $('#hud-fase').textContent = FASE_TEXTO[fase];
  }
  const gen = `Generación ${Math.min(GENERACIONES, Math.ceil(t - 1e-6))} / ${GENERACIONES}`;
  if (gen !== hud.gen) { hud.gen = gen; $('#hud-gen').textContent = gen; }
  const p = Math.round((t / GENERACIONES) * 1000) / 10;
  if (p !== hud.progreso) {
    hud.progreso = p;
    $('#linea-progreso').style.width = p + '%';
    $('#linea-cursor').style.left = p + '%';
    $('#hud-icono-sol svg').style.transform = `rotate(${t * 7.5}deg)`;
  }
}

function crearLineaHoras() {
  const c = $('#linea-horas');
  for (let h = 10; h <= 16; h++) {
    const s = document.createElement('span');
    s.style.left = `${((h - 10) * 4 / GENERACIONES) * 100}%`;
    s.textContent = `${h}:00`;
    c.append(s);
  }
}

function cambiarVista(vista) {
  if (vista === '3d' && !escena3d) { avisar('WebGL no está disponible en este navegador.', true); return; }
  est.vista = vista;
  $$('#modo-vista button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.vista === vista));
  $('#lienzo3d').hidden = vista !== '3d';
  $('#lienzo2d').hidden = vista !== '2d';
  escenario.classList.toggle('modo-2d', vista === '2d');
  if (vista === '2d') vista2d.redimensionar();
  else escena3d.redimensionar();
}

function aplicarProb(valor) {
  est.config.prob = Math.round(valor * 10) / 10;
  const slider = $('#prob');
  slider.value = est.config.prob;
  slider.style.setProperty('--p', `${est.config.prob * 100}%`);
  $('#prob-valor').textContent = est.config.prob.toFixed(1);
  $$('.chip[data-prob]').forEach((c) => c.classList.toggle('activo', Number(c.dataset.prob) === est.config.prob));
}

function temaActual() {
  const forzado = document.documentElement.dataset.theme;
  if (forzado) return forzado;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function refrescarTema() {
  requestAnimationFrame(() => { graficos.tema(); experimentos.tema(); });
}

// ------------------------------------------------------------------ eventos
function conectarEventos() {
  $('#btn-play').addEventListener('click', alternarReproduccion);
  $('#btn-paso').addEventListener('click', siguientePaso);
  $('#btn-setup').addEventListener('click', inicializar);

  $('#prob').addEventListener('input', (e) => aplicarProb(Number(e.target.value)));
  $$('.chip[data-prob]').forEach((c) => c.addEventListener('click', () => aplicarProb(Number(c.dataset.prob))));

  const semilla = $('#semilla');
  semilla.addEventListener('change', () => {
    est.config.semilla = Math.max(0, Math.min(1000, Math.round(Number(semilla.value) || 0)));
    semilla.value = est.config.semilla;
    inicializar();
  });
  $('#btn-dado').addEventListener('click', () => {
    est.config.semilla = Math.floor(Math.random() * 1001);
    semilla.value = est.config.semilla;
    inicializar();
  });

  $('#velocidad').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    est.velocidad = Number(b.dataset.v);
    $$('#velocidad button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  });

  $('#modo-vista').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) cambiarVista(b.dataset.vista);
  });

  $('#sw-tinte').addEventListener('change', (e) => { if (escena3d) { escena3d.opciones.tinte = e.target.checked; escena3d.claveSuelo = ''; } });
  $('#sw-calor').addEventListener('change', (e) => {
    if (escena3d) escena3d.opciones.calor = e.target.checked;
    vista2d.opciones.calor = e.target.checked;
  });
  $('#sw-rotar').addEventListener('change', (e) => { if (escena3d) escena3d.autoRotar = e.target.checked; });

  $$('#hud-camara [data-cam]').forEach((b) => b.addEventListener('click', () => {
    $('#sw-rotar').checked = false;
    if (escena3d) { escena3d.autoRotar = false; escena3d.moverCamara(b.dataset.cam); }
  }));

  $('#btn-leyenda').addEventListener('click', () => {
    const l = $('#leyenda');
    l.classList.toggle('cerrada');
    $('#btn-leyenda').setAttribute('aria-expanded', !l.classList.contains('cerrada'));
  });

  // Pestañas tipo pivot
  $$('.pivot [role="tab"]').forEach((tab) => tab.addEventListener('click', () => {
    $$('.pivot [role="tab"]').forEach((t) => {
      const activo = t === tab;
      t.setAttribute('aria-selected', activo);
      $('#' + t.getAttribute('aria-controls')).hidden = !activo;
    });
  }));

  $('#btn-tema').addEventListener('click', () => {
    const nuevo = temaActual() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = nuevo;
    try { localStorage.setItem('cds-tema', nuevo); } catch {}
    refrescarTema();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!document.documentElement.dataset.theme) refrescarTema();
  });

  // Atajos: Espacio = iniciar/pausar, → = siguiente, R = inicializar
  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if ($('#vista-sim').hidden) return;
    if (e.code === 'Space') { e.preventDefault(); alternarReproduccion(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); siguientePaso(); }
    else if (e.key === 'r' || e.key === 'R') inicializar();
  });
}

// ------------------------------------------------------------------ bucle de dibujo
let anterior = performance.now();
const brujula = $('#brujula');
function bucle(ahora) {
  const dt = Math.min(0.1, (ahora - anterior) / 1000);
  anterior = ahora;
  let cuadro = null;
  if (est.anim) {
    const a = est.anim;
    a.u = Math.min(1, a.u + (dt * 1000 * est.velocidad) / DURACION_GENERACION_MS);
    if (!a.efectos && a.u >= FIN_MOVIMIENTO) {
      a.efectos = true;
      for (const s of a.P.salidas.values()) vistaActiva().efecto(s.x, s.y, s.tipo);
    }
    cuadro = componerCuadro(a.P, a.u);
    if (a.u >= 1) terminarGeneracion();
  } else if (est.actual) {
    cuadro = est.cuadroEstatico || (est.cuadroEstatico = cuadroEstatico(est.actual));
  }

  if (cuadro && !$('#vista-sim').hidden) {
    vistaActiva().render(cuadro, dt);
    actualizarHUD(cuadro.tiempo);
    if (est.vista === '3d' && escena3d) brujula.style.transform = `rotate(${escena3d.azimut()}rad)`;
  }
  requestAnimationFrame(bucle);
}

// ------------------------------------------------------------------ arranque
crearLineaHoras();
conectarEventos();
aplicarProb(est.config.prob);
cambiarVista(est.vista);
actualizarBotones();
crearTarjetas();
inicializar();
requestAnimationFrame(bucle);
