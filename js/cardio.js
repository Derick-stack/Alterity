// Cardio log (runs, walks, rides…) with pace and personal bests, and a one-rep-max calculator.
// A cardio entry also counts as a workout, so it checks off fitness for the day.
import { getDayKey, getState, recordWorkout, update } from './store.js';
import { $, h, saved, toast } from './ui.js';
import { dayText } from './calendar-utils.js';

const KM_PER_MI = 1.609344;
/** Minutes per km (or mile) → "5:42". */
export function formatPace(minutes, distance) {
  if (!distance || !minutes) return '';
  const pace = minutes / distance;
  const whole = Math.floor(pace);
  const seconds = Math.round((pace - whole) * 60);
  return seconds === 60 ? `${whole + 1}:00` : `${whole}:${String(seconds).padStart(2, '0')}`;
}
export const toKm = (distance, unit) => (unit === 'mi' ? distance * KM_PER_MI : unit === 'm' ? distance / 1000 : distance);
/** Swims read in meters, with pace per 100 m; everything else in km or mi. */
export function describeDistance(log, show) {
  if (!log.distanceKm) return { distance: '', pace: '' };
  if (log.type === 'Swim') return { distance: `${Math.round(log.distanceKm * 1000)} m`, pace: `${formatPace(log.minutes, log.distanceKm * 10)}/100 m` };
  const value = show === 'mi' ? log.distanceKm / KM_PER_MI : log.distanceKm;
  return { distance: `${Math.round(value * 100) / 100} ${show}`, pace: `${formatPace(log.minutes, value)}/${show}` };
}

/** Best (fastest-pace) effort per activity, at a similar distance or longer. */
export function cardioBests(logs) {
  const best = {};
  logs.filter(log => log.distanceKm > 0).forEach(log => {
    const pace = log.minutes / log.distanceKm;
    if (!best[log.type] || pace < best[log.type].pace) best[log.type] = { pace, log };
  });
  return best;
}

/** Epley: weight × (1 + reps / 30). One rep is the weight itself. */
export function oneRepMax(weight, reps) {
  if (!(weight > 0) || !(reps >= 1)) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}
// Roughly how many reps people manage at each share of their max.
export const PERCENT_TABLE = [[95, 2], [90, 3], [85, 5], [80, 7], [75, 9], [70, 11], [65, 13], [60, 16]];

export function mountCardio() {
  const form = $('#cardio-form');
  if (form) {
    const unit = $('#cardio-unit');
    unit.value = getState().workoutPrefs.unit === 'lb' ? 'mi' : 'km';
    $('#cardio-date').value = getDayKey();
    $('#cardio-type').addEventListener('change', event => { if (event.target.value === 'Swim') unit.value = 'm'; else if (unit.value === 'm') unit.value = getState().workoutPrefs.unit === 'lb' ? 'mi' : 'km'; });
    const render = () => {
      const logs = getState().cardioLogs;
      const show = getState().workoutPrefs.unit === 'lb' ? 'mi' : 'km';
      const dist = km => (show === 'mi' ? km / KM_PER_MI : km);
      const bests = cardioBests(logs);
      $('#cardio-summary').textContent = logs.length
        ? `${logs.length} logged · ${Math.round(dist(logs.reduce((sum, log) => sum + (log.distanceKm || 0), 0)) * 10) / 10} ${show} in all${Object.keys(bests).length ? ` · best pace: ${Object.entries(bests).map(([type, { log }]) => `${type} ${describeDistance(log, show).pace}`).join(', ')}` : ''}`
        : 'Log a run, walk or ride. It also counts as your workout for the day.';
      $('#cardio-list').replaceChildren(...logs.slice(0, 12).map(log => {
        const remove = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Delete ${log.type} on ${dayText(log.date)}` }, 'Delete');
        remove.addEventListener('click', () => { update(state => { state.cardioLogs = state.cardioLogs.filter(item => item.id !== log.id); }); render(); toast('Deleted'); });
        const isBest = bests[log.type]?.log.id === log.id;
        const shown = describeDistance(log, show);
        return h('li', { class: 'cardio-item' }, h('span', {}, h('strong', {}, `${log.type}${isBest ? ' ★' : ''}`), ` · ${dayText(log.date)}`), h('span', {}, [shown.distance, `${log.minutes} min`, shown.pace].filter(Boolean).join(' · ')), remove);
      }));
    };
    render();
    form.addEventListener('submit', event => {
      event.preventDefault();
      const minutes = Number($('#cardio-minutes').value);
      const distance = Number($('#cardio-distance').value) || 0;
      if (!(minutes > 0)) { $('#cardio-minutes').focus(); return; }
      const type = $('#cardio-type').value;
      const date = $('#cardio-date').value || getDayKey();
      const distanceKm = Math.round(toKm(distance, unit.value) * 1000) / 1000;
      const before = cardioBests(getState().cardioLogs)[type];
      update(state => { state.cardioLogs = [{ id: `cardio-${crypto.randomUUID()}`, type, distanceKm, minutes, date }, ...state.cardioLogs].slice(0, 500); });
      recordWorkout(`${type}${distance ? ` ${distance} ${unit.value}` : ''}`, Math.round(minutes), date);
      const newBest = distanceKm > 0 && (!before || minutes / distanceKm < before.pace);
      saved(newBest && before ? `New best ${type.toLowerCase()} pace!` : `${type} logged`);
      $('#cardio-minutes').value = ''; $('#cardio-distance').value = '';
      render();
    });
  }
  const orm = $('#orm-form');
  if (orm) orm.addEventListener('submit', event => {
    event.preventDefault();
    const weight = Number($('#orm-weight').value);
    const reps = Math.round(Number($('#orm-reps').value));
    const max = oneRepMax(weight, reps);
    const unit = getState().workoutPrefs.unit;
    const round = value => Math.round(value / (unit === 'lb' ? 5 : 2.5)) * (unit === 'lb' ? 5 : 2.5);
    if (!max) return;
    $('#orm-result').replaceChildren(
      h('p', { class: 'big' }, `Estimated max: ${Math.round(max)} ${unit}`),
      h('table', { class: 'orm-table' }, h('thead', {}, h('tr', {}, h('th', {}, '% of max'), h('th', {}, 'Weight'), h('th', {}, 'About this many reps'))),
        h('tbody', {}, ...PERCENT_TABLE.map(([percent, repGuess]) => h('tr', {}, h('td', {}, `${percent}%`), h('td', {}, `${round(max * percent / 100)} ${unit}`), h('td', {}, String(repGuess)))))));
  });
}
