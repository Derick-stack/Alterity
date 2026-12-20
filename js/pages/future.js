import { getDayKey, getState, update } from '../store.js';
import { $, h, saved, toast } from '../ui.js';
import { habitMomentum } from '../momentum.js';
import { mountVision } from '../vision.js';

export function initFuture() {
  bindList('goals', '#goalForm', '#goalList', { check: true, dueDate: true });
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
        if (linked.length) row.append(h('span', { class: 'field-note goal-habits' }, `Moved by ${linked.map(habit => `${habit.title} (momentum ${habitMomentum(habit, state.habitLogs, state.floorLogs).charge})`).join(', ')}`));
        else if (!item.done) row.append(h('a', { class: 'field-note goal-habits', href: 'habits.html#habit-goal' }, 'Link a daily habit'));
      } else {
        row.append(h('span', {}, `${item.title || item.t}${options.date ? ` · ${item.date || item.d}` : ''}${item.dueDate ? ` · due ${item.dueDate}` : ''}`));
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
