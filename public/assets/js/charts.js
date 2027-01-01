import { escapeHtml, fmtNumber } from './utils.js';

export const CHART_COLORS = [
  '#2e6d56',
  '#d39b55',
  '#6f8f7e',
  '#b85f4d',
  '#8a6f9e',
  '#c6a45f',
  '#4d7891',
  '#9a7b62',
  '#7d924f',
  '#c47d62',
  '#68828c',
  '#aa8a4d',
];

let lineSeq = 0;

function niceCeiling(value) {
  if (value <= 4) return { max: 4, step: 1 };
  const rough = value / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  let step;
  if (normalized <= 1) step = 1;
  else if (normalized <= 2) step = 2;
  else if (normalized <= 5) step = 5;
  else step = 10;
  step *= magnitude;
  return { max: step * 4, step };
}

function smoothPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${c1x.toFixed(2)} ${c1y.toFixed(2)}, ${c2x.toFixed(2)} ${c2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function lineChart(trend = []) {
  const id = ++lineSeq;
  const width = 760;
  const height = 264;
  const left = 42;
  const right = 18;
  const top = 22;
  const bottom = 38;
  const innerW = width - left - right;
  const innerH = height - top - bottom;
  const data = trend.length ? trend : [{ label: '—', borrowed: 0, returned: 0 }];
  const peak = Math.max(1, ...data.map((item) => Math.max(item.borrowed || 0, item.returned || 0)));
  const { max, step } = niceCeiling(peak);
  const xAt = (index) =>
    data.length === 1 ? left + innerW / 2 : left + (innerW * index) / (data.length - 1);
  const yAt = (value) => top + innerH - (value / max) * innerH;

  let grid = '';
  for (let i = 0; i <= 4; i += 1) {
    const value = step * i;
    const y = yAt(value);
    grid += `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" stroke="#e8e1d5" stroke-width="1" ${i === 0 ? '' : 'stroke-dasharray="3 5"'} />`;
    grid += `<text x="${left - 10}" y="${y + 4}" text-anchor="end" font-size="11" fill="#8b978f">${value}</text>`;
  }

  const series = [
    { key: 'borrowed', color: '#2e6d56', name: '借出' },
    { key: 'returned', color: '#d39b55', name: '归还' },
  ];
  let paths = '';
  for (const [seriesIndex, entry] of series.entries()) {
    const points = data.map((item, index) => ({
      x: Number(xAt(index).toFixed(2)),
      y: Number(yAt(item[entry.key] || 0).toFixed(2)),
      value: item[entry.key] || 0,
      label: item.label,
    }));
    const line = smoothPath(points);
    if (seriesIndex === 0 && data.length > 1) {
      const area = `${line} L ${points[points.length - 1].x} ${top + innerH} L ${points[0].x} ${top + innerH} Z`;
      paths += `<path d="${area}" fill="url(#line-area-${id})" />`;
    }
    paths += `<path d="${line}" fill="none" stroke="${entry.color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />`;
    paths += points
      .map(
        (point) =>
          `<circle cx="${point.x}" cy="${point.y}" r="4" fill="#fffdf8" stroke="${entry.color}" stroke-width="2.4"><title>${escapeHtml(point.label)} ${entry.name} ${point.value} 册</title></circle>`,
      )
      .join('');
  }

  const labels = data
    .map((item, index) => {
      const x = xAt(index);
      const every = data.length > 8 && index % 2 === 1 && index !== data.length - 1;
      if (every) return '';
      return `<text x="${x}" y="${height - 12}" text-anchor="middle" font-size="11.5" fill="#7c8980">${escapeHtml(item.label)}</text>`;
    })
    .join('');

  return `
    <svg class="chart-svg line-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="借阅与归还趋势折线图" preserveAspectRatio="xMidYMid meet">
      <defs>
        <linearGradient id="line-area-${id}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#2e6d56" stop-opacity="0.20" />
          <stop offset="100%" stop-color="#2e6d56" stop-opacity="0" />
        </linearGradient>
      </defs>
      ${grid}
      ${paths}
      ${labels}
    </svg>`;
}

export function donutChart(categories = [], { centerLabel = '馆藏册数' } = {}) {
  const total = categories.reduce((sum, item) => sum + Number(item.copies || 0), 0);
  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const active = categories.filter((item) => Number(item.copies) > 0);
  let running = 0;
  let segments = '';
  active.forEach((item, index) => {
    const fraction = Number(item.copies) / total;
    const length = Math.max(fraction * circumference - 2.4, 1.2);
    const color = CHART_COLORS[index % CHART_COLORS.length];
    segments += `<circle cx="110" cy="110" r="${radius}" fill="none" stroke="${color}" stroke-width="24" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${(-running).toFixed(2)}" transform="rotate(-90 110 110)"><title>${escapeHtml(item.category)}：${fmtNumber(item.copies)} 册（${Math.round(fraction * 100)}%）</title></circle>`;
    running += fraction * circumference;
  });
  return `
    <svg class="chart-svg donut-svg" viewBox="0 0 220 220" role="img" aria-label="馆藏分类分布环形图">
      <circle cx="110" cy="110" r="${radius}" fill="none" stroke="#f0ebe1" stroke-width="24" />
      ${segments}
      <text x="110" y="107" text-anchor="middle" font-family="Georgia, 'Songti SC', serif" font-size="30" font-weight="700" fill="#1b2a22">${fmtNumber(total)}</text>
      <text x="110" y="129" text-anchor="middle" font-size="11" fill="#7c8980" letter-spacing="1">${escapeHtml(centerLabel)}</text>
    </svg>`;
}
