// One line a day: a single sentence about today, kept in your Journal (type "line"). After a year, the same
// date shows what you wrote a year ago. The evening "How did today go?" on Today counts as the day's line too.
import { getDayKey, getState, update } from './store.js';
import { h, toast } from './ui.js';

const MAX = 200;
const isLine = entry => entry.type === 'line' || entry.type === 'evening';

/** Today's line, the same date in earlier years, and the last few days. */
export function lineDays(state = getState(), now = new Date()) {
  const today = getDayKey(now);
  const lines = (state.journal || []).filter(isLine);
  const mine = lines.find(entry => entry.date === today);
  const sameDay = lines.filter(entry => entry.date !== today && entry.date.slice(5) === today.slice(5)).sort((a, b) => b.date.localeCompare(a.date));
  const recent = lines.filter(entry => entry.date < today).sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0)).filter((entry, index, all) => all.findIndex(other => other.date === entry.date) === index).slice(0, 6);
  return { today, mine, sameDay, recent };
}

export function saveLine(text, now = new Date()) {
  const line = String(text || '').trim().slice(0, MAX);
  if (!line) return null;
  const day = getDayKey(now);
  const existing = getState().journal.find(entry => entry.date === day && entry.type === 'line');
  if (existing) { const before = existing.text; update(draft => { const entry = draft.journal.find(item => item.id === existing.id); if (entry) { entry.text = line; entry.at = Date.now(); } }); return () => update(draft => { const entry = draft.journal.find(item => item.id === existing.id); if (entry) entry.text = before; }); }
  const id = `line-${crypto.randomUUID()}`;
  update(draft => { draft.journal.unshift({ id, date: day, at: Date.now(), text: line, type: 'line' }); });
  return () => update(draft => { draft.journal = draft.journal.filter(entry => entry.id !== id); });
}

const nice = day => new Date(`${day}T12:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

export function renderOneLine(box, now = new Date()) {
  const draw = (editing = false) => {
    const { mine, sameDay, recent } = lineDays(getState(), now);
    const parts = [h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'One line a day'), h('h2', { id: 'one-line-title' }, 'Today in one sentence')))];
    if (mine && !editing) {
      const edit = h('button', { type: 'button', class: 'link-btn' }, 'Change');
      edit.addEventListener('click', () => draw(true));
      parts.push(h('p', { class: 'one-line-mine' }, h('span', { 'aria-hidden': 'true' }, '“'), mine.text, h('span', { 'aria-hidden': 'true' }, '”'), ' ', edit));
    } else {
      const input = h('input', { type: 'text', id: 'one-line-input', maxlength: String(MAX), value: mine?.text || '', placeholder: 'The one thing worth remembering about today', autocomplete: 'off' });
      const left = h('small', { class: 'field-note', 'aria-live': 'polite' }, '');
      input.addEventListener('input', () => { const remaining = MAX - input.value.length; left.textContent = remaining < 40 ? `${remaining} left` : ''; });
      const form = h('form', { class: 'row one-line-form lights-up' }, h('label', { for: 'one-line-input', class: 'sr' }, 'Today in one sentence'), input, h('button', {}, 'Save'));
      form.addEventListener('submit', event => {
        event.preventDefault();
        const undo = saveLine(input.value, now);
        if (!undo) { input.focus(); return; }
        toast('Saved in your Journal', { actionLabel: 'Undo', duration: 10000, onAction: () => { undo(); draw(); } });
        draw();
      });
      parts.push(form, left);
      if (editing) setTimeout(() => input.focus(), 0);
    }
    if (sameDay.length) parts.push(h('div', { class: 'one-line-past' }, h('p', { class: 'eyebrow' }, 'On this day'), ...sameDay.map(entry => h('p', {}, h('strong', {}, `${entry.date.slice(0, 4)}: `), entry.text))));
    if (recent.length) parts.push(h('details', { class: 'one-line-recent' }, h('summary', {}, `Your last ${recent.length === 1 ? 'line' : `${recent.length} lines`}`), h('ul', {}, ...recent.map(entry => h('li', {}, h('small', {}, nice(entry.date)), h('span', {}, entry.text))))));
    box.replaceChildren(...parts);
  };
  draw();
}
