import { ChartOptions } from 'chart.js';

const money = new Intl.NumberFormat('es-DO', { style: 'currency', currency: 'DOP', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat('es-DO', { notation: 'compact', maximumFractionDigits: 1 });

/** Colores de los gráficos según el tema activo. */
export function chartColors(isDark: boolean) {
  return isDark
    ? {
        text: '#97a6bc', grid: '#243047', surface: '#0f172a',
        income: '#00a888', expense: '#eb6263', balance: '#338ced', accent: '#e76624', other: '#64748b',
        categories: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23']
      }
    : {
        text: '#5a6a82', grid: '#e8edf4', surface: '#ffffff',
        income: '#00b894', expense: '#ec4647', balance: '#257de0', accent: '#f47230', other: '#94a3b8',
        categories: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17']
      };
}

export function doughnutOptions(): ChartOptions<'doughnut'> {
  return {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '74%',
    plugins: {
      legend: { display: false },
      tooltip: { callbacks: { label: (item) => ` ${item.label}: ${money.format(Number(item.raw))}` } }
    }
  };
}

/** Opciones comunes para gráficos de líneas y barras con montos. */
export function moneyChartOptions(
  isDark: boolean,
  config: { legend?: boolean; stacked?: boolean; horizontal?: boolean } = {}
): ChartOptions<'bar' | 'line'> {
  const { text, grid } = chartColors(isDark);
  const { legend = false, stacked = false, horizontal = false } = config;

  const valueAxis = {
    stacked,
    beginAtZero: true,
    border: { display: false },
    grid: { color: grid },
    ticks: { color: text, maxTicksLimit: 6, callback: (value: string | number) => compact.format(Number(value)) }
  };
  const labelAxis = { stacked, border: { color: grid }, grid: { display: false }, ticks: { color: text } };

  return {
    responsive: true,
    maintainAspectRatio: false,
    indexAxis: horizontal ? 'y' : 'x',
    interaction: { mode: 'index', axis: horizontal ? 'y' : 'x', intersect: false },
    plugins: {
      legend: {
        display: legend,
        position: 'bottom',
        labels: { color: text, usePointStyle: true, pointStyle: 'circle', boxHeight: 7, padding: 18 }
      },
      tooltip: {
        callbacks: {
          label: (item) => {
            const prefix = item.dataset.label ? `${item.dataset.label}: ` : '';
            return ` ${prefix}${money.format(Number(item.raw))}`;
          }
        }
      }
    },
    scales: horizontal ? { x: valueAxis, y: labelAxis } : { x: labelAxis, y: valueAxis }
  };
}
