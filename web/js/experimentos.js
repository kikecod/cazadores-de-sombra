// Pestaña "Experimentos": ejecuta las réplicas en Python y muestra el resumen.

import { css, opcionesBase, serie } from './graficos.js';
import { api, motor } from './api.js';

const Chart = window.Chart;
const CONFIGS = ['1', '2', '3a', '3b', '3c'];
const VARIABLE = { '1': '--cfg-1', '2': '--cfg-2', '3a': '--cfg-3a', '3b': '--cfg-3b', '3c': '--cfg-3c' };

const $ = (s) => document.querySelector(s);
const fmt = (v, d = 1) => Number(v).toLocaleString('es', { minimumFractionDigits: d, maximumFractionDigits: d });

export function iniciarExperimentos(avisar) {
  let prob = 1;
  let ultimo = null;
  const graficos = {};

  const segmentado = $('#exp-prob');
  segmentado.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    prob = Number(b.dataset.prob);
    segmentado.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  });

  const replicas = $('#exp-replicas');
  replicas.addEventListener('input', () => { $('#exp-n').textContent = replicas.value || 10; });

  const boton = $('#btn-experimentos');
  boton.addEventListener('click', async () => {
    const n = Math.max(2, Math.min(100, Number(replicas.value) || 10));
    boton.disabled = true;
    const texto = boton.lastChild.textContent;
    boton.lastChild.textContent = ' Ejecutando…';
    try {
      ultimo = await api.experimentos(prob, n);
      mostrar(ultimo);
      avisar(`Listo: ${CONFIGS.length * n} réplicas en ${fmt(ultimo.segundos, 2)} s. ` +
        (ultimo.carpeta ? `CSV guardados en ${ultimo.carpeta}/` : 'Descarga los CSV con los botones de la tabla.'));
    } catch (err) {
      avisar('No se pudieron ejecutar los experimentos: ' + err.message, true);
    } finally {
      boton.disabled = false;
      boton.lastChild.textContent = texto;
    }
  });

  // Sin servidor, los CSV vienen en la respuesta de Python y se descargan desde el navegador
  document.querySelectorAll('.exp-descargas a').forEach((enlace) => enlace.addEventListener('click', (e) => {
    if (motor.modo !== 'navegador') return;
    e.preventDefault();
    const nombre = enlace.getAttribute('download') || enlace.href.split('/').pop();
    const texto = ultimo?.csv?.[nombre];
    if (!texto) { avisar('Primero ejecuta los experimentos.', true); return; }
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: nombre });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }));

  function mostrar(r) {
    $('#exp-vacio').hidden = true;
    $('#exp-resultados').hidden = false;
    const ref = r.netlogo?.configuraciones || null;

    $('#exp-meta').innerHTML = `
      <span>Probabilidad de llegada <b>${r.prob_llegada}</b></span>
      <span>Réplicas por configuración <b>${r.replicas}</b></span>
      <span>Semillas <b>${r.semillas[0]}–${r.semillas[r.semillas.length - 1]}</b></span>
      <span>Tiempo de cómputo <b>${fmt(r.segundos, 2)} s</b></span>
      ${r.netlogo ? `<span>Referencia NetLogo <b>${r.netlogo.carpeta}</b></span>` : ''}`;

    const mejorExito = Math.max(...CONFIGS.map((c) => r.configuraciones[c].exito.media));
    const filas = CONFIGS.map((c) => {
      const d = r.configuraciones[c];
      const celda = (m, dec = 1) => `${fmt(d[m].media, dec)}<span class="de">± ${fmt(d[m].de, dec)}</span>`;
      const nl = ref?.[c]?.exito;
      return `<tr>
        <td><span class="cfg" style="--c: var(${VARIABLE[c]})"><i></i>${c}<span>${d.nombre}</span></span></td>
        <td>${celda('ingresadas')}</td>
        <td>${celda('completadas')}</td>
        <td>${celda('abandonos')}</td>
        <td>${celda('en_curso')}</td>
        <td class="${d.exito.media === mejorExito ? 'mejor' : ''}">${celda('exito', 2)}</td>
        ${ref ? `<td>${nl ? `${fmt(nl.media, 2)}<span class="de">± ${fmt(nl.de, 2)}</span>` : '—'}</td>` : ''}
      </tr>`;
    }).join('');
    $('#exp-tabla').innerHTML = `
      <thead><tr><th>Configuración</th><th>Ingresadas</th><th>Completadas</th><th>Abandonos</th><th>En curso</th><th>Éxito %</th>${ref ? '<th>Éxito % NetLogo</th>' : ''}</tr></thead>
      <tbody>${filas}</tbody>`;
    $('#exp-comparacion-nota').textContent = ref ? 'Python vs. NetLogo (misma afluencia)' : 'por configuración';
    dibujar(r);
  }

  function dibujar(r) {
    for (const g of Object.values(graficos)) g.destroy();
    const ref = r.netlogo?.configuraciones || null;

    // Barras: éxito por configuración (Python y referencia NetLogo)
    const opcBarras = opcionesBase({ ejeX: 'Configuración', leyenda: !!ref });
    opcBarras.scales.y.suggestedMax = 100;
    opcBarras.scales.y.ticks.precision = undefined;
    opcBarras.interaction = { mode: 'index', intersect: false };
    opcBarras.plugins.tooltip.callbacks = { label: (c) => ` ${c.dataset.label}: ${fmt(c.parsed.y, 2)} %` };
    const conjuntos = [{
      label: 'Python',
      data: CONFIGS.map((c) => r.configuraciones[c].exito.media),
      backgroundColor: css('--serie-sombra'),
      borderRadius: { topLeft: 4, topRight: 4 },
      borderSkipped: 'bottom',
      maxBarThickness: 36,
      borderColor: css('--tarjeta'),
      borderWidth: { left: 1, right: 1 },
    }];
    if (ref) {
      conjuntos.push({
        label: 'NetLogo',
        data: CONFIGS.map((c) => ref[c]?.exito.media ?? null),
        backgroundColor: css('--serie-ref'),
        borderRadius: { topLeft: 4, topRight: 4 },
        borderSkipped: 'bottom',
        maxBarThickness: 36,
        borderColor: css('--tarjeta'),
        borderWidth: { left: 1, right: 1 },
      });
    }
    graficos.exito = new Chart($('#g-exp-exito'), {
      type: 'bar',
      data: { labels: CONFIGS.map((c) => `${c} · ${r.configuraciones[c].nombre.replace('Árboles ', '')}`), datasets: conjuntos },
      options: opcBarras,
    });
    const lineas = (id, clave, ejeY) => {
      const opc = opcionesBase({ ejeY });
      opc.plugins.tooltip.callbacks = { label: (c) => ` ${c.dataset.label}: ${fmt(c.parsed.y, 1)}` };
      const datasets = CONFIGS.map((c) => {
        const s = serie(`${c} · ${r.configuraciones[c].nombre}`, VARIABLE[c]);
        s.data = r.configuraciones[c].series[clave];
        return s;
      });
      return new Chart($(id), { type: 'line', data: { labels: Array.from({ length: 25 }, (_, i) => i), datasets }, options: opc });
    };
    graficos.abandonos = lineas('#g-exp-abandonos', 'abandonos', 'Abandonos');
    graficos.sombra = lineas('#g-exp-sombra', 'personas_sombra', 'Personas');
  }

  return {
    tema() { if (ultimo) dibujar(ultimo); },
  };
}
