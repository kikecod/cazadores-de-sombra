// Vista 2D celular: mismos colores y cuadrícula que la vista de NetLogo.

const N = 20;
const UMBRAL_CALOR = 40;
const COLOR = {
  0: [238, 218, 170],   // suelo al sol
  1: [130, 155, 180],   // suelo en sombra
  2: [220, 70, 55],     // persona al sol
  3: [55, 120, 210],    // persona en sombra
  4: [45, 130, 70],     // árbol
  5: [65, 71, 80],      // edificio
};
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mezclar = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

export class Vista2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.opciones = { calor: true };
    this.efectos = [];
    this.reloj = 0;
    new ResizeObserver(() => this.redimensionar()).observe(canvas);
  }

  establecerPlaza(mapa) {
    this.mapa = mapa;
  }

  redimensionar() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.dpr = dpr;
  }

  efecto(x, y, tipo) {
    this.efectos.push({ x, y, tipo, edad: 0 });
  }

  render(cuadro, dt) {
    if (!this.mapa) return;
    this.reloj += dt;
    const g = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const dpr = this.dpr || 1;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);

    // Reservar espacio para el reloj, la línea de tiempo y los rótulos
    const margenSup = 96 * dpr, margenInf = 104 * dpr, margenLat = 56 * dpr;
    const lado = Math.max(40, Math.min(W - 2 * margenLat, H - margenSup - margenInf));
    const c = Math.floor(lado / N);
    const tam = c * N;
    const ox = Math.round((W - tam) / 2);
    const oy = Math.round(margenSup + (H - margenSup - margenInf - tam) / 2);
    const celda = (x, y) => [ox + x * c, oy + (N - 1 - y) * c];

    // Sombra exterior de la cuadrícula
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.18)';
    g.shadowBlur = 24 * dpr;
    g.shadowOffsetY = 6 * dpr;
    g.fillStyle = '#fff';
    g.fillRect(ox, oy, tam, tam);
    g.restore();

    const t = this.mapa.terreno;
    const { sombraA, sombraB, mezcla } = cuadro;
    for (let i = 0; i < N * N; i++) {
      const x = i % N, y = Math.floor(i / N);
      const [px, py] = celda(x, y);
      let col;
      if (t[i] !== 0) col = COLOR[t[i]];
      else col = mezclar(COLOR[0], COLOR[1], sombraA[i] * (1 - mezcla) + sombraB[i] * mezcla);
      g.fillStyle = rgb(col);
      g.fillRect(px, py, c, c);
    }

    // Personas (celdas ocupadas) con desplazamiento suave
    const r = Math.max(2, c * 0.14);
    for (const p of cuadro.personas) {
      const [px, py] = celda(p.x, p.y);
      const col = p.sombra ? COLOR[3] : COLOR[2];
      const s = c * p.escala;
      const d = (c - s) / 2;
      g.globalAlpha = p.alpha;
      g.fillStyle = rgb(col);
      g.beginPath();
      g.roundRect(px + d + 1, py + d + 1, s - 2, s - 2, r);
      g.fill();
      if (this.opciones.calor && p.calor > 0.5) {
        const f = Math.min(1, p.calor / UMBRAL_CALOR);
        g.fillStyle = rgb(mezclar([255, 200, 61], [255, 59, 31], f), 0.95);
        g.fillRect(px + d + 3, py + d + s - 5 * dpr, (s - 6) * f, 3 * dpr);
      }
      g.globalAlpha = 1;
    }

    // Líneas de la cuadrícula (como dibujar-cuadricula)
    g.strokeStyle = 'rgb(155,155,145)';
    g.lineWidth = 1;
    g.beginPath();
    for (let k = 1; k < N; k++) {
      g.moveTo(ox + k * c + 0.5, oy);
      g.lineTo(ox + k * c + 0.5, oy + tam);
      g.moveTo(ox, oy + k * c + 0.5);
      g.lineTo(ox + tam, oy + k * c + 0.5);
    }
    g.stroke();

    // Accesos "+"
    g.fillStyle = '#000';
    g.font = `600 ${Math.round(c * 0.6)}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (const [x, y] of this.mapa.entradas) {
      const [px, py] = celda(x, y);
      g.fillText('+', px + c / 2, py + c / 2 + 1);
    }

    // Efectos de salida
    for (let i = this.efectos.length - 1; i >= 0; i--) {
      const e = this.efectos[i];
      e.edad += dt;
      const k = e.edad / 0.8;
      if (k >= 1) { this.efectos.splice(i, 1); continue; }
      const [px, py] = celda(e.x, e.y);
      g.strokeStyle = e.tipo === 'c' ? `rgba(143,127,247,${1 - k})` : `rgba(255,106,43,${1 - k})`;
      g.lineWidth = 3 * dpr;
      g.beginPath();
      g.arc(px + c / 2, py + c / 2, c * (0.4 + k * 1.2), 0, Math.PI * 2);
      g.stroke();
    }

    // Indicador del sol a un costado (este = derecha, oeste = izquierda)
    const s = cuadro.instante;
    let solX, solY;
    if (s < 6) { solX = ox + tam + 30 * dpr; solY = oy + tam / 2; }
    else if (s < 14) { solX = ox + tam / 2; solY = oy - 28 * dpr; }
    else { solX = ox - 30 * dpr; solY = oy + tam / 2; }
    if (s > 5 && s < 6) { const k = s - 5; solX += (ox + tam / 2 - solX) * k; solY += (oy - 28 * dpr - solY) * k; }
    if (s > 13 && s < 14) { const k = s - 13; const tx = ox - 30 * dpr, ty = oy + tam / 2; solX = ox + tam / 2 + (tx - ox - tam / 2) * k; solY = oy - 28 * dpr + (ty - oy + 28 * dpr) * k; }
    const rs = 11 * dpr;
    g.save();
    g.translate(solX, solY);
    g.rotate(this.reloj * 0.4);
    g.strokeStyle = '#f59e0b';
    g.lineWidth = 2 * dpr;
    g.lineCap = 'round';
    for (let k = 0; k < 8; k++) {
      g.rotate(Math.PI / 4);
      g.beginPath();
      g.moveTo(rs + 4 * dpr, 0);
      g.lineTo(rs + 8 * dpr, 0);
      g.stroke();
    }
    g.restore();
    g.fillStyle = '#fbbf24';
    g.beginPath();
    g.arc(solX, solY, rs, 0, Math.PI * 2);
    g.fill();

    // Rótulos de orientación
    const estilo = getComputedStyle(document.documentElement);
    g.fillStyle = estilo.getPropertyValue('--texto-3').trim() || '#888';
    g.font = `600 ${11 * dpr}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.fillText('N', ox + tam / 2 + (s >= 6 && s < 14 ? 26 * dpr : 0), oy - 10 * dpr);
    g.fillText('S', ox + tam / 2, oy + tam + 14 * dpr);
    g.fillText('O', ox - 12 * dpr, oy + tam / 2 + (s >= 14 ? 26 * dpr : 0));
    g.fillText('E', ox + tam + 12 * dpr, oy + tam / 2 + (s < 6 ? 26 * dpr : 0));
  }
}
