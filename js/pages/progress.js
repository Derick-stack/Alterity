import { getDayKey, getState, setWater, subscribe, update } from '../store.js';
import { isScheduled, mondayOf } from '../habit-utils.js';
import { columnChart, lineChart } from '../charts.js';
import { doneCount } from '../daily-three.js';
import { $, activeDayCount, emptyState, h, saved, toast } from '../ui.js';

export function initProgress() {
  $('#wPlus').addEventListener('click', () => {
    const next = Math.min(99, (getState().water[getDayKey()] || 0) + 1);
    setWater(next);
    toast(`${next} of 8 glasses logged.`);
    renderWater();
  });
  $('#wMinus').addEventListener('click', () => {
    const next = Math.max(0, (getState().water[getDayKey()] || 0) - 1);
    setWater(next);
    toast(`${next} of 8 glasses logged.`);
    renderWater();
  });

  $('#journalForm').addEventListener('submit', event => {
    event.preventDefault();
    const input = $('#journalIn');
    const text = input.value.trim();
    if (!text) return;
    update(state => {
      state.journal.unshift({ id: `journal-${crypto.randomUUID()}`, date: getDayKey(), text });
      state.firstWeek.journalWritten = true;
    });
    input.value = '';
    saved('Reflection saved.');
    renderJournal();
  });
  const prompts = ['What moved you closer to your goals today?', 'What challenged you today, and how did you respond?', 'What are you grateful for today?', 'What habit do you want to strengthen tomorrow?'];
  let promptIndex = 0;
  const renderPrompt = () => { $('#prompt').textContent = prompts[promptIndex % prompts.length]; };
  $('#newPrompt').addEventListener('click', () => { promptIndex += 1; renderPrompt(); });

  $('#prayerForm').addEventListener('submit', event => {
    event.preventDefault();
    const minutes = Number.parseInt($('#prayerIn').value, 10);
    if (!minutes || minutes < 1) return;
    update(state => { state.prayer[getDayKey()] = minutes; });
    saved(`${minutes} prayer minute${minutes === 1 ? '' : 's'} logged for today.`);
    renderPrayer();
  });

  renderPrompt();
  renderTrends();
  subscribe(renderTrends);
  $('#lift-pick').addEventListener('change', () => renderLift());
  renderChart();
  renderWater();
  renderJournal();
  renderPrayer();
  subscribe(renderChart);

  function renderChart() {
    const chart = $('#chart');
    chart.replaceChildren();
    const state = getState();
    const activeHabits = state.habitDefinitions.filter(habit => !habit.archived);
    for (let offset = 6; offset >= 0; offset -= 1) {
      const date = new Date();
      date.setDate(date.getDate() - offset);
      const key = getDayKey(date);
      const dayLogs = state.habitLogs[key] || {};
      const count = activeHabits.filter(habit => dayLogs[habit.id]?.status === 'yes').length;
      const total = Math.max(1, activeHabits.filter(habit => isScheduled(habit, date, state.habitLogs)).length);
      chart.append(h('li', {},
        h('span', { class: 'chart-day' }, date.toLocaleDateString('en-US', { weekday: 'short' })),
        h('div', { class: 'meter', role: 'img', 'aria-label': `${count} of ${total} habits completed` }, h('div', { style: `width:${Math.min(100, count / total * 100)}%` })),
        h('span', {}, `${count}/${total}`)));
    }
    const streak = Number($('[data-stat="streak"]')?.textContent || 0);
    const badges = [['First habit', Object.values(state.habits).some(day => Object.values(day).some(Boolean))], ['3-day streak', streak >= 3], ['7-day streak', streak >= 7], ['100 XP', state.xp >= 100]];
    $('#badges').replaceChildren(...badges.map(([label, earned]) => h('li', {}, h('span', { class: earned ? 'badge-earned' : 'badge-locked' }, earned ? 'Earned' : 'Not yet'), h('span', {}, label))));
  }
  function weeks(count = 8) {
    const start = mondayOf(new Date());
    return Array.from({ length: count }, (_, index) => {
      const monday = new Date(start);
      monday.setDate(monday.getDate() - 7 * (count - 1 - index));
      return Array.from({ length: 7 }, (_, day) => { const date = new Date(monday); date.setDate(date.getDate() + day); return date; });
    });
  }
  function weekLabel(days) { return days[0].toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
  function shortLabel(days) { return `${days[0].getMonth() + 1}/${days[0].getDate()}`; }

  function renderTrends() {
    const state = getState();
    const emptyNote = $('[data-trends-empty]');
    if (emptyNote) emptyNote.hidden = activeDayCount(state) > 0 || state.workoutSessions.length > 0 || state.workoutLogs.length > 0;
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const threeRows = weeks().map(days => {
      const past = days.filter(date => date <= today);
      const full = past.filter(date => doneCount(state, getDayKey(date)) === 3).length;
      return { label: `Week of ${weekLabel(days)}`, short: shortLabel(days), value: full, detail: `Week of ${weekLabel(days)}: ${full} of ${past.length} day${past.length === 1 ? '' : 's'} with all three done` };
    });
    columnChart($('[data-chart="three"]'), threeRows, { title: 'Full Daily Three days', unit: 'days', max: 7, ticks: 7, format: value => String(Math.round(value)) });

    const habits = state.habitDefinitions.filter(habit => !habit.archived);
    const habitRows = weeks().map(days => {
      let scheduled = 0;
      let done = 0;
      days.filter(date => date <= today).forEach(date => {
        const logs = state.habitLogs[getDayKey(date)] || {};
        habits.forEach(habit => {
          if (!isScheduled(habit, date, state.habitLogs)) return;
          scheduled += 1;
          if (logs[habit.id]?.status === 'yes') done += 1;
        });
      });
      const percent = scheduled ? Math.round(done / scheduled * 100) : 0;
      return { label: `Week of ${weekLabel(days)}`, short: shortLabel(days), value: percent, detail: `Week of ${weekLabel(days)}: ${percent}% (${done} of ${scheduled} scheduled check-offs)` };
    });
    columnChart($('[data-chart="habits"]'), habitRows, { title: 'Habit consistency', unit: '%', max: 100, format: value => `${Math.round(value)}%` });
    renderLiftPicker();
  }

  // Best set per session for one exercise: heaviest weight, or most reps/seconds for bodyweight moves.
  function liftHistory() {
    const byExercise = new Map();
    [...getState().workoutSessions].sort((a, b) => a.date.localeCompare(b.date) || a.finishedAt - b.finishedAt).forEach(session => {
      session.exercises.forEach(exercise => {
        const sets = exercise.sets.filter(set => set.reps > 0 || set.weight > 0);
        if (!sets.length) return;
        const weighted = sets.some(set => set.weight > 0);
        const best = weighted ? Math.max(...sets.map(set => set.weight)) : Math.max(...sets.map(set => set.reps));
        const key = exercise.id || exercise.name;
        if (!byExercise.has(key)) byExercise.set(key, { name: exercise.name, weighted, unit: exercise.unit, points: [] });
        const entry = byExercise.get(key);
        entry.weighted = entry.weighted || weighted;
        entry.points.push({ date: session.date, value: best });
      });
    });
    return byExercise;
  }
  function renderLiftPicker() {
    const lifts = liftHistory();
    const pick = $('#lift-pick');
    const previous = pick.value;
    const options = [...lifts.entries()].sort((a, b) => b[1].points.length - a[1].points.length);
    pick.replaceChildren(...options.map(([key, entry]) => h('option', { value: key }, `${entry.name} (${entry.points.length})`)));
    pick.hidden = !options.length;
    if (options.some(([key]) => key === previous)) pick.value = previous;
    renderLift(lifts);
  }
  function renderLift(lifts = liftHistory()) {
    const holder = $('[data-chart="lift"]');
    const entry = lifts.get($('#lift-pick').value);
    if (!entry) {
      holder.replaceChildren(emptyState('p', 'Finish a workout and your best set for each exercise is charted here.', 'Go to Workouts', () => { location.href = 'workouts.html'; }));
      return;
    }
    const unitLabel = entry.weighted ? getState().workoutPrefs.unit : entry.unit === 'seconds' ? 'sec' : 'reps';
    $('[data-lift-sub]').textContent = entry.weighted ? 'Heaviest set per workout' : entry.unit === 'seconds' ? 'Longest hold per workout' : 'Most reps per workout';
    const rows = entry.points.slice(-12).map(point => {
      const date = new Date(`${point.date}T12:00:00`);
      const label = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      return { label, short: label, value: point.value, detail: `${label}: ${point.value} ${unitLabel}` };
    });
    lineChart(holder, rows, { title: `${entry.name} best set`, unit: unitLabel });
  }

  function renderWater() {
    const count = getState().water[getDayKey()] || 0;
    $('#waterBar').style.width = `${Math.min(100, count / 8 * 100)}%`;
    $('#waterBarWrap').setAttribute('aria-valuenow', String(count));
    $('#waterCount').textContent = `${count} of 8 glasses`;
  }
  function renderJournal() {
    const list = $('#journalList');
    list.replaceChildren();
    const entries = getState().journal.slice(0, 5);
    if (!entries.length) list.append(h('li', { class: 'empty' }, 'No entries yet. Add a reflection above.'));
    entries.forEach(entry => {
      const row = h('li', {}, h('span', {}, `${entry.date || entry.d}: ${entry.text || entry.t}`), h('button', { type: 'button', class: 'x', 'aria-label': 'Delete reflection' }, '×'));
      row.querySelector('button').addEventListener('click', () => removeJournal(entry));
      list.append(row);
    });
  }
  function renderPrayer() {
    let count = 0;
    const date = new Date();
    // Today isn't over yet: keep yesterday's streak showing until today is logged.
    if (!getState().prayer[getDayKey(date)]) date.setDate(date.getDate() - 1);
    while (getState().prayer[getDayKey(date)]) { count += 1; date.setDate(date.getDate() - 1); }
    $('#prayerNote').textContent = `Prayer streak: ${count} day${count === 1 ? '' : 's'}. Saved only on this device.`;
  }
  function removeJournal(entry) {
    const index = getState().journal.findIndex(item => item === entry || (item.date === entry.date && item.text === entry.text));
    if (index < 0) return;
    const removed = getState().journal[index];
    update(state => { state.journal.splice(index, 1); });
    toast('Reflection deleted.', { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => state.journal.splice(index, 0, removed)); renderJournal(); } });
    renderJournal();
  }
}
