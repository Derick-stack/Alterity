import { getDayKey, getState, markDevotionalRead, update } from '../store.js';
import { $, confirmDialog, h, saved, toast, emptyState } from '../ui.js';
import { mountSharedPrayers } from '../shared-prayers.js';
import { BIBLE_PLANS, formatRanges, passageUrl, planStatus } from '../bible-plans.js';
import { readPassage, readsInApp } from '../bible-reader.js';
import { mountMusic } from '../music.js';

export function initFaith() {
  let readings = [];
  let revealedCardId = '';
  loadReadings();
  $('#reading-plan-form').addEventListener('submit', choosePlan);
  $('#devotional-form').addEventListener('submit', saveReflection);
  $('#mark-reading').addEventListener('click', markRead);
  $('#prayer-entry-form').addEventListener('submit', savePrayerEntry);
  $('#prayer-request-form').addEventListener('submit', addPrayerRequest);
  $('#scripture-card-form').addEventListener('submit', addScriptureCard);
  $('#gratitude-form').addEventListener('submit', addGratitude);
  renderPlan();
  renderBiblePlan();
  mountSharedPrayers();
  renderPrayerEntries();
  renderPrayerRequests();
  renderFlashcards();
  renderGratitude();

  async function loadReadings() {
    try {
      const response = await fetch(new URL('../../data/reading-plan.json', import.meta.url));
      if (!response.ok) throw new Error('Reading plan unavailable.');
      readings = await response.json();
      renderPlan();
    } catch {
      $('#reading-title').textContent = 'Reading unavailable';
      $('#reading-verse').textContent = 'The local reading file could not be loaded.';
    }
  }

  // Whole-Bible plans: pick one, read the next day's chapters on BibleGateway, then mark it read.
  // Marking a day also counts as today's devotional, so Faith checks off on Today.
  function renderBiblePlan() {
    const body = $('[data-bible-body]');
    if (!body) return;
    const state = getState();
    const status = planStatus(state.biblePlan, getDayKey());
    if (!status) {
      const select = h('select', { id: 'bible-plan-choice' }, BIBLE_PLANS.map(plan => h('option', { value: plan.id }, plan.title)));
      const blurb = h('p', { class: 'field-note', id: 'bible-plan-blurb' }, BIBLE_PLANS[0].blurb);
      select.addEventListener('change', () => { blurb.textContent = BIBLE_PLANS.find(plan => plan.id === select.value).blurb; });
      const start = h('button', { type: 'submit' }, 'Start this plan');
      const form = h('form', { class: 'bible-plan-pick' }, h('label', { for: 'bible-plan-choice' }, 'Choose a plan'), select, blurb, start);
      form.addEventListener('submit', event => {
        event.preventDefault();
        update(draft => { draft.biblePlan = { id: select.value, startDate: getDayKey(), done: {} }; });
        toast(`${BIBLE_PLANS.find(plan => plan.id === select.value).title}: day 1 is ready.`);
        renderBiblePlan();
      });
      body.replaceChildren(h('p', {}, 'Read a whole book or the whole Bible, a few chapters a day. A missed day waits for you instead of piling up a guilt list.'), form);
      return;
    }
    const stop = h('button', { type: 'button', class: 'link-btn' }, status.complete ? 'Choose another plan' : 'Stop this plan');
    stop.addEventListener('click', async () => {
      if (!status.complete && !(await confirmDialog({ title: 'Stop this plan?', message: `You’ve read ${status.doneCount} of ${status.total} days. Stopping clears that progress.`, confirmLabel: 'Stop plan', danger: true }))) return;
      update(draft => { draft.biblePlan = { id: '', startDate: '', done: {} }; });
      renderBiblePlan();
    });
    const percent = Math.round(status.doneCount / status.total * 100);
    const bar = h('div', { class: 'bible-progress', role: 'progressbar', 'aria-label': `${status.plan.title} progress`, 'aria-valuemin': '0', 'aria-valuemax': String(status.total), 'aria-valuenow': String(status.doneCount) }, h('span', { style: `width:${percent}%` }));
    const head = [h('h3', {}, status.plan.title), bar, h('p', { class: 'field-note', 'data-bible-progress': '' }, `${status.doneCount} of ${status.total} days read${status.behind > 1 ? ` · ${status.behind} days to catch up, no rush` : ''}.`)];
    if (status.complete) {
      body.replaceChildren(...head, h('p', { class: 'big' }, 'You finished the whole plan. Well done.'), stop);
      return;
    }
    const reference = formatRanges(status.ranges);
    const version = getState().appPrefs.bibleVersion;
    const inApp = readsInApp(version);
    const open = h('a', { class: inApp ? 'link-btn' : 'btn ghost', href: passageUrl(status.ranges, version), target: '_blank', rel: 'noopener noreferrer' }, inApp ? 'Open on BibleGateway' : `Open passage (${version})`);
    // Public-domain translations read right here; the text loads when you ask for it.
    const reader = h('div', { class: 'bible-reader', 'data-bible-reader': '', 'aria-live': 'polite' });
    const read = inApp ? h('button', { type: 'button', class: 'ghost', 'data-bible-read': '' }, `Read here (${version})`) : null;
    read?.addEventListener('click', async () => { read.disabled = true; await readPassage(reader, status.ranges, version); read.remove(); });
    const mark = h('button', { type: 'button', 'data-bible-mark': '' }, `Mark day ${status.next} read`);
    mark.addEventListener('click', () => {
      const day = status.next;
      update(draft => { draft.biblePlan.done[day] = getDayKey(); });
      markDevotionalRead();
      saved(day === status.total ? 'Plan complete!' : `Day ${day} read. Faith is checked off for today.`);
      renderBiblePlan();
    });
    body.replaceChildren(...head,
      h('p', { class: 'eyebrow' }, status.readToday ? 'Read today ✓ · read ahead if you like' : `Day ${status.next}`),
      h('p', { class: 'big', 'data-bible-ref': '' }, reference),
      h('p', { class: 'field-note' }, readsInApp(getState().appPrefs.bibleVersion) ? `About ${status.plan.minutes} minutes. Read it here, or on BibleGateway.` : `About ${status.plan.minutes} minutes. ${getState().appPrefs.bibleVersion} is copyrighted, so it opens on BibleGateway in a new tab.`),
      h('div', { class: 'dialog-actions bible-actions' }, ...[read, mark, open].filter(Boolean)), reader, stop);
  }

  async function choosePlan(event) {
    event.preventDefault();
    const length = Number($('#reading-plan-length').value);
    const current = getState().faithPlan;
    if (current.planId && current.completedDays.length < Number(current.planId) && current.startDate !== getDayKey()) {
      const confirmed = await confirmDialog({ title: 'Replace your reading plan?', message: 'Your current plan progress will be cleared.', confirmLabel: 'Start new plan', danger: true });
      if (!confirmed) return;
    }
    update(state => { state.faithPlan = { planId: String(length), startDate: getDayKey(), completedDays: [] }; });
    $('#reading-plan-status').textContent = `${length}-day plan started today.`;
    toast(`${length}-day reading plan started.`);
    renderPlan();
  }

  function getCurrentReading() {
    if (!readings.length) return null;
    const plan = getState().faithPlan;
    if (!plan.planId || !plan.startDate) return readings[(Math.floor(Date.now() / 864e5) % readings.length)];
    const length = Number(plan.planId);
    const elapsed = Math.floor((dateAtNoon(getDayKey()) - dateAtNoon(plan.startDate)) / 86400000);
    if (elapsed < 0) return readings[0];
    if (elapsed >= length) {
      const nextDay = Array.from({ length }, (_, index) => index + 1).find(day => !plan.completedDays.includes(day));
      return nextDay ? readings[nextDay - 1] : null;
    }
    return readings[elapsed % length];
  }

  function renderPlan() {
    if (!readings.length) return;
    const plan = getState().faithPlan;
    const length = Number(plan.planId) || 0;
    const entry = getCurrentReading();
    const title = $('#reading-title');
    // One gold action: "Start plan" until a plan is running, then "Mark today read".
    $('#reading-plan-form button:not([type=button]):not(.ghost), #reading-plan-form button.start-plan')?.classList.add('start-plan');
    $('#reading-plan-form .start-plan')?.classList.toggle('ghost', Boolean(length && entry));
    $('#mark-reading')?.classList.toggle('ghost', !(length && entry));
    if (!entry) {
      const complete = length > 0 && plan.completedDays.length >= length;
      title.textContent = complete ? 'Plan complete' : 'Today’s reading';
      $('#reading-verse').textContent = complete ? `Your ${length}-day plan is complete. Start another plan whenever you’re ready.` : '';
      $('#reading-reference').textContent = '';
      $('#reading-reflection').textContent = '';
      $('#reading-prayer').textContent = '';
      $('#reading-plan-progress').textContent = length ? `${plan.completedDays.length} of ${length} days completed.` : '';
      return;
    }
    const done = length ? plan.completedDays.includes(entry.day) : Boolean(getState().devotionalRead[getDayKey()]);
    title.textContent = `Day ${length ? Math.min(entry.day, length) : entry.day}: ${entry.reference}`;
    $('#reading-verse').textContent = entry.text;
    $('#reading-reference').textContent = entry.reference;
    $('#reading-reflection').textContent = entry.reflection;
    $('#reading-prayer').textContent = entry.prayer;
    $('#reading-plan-progress').textContent = length ? `${plan.completedDays.length} of ${length} days completed.` : 'Choose a 7, 14, or 30-day plan to track progress.';
    $('#mark-reading').disabled = done;
    $('#mark-reading').textContent = done ? 'Read today' : 'Mark today read';
    const savedReflection = getState().journal.find(item => item.date === getDayKey() && item.type === 'devotional');
    if (savedReflection && !$('#devotional-note').value) $('#devotional-note').value = savedReflection.text;
  }

  function saveReflection(event) {
    event.preventDefault();
    const text = $('#devotional-note').value.trim();
    if (!text) { $('#devotional-status').textContent = 'Write a reflection first.'; return; }
    update(state => {
      const existing = state.journal.find(item => item.date === getDayKey() && item.type === 'devotional');
      if (existing) existing.text = text;
      else state.journal.unshift({ date: getDayKey(), text, type: 'devotional' });
    });
    $('#devotional-status').textContent = 'Reflection saved privately.';
    saved('Reflection saved.');
  }

  function markRead() {
    const entry = getCurrentReading();
    if (!entry) return;
    markDevotionalRead();
    const plan = getState().faithPlan;
    if (plan.planId && !plan.completedDays.includes(entry.day)) update(state => { state.faithPlan.completedDays.push(entry.day); });
    renderPlan();
    saved('Reading marked complete.');
  }

  function savePrayerEntry(event) {
    event.preventDefault();
    const input = $('#prayer-entry');
    const text = input.value.trim();
    if (!text) return;
    update(state => state.prayerEntries.unshift({ id: `prayer-${crypto.randomUUID()}`, date: getDayKey(), text }));
    input.value = '';
    saved('Prayer entry saved.');
    renderPrayerEntries();
  }

  function renderPrayerEntries() {
    const list = $('#prayer-entry-list');
    list.replaceChildren();
    const entries = getState().prayerEntries.slice(0, 10);
    if (!entries.length) list.append(emptyState('li', 'Nothing written yet. One honest sentence is a prayer.', 'Write today’s prayer', '#prayer-entry'));
    entries.forEach(entry => {
      const row = h('li', {}, h('span', {}, `${entry.date}: ${entry.text}`), h('button', { class: 'x', type: 'button', 'aria-label': 'Delete prayer entry' }, '×'));
      row.querySelector('button').addEventListener('click', () => removeWithUndo('prayerEntries', entry.id, renderPrayerEntries, 'Prayer entry deleted.'));
      list.append(row);
    });
  }

  function addPrayerRequest(event) {
    event.preventDefault();
    const title = $('#request-title').value.trim();
    const details = $('#request-details').value.trim();
    if (!title) return;
    update(state => state.prayerRequests.unshift({ id: `request-${crypto.randomUUID()}`, title, details, date: getDayKey(), answered: false }));
    $('#request-title').value = '';
    $('#request-details').value = '';
    saved('Prayer request saved.');
    renderPrayerRequests();
  }

  function renderPrayerRequests() {
    const list = $('#prayer-request-list');
    list.replaceChildren();
    const requests = getState().prayerRequests;
    if (!requests.length) list.append(emptyState('li', 'Keep the people and needs you’re praying for in one private list.', 'Add a request', '#request-title'));
    requests.forEach(request => {
      const answered = h('input', { type: 'checkbox', checked: request.answered, 'aria-label': `${request.answered ? 'Mark unanswered' : 'Mark answered'}: ${request.title}` });
      answered.addEventListener('change', () => { update(state => { const item = state.prayerRequests.find(entry => entry.id === request.id); if (item) item.answered = answered.checked; }); toast(answered.checked ? 'Marked answered.' : 'Marked active.'); renderPrayerRequests(); });
      const row = h('li', {}, answered, h('span', { class: request.answered ? 'done' : '' }, request.title), h('button', { class: 'x', type: 'button', 'aria-label': `Delete request: ${request.title}` }, '×'));
      if (request.details) row.append(h('small', {}, request.details));
      row.querySelector('button').addEventListener('click', () => removeWithUndo('prayerRequests', request.id, renderPrayerRequests, 'Prayer request deleted.'));
      list.append(row);
    });
  }

  function addScriptureCard(event) {
    event.preventDefault();
    const reference = $('#card-reference').value.trim();
    const text = $('#card-text').value.trim();
    if (!reference || !text) return;
    update(state => state.scriptureCards.push({ id: `card-${crypto.randomUUID()}`, reference, text, box: 1, dueDate: getDayKey(), reviews: 0 }));
    $('#card-reference').value = '';
    $('#card-text').value = '';
    saved('Scripture card added.');
    renderFlashcards();
  }

  function renderFlashcards() {
    const container = $('#flashcard-review');
    container.replaceChildren();
    const due = getState().scriptureCards.filter(card => card.dueDate <= getDayKey());
    if (!due.length) { container.append(getState().scriptureCards.length ? h('p', { class: 'empty' }, 'No cards due today. Review again on the due date.') : emptyState('p', 'Memorize a verse with short daily reviews.', 'Add a verse', '#card-reference')); return; }
    const card = due[0];
    const reveal = h('button', { type: 'button', class: 'ghost' }, revealedCardId === card.id ? 'Hide verse' : `Reveal ${card.reference}`);
    reveal.addEventListener('click', () => { revealedCardId = revealedCardId === card.id ? '' : card.id; renderFlashcards(); });
    container.append(h('p', { class: 'eyebrow' }, `Box ${card.box} · ${due.length} due`), h('h3', {}, card.reference), reveal);
    if (revealedCardId === card.id) {
      const again = h('button', { type: 'button', class: 'ghost' }, 'Again');
      const known = h('button', { type: 'button' }, 'I know it');
      container.append(h('p', { class: 'big flashcard-text' }, card.text), h('div', { class: 'dialog-actions' }, again, known));
      again.addEventListener('click', () => reviewCard(card, false));
      known.addEventListener('click', () => reviewCard(card, true));
    }
  }

  function reviewCard(card, remembered) {
    const spacing = [1, 3, 7, 14, 30];
    update(state => {
      const saved = state.scriptureCards.find(item => item.id === card.id);
      if (!saved) return;
      saved.box = remembered ? Math.min(5, saved.box + 1) : 1;
      saved.reviews += 1;
      const days = remembered ? spacing[saved.box - 1] : 1;
      const due = new Date();
      due.setDate(due.getDate() + days);
      saved.dueDate = getDayKey(due);
    });
    revealedCardId = '';
    toast(remembered ? 'Card scheduled for later review.' : 'Card returned to the first box.');
    renderFlashcards();
  }

  function addGratitude(event) {
    event.preventDefault();
    const input = $('#gratitude-entry');
    const text = input.value.trim();
    if (!text) return;
    update(state => state.gratitude.unshift({ id: `gratitude-${crypto.randomUUID()}`, date: getDayKey(), text }));
    input.value = '';
    saved('Gratitude entry saved.');
    renderGratitude();
  }

  function renderGratitude() {
    const list = $('#gratitude-list');
    list.replaceChildren();
    const entries = getState().gratitude.slice(0, 14);
    if (!entries.length) list.append(emptyState('li', 'Name one thing you’re thankful for today.', 'Add gratitude', '#gratitude-entry'));
    entries.forEach(entry => {
      const row = h('li', {}, h('span', {}, `${entry.date}: ${entry.text}`), h('button', { class: 'x', type: 'button', 'aria-label': 'Delete gratitude entry' }, '×'));
      row.querySelector('button').addEventListener('click', () => removeWithUndo('gratitude', entry.id, renderGratitude, 'Gratitude entry deleted.'));
      list.append(row);
    });
  }

  function removeWithUndo(collection, id, render, message) {
    const index = getState()[collection].findIndex(item => item.id === id);
    if (index < 0) return;
    const [removed] = getState()[collection].slice(index, index + 1);
    update(state => state[collection].splice(index, 1));
    toast(message, { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => state[collection].splice(index, 0, removed)); render(); } });
    render();
  }
}

function dateAtNoon(key) {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

// Rosary: the mysteries traditionally prayed on each day of the week.
export const ROSARY = {
  Joyful: ['The Annunciation', 'The Visitation', 'The Nativity', 'The Presentation', 'Finding Jesus in the Temple'],
  Sorrowful: ['The Agony in the Garden', 'The Scourging at the Pillar', 'The Crowning with Thorns', 'The Carrying of the Cross', 'The Crucifixion'],
  Glorious: ['The Resurrection', 'The Ascension', 'The Descent of the Holy Spirit', 'The Assumption', 'The Coronation of Mary'],
  Luminous: ['The Baptism of Jesus', 'The Wedding at Cana', 'The Proclamation of the Kingdom', 'The Transfiguration', 'The Institution of the Eucharist']
};
export const rosaryFor = (day = new Date().getDay()) => ['Glorious', 'Joyful', 'Sorrowful', 'Glorious', 'Luminous', 'Sorrowful', 'Joyful'][day];
function renderRosary() {
  const today = $('#rosary-today');
  if (!today) return;
  const set = rosaryFor();
  today.textContent = `Today: the ${set} Mysteries`;
  $('#rosary-list').textContent = ROSARY[set].map((name, index) => `${index + 1}. ${name}`).join(' · ');
}
if (typeof document !== "undefined") { renderRosary(); mountMusic(); }
