// "Your day at a glance": every part of today on one screen. What's next, how much is done, the Daily Three,
// today's calendar by morning, afternoon and evening, to-dos, habits, water, sleep, focus, your one line and
// your word of the year. Habits, water and to-dos can be checked off right here.
import { occursOn } from './calendar-utils.js';
const clock = time => new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
import { AREA_INFO, isDone } from './daily-three.js';
import { dayPercent } from './day-percent.js';
import { isScheduled } from './habit-utils.js';
import { lineDays } from './one-line.js';
import { hoursText } from './sleep.js';
import { getDayKey, getState, setHabit, setWater, subscribe, update } from './store.js';
import { h } from './ui.js';
import { tick } from './haptics.js';
import { wordYear } from './year-word.js';

const DAY = 864e5;
const minutesOf = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const tile = (title, href, ...body) => h('section', { class: 'glance-tile' }, h('div', { class: 'glance-head' }, h('h3', {}, title), href ? h('a', { href, class: 'link-btn' }, 'Open') : null), ...body);

/** Plain numbers for the screen (also tested on their own). */
export function glanceData(state = getState(), now = new Date()) {
  const day = getDayKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const events = (state.calendarEvents || []).filter(event => occursOn(event, now)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const next = events.find(event => event.time && minutesOf(event.time) >= nowMinutes);
  const part = event => (!event.time ? 'allDay' : minutesOf(event.time) < 720 ? 'morning' : minutesOf(event.time) < 1020 ? 'afternoon' : 'evening');
  const plan = { allDay: [], morning: [], afternoon: [], evening: [] };
  events.forEach(event => plan[part(event)].push({ title: event.title, time: event.time || '', past: !!event.time && minutesOf(event.time) + 30 < nowMinutes }));
  const habits = (state.habitDefinitions || []).filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs)).map(habit => ({ id: habit.id, title: habit.title, done: state.habitLogs?.[day]?.[habit.id]?.status === 'yes' }));
  const yearEnd = new Date(now.getFullYear() + 1, 0, 1);
  return {
    day, next: next ? { title: next.title, time: next.time, inMinutes: minutesOf(next.time) - nowMinutes } : null,
    percent: dayPercent(state, now).percent, plan, habits,
    three: (state.dailyPicks || []).map(area => ({ area, label: AREA_INFO[area]?.label || area, done: isDone(area, state, day) })),
    todos: (state.focusTasks || []).filter(task => !task.done).slice(0, 6).map(task => ({ id: task.id, title: task.title })),
    water: Number(state.water?.[day]) || 0,
    sleep: Number(state.sleepLogs?.[day]) || 0,
    focusMinutes: (state.focusSessions || []).filter(session => session.date === day).reduce((sum, session) => sum + (session.focusMinutes || 0), 0),
    line: lineDays(state, now).mine?.text || '',
    word: state.yearWord?.year === wordYear(now) ? state.yearWord.word : '',
    daysLeft: Math.ceil((yearEnd - now) / DAY), nextYear: yearEnd.getFullYear()
  };
}

const inText = minutes => (minutes < 1 ? 'now' : minutes < 60 ? `in ${minutes} min` : `in ${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ''}`.trim());

function body(now) {
  const data = glanceData(getState(), now);
  const check = (label, done, onChange) => { const box = h('input', { type: 'checkbox', 'data-key': `check-${label}`, ...(done ? { checked: '' } : {}) }); box.addEventListener('change', () => { if (box.checked) tick(); onChange(box.checked); }); return h('label', { class: `glance-check${done ? ' is-done' : ''}` }, box, h('span', {}, label)); };
  const planRows = [['allDay', 'All day'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening']].filter(([key]) => data.plan[key].length).map(([key, label]) =>
    h('div', { class: 'glance-part' }, h('p', { class: 'eyebrow' }, label), h('ul', {}, ...data.plan[key].map(item => h('li', { class: item.past ? 'is-past' : '' }, item.time ? h('small', {}, clock(item.time)) : null, h('span', {}, item.title))))));
  const minus = h('button', { type: 'button', class: 'ghost small', 'data-key': 'water-minus', 'aria-label': 'One less glass' }, '−');
  const plus = h('button', { type: 'button', class: 'ghost small', 'data-haptic': '', 'data-key': 'water-plus', 'aria-label': 'One more glass' }, '+');
  minus.addEventListener('click', () => setWater(Math.max(0, data.water - 1)));
  plus.addEventListener('click', () => { tick(); setWater(Math.min(99, data.water + 1)); });
  return [
    h('div', { class: 'glance-top' },
      h('div', {}, h('p', { class: 'eyebrow' }, now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })),
        h('p', { class: 'glance-next' }, data.next ? `Next: ${data.next.title} at ${clock(data.next.time)}, ${inText(data.next.inMinutes)}` : 'Nothing else on the calendar today.'),
        h('p', { class: 'field-note' }, `${data.daysLeft} ${data.daysLeft === 1 ? 'day' : 'days'} until ${data.nextYear}${data.word ? ` · Your word: ${data.word}` : ''}`)),
      h('div', { class: 'glance-percent', role: 'img', 'aria-label': `${data.percent}% of today done` }, h('strong', {}, `${data.percent}%`), h('small', {}, 'of today'))),
    h('div', { class: 'glance-grid' },
      tile('Daily Three', 'index.html#today', h('ul', { class: 'glance-list' }, ...data.three.map(item => h('li', { class: item.done ? 'is-done' : '' }, h('span', { 'aria-hidden': 'true' }, item.done ? '✓' : '○'), h('span', {}, item.label, item.done ? h('span', { class: 'sr' }, ', done') : null))))),
      tile('Today’s plan', 'calendar.html', ...(planRows.length ? planRows : [h('p', { class: 'field-note' }, 'Nothing planned. Add “lunch with Sam at 1” in Ask Meridian.')])),
      tile('To-do', 'focus.html#timer', ...(data.todos.length ? data.todos.map(task => check(task.title, false, done => update(draft => { const item = draft.focusTasks.find(entry => entry.id === task.id); if (item) item.done = done; }))) : [h('p', { class: 'field-note' }, 'All clear.')])),
      tile('Habits', 'habits.html', ...(data.habits.length ? data.habits.map(habit => check(habit.title, habit.done, done => setHabit(habit.id, done))) : [h('p', { class: 'field-note' }, 'No habits for today.')])),
      tile('Water', 'progress.html#water', h('div', { class: 'glance-water' }, minus, h('strong', {}, `${data.water}`), h('span', {}, 'of 8 glasses'), plus)),
      tile('Sleep', 'progress.html#sleep', h('p', { class: 'glance-big' }, data.sleep ? hoursText(data.sleep) : '—'), h('small', { class: 'field-note' }, data.sleep ? 'last night' : 'Say “I slept 7 hours” to Meridian')),
      tile('Focus', 'focus.html', h('p', { class: 'glance-big' }, `${data.focusMinutes} min`), h('small', { class: 'field-note' }, 'focused today')),
      tile('One line', 'journal.html#one-line', h('p', { class: data.line ? 'glance-line' : 'field-note' }, data.line || 'Not written yet.')))
  ];
}

export function openGlance(now = () => new Date()) {
  const close = h('button', { type: 'button', class: 'ghost glance-close' }, 'Close');
  const content = h('div', { class: 'glance-body' });
  const dialog = h('dialog', { class: 'dialog glance', 'aria-labelledby': 'glance-title' }, h('div', { class: 'glance-bar' }, h('h2', { id: 'glance-title' }, 'Your day at a glance'), close), content);
  const draw = () => {
    const key = document.activeElement?.dataset?.key;
    content.replaceChildren(...body(now()));
    if (key) [...content.querySelectorAll('[data-key]')].find(node => node.dataset.key === key)?.focus();
  };
  const stop = subscribe(() => { if (dialog.open) draw(); });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { if (typeof stop === 'function') stop(); dialog.remove(); }, { once: true });
  draw();
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}
