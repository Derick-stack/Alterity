import { getDayKey, getState, setWater, subscribe, update } from '../store.js';
import { isScheduled, mondayOf } from '../habit-utils.js';
import { columnChart, lineChart } from '../charts.js';
import { toDisplayWeight, weightUnit } from '../fitness.js';
import { mountLevels } from '../levels.js';
import { activeDayCount, doneCount, threeStreak } from '../streak.js';
import { $, emptyState, h, saved, toast } from '../ui.js';
import { MONTHS, reviewYears, yearReview } from '../year-review.js';

export function initProgress() {
  mountYearReview();
  mountLevels($('#levels'));
  renderDays();
  subscribe(renderDays);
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

  // The same streak as Today. A zero reads as failure, so it only shows once there's a run to show.
  function renderDays() {
    const state = getState();
    const streak = threeStreak(state);
    const active = activeDayCount(state);
    $('[data-streak-tile]').hidden = !streak;
    $('[data-stat="streak"]').textContent = String(streak);
    $('[data-streak-label]').textContent = streak === 1 ? 'full day' : 'full days in a row';
    $('[data-stat="active"]').textContent = String(active);
    $('[data-active-label]').textContent = active === 1 ? 'active day' : 'active days';
  }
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
    const streak = threeStreak(state);
    const active = activeDayCount(state);
    const badges = [['First active day', active >= 1], ['3 full days in a row', streak >= 3], ['7 full days in a row', streak >= 7], ['30 active days', active >= 30]];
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
        // Weights are stored in kilograms; the chart reads in the unit you use.
        const best = weighted ? toDisplayWeight(Math.max(...sets.map(set => set.weight))) : Math.max(...sets.map(set => set.reps));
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
    const unitLabel = entry.weighted ? weightUnit() : entry.unit === 'seconds' ? 'sec' : 'reps';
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

// ---------- Year in review ----------
function mountYearReview() {
  const select = $('#review-year');
  if (!select) return;
  const today = getDayKey();
  // In January, last year is the one worth looking back on.
  const years = reviewYears(getState(), today);
  const preferred = today.slice(5, 7) === '01' && years.includes(Number(today.slice(0, 4)) - 1) ? Number(today.slice(0, 4)) - 1 : years[0];
  select.replaceChildren(...years.map(year => h('option', { value: String(year), selected: year === preferred }, String(year))));
  select.addEventListener('change', render);
  render();
  function render() {
    const year = Number(select.value);
    const review = yearReview(getState(), year);
    const body = $('#review-body');
    $('#year-review-title').textContent = `${year} in review`;
    if (!review.activeDays && !review.goalsDone.length && !review.milestones.length) {
      body.replaceChildren(h('p', { class: 'empty-state' }, `Nothing logged in ${year} yet. Check off a habit, log a workout or finish a focus session and it starts counting.`));
      return;
    }
    const hours = minutes => (minutes >= 120 ? `${Math.round(minutes / 6) / 10} h` : `${minutes} min`);
    const tiles = [
      ['Days you showed up', review.activeDays], ['Longest run', `${review.longestRun} day${review.longestRun === 1 ? '' : 's'}`], ['Habit check-ins', review.habitYes],
      ['Workouts', review.workouts], ['Sets logged', review.sets], ['Time training', hours(review.workoutMinutes)],
      ['Focus time', hours(review.focusMinutes)], ['Study days', review.studyDays], ['Practice tests', review.tests],
      ['Prayer time', hours(review.prayerMinutes)], ['Bible plan days', review.bibleDays], ['Gratitude notes', review.gratitude],
      ['Journal entries', review.journal], ['Goals finished', review.goalsDone.length], ['Milestones', review.milestones.length]
    ].filter(([, value]) => value && value !== '0 min' && value !== '0 days');
    const chart = h('div', { 'data-chart': 'year' });
    body.replaceChildren(...[
      review.highlights.length ? h('ul', { class: 'review-highlights' }, review.highlights.map(text => h('li', {}, text))) : null,
      h('dl', { class: 'review-tiles' }, tiles.map(([label, value]) => h('div', { class: 'review-tile' }, h('dt', {}, label), h('dd', {}, String(value))))),
      chart,
      review.goalsDone.length ? h('p', { class: 'field-note' }, `Goals finished: ${review.goalsDone.join(', ')}.`) : null,
      review.milestones.length ? h('p', { class: 'field-note' }, `Milestones: ${review.milestones.join(', ')}.`) : null,
      h('p', { class: 'field-note' }, 'Counted from what’s saved on this device (and your account when signed in). A day counts when you checked off a habit, trained, focused or finished your Daily Three.')
    ].filter(Boolean));
    columnChart(chart, review.byMonth.map((value, index) => ({ label: MONTHS[index], short: MONTHS[index].slice(0, 1), value, detail: `${MONTHS[index]}: ${value} day${value === 1 ? '' : 's'}` })), { title: 'Days you showed up, by month', unit: 'days', format: value => String(Math.round(value)) });
  }
}
