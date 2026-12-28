// Sleep: hours per night, logged on the morning you wake up. Kept with your data (and synced if you're signed
// in), shown on Progress and asked about on Today in the morning. It's health data: never sent to an AI.
import { getDayKey, getState, update } from './store.js';
import { h } from './ui.js';
import { tick } from './haptics.js';

const DAY = 864e5;
const keyOf = (now, back = 0) => getDayKey(new Date(now.getTime() - back * DAY));
export const hoursText = hours => { const whole = Math.floor(hours); const minutes = Math.round((hours - whole) * 60); return minutes ? `${whole}h ${minutes}m` : `${whole}h`; };

export function logSleep(hours, day = getDayKey()) {
  const value = Math.round(Number(hours) * 4) / 4;
  if (!(value > 0 && value <= 24)) return false;
  const before = getState().sleepLogs[day];
  update(draft => { draft.sleepLogs = { ...draft.sleepLogs, [day]: value }; });
  return () => update(draft => { const next = { ...draft.sleepLogs }; if (before) next[day] = before; else delete next[day]; draft.sleepLogs = next; });
}

/** The last 7 nights, oldest first, and the average of the nights logged. */
export function sleepWeek(state = getState(), now = new Date()) {
  const nights = Array.from({ length: 7 }, (_, index) => { const day = keyOf(now, 6 - index); return { day, hours: Number(state.sleepLogs?.[day]) || 0 }; });
  const logged = nights.filter(night => night.hours);
  return { nights, average: logged.length ? Math.round(logged.reduce((sum, night) => sum + night.hours, 0) / logged.length * 10) / 10 : 0, count: logged.length };
}

/** "6 hours", "7.5 hrs", "8h 30m", "7 and a half hours": hours, or NaN. */
export function readHours(text) {
  const said = String(text || '').toLowerCase();
  const both = /(\d{1,2})\s*(?:h|hrs?|hours?)\s*(?:and\s*)?(\d{1,2})\s*(?:m|mins?|minutes?)\b/.exec(said);
  if (both) return Number(both[1]) + Number(both[2]) / 60;
  const half = /(\d{1,2})\s*(?:and a half|½)\s*(?:h|hrs?|hours?)?/.exec(said);
  if (half) return Number(half[1]) + 0.5;
  const plain = /(\d{1,2}(?:\.\d{1,2})?)\s*(?:h|hrs?|hours?)\b/.exec(said) || /^(\d{1,2}(?:\.\d{1,2})?)$/.exec(said.trim());
  return plain ? Number(plain[1]) : NaN;
}

const WEEKDAY = day => new Date(`${day}T12:00`).toLocaleDateString([], { weekday: 'short' });

/** The Progress page's sleep card: last night, the week's average, 7 small columns, and a way to log. */
export function renderSleepCard(box, now = new Date()) {
  const draw = () => {
    const state = getState();
    const today = getDayKey(now);
    const last = Number(state.sleepLogs[today]) || 0;
    const { nights, average, count } = sleepWeek(state, now);
    const top = Math.max(10, ...nights.map(night => night.hours));
    const columns = h('div', { class: 'sleep-bars', role: 'list', 'aria-label': 'Sleep, last 7 nights' }, ...nights.map(night => h('div', { class: 'sleep-col', role: 'listitem', tabindex: '0', title: `${WEEKDAY(night.day)}: ${night.hours ? hoursText(night.hours) : 'not logged'}`, 'aria-label': `${WEEKDAY(night.day)}: ${night.hours ? hoursText(night.hours) : 'not logged'}` },
      h('span', { class: `sleep-bar${night.hours ? '' : ' is-empty'}`, style: `height:${night.hours ? Math.max(6, night.hours / top * 100) : 4}%` }),
      h('small', { 'aria-hidden': 'true' }, WEEKDAY(night.day).slice(0, 2)))));
    const input = h('input', { type: 'number', min: '0.5', max: '24', step: '0.25', inputmode: 'decimal', id: 'sleep-hours', value: last ? String(last) : '', placeholder: '7.5', 'aria-describedby': 'sleep-help' });
    const form = h('form', { class: 'row sleep-form' }, h('label', { for: 'sleep-hours' }, last ? 'Last night (fix it)' : 'Hours last night'), input, h('button', { class: 'ghost small' }, last ? 'Update' : 'Save'));
    form.addEventListener('submit', event => { event.preventDefault(); if (logSleep(input.value, today)) draw(); else input.focus(); });
    box.replaceChildren(
      h('h2', {}, 'Sleep'),
      h('div', { class: 'sleep-stats' },
        h('p', {}, h('strong', {}, last ? hoursText(last) : '—'), h('span', {}, 'last night')),
        h('p', {}, h('strong', {}, average ? hoursText(average) : '—'), h('span', {}, count ? `average, ${count} of 7 nights` : 'average this week'))),
      // No empty charts: until a night is logged, a sentence says what will be here.
      count ? columns : h('p', { class: 'empty sleep-empty' }, 'Log a night and your week of sleep shows here.'), form,
      h('p', { class: 'field-note', id: 'sleep-help' }, 'Most teens need 8 to 10 hours; adults 7 to 9. You can also tell Meridian “I slept 7 hours”.'));
  };
  draw();
}

/** The question on Today in the morning, until you answer it. */
export function sleepQuestion(onDone) {
  const today = getDayKey();
  if (getState().sleepLogs[today]) return null;
  const pick = hours => { tick(); logSleep(hours, today); onDone?.(hours); };
  const other = h('input', { type: 'number', min: '0.5', max: '24', step: '0.25', inputmode: 'decimal', 'aria-label': 'Other number of hours', placeholder: 'Other', class: 'sleep-other' });
  other.addEventListener('change', () => { if (Number(other.value) > 0) pick(other.value); });
  return h('div', { class: 'sleep-ask' }, h('span', {}, 'How long did you sleep?'), ...[6, 7, 8, 9].map(hours => { const button = h('button', { type: 'button', class: 'ghost small', 'data-haptic': '' }, `${hours}h`); button.addEventListener('click', () => pick(hours)); return button; }), other);
}
