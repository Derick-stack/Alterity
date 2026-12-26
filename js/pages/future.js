import { getDayKey, getState, update } from '../store.js';
import { $, h, saved, toast } from '../ui.js';
import { dayText } from '../calendar-utils.js';
import { habitWeek } from '../habit-utils.js';
import { mountVision } from '../vision.js';
import { mountYearWord } from '../year-word.js';
import { QUARTER_NAMES, paceOf, percentOf, planYear, progressOf, yearPlan } from '../goals.js';

const habitProgress = (habit, state) => { const { text } = habitWeek(habit, state.habitLogs); return text ? `${habit.title} (${text})` : habit.title; };

export function initFuture() {
  mountYearWord();
  mountGoals();
  bindList('miles', '#mileForm', '#mileList', { date: true });
  mountVision();
}

function bindList(collection, formSelector, listSelector, options = {}) {
  const form = $(formSelector);
  const list = $(listSelector);
  const render = () => {
    const items = getState()[collection];
    list.replaceChildren();
    if (!items.length) list.append(h('li', { class: 'empty' }, 'Nothing here yet. Add an item above.'));
    items.forEach((item, index) => {
      const id = `${collection}-${index}`;
      const row = h('li');
      if (options.check) {
        const check = h('input', { type: 'checkbox', id, checked: Boolean(item.done) });
        check.addEventListener('change', () => { update(state => { state[collection][index].done = check.checked; }); toast('Goal updated.'); render(); });
        row.append(check, h('label', { for: id, class: item.done ? 'done' : '' }, item.title || item.t));
        const state = getState();
        const linked = item.id ? state.habitDefinitions.filter(habit => !habit.archived && habit.schedule?.goal === item.id) : [];
        if (linked.length) row.append(h('span', { class: 'field-note goal-habits' }, `Moved by ${linked.map(habit => habitProgress(habit, state)).join(', ')}`));
        else if (!item.done) row.append(h('a', { class: 'field-note goal-habits', href: 'habits.html#habit-goal' }, 'Link a daily habit'));
      } else {
        row.append(h('span', {}, `${item.title || item.t}${options.date ? ` · ${dayText(item.date || item.d)}` : ''}${item.dueDate ? ` · due ${dayText(item.dueDate)}` : ''}`));
      }
      const remove = h('button', { class: 'x', type: 'button', 'aria-label': `Delete ${item.title || item.t}` }, '×');
      remove.addEventListener('click', () => {
        update(state => { state[collection].splice(index, 1); });
        toast('Item deleted.', { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => state[collection].splice(index, 0, item)); render(); } });
        render();
      });
      row.append(remove);
      list.append(row);
    });
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    const input = form.querySelector('input');
    const title = input.value.trim();
    if (!title) return;
    const dueDate = options.dueDate ? form.querySelector('input[type="date"]')?.value || '' : '';
    update(state => state[collection].push({ id: `${collection}-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate }));
    input.value = '';
    saved('Added.');
    render();
  });
  render();
}

// ---------- Goals: measurable, with steps and a pace check ----------
const fmt = value => (Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, ''));
const changeGoal = (id, change) => update(state => { const goal = state.goals.find(item => item.id === id); if (goal) change(goal); });

function mountGoals() {
  const form = $('#goalForm');
  const list = $('#goalList');
  const yearSelect = $('#plan-year');
  const today = getDayKey();
  const thisYear = Number(today.slice(0, 4));
  const years = [...new Set([planYear(today), thisYear, thisYear + 1])].sort();
  yearSelect.replaceChildren(...years.map(year => h('option', { value: String(year), selected: year === planYear(today) }, String(year))));
  $('#year-plan-title').textContent = `Your ${yearSelect.value} plan`;
  yearSelect.addEventListener('change', () => { $('#year-plan-title').textContent = `Your ${yearSelect.value} plan`; renderPlan(); });

  const render = () => { renderList(); renderPlan(); };

  function renderList() {
    const goals = getState().goals;
    const state = getState();
    list.replaceChildren();
    if (!goals.length) { list.append(h('li', { class: 'empty' }, 'No goals yet. Add one above, with a number if it has one.')); return; }
    goals.forEach(goal => {
      const pace = paceOf(goal, getDayKey());
      const percent = percentOf(goal);
      const checkId = `goal-done-${goal.id}`;
      const check = h('input', { type: 'checkbox', id: checkId, checked: goal.done });
      check.addEventListener('change', () => { changeGoal(goal.id, item => { item.done = check.checked; item.doneAt = check.checked ? getDayKey() : ''; }); toast(check.checked ? 'Goal done. Well done.' : 'Goal reopened.'); render(); });
      const head = h('div', { class: 'goal-head' }, check, h('label', { for: checkId, class: goal.done ? 'done' : '' }, goal.title),
        goal.dueDate ? h('small', { class: 'goal-due' }, `due ${dayText(goal.dueDate)}`) : null,
        pace.label ? h('span', { class: `goal-pace pace-${pace.status}`, 'data-pace': pace.status }, pace.label) : null);
      const remove = h('button', { class: 'x', type: 'button', 'aria-label': `Delete ${goal.title}` }, '×');
      remove.addEventListener('click', () => {
        const index = getState().goals.findIndex(item => item.id === goal.id);
        update(draft => { draft.goals.splice(index, 1); });
        toast('Goal deleted.', { actionLabel: 'Undo', duration: 6000, onAction: () => { update(draft => { draft.goals.splice(index, 0, goal); }); render(); } });
        render();
      });
      head.append(remove);
      const row = h('li', { class: 'goal', 'data-goal': goal.id }, head);
      const showBar = goal.target || goal.steps.length;
      if (showBar) {
        const label = goal.target ? `${fmt(progressOf(goal))} of ${fmt(goal.target)}${goal.unit ? ` ${goal.unit}` : ''}` : `${goal.steps.filter(step => step.done).length} of ${goal.steps.length} steps`;
        row.append(h('div', { class: 'meter goal-meter', role: 'progressbar', 'aria-label': `${goal.title} progress`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent), 'aria-valuetext': label }, h('div', { style: `width:${percent}%` })),
          h('p', { class: 'goal-progress' }, `${label} · ${percent}%`));
      }
      if (goal.target && !goal.done) {
        const amount = h('input', { type: 'number', step: 'any', inputmode: 'decimal', value: '1', 'aria-label': `Amount to add to ${goal.title}`, class: 'goal-amount' });
        const logForm = h('form', { class: 'goal-log' }, amount, h('button', { class: 'ghost small-btn' }, `+ Log${goal.unit ? ` ${goal.unit}` : ''}`));
        logForm.addEventListener('submit', event => {
          event.preventDefault();
          const value = Number(amount.value);
          if (!Number.isFinite(value) || value === 0) return;
          changeGoal(goal.id, item => { item.log.push({ date: getDayKey(), amount: value }); });
          const after = getState().goals.find(item => item.id === goal.id);
          if (after && progressOf(after) >= after.target && !after.done) { changeGoal(goal.id, item => { item.done = true; item.doneAt = getDayKey(); }); toast(`You reached ${fmt(after.target)}${after.unit ? ` ${after.unit}` : ''}. Goal done!`); }
          else saved(`Logged ${fmt(value)}${goal.unit ? ` ${goal.unit}` : ''}.`);
          render();
          list.querySelector(`[data-goal="${CSS.escape(goal.id)}"] .goal-amount`)?.focus();
        });
        row.append(logForm);
      }
      row.append(stepsFold(goal, render));
      const linked = state.habitDefinitions.filter(habit => !habit.archived && habit.schedule?.goal === goal.id);
      if (linked.length) row.append(h('span', { class: 'field-note goal-habits' }, `Moved by ${linked.map(habit => habitProgress(habit, state)).join(', ')}`));
      else if (!goal.done) row.append(h('a', { class: 'field-note goal-habits', href: 'habits.html#habit-goal' }, 'Link a daily habit'));
      list.append(row);
    });
  }

  function renderPlan() {
    const year = Number(yearSelect.value);
    const quarters = yearPlan(getState().goals, year, getDayKey());
    const grid = $('#quarter-grid');
    const any = quarters.some(quarter => quarter.items.length);
    if (!any) { grid.replaceChildren(h('p', { class: 'empty-state' }, `Nothing planned for ${year} yet. Add a goal with a target or a due date, or tag a step to a quarter.`)); return; }
    grid.replaceChildren(...quarters.map(quarter => h('section', { class: `quarter quarter-${quarter.when}`, 'data-quarter': String(quarter.quarter), 'aria-label': `Quarter ${quarter.quarter}, ${quarter.name}${quarter.when === 'now' ? ', this quarter' : ''}` },
      h('h3', {}, `Q${quarter.quarter}`, h('small', {}, ` ${quarter.name}`), quarter.when === 'now' ? h('span', { class: 'quarter-badge' }, 'Now') : null),
      quarter.items.length ? h('ul', { class: 'quarter-items' }, quarter.items.map(item => h('li', { class: item.reached ? 'reached' : '' },
        h('strong', {}, item.title),
        item.checkpoint !== null ? h('span', { class: 'quarter-checkpoint' }, ` ${item.reached ? '✓ ' : ''}reach ${fmt(item.checkpoint)}${item.unit ? ` ${item.unit}` : ''}${quarter.when !== 'ahead' ? ` · ${fmt(item.have)} so far` : ''}`) : null,
        item.dueHere ? h('span', { class: 'quarter-due' }, ' · due this quarter') : null,
        item.steps.length ? h('ul', { class: 'quarter-steps' }, item.steps.map(step => h('li', { class: step.done ? 'done' : '' }, `${step.done ? '✓' : '○'} ${step.text}`))) : null))) : h('p', { class: 'field-note' }, 'Nothing due.'))));
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const title = $('#g').value.trim();
    if (!title) return;
    const target = Number($('#goalTarget').value) || 0;
    update(state => state.goals.push({ id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate: $('#goalDue').value || '', target: Math.max(0, target), unit: $('#goalUnit').value.trim(), log: [], steps: [] }));
    form.reset();
    saved('Goal added.');
    render();
    $('#g').focus();
  });
  render();
}

function stepsFold(goal, render) {
  const done = goal.steps.filter(step => step.done).length;
  const fold = h('details', { class: 'goal-steps', 'data-steps': goal.id }, h('summary', {}, goal.steps.length ? `Steps (${done} of ${goal.steps.length})` : 'Add steps'));
  const keepOpen = () => { render(); document.querySelector(`[data-steps="${CSS.escape(goal.id)}"]`)?.setAttribute('open', ''); };
  const items = goal.steps.map(step => {
    const id = `step-${goal.id}-${step.id}`;
    const box = h('input', { type: 'checkbox', id, checked: step.done });
    box.addEventListener('change', () => { changeGoal(goal.id, item => { const found = item.steps.find(entry => entry.id === step.id); if (found) found.done = box.checked; }); keepOpen(); });
    const quarter = h('select', { 'aria-label': `Quarter for ${step.text}` }, [h('option', { value: '0' }, 'Any time'), ...QUARTER_NAMES.map((name, at) => h('option', { value: String(at + 1), selected: step.quarter === at + 1 }, `Q${at + 1}`))]);
    quarter.addEventListener('change', () => { changeGoal(goal.id, item => { const found = item.steps.find(entry => entry.id === step.id); if (found) found.quarter = Number(quarter.value); }); keepOpen(); });
    const remove = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Remove step ${step.text}` }, 'Remove');
    remove.addEventListener('click', () => { changeGoal(goal.id, item => { item.steps = item.steps.filter(entry => entry.id !== step.id); }); keepOpen(); });
    return h('li', {}, box, h('label', { for: id, class: step.done ? 'done' : '' }, step.text), quarter, remove);
  });
  const text = h('input', { type: 'text', maxlength: '120', placeholder: 'Next step, e.g. Get a library card', 'aria-label': `New step for ${goal.title}` });
  const quarter = h('select', { 'aria-label': 'Quarter for the new step' }, [h('option', { value: '0' }, 'Any time'), ...QUARTER_NAMES.map((name, at) => h('option', { value: String(at + 1) }, `Q${at + 1} ${name}`))]);
  const add = h('form', { class: 'goal-step-form' }, text, quarter, h('button', { class: 'ghost small-btn' }, 'Add step'));
  add.addEventListener('submit', event => {
    event.preventDefault();
    const value = text.value.trim();
    if (!value) return;
    if (goal.steps.length >= 20) { toast('A goal can have up to 20 steps.'); return; }
    changeGoal(goal.id, item => { item.steps.push({ id: `step-${Date.now().toString(36)}`, text: value, done: false, quarter: Number(quarter.value) }); });
    keepOpen();
    document.querySelector(`[data-steps="${CSS.escape(goal.id)}"] .goal-step-form input`)?.focus();
  });
  fold.append(...[items.length ? h('ul', { class: 'goal-step-list' }, items) : null, add].filter(Boolean));
  return fold;
}
