// Escena 3D con sombras proyectadas en tiempo real (Three.js).
// El sol sigue las fases del modelo: mañana al este a 45°, mediodía casi en
// el cenit y tarde al oeste a 45°. Con 45° un edificio de 3 de alto proyecta
// exactamente 3 celdas y un árbol de ~2 proyecta 2, como en las reglas.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const N = 20;
const H0 = 0.06;                 // altura de la losa de la plaza
const PX = 64;                   // píxeles por celda en la textura del suelo
const ALTO_EDIFICIO = 3;
const UMBRAL_CALOR = 40;

const wx = (x) => x - (N - 1) / 2;
const wz = (y) => (N - 1) / 2 - y;
const suav = (t) => t * t * (3 - 2 * t);

const C_SOL = new THREE.Color('#dc4637');       // estado 2 (NetLogo 220,70,55)
const C_SOMBRA = new THREE.Color('#3778d2');    // estado 3 (NetLogo 55,120,210)
const C_CALOR_BAJO = new THREE.Color('#ffc83d');
const C_CALOR_ALTO = new THREE.Color('#ff3b1f');

// ------------------------------------------------------------------ sol
const ELEV = Math.PI / 4;
const SOL_MANANA = new THREE.Vector3(Math.cos(ELEV), Math.sin(ELEV), 0);
const SOL_TARDE = new THREE.Vector3(-Math.cos(ELEV), Math.sin(ELEV), 0);

function solMediodia(s) {
  // Casi cenital, con una leve deriva de este a oeste (hemisferio sur).
  const t = THREE.MathUtils.clamp((s - 6) / 7, 0, 1);
  const elev = THREE.MathUtils.degToRad(79);
  const az = THREE.MathUtils.lerp(THREE.MathUtils.degToRad(60), THREE.MathUtils.degToRad(120), t);
  const h = Math.cos(elev);
  return new THREE.Vector3(h * Math.cos(az), Math.sin(elev), h * Math.sin(az));
}

export function direccionSol(s) {
  if (s <= 5) return SOL_MANANA.clone();
  if (s < 6) return SOL_MANANA.clone().lerp(solMediodia(6), suav(s - 5)).normalize();
  if (s <= 13) return solMediodia(s);
  if (s < 14) return solMediodia(13).lerp(SOL_TARDE, suav(s - 13)).normalize();
  return SOL_TARDE.clone();
}

const CIELO = [
  { t: 0, arriba: '#6aa6e3', horizonte: '#eaf2f8', sol: '#ffe0b5', i: 2.6 },
  { t: 12, arriba: '#3f88dc', horizonte: '#d5e8f8', sol: '#fff7ec', i: 3.1 },
  { t: 24, arriba: '#6a92c6', horizonte: '#f6dfbf', sol: '#ffd29a', i: 2.5 },
];

function colorCielo(t) {
  const a = t <= 12 ? CIELO[0] : CIELO[1];
  const b = t <= 12 ? CIELO[1] : CIELO[2];
  const k = THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
  const mezclar = (c1, c2) => '#' + new THREE.Color(c1).lerp(new THREE.Color(c2), k).getHexString();
  return {
    arriba: mezclar(a.arriba, b.arriba),
    horizonte: mezclar(a.horizonte, b.horizonte),
    sol: new THREE.Color(a.sol).lerp(new THREE.Color(b.sol), k),
    intensidad: THREE.MathUtils.lerp(a.i, b.i, k),
  };
}

// ------------------------------------------------------------------ utilidades
function aleatorio(semilla) {
  let a = semilla >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lienzo(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function texturaDe(canvas, repetir = null) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repetir) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repetir, repetir);
  }
  return t;
}

function ruido(w, h, base, variacion, puntos, semilla, alfa = 0.08) {
  const c = lienzo(w, h);
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const r = aleatorio(semilla);
  for (let i = 0; i < puntos; i++) {
    const v = Math.floor((r() - 0.5) * variacion);
    g.fillStyle = v > 0 ? `rgba(255,255,255,${alfa})` : `rgba(0,0,0,${alfa})`;
    const s = 1 + r() * 2.5;
    g.fillRect(r() * w, r() * h, s, s);
  }
  return c;
}

function rectRedondeado(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// ======================================================================
export class Escena3D {
  constructor(contenedor, escenario) {
    this.contenedor = contenedor;
    this.escenario = escenario;
    this.opciones = { tinte: true, calor: true };
    this.reloj = 0;
    this.personas = new Map();
    this.efectos = [];
    this.arboles = [];
    this.cieloPrevio = '';
    this.claveSuelo = '';
    this.cacheSombras = new WeakMap();

    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    contenedor.appendChild(r.domElement);

    this.escena = new THREE.Scene();
    this.camara = new THREE.PerspectiveCamera(36, 1, 0.1, 500);
    this.camara.position.set(12.5, 17.5, 20.5);

    const c = (this.controles = new OrbitControls(this.camara, r.domElement));
    c.target.set(0, 0.4, 0);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.minDistance = 8;
    c.maxDistance = 70;
    c.maxPolarAngle = THREE.MathUtils.degToRad(84);
    c.autoRotateSpeed = 0.7;
    c.addEventListener('start', () => { this.transicion = null; });

    this.crearLuces();
    this.crearEntorno();

    this.grupoPlaza = new THREE.Group();
    this.grupoPersonas = new THREE.Group();
    this.grupoEfectos = new THREE.Group();
    this.escena.add(this.grupoPlaza, this.grupoPersonas, this.grupoEfectos);

    this.geo = {
      cuerpo: new THREE.CapsuleGeometry(0.14, 0.26, 4, 14),
      cabeza: new THREE.SphereGeometry(0.105, 18, 14),
      anillo: new THREE.RingGeometry(0.22, 0.29, 40).rotateX(-Math.PI / 2),
      efecto: new THREE.RingGeometry(0.22, 0.29, 48).rotateX(-Math.PI / 2),
    };
    this.matCabeza = new THREE.MeshStandardMaterial({ color: '#f0cfae', roughness: 0.6 });

    new ResizeObserver(() => this.redimensionar()).observe(contenedor);
    this.redimensionar();
  }

  // ---------------------------------------------------------------- luces
  crearLuces() {
    this.hemi = new THREE.HemisphereLight('#d6e8ff', '#a8916b', 1.0);
    this.escena.add(this.hemi);

    const s = (this.sol = new THREE.DirectionalLight('#fff4e5', 2.8));
    s.castShadow = true;
    s.shadow.mapSize.set(2048, 2048);
    const cam = s.shadow.camera;
    cam.left = -17; cam.right = 17; cam.top = 17; cam.bottom = -17;
    cam.near = 1; cam.far = 90;
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.025;
    this.escena.add(s, s.target);

    // Disco solar visible al orbitar
    const c = lienzo(128, 128);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,245,1)');
    grad.addColorStop(0.18, 'rgba(255,250,225,1)');
    grad.addColorStop(0.32, 'rgba(255,230,170,0.45)');
    grad.addColorStop(1, 'rgba(255,220,150,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = texturaDe(c);
    this.discoSol = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false, toneMapped: false, transparent: true }));
    this.discoSol.scale.setScalar(26);
    this.escena.add(this.discoSol);
  }

  // ---------------------------------------------------------------- entorno fijo
  crearEntorno() {
    // Césped con borde que se desvanece en el cielo
    const pasto = texturaDe(ruido(256, 256, '#93b672', 2, 2600, 7, 0.07), 34);
    const alfa = lienzo(256, 256);
    const ga = alfa.getContext('2d');
    const gr = ga.createRadialGradient(128, 128, 60, 128, 128, 128);
    gr.addColorStop(0, '#fff');
    gr.addColorStop(1, '#000');
    ga.fillStyle = gr;
    ga.fillRect(0, 0, 256, 256);
    const cesped = new THREE.Mesh(
      new THREE.CircleGeometry(80, 72).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: pasto, alphaMap: new THREE.CanvasTexture(alfa), transparent: true, roughness: 1, depthWrite: false })
    );
    cesped.receiveShadow = true;
    cesped.renderOrder = -2;
    this.escena.add(cesped);

    // Acera exterior
    const acera = new THREE.Mesh(
      new THREE.PlaneGeometry(29.5, 29.5).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: texturaDe(ruido(256, 256, '#cdc6b6', 2, 3000, 11, 0.06), 6), roughness: 0.95 })
    );
    acera.position.y = 0.004;
    acera.receiveShadow = true;
    this.escena.add(acera);

    // Calle con línea central y pasos de cebra frente a cada acceso
    const L = 26, ppu = 40;
    const cc = ruido(L * ppu, L * ppu, '#80868e', 2, 26000, 3, 0.06);
    const g = cc.getContext('2d');
    const aPx = (v) => (v + L / 2) * ppu;
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 3;
    g.setLineDash([22, 18]);
    g.strokeRect(aPx(-11.6), aPx(-11.6), 23.2 * ppu, 23.2 * ppu);
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    const cebra = (cx, cz, horizontal) => {
      for (let k = -2; k <= 2; k++) {
        if (horizontal) g.fillRect(aPx(cx - 1.25), aPx(cz + k * 0.22) - 3, 2.5 * ppu, 0.13 * ppu);
        else g.fillRect(aPx(cx + k * 0.22) - 3, aPx(cz - 1.25), 0.13 * ppu, 2.5 * ppu);
      }
    };
    // en la textura del plano: x del mundo → derecha, z del mundo → abajo
    cebra(-11.6, wz(10), true);
    cebra(11.6, wz(10), true);
    cebra(wx(10), 11.6, false);
    cebra(wx(10), -11.6, false);
    const calle = new THREE.Mesh(
      new THREE.PlaneGeometry(L, L).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: texturaDe(cc), roughness: 0.9 })
    );
    calle.position.y = 0.008;
    calle.receiveShadow = true;
    this.escena.add(calle);

    // Bordillo de la plaza
    const bordillo = new THREE.Mesh(
      new THREE.BoxGeometry(20.3, H0, 20.3),
      new THREE.MeshStandardMaterial({ color: '#d8d1c2', roughness: 0.85 })
    );
    bordillo.position.y = H0 / 2;
    bordillo.receiveShadow = true;
    this.escena.add(bordillo);

    // Suelo de la plaza (textura dinámica con el tinte de sombra del modelo)
    this.lienzoSuelo = lienzo(N * PX, N * PX);
    this.ctxSuelo = this.lienzoSuelo.getContext('2d');
    this.lienzoTmp = lienzo(N * PX, N * PX);
    this.ctxTmp = this.lienzoTmp.getContext('2d');
    this.texSuelo = texturaDe(this.lienzoSuelo);
    this.texSuelo.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const suelo = new THREE.Mesh(
      new THREE.PlaneGeometry(N, N).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: this.texSuelo, roughness: 0.92 })
    );
    suelo.position.y = H0 + 0.001;
    suelo.receiveShadow = true;
    this.escena.add(suelo);

    // Árboles decorativos fuera de la manzana (no afectan al modelo)
    const r = aleatorio(99);
    const lugares = [[-17, -17], [17, -17], [-17, 17], [17, 17], [-21, 2], [21, -3], [3, -21], [-4, 21], [-20, -11], [20, 12], [12, 21], [-12, -21]];
    for (const [x, z] of lugares) {
      const a = this.crearArbol(r, 1.25 + r() * 0.5);
      a.position.set(x, 0, z);
      this.escena.add(a);
    }

    // Faroles en las esquinas de la plaza
    const matPoste = new THREE.MeshStandardMaterial({ color: '#3b4250', roughness: 0.5, metalness: 0.4 });
    const matLuz = new THREE.MeshStandardMaterial({ color: '#fff4d6', emissive: '#ffe7a8', emissiveIntensity: 0.6 });
    for (const [x, z] of [[-10.6, -10.6], [10.6, -10.6], [-10.6, 10.6], [10.6, 10.6]]) {
      const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.7, 8), matPoste);
      poste.position.set(x, 0.85, z);
      poste.castShadow = true;
      const luz = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), matLuz);
      luz.position.set(x, 1.75, z);
      this.escena.add(poste, luz);
    }
  }

  // ---------------------------------------------------------------- plaza según el modelo
  establecerPlaza(mapa) {
    this.mapa = mapa;
    for (const o of [...this.grupoPlaza.children]) {
      this.grupoPlaza.remove(o);
      o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); } });
    }
    for (const o of this.personas.values()) this.quitarPersona(o);
    this.personas.clear();
    this.arboles = [];

    const t = mapa.terreno;
    this.base = this.pintarBase(t, mapa.entradas);
    this.claveSuelo = '';
    this.cacheSombras = new WeakMap();

    // Edificios: tramos contiguos de terreno 5 por columna
    for (let x = 0; x < N; x++) {
      let y = 0;
      while (y < N) {
        if (t[y * N + x] === 5) {
          const y0 = y;
          while (y < N && t[y * N + x] === 5) y++;
          this.grupoPlaza.add(this.crearEdificio(x, y0, y - 1));
        } else y++;
      }
    }

    // Árboles del experimento
    const r = aleatorio(1234 + t.reduce((s, v, i) => s + (v === 4 ? i : 0), 0));
    for (let i = 0; i < t.length; i++) {
      if (t[i] !== 4) continue;
      const a = this.crearArbol(r, 1);
      a.position.set(wx(i % N), H0, wz(Math.floor(i / N)));
      this.grupoPlaza.add(a);
    }

    // Portales de acceso
    for (const [x, y] of mapa.entradas) this.grupoPlaza.add(this.crearPortal(x, y));
  }

  pintarBase(terreno, entradas) {
    const c = lienzo(N * PX, N * PX);
    const g = c.getContext('2d');
    const r = aleatorio(2026);
    g.fillStyle = '#b8a37c';
    g.fillRect(0, 0, c.width, c.height);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const px = x * PX, py = (N - 1 - y) * PX;
        const v = Math.round((r() - 0.5) * 12);
        g.fillStyle = `rgb(${236 + v},${216 + v},${170 + v})`;
        rectRedondeado(g, px + 1.5, py + 1.5, PX - 3, PX - 3, 5);
        g.fill();
        // Brillo sutil y motas de piedra
        const lg = g.createLinearGradient(px, py, px + PX, py + PX);
        lg.addColorStop(0, 'rgba(255,255,255,0.10)');
        lg.addColorStop(1, 'rgba(0,0,0,0.05)');
        g.fillStyle = lg;
        g.fill();
        for (let k = 0; k < 26; k++) {
          g.fillStyle = r() < 0.5 ? 'rgba(120,96,60,0.10)' : 'rgba(255,255,255,0.12)';
          g.fillRect(px + 4 + r() * (PX - 8), py + 4 + r() * (PX - 8), 1.5, 1.5);
        }
        const tipo = terreno[y * N + x];
        if (tipo === 4) {
          // Alcorque del árbol
          g.fillStyle = '#cbbd9d';
          g.beginPath(); g.arc(px + PX / 2, py + PX / 2, PX * 0.38, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#6e5a3f';
          g.beginPath(); g.arc(px + PX / 2, py + PX / 2, PX * 0.31, 0, Math.PI * 2); g.fill();
        } else if (tipo === 5) {
          g.fillStyle = '#545a64';
          g.fillRect(px, py, PX, PX);
        }
      }
    }
    // Accesos: marco de color de marca y flecha hacia el interior
    for (const [x, y] of entradas) {
      const px = x * PX, py = (N - 1 - y) * PX;
      g.strokeStyle = '#0f6cbd';
      g.lineWidth = 4;
      rectRedondeado(g, px + 6, py + 6, PX - 12, PX - 12, 8);
      g.stroke();
      g.save();
      g.translate(px + PX / 2, py + PX / 2);
      const ang = x === 0 ? 0 : x === N - 1 ? Math.PI : y === 0 ? -Math.PI / 2 : Math.PI / 2;
      g.rotate(ang);
      g.strokeStyle = '#0f6cbd';
      g.lineWidth = 5;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(-10, -12); g.lineTo(4, 0); g.lineTo(-10, 12);
      g.moveTo(2, -12); g.lineTo(16, 0); g.lineTo(2, 12);
      g.stroke();
      g.restore();
    }
    return c;
  }

  lienzoSombra(sombra) {
    let c = this.cacheSombras.get(sombra);
    if (c) return c;
    const celdas = lienzo(N * PX, N * PX);
    const gc = celdas.getContext('2d');
    gc.fillStyle = 'rgb(48, 82, 128)';
    for (let i = 0; i < sombra.length; i++) {
      if (sombra[i] !== 1) continue;
      gc.fillRect((i % N) * PX, (N - 1 - Math.floor(i / N)) * PX, PX, PX);
    }
    c = lienzo(N * PX, N * PX);
    const g = c.getContext('2d');
    g.filter = 'blur(6px)';
    g.drawImage(celdas, 0, 0);
    g.filter = 'none';
    this.cacheSombras.set(sombra, c);
    return c;
  }

  actualizarSuelo(sA, sB, m) {
    if (!this.base) return;
    const mq = Math.round(m * 40) / 40;
    const clave = `${this.opciones.tinte}|${mq}`;
    if (clave === this.claveSuelo && sA === this.sAprev && sB === this.sBprev) return;
    this.claveSuelo = clave;
    this.sAprev = sA;
    this.sBprev = sB;
    const g = this.ctxSuelo;
    g.globalAlpha = 1;
    g.drawImage(this.base, 0, 0);
    if (this.opciones.tinte) {
      const t = this.ctxTmp;
      t.globalCompositeOperation = 'source-over';
      t.globalAlpha = 1;
      t.clearRect(0, 0, this.lienzoTmp.width, this.lienzoTmp.height);
      if (mq < 1) { t.globalAlpha = 1 - mq; t.drawImage(this.lienzoSombra(sA), 0, 0); }
      if (mq > 0) { t.globalCompositeOperation = 'lighter'; t.globalAlpha = mq; t.drawImage(this.lienzoSombra(sB), 0, 0); }
      g.globalAlpha = 0.5;
      g.drawImage(this.lienzoTmp, 0, 0);
      g.globalAlpha = 1;
    }
    this.texSuelo.needsUpdate = true;
  }

  // ---------------------------------------------------------------- objetos
  crearEdificio(x, y0, y1) {
    const largo = y1 - y0 + 1;
    const fachada = (bahias) => {
      const c = lienzo(bahias * 64, ALTO_EDIFICIO * 64);
      const g = c.getContext('2d');
      g.fillStyle = '#5f6878';
      g.fillRect(0, 0, c.width, c.height);
      for (let p = 0; p < ALTO_EDIFICIO; p++) {
        const py = p * 64;
        g.fillStyle = '#4b5361';
        g.fillRect(0, py + 58, c.width, 6);
        for (let b = 0; b < bahias; b++) {
          const px = b * 64;
          const baja = p === ALTO_EDIFICIO - 1;
          const [ix, iy, iw, ih] = baja ? [6, 12, 52, 46] : [11, 12, 42, 36];
          g.fillStyle = '#e1e5ea';
          g.fillRect(px + ix - 2, py + iy - 2, iw + 4, ih + 4);
          const vg = g.createLinearGradient(px + ix, py + iy, px + ix + iw, py + iy + ih);
          vg.addColorStop(0, '#9dc0dc');
          vg.addColorStop(0.45, '#3f5d78');
          vg.addColorStop(1, '#27394c');
          g.fillStyle = vg;
          g.fillRect(px + ix, py + iy, iw, ih);
          g.fillStyle = 'rgba(225,229,234,0.9)';
          g.fillRect(px + ix + iw / 2 - 1, py + iy, 2, ih);
        }
      }
      return texturaDe(c);
    };
    const techo = texturaDe(ruido(64, 64 * largo, '#4f5662', 2, 900, x * 31 + y0, 0.1));
    const mLargo = new THREE.MeshStandardMaterial({ map: fachada(largo), roughness: 0.75 });
    const mCorto = new THREE.MeshStandardMaterial({ map: fachada(1), roughness: 0.75 });
    const mTecho = new THREE.MeshStandardMaterial({ map: techo, roughness: 0.95 });
    const caja = new THREE.Mesh(
      new THREE.BoxGeometry(0.98, ALTO_EDIFICIO, largo - 0.02),
      [mLargo, mLargo, mTecho, mTecho, mCorto, mCorto]
    );
    caja.position.set(wx(x), H0 + ALTO_EDIFICIO / 2, wz((y0 + y1) / 2));
    caja.castShadow = true;
    caja.receiveShadow = true;

    const grupo = new THREE.Group();
    grupo.add(caja);
    // Pretil del techo
    const pretil = new THREE.Mesh(
      new THREE.BoxGeometry(1.02, 0.1, largo + 0.02),
      new THREE.MeshStandardMaterial({ color: '#7d8696', roughness: 0.7 })
    );
    pretil.position.set(wx(x), H0 + ALTO_EDIFICIO + 0.05, wz((y0 + y1) / 2));
    pretil.castShadow = true;
    grupo.add(pretil);
    return grupo;
  }

  crearArbol(r, escala = 1) {
    const grupo = new THREE.Group();
    const tronco = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.095, 0.95, 7),
      new THREE.MeshStandardMaterial({ color: '#6b4b32', roughness: 0.9 })
    );
    tronco.position.y = 0.475;
    tronco.castShadow = true;
    grupo.add(tronco);

    const copa = new THREE.Group();
    copa.position.y = 1.36;
    const verdes = ['#3d8b4e', '#4a9a57', '#2f7d45', '#56a560', '#3a8448'];
    const bolas = [
      [0, 0, 0, 0.5], [0.24, 0.1, 0.1, 0.36], [-0.22, 0.06, -0.12, 0.37],
      [0.04, 0.3, -0.04, 0.33], [-0.06, -0.12, 0.24, 0.32], [0.12, -0.05, -0.26, 0.3],
    ];
    for (const [x, y, z, rad] of bolas) {
      const m = new THREE.Mesh(
        new THREE.IcosahedronGeometry(rad * (0.92 + r() * 0.16), 1),
        new THREE.MeshStandardMaterial({ color: verdes[Math.floor(r() * verdes.length)], roughness: 0.82, flatShading: true })
      );
      m.position.set(x, y, z);
      m.rotation.set(r() * 3, r() * 3, r() * 3);
      m.castShadow = true;
      m.receiveShadow = true;
      copa.add(m);
    }
    grupo.add(copa);
    grupo.scale.setScalar(escala);
    grupo.rotation.y = r() * Math.PI * 2;
    this.arboles.push({ copa, fase: r() * 10 });
    return grupo;
  }

  crearPortal(x, y) {
    const grupo = new THREE.Group();
    const dx = x === 0 ? -1 : x === N - 1 ? 1 : 0;
    const dy = y === 0 ? -1 : y === N - 1 ? 1 : 0;
    const cx = wx(x) + dx * 0.5;
    const cz = wz(y) - dy * 0.5;
    const perpX = dy !== 0 ? 1 : 0;
    const perpZ = dx !== 0 ? 1 : 0;
    const matPoste = new THREE.MeshStandardMaterial({ color: '#e8eaee', roughness: 0.4, metalness: 0.3 });
    const matViga = new THREE.MeshStandardMaterial({ color: '#0f6cbd', roughness: 0.45, emissive: '#0f6cbd', emissiveIntensity: 0.15 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.15, 10), matPoste);
      p.position.set(cx + perpX * s * 0.52, H0 + 0.575, cz + perpZ * s * 0.52);
      p.castShadow = true;
      grupo.add(p);
    }
    const viga = new THREE.Mesh(new THREE.BoxGeometry(perpX ? 1.16 : 0.1, 0.1, perpZ ? 1.16 : 0.1), matViga);
    viga.position.set(cx, H0 + 1.18, cz);
    viga.castShadow = true;
    grupo.add(viga);
    return grupo;
  }

  crearPersona(p) {
    const mat = new THREE.MeshStandardMaterial({ color: (p.sombra ? C_SOMBRA : C_SOL).clone(), roughness: 0.5 });
    const matCabeza = this.matCabeza.clone();
    const cuerpo = new THREE.Mesh(this.geo.cuerpo, mat);
    cuerpo.position.y = 0.27;
    cuerpo.castShadow = true;
    const cabeza = new THREE.Mesh(this.geo.cabeza, matCabeza);
    cabeza.position.y = 0.65;
    cabeza.castShadow = true;
    const matAnillo = new THREE.MeshBasicMaterial({ color: C_CALOR_BAJO.clone(), transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const anillo = new THREE.Mesh(this.geo.anillo, matAnillo);
    anillo.position.y = 0.012;
    anillo.renderOrder = 1;
    const grupo = new THREE.Group();
    grupo.add(cuerpo, cabeza, anillo);
    return { grupo, cuerpo, cabeza, mat, matCabeza, anillo, matAnillo, fase: Math.random() * 10, transparente: false };
  }

  quitarPersona(o) {
    this.grupoPersonas.remove(o.grupo);
    o.mat.dispose();
    o.matCabeza.dispose();
    o.matAnillo.dispose();
  }

  actualizarPersonas(lista, dt) {
    const vistos = new Set();
    const k = 1 - Math.exp(-dt * 12);
    for (const p of lista) {
      let o = this.personas.get(p.id);
      if (!o) {
        o = this.crearPersona(p);
        this.personas.set(p.id, o);
        this.grupoPersonas.add(o.grupo);
      }
      vistos.add(p.id);
      o.grupo.position.set(wx(p.x), H0, wz(p.y));
      o.grupo.scale.setScalar(p.escala);
      const salto = Math.abs(Math.sin(this.reloj * 16 + o.fase)) * 0.05 * p.movimiento;
      o.cuerpo.position.y = 0.27 + salto;
      o.cabeza.position.y = 0.65 + salto;
      o.mat.color.lerp(p.sombra ? C_SOMBRA : C_SOL, k);

      const transparente = p.alpha < 0.999;
      if (transparente !== o.transparente) {
        o.transparente = transparente;
        o.mat.transparent = o.matCabeza.transparent = transparente;
        o.mat.needsUpdate = o.matCabeza.needsUpdate = true;
      }
      o.mat.opacity = o.matCabeza.opacity = p.alpha;

      const f = Math.min(1, p.calor / UMBRAL_CALOR);
      o.anillo.visible = this.opciones.calor && f > 0.01;
      if (o.anillo.visible) {
        o.matAnillo.color.copy(C_CALOR_BAJO).lerp(C_CALOR_ALTO, f);
        o.matAnillo.opacity = (0.35 + 0.6 * f) * p.alpha;
        o.anillo.scale.setScalar(0.85 + 0.5 * f);
      }
    }
    for (const [id, o] of this.personas) {
      if (!vistos.has(id)) {
        this.quitarPersona(o);
        this.personas.delete(id);
      }
    }
  }

  efecto(x, y, tipo) {
    const color = tipo === 'c' ? '#8f7ff7' : '#ff6a2b';
    for (let i = 0; i < (tipo === 'a' ? 2 : 1); i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false });
      const m = new THREE.Mesh(this.geo.efecto, mat);
      m.position.set(wx(x), H0 + 0.02, wz(y));
      m.renderOrder = 2;
      this.grupoEfectos.add(m);
      this.efectos.push({ m, mat, edad: -i * 0.18, vida: 0.9 });
    }
  }

  actualizarEfectos(dt) {
    for (let i = this.efectos.length - 1; i >= 0; i--) {
      const e = this.efectos[i];
      e.edad += dt;
      const t = Math.max(0, e.edad / e.vida);
      e.m.visible = e.edad >= 0;
      e.m.scale.setScalar(1 + 2.6 * suav(Math.min(1, t)));
      e.mat.opacity = 0.95 * (1 - t);
      if (t >= 1) {
        this.grupoEfectos.remove(e.m);
        e.mat.dispose();
        this.efectos.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------- cámara
  moverCamara(tipo) {
    const destinos = {
      perspectiva: new THREE.Vector3(12.5, 17.5, 20.5),
      superior: new THREE.Vector3(0, 34, 0.01),
      lateral: new THREE.Vector3(-13, 4.2, 17),
    };
    const hasta = destinos[tipo];
    if (!hasta) return;
    this.transicion = { desde: this.camara.position.clone(), hasta, objDesde: this.controles.target.clone(), t: 0 };
  }

  set autoRotar(v) { this.controles.autoRotate = v; }

  azimut() { return this.controles.getAzimuthalAngle(); }

  redimensionar() {
    const w = this.contenedor.clientWidth || 1;
    const h = this.contenedor.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camara.aspect = w / h;
    // Encuadre más abierto en pantallas verticales
    this.camara.fov = w / h < 1 ? 50 : 36;
    this.camara.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- cuadro
  render(cuadro, dt) {
    this.reloj += dt;

    const dir = direccionSol(cuadro.instante);
    this.sol.position.copy(dir).multiplyScalar(45);
    this.sol.target.position.set(0, 0, 0);
    this.discoSol.position.copy(dir).multiplyScalar(170);

    const cielo = colorCielo(cuadro.tiempo);
    this.sol.color.copy(cielo.sol);
    this.sol.intensity = cielo.intensidad;
    const claveCielo = cielo.arriba + cielo.horizonte;
    if (claveCielo !== this.cieloPrevio) {
      this.cieloPrevio = claveCielo;
      this.escenario.style.setProperty('--cielo-arriba', cielo.arriba);
      this.escenario.style.setProperty('--cielo-horizonte', cielo.horizonte);
    }

    this.actualizarSuelo(cuadro.sombraA, cuadro.sombraB, cuadro.mezcla);
    this.actualizarPersonas(cuadro.personas, dt);
    this.actualizarEfectos(dt);

    for (const a of this.arboles) {
      a.copa.rotation.z = Math.sin(this.reloj * 1.1 + a.fase) * 0.025;
      a.copa.rotation.x = Math.cos(this.reloj * 0.9 + a.fase) * 0.02;
    }

    if (this.transicion) {
      const tr = this.transicion;
      tr.t = Math.min(1, tr.t + dt / 0.9);
      const e = suav(tr.t);
      this.camara.position.lerpVectors(tr.desde, tr.hasta, e);
      this.controles.target.lerpVectors(tr.objDesde, new THREE.Vector3(0, 0.4, 0), e);
      if (tr.t >= 1) this.transicion = null;
    }
    this.controles.update();
    this.renderer.render(this.escena, this.camara);
  }
}
