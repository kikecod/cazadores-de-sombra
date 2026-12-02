// Gráficos con Chart.js. Los colores salen de variables CSS para que
// cambien con el tema claro/oscuro.

const Chart = window.Chart;

export const css = (nombre) => getComputedStyle(document.documentElement).getPropertyValue(nombre).trim();

// Línea vertical que sigue al cursor (crosshair)
const lineaGuia = {
  id: 'lineaGuia',
  afterDatasetsDraw(chart) {
    const activo = chart.tooltip?.getActiveElements?.();
    if (!activo || !activo.length || chart.config.type !== 'line') return;
    const x = activo[0].element.x;
    const { top, bottom } = chart.chartArea;
    const g = chart.ctx;
    g.save();
    g.strokeStyle = css('--eje');
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, top);
    g.lineTo(x, bottom);
    g.stroke();
    g.restore();
  },
};
Chart.register(lineaGuia);

function fuente() {
  return css('--fuente') || 'system-ui, sans-serif';
}

export function opcionesBase({ ejeX = 'Generaciones', ejeY = '', max = null, leyenda = true, apilado = false } = {}) {
  const tinta2 = css('--texto-2');
  const tinta3 = css('--texto-3');
  const rejilla = css('--rejilla');
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: { duration: 250 },
    interaction: { mode: 'index', intersect: false },
    layout: { padding: { top: 2, right: 4 } },
    plugins: {
      legend: {
        display: leyenda,
        position: 'top',
        align: 'start',
        labels: {
          boxWidth: 10, boxHeight: 10, useBorderRadius: true, borderRadius: 2, color: tinta2, font: { family: fuente(), size: 11 }, padding: 10,
          // Muestra relleno sólido en la leyenda aunque la serie sea punteada
          generateLabels: (chart) => Chart.defaults.plugins.legend.labels.generateLabels(chart)
            .map((l) => (chart.config.type === 'line' ? { ...l, lineDash: [], fillStyle: l.strokeStyle, lineWidth: 0 } : { ...l, lineWidth: 0 })),
        },
      },
      tooltip: {
        backgroundColor: css('--capa-solida'),
        titleColor: css('--texto'),
        bodyColor: css('--texto-2'),
        borderColor: css('--borde-fuerte'),
        borderWidth: 1,
        padding: 10,
        cornerRadius: 8,
        boxPadding: 4,
        usePointStyle: true,
        titleFont: { family: fuente(), weight: '600', size: 12 },
        bodyFont: { family: fuente(), size: 12 },
      },
    },
    scales: {
      x: {
        stacked: apilado,
        grid: { display: false },
        border: { color: css('--eje') },
        ticks: { color: tinta3, font: { family: fuente(), size: 10 }, maxRotation: 0, autoSkipPadding: 8 },
        title: { display: !!ejeX, text: ejeX, color: tinta3, font: { family: fuente(), size: 10 } },
      },
      y: {
        stacked: apilado,
        beginAtZero: true,
        suggestedMax: max ?? undefined,
        grid: { color: rejilla, lineWidth: 1 },
        border: { display: false },
        ticks: { color: tinta3, font: { family: fuente(), size: 10 }, maxTicksLimit: 5, precision: 0 },
        title: { display: !!ejeY, text: ejeY, color: tinta3, font: { family: fuente(), size: 10 } },
      },
    },
  };
}

export function serie(etiqueta, variable, { punteada = false, relleno = false } = {}) {
  const color = css(variable);
  return {
    label: etiqueta,
    data: [],
    _variable: variable,
    borderColor: color,
    backgroundColor: relleno ? color + '22' : color,
    fill: relleno ? 'origin' : false,
    borderWidth: 2,
    borderDash: punteada ? [5, 4] : [],
    pointRadius: 0,
    pointHoverRadius: 4,
    pointHoverBorderWidth: 2,
    pointHoverBorderColor: css('--tarjeta'),
    pointBackgroundColor: color,
    tension: 0.25,
    spanGaps: false,
  };
}

const ETIQUETAS = Array.from({ length: 25 }, (_, i) => i);

export class GraficosSimulacion {
  constructor() {
    this.definiciones = [
      { id: 'g-ocupacion', max: 20, series: [
        ['Presentes', '--serie-tinta', 'presentes', { punteada: true }],
        ['Al sol', '--serie-sol', 'personas_sol'],
        ['En sombra', '--serie-sombra', 'personas_sombra'],
      ] },
      { id: 'g-resultados', max: 20, series: [
        ['Ingresadas', '--serie-tinta', 'ingresadas', { punteada: true }],
        ['Completadas', '--serie-comp', 'completadas'],
        ['Abandonos', '--serie-sol', 'abandonos'],
      ] },
      { id: 'g-sombra', max: 40, series: [
        ['Sombra total', '--serie-tinta', 'sombra_total', { punteada: true }],
        ['Sombra ocupada', '--serie-sombra', 'personas_sombra', { relleno: true }],
      ] },
    ];
    this.graficos = this.definiciones.map((d) => this.crear(d));
  }

  crear(d) {
    const ctx = document.getElementById(d.id);
    return new Chart(ctx, {
      type: 'line',
      data: { labels: ETIQUETAS, datasets: d.series.map(([e, v, , o]) => serie(e, v, o)) },
      options: opcionesBase({ max: d.max }),
    });
  }

  reiniciar() {
    for (const g of this.graficos) {
      for (const ds of g.data.datasets) ds.data = [];
      g.update('none');
    }
  }

  agregar(estado) {
    const ind = estado.indicadores;
    this.definiciones.forEach((d, k) => {
      const g = this.graficos[k];
      d.series.forEach(([, , clave], i) => { g.data.datasets[i].data[estado.tick] = ind[clave]; });
      g.update();
    });
  }

  tema() {
    this.graficos.forEach((g, k) => {
      const datos = g.data.datasets.map((ds) => ds.data);
      g.destroy();
      this.graficos[k] = this.crear(this.definiciones[k]);
      this.graficos[k].data.datasets.forEach((ds, i) => { ds.data = datos[i]; });
      this.graficos[k].update('none');
    });
  }
}
