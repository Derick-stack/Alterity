// The "Clear your head" box on Today: one thought per line, "Sort it", check what's right, "Add".
import { $, h, toast } from './ui.js';
import { success as feelDone } from './haptics.js';

const DRAFT_KEY = 'alterity-clear-head';

export function mountClearHead() {
  const box = $('#clear-head');
  if (!box) return;
  const input = $('[data-clear-input]', box);
  const results = $('[data-clear-results]', box);
  const sort = $('[data-clear-sort]', box);
  const settle = () => sort.classList.remove('ghost');
  try { input.value = localStorage.getItem(DRAFT_KEY) || ''; } catch { /* nothing saved */ }
  input.addEventListener('input', () => { try { localStorage.setItem(DRAFT_KEY, input.value); } catch { /* still works */ } });
  // The sorter knows dates, places and the calendar (about half a megabyte): it's fetched when you start typing, not with the page.
  const sorter = () => import('./brain-dump.js');
  input.addEventListener('focus', () => { void sorter(); }, { once: true });
  $('[data-clear-form]', box).addEventListener('submit', async event => {
    event.preventDefault();
    const { saveThoughts, sortThoughts } = await sorter();
    const items = sortThoughts(input.value);
    if (!items.length) { results.replaceChildren(h('p', { class: 'field-note' }, 'Write one thing per line, like “dentist Tuesday at 4” or “buy flowers”.')); input.focus(); return; }
    const rows = items.map((item, index) => {
      const pick = h('input', { type: 'checkbox', checked: '', id: `clear-${index}` });
      return { item, pick, row: h('li', { class: 'clear-row' }, pick, h('label', { for: `clear-${index}` }, h('span', { class: 'clear-icon', 'aria-hidden': 'true' }, item.icon), h('span', {}, item.summary), h('small', {}, item.line))) };
    });
    const add = h('button', { type: 'button', 'data-haptic': '' }, `Add ${rows.length === 1 ? 'it' : `all ${rows.length}`}`);
    const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    const count = () => { const picked = rows.filter(row => row.pick.checked).length; add.textContent = picked === rows.length ? `Add ${picked === 1 ? 'it' : `all ${picked}`}` : `Add ${picked}`; add.disabled = !picked; };
    rows.forEach(row => row.pick.addEventListener('change', count));
    add.addEventListener('click', () => {
      const picked = rows.filter(row => row.pick.checked).map(row => row.item);
      feelDone();
      const undo = saveThoughts(picked);
      const before = input.value;
      input.value = '';
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* fine */ }
      results.replaceChildren(h('p', { class: 'field-note', role: 'status' }, `✓ Added ${picked.length}. Your head is clear.`));
      settle();
      toast(`Added ${picked.length} ${picked.length === 1 ? 'thing' : 'things'}`, { actionLabel: 'Undo', duration: 10000, onAction: () => { undo(); input.value = before; results.replaceChildren(); toast('Taken back out'); } });
    });
    cancel.addEventListener('click', () => { results.replaceChildren(); settle(); input.focus(); });
    results.replaceChildren(h('p', { class: 'field-note' }, 'Here’s where each one goes. Untick anything that’s wrong.'), h('ul', { class: 'clear-list' }, ...rows.map(row => row.row)), h('div', { class: 'row clear-actions' }, add, cancel));
    // One gold button: while the sorted list waits, "Add" is the next step, not "Sort it".
    sort.classList.add('ghost');
    add.focus();
  });
}
