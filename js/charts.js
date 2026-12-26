// Small, dependency-free SVG charts: one series each, in the theme's accent color.
// Every chart has a hover/focus tooltip on each mark and a "Show as table" view, so nothing
// depends on reading the color or the shape alone.
import { h } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attributes = {}) => {
  const element = document.createElementNS(NS, tag);
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, String(value)));
  return element;
};

function niceMax(value) {
  if (value <= 0) return 1;
  const step = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map(multiple => multiple * step).find(candidate => candidate >= value);
}

function frame(container, { title, unit = '' }, rows) {
  const tip = h('div', { class: 'chart-tip', role: 'status', hidden: true });
  const table = h('details', { class: 'chart-table' }, h('summary', {}, 'Show as table'),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Period'), h('th', { scope: 'col' }, title + (unit ? ` (${unit})` : '')))),
      h('tbody', {}, rows.map(row => h('tr', {}, h('th', { scope: 'row' }, row.label), h('td', {}, row.detail || String(row.value)))))));
  const plot = h('div', { class: 'chart-plot' });
  container.replaceChildren(plot, tip, table);
  const show = (mark, row) => {
    tip.textContent = row.detail || `${row.label}: ${row.value}${unit ? ` ${unit}` : ''}`;
    tip.hidden = false;
    const box = plot.getBoundingClientRect();
    const markBox = mark.getBoundingClientRect();
    // Keep the whole tooltip inside the chart: measure it, then clamp its center.
    const half = Math.min(tip.offsetWidth, box.width) / 2;
    const left = Math.min(Math.max(markBox.left + markBox.width / 2 - box.left, half), box.width - half);
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(0, markBox.top - box.top - 8)}px`;
  };
  const hide = () => { tip.hidden = true; };
  return { plot, show, hide };
}

function axis(svg, { width, height, pad, max, ticks = 4, format = value => String(value) }) {
  for (let index = 0; index <= ticks; index += 1) {
    const value = max * index / ticks;
    const y = pad.top + (height - pad.top - pad.bottom) * (1 - index / ticks);
    svg.append(svgEl('line', { x1: pad.left, x2: width - pad.right, y1: y, y2: y, class: 'chart-grid' }));
    const label = svgEl('text', { x: pad.left - 6, y: y + 4, class: 'chart-axis', 'text-anchor': 'end' });
    label.textContent = format(Math.round(value * 10) / 10);
    svg.append(label);
  }
}

/** Columns from a single baseline. rows: [{ label, value, detail }] */
export function columnChart(container, rows, { title, unit = '', max = null, format, ticks = 4 } = {}) {
  const { plot, show, hide } = frame(container, { title, unit }, rows);
  const width = 340;
  const height = 170;
  const pad = { top: 14, right: 6, bottom: 24, left: 42 };
  const top = max ?? niceMax(Math.max(...rows.map(row => row.value), 0));
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': `${title}. ${rows.map(row => row.detail || `${row.label} ${row.value}`).join('; ')}` });
  axis(svg, { width, height, pad, max: top, format, ticks });
  const band = (width - pad.left - pad.right) / rows.length;
  const barWidth = Math.min(24, band - 6);
  // Dates that would run into each other: every second one, counted back from the latest.
  const crowded = Math.max(...rows.map(row => String(row.short || row.label).length)) * 7 + 6 > band;
  const plotHeight = height - pad.top - pad.bottom;
  rows.forEach((row, index) => {
    const x = pad.left + band * index + (band - barWidth) / 2;
    const barHeight = Math.max(row.value > 0 ? 2 : 0, plotHeight * Math.min(1, row.value / top));
    const y = pad.top + plotHeight - barHeight;
    const radius = Math.min(4, barHeight);
    const group = svgEl('g', { class: 'chart-mark', tabindex: 0, role: 'img', 'aria-label': row.detail || `${row.label}: ${row.value}` });
    group.append(svgEl('rect', { x: pad.left + band * index, y: pad.top, width: band, height: plotHeight, class: 'chart-hit' }));
    if (barHeight) {
      // Rounded at the data end, square at the baseline.
      const bottom = pad.top + plotHeight;
      group.append(svgEl('path', { class: 'chart-bar', d: `M${x},${bottom}V${y + radius}Q${x},${y} ${x + radius},${y}H${x + barWidth - radius}Q${x + barWidth},${y} ${x + barWidth},${y + radius}V${bottom}Z` }));
    }
    const label = svgEl('text', { x: pad.left + band * index + band / 2, y: height - 7, class: 'chart-axis', 'text-anchor': 'middle' });
    label.textContent = row.short || row.label;
    svg.append(group);
    if (!crowded || (rows.length - 1 - index) % 2 === 0) svg.append(label);
    ['mouseenter', 'focus'].forEach(type => group.addEventListener(type, () => { group.classList.add('is-hover'); show(group, row); }));
    ['mouseleave', 'blur'].forEach(type => group.addEventListener(type, () => { group.classList.remove('is-hover'); hide(); }));
  });
  // Label only the latest column's value.
  const last = rows.at(-1);
  if (last) {
    const x = pad.left + band * (rows.length - 1) + band / 2;
    const y = pad.top + plotHeight - plotHeight * Math.min(1, last.value / top) - 5;
    const text = svgEl('text', { x, y: Math.max(10, y), class: 'chart-value', 'text-anchor': 'middle' });
    text.textContent = format ? format(last.value) : String(last.value);
    svg.append(text);
  }
  plot.append(svg);
}

/** A 2px line with markers. rows: [{ label, value, detail }] in time order. */
export function lineChart(container, rows, { title, unit = '' } = {}) {
  const { plot, show, hide } = frame(container, { title, unit }, rows);
  const width = 340;
  const height = 170;
  const pad = { top: 14, right: 12, bottom: 24, left: 38 };
  const top = niceMax(Math.max(...rows.map(row => row.value), 0) * 1.1);
  const svg = svgEl('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart-svg', role: 'img', 'aria-label': `${title}. ${rows.map(row => row.detail || `${row.label} ${row.value}`).join('; ')}` });
  axis(svg, { width, height, pad, max: top });
  const plotWidth = width - pad.left - pad.right;
  const plotHeight = height - pad.top - pad.bottom;
  const point = (row, index) => [pad.left + (rows.length === 1 ? plotWidth / 2 : plotWidth * index / (rows.length - 1)), pad.top + plotHeight * (1 - row.value / top)];
  const points = rows.map(point);
  if (points.length > 1) svg.append(svgEl('path', { class: 'chart-line', d: points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('') }));
  rows.forEach((row, index) => {
    const [x, y] = points[index];
    const group = svgEl('g', { class: 'chart-mark', tabindex: 0, role: 'img', 'aria-label': row.detail || `${row.label}: ${row.value} ${unit}` });
    group.append(svgEl('circle', { cx: x, cy: y, r: 14, class: 'chart-hit' }), svgEl('circle', { cx: x, cy: y, r: 4.5, class: 'chart-dot' }));
    svg.append(group);
    ['mouseenter', 'focus'].forEach(type => group.addEventListener(type, () => { group.classList.add('is-hover'); show(group, row); }));
    ['mouseleave', 'blur'].forEach(type => group.addEventListener(type, () => { group.classList.remove('is-hover'); hide(); }));
  });
  [0, rows.length - 1].filter((value, index, list) => list.indexOf(value) === index).forEach(index => {
    const label = svgEl('text', { x: points[index][0], y: height - 7, class: 'chart-axis', 'text-anchor': index ? 'end' : 'start' });
    label.textContent = rows[index].short || rows[index].label;
    svg.append(label);
  });
  // Value at the end of the line only.
  const [endX, endY] = points.at(-1);
  const end = svgEl('text', { x: Math.min(endX, width - pad.right), y: Math.max(10, endY - 9), class: 'chart-value', 'text-anchor': 'end' });
  end.textContent = `${rows.at(-1).value}${unit ? ` ${unit}` : ''}`;
  svg.append(end);
  plot.append(svg);
}
