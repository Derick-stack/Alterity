// The Journal: one box to write in, one list to read. Each kind still lives where it always did in your data
// (reflections, gratitude, prayers, workout notes), so backups, sync, search and the Daily Three work as before.
import { getDayKey, getState, subscribe, update } from '../store.js';
import { clearDraft, draftOf, saveDraft } from '../drafts.js';
import { shareWorkoutCard } from '../workout-card.js';
import { formatSet } from '../fitness.js';
import { $, $$, emptyState, h, saved, toast } from '../ui.js';
import { renderOneLine } from '../one-line.js';

const KINDS = {
  reflection: { label: 'Reflection', list: 'journal', prompts: ['What happened today, and how did it feel?', 'What moved you closer to your goals today?', 'What challenged you today, and how did you respond?', 'What do you want to do differently tomorrow?'] },
  gratitude: { label: 'Gratitude', list: 'gratitude', prompts: ['What are you grateful for right now?', 'Who made today better?', 'What small thing went right?'] },
  prayer: { label: 'Prayer', list: 'prayerEntries', prompts: ['What do you want to say to God today?', 'Who are you praying for?', 'What do you need help with?'] },
  workout: { label: 'Workout', list: 'workoutPosts', prompts: ['How did training feel today?', 'What got easier? What was hard?'] }
};
const NAMES = { devotional: 'Devotional', evening: 'Evening', line: 'One line' };
const DRAFT = 'journal';
const PAGE = 40;
// Browser storage holds about 5 MB for the whole app, so photos share a fixed budget.
const PHOTO_BUDGET = 2_500_000;

/** Everything you've written, newest first, whichever page it was written on. */
export function journalEntries(state = getState()) {
  const all = Object.entries(KINDS).flatMap(([kind, { label, list }]) => state[list].map((entry, order) => ({
    kind, list, order, entry, date: entry.date || entry.d || '', text: entry.text || entry.t || '', label: NAMES[entry.type] || label, at: Number(entry.at) || 0
  })));
  return all.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at || a.order - b.order);
}

export function initJournal() {
  if ($('#one-line')) renderOneLine($('#one-line'));
  let photo = '';
  let prompt = 0;
  let shown = PAGE;
  const text = $('#journal-text');
  const faithHidden = getState().hiddenSections.includes('faith');
  const kind = () => $('#journal-kinds input:checked').value;

  $('#journal-kinds').append(...Object.entries(KINDS).filter(([id]) => id !== 'prayer' || !faithHidden).map(([id, { label }], index) =>
    h('label', { class: 'option' }, h('input', { type: 'radio', name: 'journal-kind', value: id, checked: !index }), h('span', { class: 'option-label' }, label))));
  if (faithHidden) $('#journal-filter option[value=prayer]').remove();

  // A half-written entry comes back with its kind; a link like journal.html#gratitude picks the kind.
  const draft = draftOf(DRAFT);
  if (draft) text.value = draft.text;
  const wanted = location.hash.slice(1) || draft?.kind;
  if (Object.hasOwn(KINDS, wanted || '')) { const input = $(`#journal-kinds input[value="${wanted}"]`); if (input) input.checked = true; }
  window.addEventListener('hashchange', () => { const input = $(`#journal-kinds input[value="${CSS.escape(location.hash.slice(1))}"]`); if (input) { input.checked = true; renderKind(); } });

  const keep = () => saveDraft(DRAFT, text.value, { kind: kind() });
  text.addEventListener('input', keep);
  $('#journal-kinds').addEventListener('change', () => { prompt = 0; renderKind(); keep(); });
  $('#journal-new-prompt').addEventListener('click', () => { prompt += 1; renderKind(); });
  $('#journal-photo').addEventListener('change', loadPhoto);
  $('#journal-filter').addEventListener('change', () => { shown = PAGE; renderList(); });
  $('#journal-form').addEventListener('submit', event => { event.preventDefault(); save(); });
  renderKind();
  renderList();
  subscribe(renderList);

  function renderKind() {
    const { prompts } = KINDS[kind()];
    $('#journal-prompt').textContent = prompts[prompt % prompts.length];
    $('#journal-workout').hidden = kind() !== 'workout';
    $('#journal-status').textContent = '';
    if (kind() === 'workout') renderExercises();
  }

  function todaysExercises() { return getState().workoutSessions.find(session => session.date === getDayKey())?.exercises || []; }
  function renderExercises() {
    const items = todaysExercises();
    $('#journal-exercises').hidden = !items.length;
    $('#journal-exercises').replaceChildren(h('legend', {}, 'What you did today'), ...items.map(exercise => h('label', { class: 'choice' }, h('input', { type: 'checkbox', name: 'journal-exercise', value: exercise.id, checked: true }), h('span', {}, exercise.name))));
  }

  function save() {
    const words = text.value.trim();
    const at = Date.now();
    const id = crypto.randomUUID();
    const date = getDayKey();
    const status = $('#journal-status');
    let entry;
    if (kind() === 'workout') {
      const picked = $$('input[name="journal-exercise"]:checked').map(input => input.value);
      const exercises = todaysExercises().filter(exercise => picked.includes(exercise.id)).map(({ id: key, name, sets }) => ({ id: key, name, sets }));
      if (!words && !photo) { status.textContent = 'Write a few words or add a photo first.'; text.focus(); return; }
      const used = getState().workoutPosts.reduce((sum, item) => sum + (item.photo?.length || 0), 0);
      if (photo && used + photo.length > PHOTO_BUDGET) { status.textContent = 'Photo storage is full. Delete an older entry with a photo, or save this one without it.'; return; }
      entry = { id: `post-${id}`, date, at, text: words, mood: $('#journal-mood').value, energy: Math.max(1, Math.min(10, Number($('#journal-energy').value) || 7)), exercises, photo, private: true };
    } else {
      if (!words) { status.textContent = 'Write a few words first.'; text.focus(); return; }
      entry = { id: `${kind()}-${id}`, date, at, text: words };
    }
    const { list, label } = KINDS[kind()];
    if (!update(state => { state[list].unshift(entry); state.firstWeek.journalWritten = true; })) {
      update(state => { state[list] = state[list].filter(item => item.id !== entry.id); });
      status.textContent = 'This browser’s storage is full, so it wasn’t saved. Export a backup and delete older photos, then try again.';
      return;
    }
    text.value = '';
    photo = '';
    $('#journal-photo').value = '';
    $('#journal-photo-preview').replaceChildren();
    clearDraft(DRAFT);
    status.textContent = '';
    saved(`${label} saved.`);
  }

  async function loadPhoto(event) {
    const file = event.target.files?.[0];
    const preview = $('#journal-photo-preview');
    const status = $('#journal-status');
    photo = '';
    preview.replaceChildren();
    if (!file) return;
    // Only plain bitmaps: SVG can carry script. Redrawing on a canvas also drops EXIF data such as GPS location.
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      status.textContent = 'Choose a JPEG, PNG or WebP image under 8 MB.';
      event.target.value = '';
      return;
    }
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 800 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', 0.72);
      if (data.length > 700000) throw new Error('Photo too large after compression.');
      photo = data;
      preview.append(h('img', { src: photo, alt: 'The photo you picked' }));
      status.textContent = 'Photo ready. It’s saved with this entry.';
    } catch {
      status.textContent = 'That photo could not be prepared. Try a smaller image.';
    }
  }

  function dayName(date) {
    if (date === getDayKey()) return 'Today';
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    if (date === getDayKey(yesterday)) return 'Yesterday';
    const [year, month, day] = date.split('-').map(Number);
    if (!day) return 'Earlier';
    return new Date(year, month - 1, day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(year === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  }

  function renderList() {
    const box = $('#journal-list');
    const filter = $('#journal-filter').value;
    const all = journalEntries().filter(item => (filter === 'all' || item.kind === filter) && (item.kind !== 'prayer' || !faithHidden));
    if (!all.length) {
      box.replaceChildren(emptyState('p', filter === 'all' ? 'Nothing here yet. One honest sentence is enough.' : 'None of these yet.', 'Write something', '#journal-text'));
      return;
    }
    const days = new Map();
    all.slice(0, shown).forEach(item => { if (!days.has(item.date)) days.set(item.date, []); days.get(item.date).push(item); });
    const more = h('button', { type: 'button', class: 'ghost' }, 'Show older entries');
    more.addEventListener('click', () => { shown += PAGE; renderList(); });
    box.replaceChildren(...[...days].map(([date, items]) => h('section', { class: 'journal-day' }, h('h3', {}, dayName(date)), h('ul', { class: 'journal-items' }, items.map(renderEntry)))), ...(all.length > shown ? [more] : []));
  }

  function renderEntry(item) {
    const { entry, kind: type } = item;
    const remove = h('button', { type: 'button', class: 'x', 'aria-label': `Delete ${item.label.toLowerCase()} entry` }, '×');
    remove.addEventListener('click', () => removeEntry(item));
    const row = h('li', { 'data-kind': type }, h('p', { class: 'journal-kind' }, type === 'workout' && entry.mood ? `${item.label} · ${entry.mood}, energy ${entry.energy}/10` : item.label), remove);
    if (entry.photo) row.append(h('img', { src: entry.photo, alt: 'Photo from this workout', loading: 'lazy' }));
    item.text.split(/\n+/).filter(Boolean).forEach(line => row.append(h('p', {}, line)));
    if (type === 'workout') {
      if (entry.exercises?.length) row.append(h('ul', { class: 'journal-exercises' }, entry.exercises.map(exercise => h('li', {}, `${exercise.name} · ${(exercise.sets || []).map(formatSet).join(', ')}`))));
      const share = h('button', { type: 'button', class: 'ghost small' }, 'Download share card');
      share.addEventListener('click', () => shareWorkoutCard(entry));
      row.append(share);
    }
    return row;
  }

  function removeEntry({ list, entry, label }) {
    const at = getState()[list].findIndex(item => (entry.id ? item.id === entry.id : JSON.stringify(item) === JSON.stringify(entry)));
    if (at < 0) return;
    const removed = getState()[list][at];
    update(state => { state[list].splice(at, 1); });
    toast(`${label} deleted.`, { actionLabel: 'Undo', duration: 6000, onAction: () => update(state => { state[list].splice(at, 0, removed); }) });
  }
}
