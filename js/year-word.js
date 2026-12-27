// Word of the year and the life wheel (Future page). One word to steer the year by, and every so often a 1 to 10
// score for each part of life, drawn as a wheel so the low spots stand out. The last check-in shows as a dashed
// outline, so you can see what moved. Kept in your data (synced if signed in); never sent to an AI.
import { getDayKey, getState, LIFE_AREAS, update } from './store.js';
import { h, toast } from './ui.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => { const node = document.createElementNS(SVG, tag); Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, String(value))); return node; };
// From mid-December, the word is for the year about to start.
export const wordYear = (now = new Date()) => now.getFullYear() + (now.getMonth() === 11 && now.getDate() >= 15 ? 1 : 0);
const WORD_IDEAS = ['Steady', 'Brave', 'Rooted', 'Focus', 'Grow', 'Faithful', 'Rest', 'Bold', 'Present', 'Build'];

function renderWord(box, now) {
  const year = wordYear(now);
  const saved = getState().yearWord;
  const mine = saved.year === year && saved.word ? saved : null;
  const draw = editing => {
    if (mine && !editing) {
      const change = h('button', { type: 'button', class: 'link-btn' }, 'Change');
      change.addEventListener('click', () => draw(true));
      box.replaceChildren(...[h('p', { class: 'eyebrow' }, `Your word for ${year}`), h('p', { class: 'year-word' }, mine.word), mine.why ? h('p', { class: 'year-why' }, mine.why) : null, change].filter(Boolean));
      return;
    }
    const word = h('input', { type: 'text', id: 'year-word', maxlength: '30', value: mine?.word || '', placeholder: 'Steady', autocomplete: 'off', required: '' });
    const why = h('input', { type: 'text', id: 'year-why', maxlength: '200', value: mine?.why || '', autocomplete: 'off' });
    const ideas = h('div', { class: 'chip-row' }, ...WORD_IDEAS.map(idea => { const chip = h('button', { type: 'button', class: 'chip' }, idea); chip.addEventListener('click', () => { word.value = idea; word.focus(); }); return chip; }));
    const form = h('form', { class: 'year-word-form lights-up' }, h('label', { for: 'year-word' }, `One word for ${year}`), word, ideas, h('label', { for: 'year-why' }, 'What it means to you (optional)'), why, h('button', {}, 'Save my word'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      const text = word.value.trim();
      if (!text) { word.focus(); return; }
      update(draft => { draft.yearWord = { year, word: text.charAt(0).toUpperCase() + text.slice(1), why: why.value.trim() }; });
      toast(`Your word for ${year} is saved`);
      renderWord(box, now);
    });
    box.replaceChildren(h('p', { class: 'eyebrow' }, 'Word of the year'), form);
  };
  draw(false);
}

/** The wheel: rings at 2, 4, 6, 8, 10; this check-in filled, the last one dashed. */
export function wheelSvg(scores, before = null, size = 280) {
  const middle = size / 2;
  const radius = size / 2 - 64; // room outside the wheel for the longest name
  const count = LIFE_AREAS.length;
  const point = (index, value) => { const angle = -Math.PI / 2 + index * 2 * Math.PI / count; return [middle + Math.cos(angle) * radius * value / 10, middle + Math.sin(angle) * radius * value / 10]; };
  const shape = values => LIFE_AREAS.map((area, index) => point(index, values[area.id] || 0).map(n => n.toFixed(1)).join(',')).join(' ');
  const root = svg('svg', { viewBox: `0 0 ${size} ${size}`, class: 'wheel', 'aria-hidden': 'true' });
  [2, 4, 6, 8, 10].forEach(ring => root.append(svg('polygon', { points: LIFE_AREAS.map((_, index) => point(index, ring).join(',')).join(' '), class: 'wheel-ring' })));
  LIFE_AREAS.forEach((area, index) => {
    const [x, y] = point(index, 10);
    root.append(svg('line', { x1: middle, y1: middle, x2: x, y2: y, class: 'wheel-ring' }));
    const [lx, ly] = point(index, 11.6);
    const label = svg('text', { x: lx.toFixed(1), y: ly.toFixed(1), class: 'wheel-label', 'text-anchor': Math.abs(lx - middle) < 4 ? 'middle' : lx > middle ? 'start' : 'end', 'dominant-baseline': 'middle' });
    label.textContent = area.label.split(' ')[0];
    root.append(label);
  });
  if (before) root.append(svg('polygon', { points: shape(before), class: 'wheel-before' }));
  root.append(svg('polygon', { points: shape(scores), class: 'wheel-now' }));
  LIFE_AREAS.forEach((area, index) => { const [x, y] = point(index, scores[area.id] || 0); const dot = svg('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 4, class: 'wheel-dot' }); const tip = svg('title'); tip.textContent = `${area.label}: ${scores[area.id] || '—'} of 10`; dot.append(tip); root.append(dot); });
  return root;
}

function renderWheel(box, now) {
  const today = getDayKey(now);
  const checkins = getState().lifeWheel;
  const latest = checkins[0];
  const before = latest?.date === today ? checkins[1] : latest;
  const scores = Object.fromEntries(LIFE_AREAS.map(area => [area.id, latest?.scores[area.id] || 5]));
  const picture = h('div', { class: 'wheel-box' });
  const redraw = () => picture.replaceChildren(wheelSvg(scores, before?.scores || null));
  const rows = LIFE_AREAS.map(area => {
    const value = h('output', { for: `wheel-${area.id}` }, String(scores[area.id]));
    const slider = h('input', { type: 'range', min: '1', max: '10', step: '1', id: `wheel-${area.id}`, value: String(scores[area.id]), 'aria-valuetext': `${scores[area.id]} of 10` });
    slider.addEventListener('input', () => { scores[area.id] = Number(slider.value); value.textContent = slider.value; slider.setAttribute('aria-valuetext', `${slider.value} of 10`); redraw(); });
    const was = before?.scores[area.id];
    return h('div', { class: 'wheel-row' }, h('label', { for: `wheel-${area.id}` }, area.label), value, h('small', { class: 'wheel-was' }, was ? `was ${was}` : ''), slider);
  });
  const save = h('button', { type: 'button', class: latest ? 'ghost' : '' }, latest?.date === today ? 'Update today’s check-in' : 'Save this check-in');
  save.addEventListener('click', () => {
    update(draft => { draft.lifeWheel = [{ date: today, scores: { ...scores } }, ...draft.lifeWheel.filter(entry => entry.date !== today)].slice(0, 60); });
    const low = LIFE_AREAS.filter(area => scores[area.id] === Math.min(...Object.values(scores))).map(area => area.label.toLowerCase());
    toast(`Saved. Lowest right now: ${low.slice(0, 2).join(' and ')}. One small step there this week?`, { duration: 6000 });
    renderWheel(box, now);
  });
  const legend = before ? h('p', { class: 'wheel-legend' }, h('span', { class: 'wheel-key now', 'aria-hidden': 'true' }), 'Now ', h('span', { class: 'wheel-key before', 'aria-hidden': 'true' }), `Last check-in, ${new Date(`${before.date}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}`) : null;
  redraw();
  box.replaceChildren(
    h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Life wheel'), h('h2', { id: 'life-wheel-title' }, 'How balanced does life feel?'))),
    h('p', { class: 'field-note' }, 'Score each part from 1 (struggling) to 10 (thriving). Check in every month or so and watch the shape change.'),
    // Fewer choices at once: after the first check-in your wheel comes first, and the eight sliders wait behind one line.
    h('div', { class: 'wheel-grid' }, h('div', {}, picture, legend), latest
      ? h('details', { class: 'wheel-more' }, h('summary', {}, latest.date === today ? 'Change today’s scores' : `Check in again (last time: ${new Date(`${latest.date}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' })})`), h('div', { class: 'wheel-rows' }, ...rows, save))
      : h('div', { class: 'wheel-rows' }, ...rows, save)));
}

export function mountYearWord(now = new Date()) {
  const word = document.querySelector('#year-word-box');
  const wheel = document.querySelector('#life-wheel');
  if (word) renderWord(word, now);
  if (wheel) renderWheel(wheel, now);
}
