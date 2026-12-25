import { getDayKey, getState, logHabit, update, useHabitFreeze, subscribe } from '../store.js';
import { habitChain, habitDateKey, habitHistory, isScheduled, lastTwelveWeeks, weekKey } from '../habit-utils.js';
import { celebrate, missedMessage } from '../milestones.js';
import { chargeWord, dailyCompletion, habitMomentum, isStalled } from '../momentum.js';
import { $, $$, h, saved, toast } from '../ui.js';
import { burst, swipeActions } from '../interactions.js';

// One formatter for every day square: toLocaleDateString builds a new one per call, which made a tap
// take over a second for someone with a year of habits on a slow phone.
const MEDIUM_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const mediumDate = date => MEDIUM_DATE.format(date);

const PRESETS = ['10-min walk', 'Stretch', 'Read 1 chapter', 'No phone 30m before bed', 'Pray 5 minutes', 'Drink 8 glasses of water', 'Journal 3 lines', 'In bed by 10:30'];
const AUDIT_KEY = 'alterity-audit-snooze';
const readSnoozes = () => { try { return JSON.parse(localStorage.getItem(AUDIT_KEY) || '{}') || {}; } catch { return {}; } };
const snooze = id => { const all = readSnoozes(); all[id] = Date.now() + 7 * 86400000; localStorage.setItem(AUDIT_KEY, JSON.stringify(all)); };
const weekdays = [['Sun', 0], ['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6]];

export function initHabits() {
  let justChecked = '';
  const checkMark = fresh => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `check-draw${fresh ? ' is-fresh' : ''}`);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
    svg.append(path);
    return svg;
  };
  let editingId = '';
  // 0 = today, 1 = yesterday. Catching up is limited to yesterday so the record stays honest.
  let dayOffset = 0;
  $$('[data-log-day]').forEach(button => button.addEventListener('click', () => {
    dayOffset = Number(button.dataset.logDay);
    $$('[data-log-day]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    $('#habit-day-note').textContent = dayOffset ? `Logging for yesterday, ${logDate().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}.` : 'Forgot to log last night? Switch to Yesterday to catch up.';
    render();
  }));
  const logDate = () => { const date = new Date(); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() - dayOffset); return date; };
  const form = $('#habit-definition-form');
  const schedule = $('#habit-schedule');
  const weekdayOptions = $('#habit-weekday-options');
  weekdays.forEach(([label, day]) => weekdayOptions.append(h('label', { class: 'choice' }, h('input', { type: 'checkbox', name: 'habit-day', value: day }), h('span', {}, label))));
  schedule.addEventListener('change', renderScheduleFields);
  form.addEventListener('submit', saveDefinition);
  $('#habit-cancel-edit').addEventListener('click', resetForm);
  $('#use-habit-freeze').addEventListener('click', freezeToday);
  $('#heatmap-habit').addEventListener('change', renderHeatmap);
  $('#freeze-habit').addEventListener('change', render);
  renderScheduleFields();
  render();
  subscribe(render);

  function renderScheduleFields() {
    $('#habit-weekdays').hidden = schedule.value !== 'weekdays';
    $('#habit-weekly-target').hidden = schedule.value !== 'weekly';
  }

  function saveDefinition(event) {
    event.preventDefault();
    const title = $('#habit-title').value.trim();
    const type = schedule.value;
    const days = $$('input[name="habit-day"]:checked', weekdayOptions).map(input => Number(input.value));
    if (!title) return;
    if (type === 'weekdays' && !days.length) { $('#habit-form-status').textContent = 'Choose at least one weekday.'; return; }
    const scheduleData = { type, days: type === 'weekdays' ? days : [], target: type === 'weekly' ? Number($('#habit-target').value) : 3, floor: $('#habit-floor').value.trim(), goal: $('#habit-goal').value };
    if (editingId) {
      update(state => {
        const habit = state.habitDefinitions.find(item => item.id === editingId);
        if (habit) { habit.title = title; habit.schedule = scheduleData; }
      });
      toast('Habit updated.');
    } else {
      update(state => {
        state.habitDefinitions.push({ id: `habit-${crypto.randomUUID()}`, title, schedule: scheduleData, archived: false, order: state.habitDefinitions.length });
        state.firstWeek.habitAdded = true;
      });
      saved('Habit added.');
    }
    resetForm();
  }

  function renderPresets(state) {
    const active = new Set(state.habitDefinitions.filter(habit => !habit.archived).map(habit => habit.title.trim().toLowerCase()));
    const left = PRESETS.filter(title => !active.has(title.toLowerCase()));
    $('#habit-quick-add').hidden = !left.length;
    $('#habit-presets').replaceChildren(...left.map(title => {
      const chip = h('button', { type: 'button', class: 'starter-chip', 'aria-label': `Add habit: ${title}` }, h('span', { 'aria-hidden': 'true' }, '+ '), title);
      chip.addEventListener('click', () => addPreset(title));
      return chip;
    }));
  }

  function addPreset(title) {
    const archived = getState().habitDefinitions.find(habit => habit.archived && habit.title.trim().toLowerCase() === title.toLowerCase());
    const id = archived?.id || `habit-${crypto.randomUUID()}`;
    update(state => {
      if (archived) { const item = state.habitDefinitions.find(habit => habit.id === id); item.archived = false; item.order = state.habitDefinitions.length; }
      else state.habitDefinitions.push({ id, title, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: state.habitDefinitions.length });
      state.firstWeek.habitAdded = true;
    });
    saved(`“${title}” added as a daily habit.`, { actionLabel: 'Undo', duration: 6000, onAction: () => update(state => {
      if (archived) { const item = state.habitDefinitions.find(habit => habit.id === id); if (item) item.archived = true; }
      else state.habitDefinitions = state.habitDefinitions.filter(habit => habit.id !== id);
    }) });
    // Keep keyboard users in the chip row after the tapped chip disappears.
    ($('#habit-presets .starter-chip') || $('#habit-title')).focus();
  }

  function resetForm() {
    editingId = '';
    form.reset();
    schedule.value = 'daily';
    $('#habit-target').value = '3';
    $('#habit-form-heading').textContent = 'Add a habit';
    $('#habit-save').textContent = 'Add habit';
    $('#habit-cancel-edit').hidden = true;
    $('#habit-form-status').textContent = '';
    renderScheduleFields();
  }

  function editHabit(habit) {
    editingId = habit.id;
    $('#habit-title').value = habit.title;
    schedule.value = habit.schedule.type;
    $('#habit-target').value = String(habit.schedule.target || 3);
    $('#habit-floor').value = habit.schedule.floor || '';
    $('#habit-goal').value = habit.schedule.goal || '';
    $$('input[name="habit-day"]', weekdayOptions).forEach(input => { input.checked = habit.schedule.days.includes(Number(input.value)); });
    $('#habit-form-heading').textContent = 'Edit habit';
    $('#habit-save').textContent = 'Save changes';
    $('#habit-cancel-edit').hidden = false;
    renderScheduleFields();
    $('#habit-title').focus();
  }

  function render() {
    const state = getState();
    const active = state.habitDefinitions.filter(habit => !habit.archived).sort((a, b) => a.order - b.order);
    const archived = state.habitDefinitions.filter(habit => habit.archived).sort((a, b) => a.order - b.order);
    const today = getDayKey();
    const date = logDate();
    const logKey = getDayKey(date);
    const dayWord = dayOffset ? 'yesterday' : 'today';
    const logs = state.habitLogs;
    renderPresets(state);
    const list = $('#habit-list');
    list.replaceChildren();
    $('#habit-empty').hidden = active.length > 0;
    // A freeze protects one missed day a week, so one slip doesn't break a chain. Say what it is.
    $('#habit-freeze-summary').textContent = state.habitFreezeWeeks[weekKey(new Date())] ? 'Weekly freeze used: this week’s one missed day was covered.' : 'Weekly freeze ready: one missed day this week won’t break your chains.';

    active.forEach((habit, index) => {
      const entry = logs[logKey]?.[habit.id];
      const due = isScheduled(habit, date, logs);
      const chain = habitChain(habit, logs);
      const { total, best } = habitHistory(habit, logs);
      // Lifetime totals sit beside the chain, so a missed day never makes the record look empty.
      const record = chain ? `${chain}-day chain${best > chain ? ` (best ${best})` : ''}` : total ? `Fresh start · best ${best}` : 'New habit';
      const title = h('div', { class: 'habit-title-row' }, h('div', {}, h('h3', {}, habit.title), h('p', { class: 'field-note' }, `${scheduleLabel(habit.schedule)} · ${record}${total ? ` · ${total} done` : ''}${due ? ` · due ${dayWord}` : habit.schedule.type === 'weekly' ? ' · weekly target met' : ` · not scheduled ${dayWord}`}`)));
      const momentum = habitMomentum(habit, logs, state.floorLogs, date);
      const trend = momentum.trend > 0 ? ` · up ${momentum.trend} this week` : momentum.trend < 0 ? ` · down ${-momentum.trend} this week` : '';
      const meter = h('div', { class: 'momentum', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(momentum.charge), 'aria-label': `${habit.title} momentum`, 'aria-valuetext': `${momentum.charge} of 100, ${chargeWord(momentum.charge)}` },
        h('span', { class: 'momentum-track', 'aria-hidden': 'true' }, h('span', { class: 'momentum-fill', style: `width:${momentum.charge}%` })),
        h('span', { class: 'momentum-label', 'aria-hidden': 'true' }, momentum.charge || total ? `Momentum ${momentum.charge} · ${chargeWord(momentum.charge)}${trend}` : 'Tap Yes when you do it. Momentum builds from there.'));
      const isFloor = Boolean(state.floorLogs[logKey]?.[habit.id]);
      const statusButtons = h('div', { class: 'habit-status-controls', role: 'group', 'aria-label': `Log ${habit.title} for ${dayWord}` });
      [['yes', 'Yes'], ['no', 'No'], ['skip', 'Skip']].forEach(([value, label]) => {
        const pressed = entry?.status === value && !(value === 'yes' && isFloor);
        // Yes gets a checkmark that draws itself, only right after you tap it (not on every re-render).
        const check = value === 'yes' && pressed ? checkMark(justChecked === `${habit.id}:${logKey}`) : null;
        const button = h('button', { type: 'button', class: 'ghost habit-status', 'aria-pressed': String(pressed) }, ...[check, label].filter(Boolean));
        button.addEventListener('click', () => {
          justChecked = value === 'yes' ? `${habit.id}:${logKey}` : '';
          logHabit(habit.id, value, entry?.note || '', logKey);
          const when = dayOffset ? ' for yesterday' : '';
          if (value === 'yes') { burst(button); if (!celebrate(habit.id)) saved(`${habit.title} done${when}. Chain +1.`); }
          else toast(value === 'no' ? missedMessage(habit.id) : `${habit.title} skipped${when}. Chain kept.`, { duration: 5000 });
        });
        statusButtons.append(button);
      });
      if (habit.schedule.floor) {
        const floor = h('button', { type: 'button', class: 'ghost habit-status habit-floor', 'aria-pressed': String(isFloor), title: habit.schedule.floor }, 'Floor rep');
        floor.addEventListener('click', () => {
          logHabit(habit.id, 'yes', entry?.note || '', logKey, { floor: true });
          saved(`Floor rep logged: ${habit.schedule.floor}. Momentum held.`);
        });
        statusButtons.append(floor);
      }
      const noteForm = h('form', { class: 'habit-note-form' });
      const note = h('input', { type: 'text', maxlength: '500', value: entry?.note || '', placeholder: 'A few words on how it went', 'aria-label': `Note for ${habit.title}` });
      noteForm.append(note, h('button', { type: 'submit', class: 'ghost' }, 'Save note'));
      noteForm.addEventListener('submit', event => {
        event.preventDefault();
        if (!entry?.status) {
          toast(`Choose Yes, No or Skip for ${dayWord} first, then save your note.`);
          statusButtons.querySelector('button')?.focus();
          return;
        }
        logHabit(habit.id, entry.status, note.value, logKey);
        saved('Habit note saved.');
      });
      const actions = h('div', { class: 'habit-actions' });
      const up = h('button', { type: 'button', class: 'ghost', disabled: index === 0, 'aria-label': `Move ${habit.title} up` }, 'Move up');
      const down = h('button', { type: 'button', class: 'ghost', disabled: index === active.length - 1, 'aria-label': `Move ${habit.title} down` }, 'Move down');
      const edit = h('button', { type: 'button', class: 'ghost' }, 'Edit');
      const archive = h('button', { type: 'button', class: 'ghost' }, 'Archive');
      up.addEventListener('click', () => reorder(habit.id, -1));
      down.addEventListener('click', () => reorder(habit.id, 1));
      edit.addEventListener('click', () => editHabit(habit));
      archive.addEventListener('click', () => archiveHabit(habit));
      actions.append(up, down, edit, archive);
      const goal = habit.schedule.goal ? [...state.goals, ...state.vision].find(item => item.id === habit.schedule.goal) : null;
      const goalLine = goal ? h('p', { class: 'field-note habit-goal-link' }, `Moves: ${goal.title}`) : null;
      const floorLine = habit.schedule.floor ? h('p', { class: 'field-note' }, `Floor rep: ${habit.schedule.floor}`) : null;
      // Notes and editing live behind one toggle so each card is a single row of Yes / No / Skip.
      const more = h('details', { class: 'habit-more', ...(entry?.note ? { open: '' } : {}) },
        h('summary', { 'aria-label': `Note and options for ${habit.title}` }, entry?.note ? 'Note & options' : '⋯ Note & options'), noteForm, actions);
      const row = h('li', { class: `habit-item${due ? '' : ' is-rest-day'}` }, title, meter, goalLine, floorLine, statusButtons, more);
      list.append(row);
      // Swipe a habit right for Yes, left for Skip.
      const [yesButton, , skipButton] = statusButtons.querySelectorAll('.habit-status');
      swipeActions(row, { right: { label: '✓ Yes', run: () => yesButton.click() }, left: { label: 'Skip', run: () => skipButton.click() } });
    });

    renderAudit(active, logs);
    renderMomentum(active, logs);
    const goalSelect = $('#habit-goal');
    const chosenGoal = goalSelect.value;
    goalSelect.replaceChildren(h('option', { value: '' }, 'No goal'), ...state.goals.filter(item => !item.done && item.id).map(item => h('option', { value: item.id }, item.title)), ...state.vision.filter(item => item.committed && !item.done).map(item => h('option', { value: item.id }, `Vision: ${item.title}`)));
    if ([...goalSelect.options].some(option => option.value === chosenGoal)) goalSelect.value = chosenGoal;

    const archiveList = $('#archived-habits');
    archiveList.replaceChildren();
    if (!archived.length) archiveList.append(h('li', { class: 'empty' }, 'No archived habits.'));
    archived.forEach(habit => {
      const restore = h('button', { type: 'button', class: 'ghost' }, 'Restore');
      restore.addEventListener('click', () => { update(state => { const item = state.habitDefinitions.find(entry => entry.id === habit.id); if (item) item.archived = false; }); toast('Habit restored.'); });
      archiveList.append(h('li', {}, h('span', {}, habit.title), restore));
    });

    const freezeSelect = $('#freeze-habit');
    const selectedFreezeHabit = freezeSelect.value;
    freezeSelect.replaceChildren(...(active.length ? active.map(habit => h('option', { value: habit.id }, habit.title)) : [h('option', { value: '', disabled: true }, 'No active habits') ]));
    if (active.some(habit => habit.id === selectedFreezeHabit)) freezeSelect.value = selectedFreezeHabit;
    const selectedHabit = active.find(habit => habit.id === freezeSelect.value);
    const freezeUsed = Boolean(state.habitFreezeWeeks[weekKey(new Date())]);
    const freezeLog = selectedHabit ? logs[today]?.[selectedHabit.id] : null;
    const freezeDue = selectedHabit && isScheduled(selectedHabit, new Date(), logs);
    $('#use-habit-freeze').disabled = freezeUsed || !freezeDue || freezeLog?.status === 'yes' || Boolean(freezeLog?.freeze);
    $('#freeze-status').textContent = freezeUsed ? 'This week’s freeze has been used.' : !freezeDue ? 'Choose a habit due today.' : 'Available once during the current week.';
    const heatmapSelect = $('#heatmap-habit');
    const priorId = heatmapSelect.value;
    heatmapSelect.replaceChildren(...(active.length ? active.map(habit => h('option', { value: habit.id }, habit.title)) : [h('option', { value: '', disabled: true }, 'Add a habit to see its heatmap') ]));
    if (active.some(habit => habit.id === priorId)) heatmapSelect.value = priorId;
    renderHeatmap();
  }

  // Friction audit: a habit that stalled all week gets one question instead of another reminder.
  function renderAudit(active, logs) {
    const box = $('#habit-audit');
    const snoozes = readSnoozes();
    const stalled = active.find(habit => !(snoozes[habit.id] > Date.now()) && isStalled(habit, logs));
    if (!stalled) { box.replaceChildren(); return; }
    const choice = (label, run) => { const button = h('button', { type: 'button', class: 'ghost' }, label); button.addEventListener('click', run); return button; };
    box.replaceChildren(h('div', { class: 'card habit-audit-card', role: 'group', 'aria-label': `Check-in on ${stalled.title}` },
      h('p', { class: 'eyebrow' }, 'Quick check-in'),
      h('h3', {}, `“${stalled.title}” has stalled this week. What's in the way?`),
      h('p', { class: 'field-note' }, 'No guilt. Usually the habit needs a different shape, not more willpower.'),
      h('div', { class: 'routine-actions' },
        choice('It\'s too big', () => { snooze(stalled.id); editHabit(stalled); $('#habit-floor').focus(); toast('Set a floor rep: the smallest version that still counts.', { duration: 6000 }); }),
        choice('Wrong time or days', () => { snooze(stalled.id); editHabit(stalled); $('#habit-schedule').focus(); toast('Pick days that fit your week.', { duration: 5000 }); }),
        choice('Not a priority now', () => { snooze(stalled.id); archiveHabit(stalled); }),
        choice('Ask me later', () => { snooze(stalled.id); render(); }))));
  }

  // All habits together: a 12-week grid of how much of each day got done, and a 14-day moving average.
  function renderMomentum(active, logs) {
    const rows = dailyCompletion(active, logs);
    const grid = $('#momentum-grid');
    const first = rows.findIndex(row => row.date.getDay() === 1);
    const shown = rows.slice(first < 0 ? 0 : first);
    grid.replaceChildren(...shown.map(row => {
      const level = row.share === null ? 'empty' : row.share === 0 ? '0' : row.share < 0.34 ? '1' : row.share < 0.67 ? '2' : row.share < 1 ? '3' : '4';
      const label = `${mediumDate(row.date)}: ${row.due ? `${row.done} of ${row.due} done` : 'nothing due'}`;
      return h('span', { class: `heat-day momentum-${level}`, role: 'img', title: label, 'aria-label': label });
    }));
    $('#momentum-grid-days').replaceChildren(...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => h('span', {}, day)));
    const points = rows.map((row, index) => [index, row.average]).filter(([, value]) => value !== null);
    const chart = $('#momentum-chart');
    const latest = points.at(-1)?.[1];
    const twoWeeksAgo = rows.at(-15)?.average;
    $('#momentum-summary').textContent = latest === undefined ? 'Log a few days to see your trend.' : `14-day average: ${Math.round(latest * 100)}%${twoWeeksAgo !== null && twoWeeksAgo !== undefined ? ` (${latest >= twoWeeksAgo ? 'up' : 'down'} from ${Math.round(twoWeeksAgo * 100)}% two weeks ago)` : ''}`;
    if (points.length < 2) { chart.replaceChildren(); return; }
    const width = 320;
    const height = 80;
    const x = index => (index / (rows.length - 1)) * (width - 8) + 4;
    const y = value => height - 6 - value * (height - 12);
    const path = points.map(([index, value], at) => `${at ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `14-day average over twelve weeks, now ${Math.round(latest * 100)}%`);
    svg.setAttribute('class', 'momentum-line');
    [0, 0.5, 1].forEach(level => {
      const line = document.createElementNS(svgNS, 'line');
      Object.entries({ x1: 4, x2: width - 4, y1: y(level), y2: y(level), class: 'momentum-grid-line' }).forEach(([key, value]) => line.setAttribute(key, value));
      svg.append(line);
    });
    const trace = document.createElementNS(svgNS, 'path');
    trace.setAttribute('d', path);
    trace.setAttribute('class', 'momentum-trace');
    const [lastIndex, lastValue] = points.at(-1);
    const dot = document.createElementNS(svgNS, 'circle');
    Object.entries({ cx: x(lastIndex), cy: y(lastValue), r: 4, class: 'momentum-dot' }).forEach(([key, value]) => dot.setAttribute(key, value));
    svg.append(trace, dot);
    chart.replaceChildren(svg);
  }

  function reorder(id, delta) {
    const active = getState().habitDefinitions.filter(habit => !habit.archived).sort((a, b) => a.order - b.order);
    const index = active.findIndex(habit => habit.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= active.length) return;
    [active[index], active[target]] = [active[target], active[index]];
    update(state => active.forEach((habit, order) => { const item = state.habitDefinitions.find(entry => entry.id === habit.id); item.order = order; }));
    toast('Habit order saved.');
  }

  function archiveHabit(habit) {
    update(state => { const item = state.habitDefinitions.find(entry => entry.id === habit.id); if (item) item.archived = true; });
    toast('Habit archived.', { actionLabel: 'Undo', duration: 5000, onAction: () => update(state => { const item = state.habitDefinitions.find(entry => entry.id === habit.id); if (item) item.archived = false; }) });
  }

  function freezeToday() {
    const id = $('#freeze-habit').value;
    if (!id) return;
    if (!useHabitFreeze(id)) { $('#freeze-status').textContent = 'The weekly freeze is unavailable or this habit is already complete today.'; return; }
    toast('Weekly freeze used. Your chain is protected.');
  }

  function renderHeatmap() {
    const id = $('#heatmap-habit').value;
    const container = $('#habit-heatmap');
    container.replaceChildren();
    if (!id) return;
    const logs = getState().habitLogs;
    const dates = lastTwelveWeeks();
    dates.forEach(date => {
      const key = habitDateKey(date);
      const entry = logs[key]?.[id];
      const symbols = { yes: 'Y', no: 'N', skip: 'S' };
      const words = { yes: 'Done', no: 'Missed', skip: 'Skipped' };
      const label = `${mediumDate(date)}: ${words[entry?.status] || 'Not logged'}`;
      // role="img" makes screen readers announce the label; a plain span's aria-label is ignored.
      container.append(h('span', { class: `heat-day heat-${entry?.status || 'empty'}`, role: 'img', title: label, 'aria-label': label }, h('span', { 'aria-hidden': 'true' }, symbols[entry?.status] || '·')));
    });
    // Week rows start on Monday; label the columns and each row's start date.
    $('#habit-heatmap-days')?.replaceChildren(...['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => h('span', {}, day)));
  }
}

function scheduleLabel(schedule) {
  if (schedule.type === 'weekdays') return (schedule.days || []).map(day => weekdays.find(item => item[1] === day)?.[0]).join(', ') || 'Choose days';
  if (schedule.type === 'weekly') return `${schedule.target} times per week`;
  return 'Daily';
}
