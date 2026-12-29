import { checkRework, NOTE_LIMIT, splitNote } from './note-parts.js';
import { studyClasses } from './skill-tree.js';
import { supabaseConfigured } from './config.js';
import { extractCards } from './card-maker.js';
import { aiLocked, getDayKey, getState, logStudyReview, update } from './store.js';
import { $, confirmDialog, h, saved, toast, emptyState } from './ui.js';
import { selectionToolbar } from './interactions.js';
import { ACCEPT, readStudyFile } from './study-files.js';
import { dailyTenButton, openSharedQuiz, studyToolsSection } from './study-tools.js';

// Notes and spaced-repetition flashcards for the Focus page.
// Flashcards are made automatically from whatever is in a note (see card-maker.js).

const DAY = 864e5;
const NEW_PER_SESSION = 20;
const PARKING_ID = 'parking-lot';
const TEMPLATES = [
  { id: 'blank', label: 'Blank note', title: '', body: '' },
  { id: 'lecture', label: 'Class notes', title: 'Class notes', body: '# Topic\n\n## Key ideas\n- \n\n## Flashcards\nQuestion :: Answer\n\n## Questions to ask\n- ' },
  { id: 'sermon', label: 'Sermon notes', title: 'Sermon notes', body: '# Passage\n\n## Main point\n\n## What stood out\n- \n\n## How I’ll apply it this week\n- [ ] \n\n## Verse to memorize\nReference :: Verse text' },
  { id: 'plan', label: 'Study plan', title: 'Study plan', body: '# Goal\n\n## This week\n- [ ] \n- [ ] \n\n## Resources\n- ' }
];

const uid = prefix => `${prefix}-${crypto.randomUUID()}`;
const hash = text => [...text].reduce((value, char) => (Math.imul(31, value) + char.charCodeAt(0)) | 0, 0).toString(36);

// Every card a note produces, including ones the person has hidden (marked `skipped`).
// AI-written cards, when present, replace the automatic ones; "::" lines are always kept.
export function noteCardCandidates(note) {
  const automatic = extractCards(note.body);
  const source = note.aiCards?.length ? [...automatic.filter(card => card.kind === 'manual'), ...note.aiCards.map(card => ({ ...card, kind: 'ai' }))] : automatic;
  const skipped = new Set(note.skipCards || []);
  return source.map(card => {
    const id = `n:${note.id}:${hash(card.front.toLowerCase())}`;
    return { id, front: card.front, back: card.back, kind: card.kind, deck: note.notebook, noteId: note.id, skipped: skipped.has(id) };
  });
}
export const cardsFromNote = note => noteCardCandidates(note).filter(card => !card.skipped);

import { confirmAiStudy, masterySection, runTest } from './mastery.js';
import { runTutor, tutorSection } from './tutor.js';
import { clearStudyRun, readStudyRun, saveStudyRun } from './in-progress.js';

const KIND_LABELS = { manual: 'Your card', definition: 'Definition', verse: 'Verse', qa: 'Q&A', cloze: 'Fill in', date: 'Date', list: 'List', ai: 'AI' };

const RETRY_MS = 15_000;
const NOTE_TOOLS = [
  ['organize', 'Organize', 'Headings and bullets, related ideas grouped'],
  ['fix', 'Fix mistakes', 'Spelling, grammar and typos; nothing else changes'],
  ['terms', 'Key terms', 'Every term as “Term: definition”, great for flashcards'],
  ['summarize', 'Summarize', 'The main ideas and key terms, short']
];

const NOTE_ERRORS = {
  'signed-out': 'Sign in to use AI on your notes.',
  locked: 'AI is turned off in Settings › Family controls.',
  busy: 'The AI is busy right now. Try again in a minute. Your note is unchanged.',
  failed: 'AI couldn’t do that right now. Your note is unchanged.'
};
const pause = ms => new Promise(resolve => { window.setTimeout(resolve, ms); });
/** Reworks a note with AI. A long note goes in parts, so all of it is read; if any part fails, nothing is returned. */
async function aiEditNote(text, action, { onStatus = () => {}, stopped = () => false } = {}) {
  if (!supabaseConfigured) return { error: 'unavailable' };
  if (aiLocked()) return { error: 'locked' };
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: 'signed-out' };
    const parts = splitNote(text);
    const done = [];
    for (const [index, part] of parts.entries()) {
      for (let attempt = 0; ; attempt += 1) {
        if (stopped()) return { error: 'failed' };
        onStatus(parts.length > 1 ? `Working on part ${index + 1} of ${parts.length}…` : 'Working on it…');
        const { data, error } = await supabase.functions.invoke('nadir-coach', { body: { task: 'notes', action, text: part } });
        if (!error && typeof data?.text === 'string' && data.text.trim()) { done.push(data.text.trim()); break; }
        const busy = error?.context?.status === 429;
        if (!busy || attempt >= 2) return { error: busy ? 'busy' : 'failed' };
        onStatus('The AI is busy. Trying again in a few seconds…');
        await pause(RETRY_MS);
      }
    }
    return { text: done.join('\n\n') };
  } catch {
    return { error: 'failed' };
  }
}

/** Lets AI tidy a note, shows the result first, and only replaces the note when asked (with undo). */
function openNoteTools(body, onApply) {
  const status = h('p', { class: 'field-note', 'aria-live': 'polite' }, 'AI only reworks what’s in your note. It never adds new facts.');
  const cancel = h('button', { type: 'button', class: 'ghost' }, 'Close');
  const options = h('div', { class: 'note-tools' }, ...NOTE_TOOLS.map(([action, label, detail]) => {
    const button = h('button', { type: 'button', class: 'template', 'data-tool': action }, h('strong', {}, label), h('span', {}, detail));
    button.addEventListener('click', async () => {
      if (body.value.trim().length < 20) { status.textContent = 'Paste or write some notes first.'; return; }
      if (!(await confirmAiStudy())) return;
      options.querySelectorAll('button').forEach(item => { item.disabled = true; });
      button.setAttribute('aria-busy', 'true');
      const original = body.value;
      const result = await aiEditNote(original, action, { onStatus: words => { status.textContent = words; }, stopped: () => !dialog.isConnected });
      if (!dialog.isConnected) return;
      options.querySelectorAll('button').forEach(item => { item.disabled = false; });
      button.removeAttribute('aria-busy');
      if (!result.text) { status.textContent = NOTE_ERRORS[result.error] || NOTE_ERRORS.failed; return; }
      const preview = h('textarea', { class: 'note-body note-ai-preview', 'aria-label': 'AI version (you can edit it)', rows: '12' });
      preview.value = result.text;
      const replace = h('button', { type: 'button' }, 'Replace my note');
      const below = h('button', { type: 'button', class: 'ghost' }, 'Add below my note');
      const discard = h('button', { type: 'button', class: 'ghost' }, 'Discard');
      const doubt = action === 'summarize' || action === 'terms' ? '' : checkRework(original, result.text);
      const note = h('p', { class: `field-note${doubt ? ' note-doubt' : ''}`, 'aria-live': 'polite' }, doubt || 'Edit anything below before you use it.');
      // A note holds up to 20,000 characters. Say so instead of cutting the end off.
      const use = (text, how) => {
        if (text.length > NOTE_LIMIT) { note.textContent = `That’s too long for one note (${text.length.toLocaleString()} of ${NOTE_LIMIT.toLocaleString()} characters). ${how === 'append' ? 'Use “Replace my note”, or shorten' : 'Shorten'} it first.`; note.classList.add('note-doubt'); return; }
        onApply(text, how);
        dialog.close();
      };
      replace.addEventListener('click', () => use(preview.value, 'replace'));
      below.addEventListener('click', () => use(`${body.value.trimEnd()}\n\n---\n\n${preview.value}`, 'append'));
      discard.addEventListener('click', () => dialog.close());
      dialog.replaceChildren(h('h2', { id: 'note-tools-title' }, `${label}: check it first`), note, preview, h('div', { class: 'dialog-actions' }, discard, below, replace));
      preview.focus();
    });
    return button;
  }));
  const dialog = h('dialog', { class: 'dialog note-tools-dialog', 'aria-labelledby': 'note-tools-title' }, h('h2', { id: 'note-tools-title' }, '✨ AI for this note'), options, status, h('div', { class: 'dialog-actions' }, cancel));
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

const AI_CARD_ERRORS = {
  'signed-out': 'Sign in to use AI flashcards.',
  unavailable: 'AI flashcards aren’t set up on this site yet.',
  locked: 'AI is turned off in Settings › Family controls.',
  slow: 'The AI took too long. Try again in a minute; your automatic cards are unchanged.',
  busy: 'The AI is busy right now. Try again in a minute; your automatic cards are unchanged.',
  empty: 'The AI didn’t find facts to test in this note. Your automatic cards are unchanged.',
  failed: 'AI couldn’t make cards right now. Your automatic cards are unchanged.'
};
async function aiCardsFor(text) {
  if (!supabaseConfigured) return { error: 'unavailable' };
  if (aiLocked()) return { error: 'locked' };
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: 'signed-out' };
    // Give up after 75 seconds rather than leaving "Writing cards…" up forever.
    const timeout = new Promise(resolve => { window.setTimeout(() => resolve({ timedOut: true }), 75_000); });
    const reply = await Promise.race([supabase.functions.invoke('nadir-coach', { body: { task: 'flashcards', text: text.slice(0, 12000) } }), timeout]);
    if (reply.timedOut) return { error: 'slow' };
    const { data, error } = reply;
    if (error) return { error: error.context?.status === 429 ? 'busy' : 'failed' };
    if (!Array.isArray(data?.cards)) return { error: 'failed' };
    const cards = data.cards.filter(card => typeof card?.front === 'string' && typeof card?.back === 'string').slice(0, 40);
    return cards.length ? { cards } : { error: 'empty' };
  } catch {
    return { error: 'failed' };
  }
}

// "Study these" / "Quiz me" for one note: switches to the Study tab and starts right away.
function noteStudyActions(noteId, count) {
  const go = mode => { location.hash = 'study'; document.dispatchEvent(new CustomEvent('study-note', { detail: { noteId, mode } })); };
  const study = h('button', { type: 'button', class: 'small-btn' }, `Study these ${count}`);
  study.addEventListener('click', () => go('study'));
  const quiz = h('button', { type: 'button', class: 'ghost small-btn', disabled: count < 4, title: count < 4 ? 'Needs at least 4 cards' : '' }, 'Quiz me');
  quiz.addEventListener('click', () => go('quiz'));
  return h('div', { class: 'note-study-actions' }, study, quiz);
}

/** Opens the "Paste notes" dialog: paste anything, get a note plus flashcards. */
export function openPasteDialog({ upload = false } = {}) {
  const dialog = h('dialog', { class: 'dialog paste-dialog', 'aria-labelledby': 'paste-title' });
  const text = h('textarea', { id: 'paste-text', rows: '10', maxlength: '20000', placeholder: 'Paste class notes, a sermon outline, a study guide, vocabulary… anything.', 'aria-describedby': 'paste-found' });
  const title = h('input', { type: 'text', id: 'paste-title-input', maxlength: '120', placeholder: 'Title (optional)', 'aria-label': 'Note title (optional)' });
  const notebook = h('select', { 'aria-label': 'Class' }, getState().studyNotebooks.map(book => h('option', { value: book }, book)));
  const unitList = h('datalist', { id: 'paste-units' });
  const unit = h('input', { type: 'text', id: 'paste-unit', maxlength: '60', placeholder: 'Unit (optional), e.g. Stoichiometry', 'aria-label': 'Unit (optional)', list: 'paste-units', autocomplete: 'off' });
  const syncUnits = () => unitList.replaceChildren(...[...new Set(getState().studyNotes.filter(note => note.notebook === notebook.value && note.unit).map(note => note.unit))].map(name => h('option', { value: name })));
  notebook.addEventListener('change', syncUnits);
  syncUnits();
  // Upload: text files are read here; PDFs and photos go to the AI study tools (after consent).
  const fileInput = h('input', { type: 'file', accept: ACCEPT, class: 'sr', tabindex: '-1', 'aria-hidden': 'true', id: 'paste-file', 'aria-label': 'Choose a file' });
  const uploadButton = h('button', { type: 'button', class: 'ghost', 'data-upload-notes': '' }, '📎 Upload a file');
  const uploadNote = h('p', { class: 'field-note', 'aria-live': 'polite' }, 'Notes, a study guide or a past test: PDF, photo or text file, up to 4 MB.');
  uploadButton.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    uploadButton.disabled = true;
    uploadNote.textContent = `Reading ${file.name}…`;
    const result = await readStudyFile(file, 'notes');
    uploadButton.disabled = false;
    if (result.error) { uploadNote.textContent = result.error; return; }
    text.value = result.text;
    if (!title.value.trim()) title.value = result.title;
    uploadNote.textContent = `Read ${file.name}. Check the text below, fix anything that looks off, then save.`;
    update_();
    text.focus();
  });
  const found = h('p', { id: 'paste-found', class: 'paste-found', 'aria-live': 'polite' }, 'Alterity will find definitions, key terms, verses, dates and questions in your notes.');
  const preview = h('ul', { class: 'paste-preview' });
  const create = h('button', { value: 'ok', disabled: true }, 'Make flashcards');
  const update_ = () => {
    const cards = extractCards(text.value);
    create.disabled = !text.value.trim();
    create.textContent = text.value.trim() && !cards.length ? 'Save note' : 'Make flashcards';
    found.textContent = !text.value.trim() ? 'Alterity will find definitions, key terms, verses, dates and questions in your notes.' : cards.length ? `Found ${cards.length} flashcard${cards.length === 1 ? '' : 's'}. You can review and hide any of them after saving.` : 'No flashcards found yet. The note will still be saved, and you can add cards by hand.';
    preview.replaceChildren(...cards.slice(0, 3).map(card => h('li', {}, h('strong', {}, card.front), h('span', {}, card.back.split('\n')[0]))));
    if (cards.length > 3) preview.append(h('li', { class: 'more' }, `+ ${cards.length - 3} more`));
  };
  text.addEventListener('input', update_);
  // Paste, one tap, done: AI puts the notes in order right here. "Put mine back" undoes it.
  const organize = supabaseConfigured ? h('button', { type: 'button', class: 'ghost', 'data-paste-organize': '' }, '✨ Organize it for me') : null;
  const putBack = h('button', { type: 'button', class: 'link-btn', 'data-paste-undo': '', hidden: true }, 'Put mine back');
  const organizeNote = h('p', { class: 'field-note', 'aria-live': 'polite' }, 'Adds headings and bullets and groups what belongs together.');
  let mine = null;
  organize?.addEventListener('click', async () => {
    const before = text.value;
    if (before.trim().length < 20) { organizeNote.textContent = 'Paste or write some notes first.'; text.focus(); return; }
    if (!(await confirmAiStudy())) return;
    const busy = [organize, uploadButton, create];
    busy.forEach(button => { button.disabled = true; });
    putBack.hidden = true;
    text.readOnly = true;
    organize.setAttribute('aria-busy', 'true');
    organizeNote.classList.remove('note-doubt');
    const result = await aiEditNote(before, 'organize', { onStatus: words => { organizeNote.textContent = words; }, stopped: () => !dialog.isConnected });
    if (!dialog.isConnected) return;
    busy.forEach(button => { button.disabled = false; });
    text.readOnly = false;
    organize.removeAttribute('aria-busy');
    if (!result.text) { organizeNote.textContent = (NOTE_ERRORS[result.error] || NOTE_ERRORS.failed).replace('Your note is', 'Your notes are'); return; }
    if (result.text.length > NOTE_LIMIT) { organizeNote.textContent = 'The organized version is too long for one note. Paste half at a time. Your notes are unchanged.'; return; }
    mine = before;
    text.value = result.text;
    text.scrollTop = 0;
    putBack.hidden = false;
    const doubt = checkRework(before, result.text);
    organizeNote.classList.toggle('note-doubt', Boolean(doubt));
    organizeNote.textContent = doubt || 'Organized. Read it over, change anything, then save.';
    update_();
  });
  putBack.addEventListener('click', () => { text.value = mine; putBack.hidden = true; organizeNote.classList.remove('note-doubt'); organizeNote.textContent = 'Your own version is back.'; update_(); text.focus(); });
  const form = h('form', { method: 'dialog' },
    h('h2', { id: 'paste-title' }, 'Add notes'),
    h('p', {}, 'Paste notes in any format, or upload a file. AI can put them in order, and flashcards are made automatically.'),
    h('div', { class: 'paste-upload' }, uploadButton, fileInput, uploadNote),
    text, organize ? h('div', { class: 'paste-organize' }, organize, putBack, organizeNote) : null,
    h('div', { class: 'paste-fields' }, title, notebook, unit, unitList), found, preview,
    h('div', { class: 'dialog-actions' }, h('button', { value: 'cancel', class: 'ghost', formnovalidate: true }, 'Cancel'), create));
  dialog.append(form);
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    const body = text.value.trim();
    dialog.remove();
    if (dialog.returnValue !== 'ok' || !body) return;
    const firstLine = body.split('\n').find(line => line.trim()) || '';
    const note = { id: uid('note'), title: title.value.trim() || firstLine.replace(/^#+\s*/, '').slice(0, 80), body, notebook: notebook.value, unit: unit.value.trim().slice(0, 60), pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
    update(state => { state.studyNotes.unshift(note); });
    const count = cardsFromNote(note).length;
    document.dispatchEvent(new CustomEvent('notes-changed'));
    document.dispatchEvent(new CustomEvent('open-note', { detail: note.id }));
    toast(count ? `Saved with ${count} flashcard${count === 1 ? '' : 's'}` : 'Note saved', count ? { actionLabel: 'Study now', duration: 6000, onAction: () => { location.hash = 'study'; } } : {});
  });
  dialog.showModal();
  text.focus();
  if (upload) fileInput.click();
}

// ---------- Deleting study things ----------
const STUDY_KEYS = ['studyNotebooks', 'studyNotes', 'studyCards', 'studyExams', 'studyMissed', 'studyTests', 'studyWeights', 'studyGrades'];
const snapshotStudy = () => JSON.parse(JSON.stringify(Object.fromEntries(STUDY_KEYS.map(key => [key, getState()[key]]))));
const restoreStudy = snapshot => update(state => { STUDY_KEYS.forEach(key => { state[key] = snapshot[key]; }); });

/** What deleting a class would remove, for the confirm message. */
export function classContents(name, state = getState()) {
  const cards = allCards(state).filter(card => (card.deck || 'General') === name);
  return { notes: state.studyNotes.filter(note => note.notebook === name).length, cards: cards.length, tests: state.studyTests.filter(test => test.deck === name).length };
}

/** Deletes a class with its notes, flashcards, test date, practice tests and missed questions. "General" is emptied but stays. */
export function deleteClass(name) {
  const snapshot = snapshotStudy();
  const gone = new Set(allCards().filter(card => (card.deck || 'General') === name).map(card => card.id));
  update(state => {
    state.studyNotes = state.studyNotes.filter(note => note.notebook !== name);
    state.studyNotebooks = state.studyNotebooks.filter(book => book !== name || book === 'General');
    gone.forEach(id => { delete state.studyCards[id]; });
    Object.entries(state.studyCards).forEach(([id, card]) => { if (card.manual && (card.deck || 'General') === name) delete state.studyCards[id]; });
    delete state.studyExams[name];
    if (state.studyWeights) delete state.studyWeights[name];
    if (state.studyGrades) delete state.studyGrades[name];
    state.studyMissed = state.studyMissed.filter(item => item.deck !== name);
    state.studyTests = state.studyTests.filter(test => test.deck !== name);
  });
  notifyStudyChanged();
  return () => { restoreStudy(snapshot); notifyStudyChanged(); };
}

/** Deletes one flashcard you added by hand (cards from notes are hidden from the note instead). */
export function deleteCard(id) {
  const snapshot = snapshotStudy();
  update(state => { delete state.studyCards[id]; });
  notifyStudyChanged();
  return () => { restoreStudy(snapshot); notifyStudyChanged(); };
}

/** Takes a topic off the weak list: its saved missed questions go, test misses and card lapses for it reset. */
export function dismissTopic(deck, topic) {
  const snapshot = snapshotStudy();
  const label = String(topic).trim().toLowerCase();
  const same = text => String(text || '').trim().slice(0, 80).toLowerCase() === label;
  const cardIds = new Set(allCards().filter(card => (card.deck || 'General') === deck && same(card.front.slice(0, 60))).map(card => card.id));
  update(state => {
    state.studyMissed = state.studyMissed.filter(item => !(item.deck === deck && same(item.topic || item.question.slice(0, 60))));
    state.studyTests.forEach(test => { if (test.deck === deck) Object.keys(test.weak || {}).forEach(name => { if (same(name)) delete test.weak[name]; }); });
    cardIds.forEach(id => { if (state.studyCards[id]) state.studyCards[id].lapses = 0; });
  });
  notifyStudyChanged();
  return () => { restoreStudy(snapshot); notifyStudyChanged(); };
}

function notifyStudyChanged() {
  document.dispatchEvent(new CustomEvent('cards-changed'));
  document.dispatchEvent(new CustomEvent('notes-changed'));
}

/** Asks first, then deletes a class, with Undo. Calls after() once done (and again after Undo). */
export async function confirmDeleteClass(name, after = () => {}) {
  const { notes, cards, tests } = classContents(name);
  const parts = [notes && `${notes} note${notes === 1 ? '' : 's'}`, cards && `${cards} flashcard${cards === 1 ? '' : 's'}`, tests && `${tests} practice test${tests === 1 ? '' : 's'}`].filter(Boolean);
  const general = name === 'General';
  const ok = await confirmDialog({
    title: general ? 'Empty General?' : `Delete “${name}”?`,
    message: `${parts.length ? `This deletes ${parts.join(', ')}, ` : 'This deletes '}its test date and missed questions${general ? '. The General class itself stays.' : ' and the class.'} You can undo for a few seconds.`,
    confirmLabel: general ? 'Empty it' : 'Delete class', danger: true
  });
  if (!ok) return false;
  const undo = deleteClass(name);
  toast(general ? 'General emptied' : `${name} deleted`, { actionLabel: 'Undo', duration: 7000, onAction: () => { undo(); after(); } });
  after();
  return true;
}

export function allCards(state = getState()) {
  const fromNotes = state.studyNotes.flatMap(cardsFromNote);
  const manual = Object.entries(state.studyCards).filter(([, card]) => card.manual).map(([id, card]) => ({ id, front: card.front, back: card.back, deck: card.deck || 'General' }));
  return [...fromNotes, ...manual].map(card => ({ ...card, schedule: state.studyCards[card.id] || null }));
}

const isDue = (card, now = Date.now()) => !card.schedule?.due || card.schedule.due <= now;
export function dueCount(state = getState()) {
  const cards = allCards(state);
  const reviews = cards.filter(card => card.schedule?.reps && isDue(card)).length;
  const fresh = Math.min(NEW_PER_SESSION, cards.filter(card => !card.schedule?.reps).length);
  return reviews + fresh;
}

// Days until a deck's test date (counting the test day), or null when no upcoming test is set.
export function daysUntilTest(deck, state = getState(), now = Date.now()) {
  const date = state.studyExams?.[deck];
  if (!date) return null;
  const [year, month, day] = date.split('-').map(Number);
  const today = new Date(now); today.setHours(12, 0, 0, 0);
  // Whole calendar days, so "Friday" is 3 days away on Tuesday at any hour.
  const days = Math.round((new Date(year, month - 1, day, 12).getTime() - today.getTime()) / DAY);
  return days >= 0 ? days : null;
}
// "Learned" = answered correctly at least twice in a row; "mastered" = scheduled three weeks out.
export const isLearned = card => (card.schedule?.reps || 0) >= 2;
export const isMastered = card => (card.schedule?.interval || 0) >= 21;

// Simplified SM-2, the algorithm behind Anki's scheduling. With a test coming up, intervals are
// capped so every card comes back at least once more before the test day.
export function nextSchedule(previous, grade, now = Date.now(), testInDays = null) {
  const result = baseSchedule(previous, grade, now);
  if (testInDays === null || grade === 'again') return result;
  const cap = Math.max(1, Math.floor(testInDays / 2));
  return result.interval > cap ? { ...result, interval: cap, due: now + cap * DAY } : result;
}
function baseSchedule(previous, grade, now) {
  const card = { ease: 2.5, interval: 0, reps: 0, lapses: 0, ...previous };
  if (grade === 'again') return { ...card, ease: Math.max(1.3, card.ease - 0.2), interval: 0, reps: 0, lapses: card.lapses + 1, due: now + 60_000 };
  let interval;
  if (grade === 'hard') interval = Math.max(1, Math.round(card.interval * 1.2) || 1);
  else if (grade === 'good') interval = card.reps === 0 ? 1 : card.reps === 1 ? 3 : Math.round(card.interval * card.ease);
  else interval = card.reps === 0 ? 4 : Math.round(card.interval * card.ease * 1.3);
  const ease = grade === 'hard' ? Math.max(1.3, card.ease - 0.15) : grade === 'easy' ? card.ease + 0.15 : card.ease;
  return { ...card, ease, interval, reps: card.reps + 1, due: now + interval * DAY };
}
const describeInterval = schedule => schedule.interval === 0 ? '<1 min' : schedule.interval === 1 ? '1 day' : schedule.interval < 30 ? `${schedule.interval} days` : `${Math.round(schedule.interval / 30)} mo`;

export function addToParkingLot(text) {
  const time = new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  update(state => {
    let note = state.studyNotes.find(item => item.id === PARKING_ID);
    if (!note) {
      note = { id: PARKING_ID, title: 'Parking lot', body: 'Thoughts parked during focus sessions. Deal with them later.\n', notebook: 'Parking lot', pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
      state.studyNotes.unshift(note);
    }
    note.body = `${note.body.replace(/\s*$/, '')}\n- [ ] ${text} (${time})`;
    note.updatedAt = Date.now();
    if (!state.studyNotebooks.includes('Parking lot')) state.studyNotebooks.push('Parking lot');
  });
  document.dispatchEvent(new CustomEvent('notes-changed'));
}

/* ---------------- Notes ---------------- */

export function initNotes() {
  let selecting = false;
  const selected = new Set();
  let filter = 'All';
  let unitFilter = '';
  let query = '';
  let currentId = null;
  let saveTimer = null;
  // Notes save when you pause. Leaving the page, another app coming up, or opening another note saves right away.
  let waiting = null;
  function flushNote() { const save = waiting; waiting = null; window.clearTimeout(saveTimer); save?.(); }
  window.addEventListener('pagehide', flushNote);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNote(); });
  const layout = $('#notes-layout');

  $('#note-search').addEventListener('input', event => { query = event.target.value.trim().toLowerCase(); renderList(); });
  $('#new-note').addEventListener('click', () => { currentId = null; renderEditor(); layout.dataset.view = 'editor'; });
  $('#paste-notes').addEventListener('click', () => openPasteDialog());
  $('#upload-notes')?.addEventListener('click', () => openPasteDialog({ upload: true }));
  document.addEventListener('notes-changed', () => {
    if (filter !== 'All' && !getState().studyNotebooks.includes(filter)) { filter = 'All'; unitFilter = ''; }
    const gone = currentId && currentId !== PARKING_ID && !notes().some(note => note.id === currentId);
    if (gone) currentId = null;
    renderChips(); renderList();
    if (currentId === PARKING_ID || gone) renderEditor();
  });
  document.addEventListener('open-note', event => { currentId = event.detail; renderList(); renderEditor(); layout.dataset.view = 'editor'; });
  renderChips();
  renderList();
  renderEditor();

  function notes() { return getState().studyNotes; }
  function renderChips() {
    const books = ['All', ...getState().studyNotebooks];
    const chips = books.map(book => {
      const button = h('button', { type: 'button', class: 'nb-chip', 'aria-pressed': String(book === filter) }, book);
      button.addEventListener('click', () => { filter = book; unitFilter = ''; renderChips(); renderList(); });
      return button;
    });
    const add = h('button', { type: 'button', class: 'nb-chip nb-add', 'aria-label': 'New class' }, '+ Class');
    add.addEventListener('click', () => promptNotebook(name => { filter = name; unitFilter = ''; renderChips(); renderList(); }));
    // Units inside the picked class, like Chemistry → Stoichiometry.
    const units = filter === 'All' ? [] : [...new Set(notes().filter(note => note.notebook === filter && note.unit).map(note => note.unit))].sort();
    if (unitFilter && !units.includes(unitFilter)) unitFilter = '';
    const unitRow = units.length ? h('div', { class: 'unit-chips', role: 'group', 'aria-label': `Units in ${filter}` }, ...['', ...units].map(name => {
      const button = h('button', { type: 'button', class: 'nb-chip unit-chip', 'aria-pressed': String(name === unitFilter) }, name || 'All units');
      button.addEventListener('click', () => { unitFilter = name; renderChips(); renderList(); });
      return button;
    })) : null;
    // The picked class can be deleted (General can only be emptied).
    const removable = filter !== 'All';
    const removeClass = removable ? h('button', { type: 'button', class: 'nb-chip nb-delete', 'data-delete-class': filter, 'aria-label': `${filter === 'General' ? 'Empty' : 'Delete'} class ${filter}` }, filter === 'General' ? 'Empty General' : `Delete ${filter}`) : null;
    removeClass?.addEventListener('click', () => confirmDeleteClass(filter, () => { renderChips(); renderList(); }));
    $('#notebook-chips').replaceChildren(...[...chips, add, removeClass].filter(Boolean));
    // Units get their own row under the (sideways-scrolling) class chips.
    let unitSlot = $('#unit-chips');
    if (!unitSlot) { unitSlot = h('div', { id: 'unit-chips' }); $('#notebook-chips').after(unitSlot); }
    unitSlot.replaceChildren(...(unitRow ? [unitRow] : []));
  }
  function renderList() {
    const items = notes()
      .filter(note => filter === 'All' || note.notebook === filter)
      .filter(note => !unitFilter || note.unit === unitFilter)
      .filter(note => !query || `${note.title} ${note.body}`.toLowerCase().includes(query))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    const list = $('#note-list');
    list.replaceChildren();
    renderSelectBar(items);
    if (!items.length) {
      list.append(query || notes().length ? h('li', { class: 'empty' }, query ? 'No notes match your search.' : 'No notes in this class yet.') : emptyState('li', 'No notes yet. Your class notes become flashcards automatically.', 'Write your first note', '#new-note'));
      return;
    }
    items.forEach(note => {
      const snippet = note.body.replace(/[#*>\-\[\]]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90);
      const cards = cardsFromNote(note).length;
      const button = h('button', { type: 'button', class: 'note-item', 'aria-current': String(note.id === currentId) },
        h('span', { class: 'note-item-title' }, note.pinned ? '📌 ' : '', note.title || 'Untitled'),
        h('span', { class: 'note-item-snippet' }, snippet || 'Empty note'),
        h('span', { class: 'note-item-meta' }, `${note.notebook}${note.unit ? ` › ${note.unit}` : ''} · ${new Date(note.updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}${cards ? ` · ${cards} card${cards === 1 ? '' : 's'}` : ''}`));
      if (selecting) button.setAttribute('aria-pressed', String(selected.has(note.id)));
      button.addEventListener('click', () => {
        if (selecting) { if (selected.has(note.id)) selected.delete(note.id); else selected.add(note.id); renderList(); $('.bulk-stack')?.classList.add('is-bumped'); setTimeout(() => $('.bulk-stack')?.classList.remove('is-bumped'), 250); return; }
        currentId = note.id; renderList(); renderEditor(); layout.dataset.view = 'editor';
      });
      list.append(h('li', {}, button));
    });
  }

  // Multi-selection: pick several notes, watch them stack up, then move or delete them together.
  function renderSelectBar(items) {
    const list = $('#note-list');
    let toggle = $('#note-select-toggle');
    if (!toggle) {
      toggle = h('button', { type: 'button', class: 'ghost small-btn', id: 'note-select-toggle', 'aria-pressed': 'false' }, 'Select');
      toggle.addEventListener('click', () => { selecting = !selecting; selected.clear(); renderList(); });
      list.before(toggle);
    }
    toggle.hidden = !notes().length;
    toggle.textContent = selecting ? 'Done' : 'Select';
    toggle.setAttribute('aria-pressed', String(selecting));
    for (const id of [...selected]) if (!items.some(note => note.id === id)) selected.delete(id);
    $('#note-bulk-bar')?.remove();
    if (!selecting) return;
    const count = selected.size;
    const move = h('select', { 'aria-label': 'Move selected notes to class' }, h('option', { value: '' }, 'Move to…'), ...getState().studyNotebooks.map(name => h('option', { value: name }, name)));
    const remove = h('button', { type: 'button', class: 'ghost danger' }, 'Delete');
    const all = h('button', { type: 'button', class: 'ghost' }, count === items.length ? 'Select none' : 'Select all');
    const bar = h('div', { class: 'bulk-bar', id: 'note-bulk-bar', role: 'region', 'aria-label': 'Selected notes' },
      h('span', { class: 'bulk-stack', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'), h('b', {}, String(count))),
      h('strong', { 'aria-live': 'polite' }, count ? `${count} selected` : 'Tap notes to select'), all, count ? move : null, count ? remove : null);
    all.addEventListener('click', () => { if (count === items.length) selected.clear(); else items.forEach(note => selected.add(note.id)); renderList(); });
    move.addEventListener('change', () => {
      if (!move.value) return;
      const target = move.value;
      const before = notes().filter(note => selected.has(note.id)).map(note => ({ id: note.id, notebook: note.notebook, unit: note.unit }));
      update(state => { state.studyNotes.forEach(note => { if (selected.has(note.id)) { note.notebook = target; note.unit = ''; } }); });
      toast(`Moved ${before.length} note${before.length === 1 ? '' : 's'} to ${target}`, { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => { before.forEach(old => { const note = state.studyNotes.find(item => item.id === old.id); if (note) { note.notebook = old.notebook; note.unit = old.unit; } }); }); renderList(); } });
      selected.clear(); selecting = false; renderList(); renderChips();
    });
    remove.addEventListener('click', () => {
      const saved = getState().studyNotes;
      const gone = saved.filter(note => selected.has(note.id)).length;
      update(state => { state.studyNotes = state.studyNotes.filter(note => !selected.has(note.id)); });
      if (selected.has(currentId)) { currentId = null; renderEditor(); }
      selected.clear(); selecting = false; renderList();
      document.dispatchEvent(new CustomEvent('cards-changed'));
      toast(`Deleted ${gone} note${gone === 1 ? '' : 's'}`, { actionLabel: 'Undo', duration: 6000, onAction: () => { update(state => { state.studyNotes = saved; }); renderList(); document.dispatchEvent(new CustomEvent('cards-changed')); } });
    });
    list.before(bar);
  }
  function createNote(template) {
    const notebook = filter === 'All' ? (getState().studyNotebooks[0] || 'General') : filter;
    const note = { id: uid('note'), title: template.title, body: template.body, notebook, unit: filter === 'All' ? '' : unitFilter, pinned: false, createdAt: Date.now(), updatedAt: Date.now() };
    update(state => { state.studyNotes.unshift(note); });
    currentId = note.id;
    renderList();
    renderEditor();
    $('#note-title')?.focus();
  }
  function renderEditor() {
    flushNote();
    const editor = $('#note-editor');
    const note = notes().find(item => item.id === currentId);
    const back = h('button', { type: 'button', class: 'ghost note-back' }, '← All notes');
    back.addEventListener('click', () => { layout.dataset.view = 'list'; });
    if (!note) {
      editor.replaceChildren(back, h('div', { class: 'note-empty' },
        h('h2', {}, 'Start a note'),
        h('p', {}, 'Pick a starting point. You can change anything later.'),
        h('div', { class: 'template-grid' }, TEMPLATES.map(template => {
          const button = h('button', { type: 'button', class: 'template' }, h('strong', {}, template.label), h('span', {}, template.id === 'blank' ? 'Start from scratch' : template.id === 'lecture' ? 'Key ideas and flashcards' : template.id === 'sermon' ? 'Passage, takeaways, application' : 'Goals and checklist'));
          button.addEventListener('click', () => createNote(template));
          return button;
        })),
        h('p', { class: 'tip' }, h('strong', {}, 'Flashcards are automatic: '), 'definitions, key terms, verses, dates and questions in your notes become cards in Study. Want an exact card? Write ', h('code', {}, 'question :: answer'), '.')));
      return;
    }
    const title = h('input', { type: 'text', id: 'note-title', class: 'note-title', value: note.title, placeholder: 'Untitled', maxlength: '120', 'aria-label': 'Note title' });
    const notebook = h('select', { 'aria-label': 'Class' }, [...getState().studyNotebooks.map(book => h('option', { value: book }, book)), h('option', { value: '__new' }, '+ New class…')]);
    notebook.value = note.notebook;
    const unitList = h('datalist', { id: 'note-units' }, ...[...new Set(notes().filter(item => item.notebook === note.notebook && item.unit).map(item => item.unit))].map(name => h('option', { value: name })));
    const unit = h('input', { type: 'text', id: 'note-unit', class: 'note-unit', value: note.unit || '', maxlength: '60', placeholder: 'Unit', 'aria-label': 'Unit (optional)', list: 'note-units', autocomplete: 'off' });
    unit.addEventListener('change', () => {
      update(state => { const item = state.studyNotes.find(entry => entry.id === note.id); if (item) item.unit = unit.value.trim().slice(0, 60); });
      renderChips();
      renderList();
      document.dispatchEvent(new CustomEvent('cards-changed'));
    });
    const pin = h('button', { type: 'button', class: 'icon-btn small', 'aria-pressed': String(note.pinned), 'aria-label': note.pinned ? 'Unpin note' : 'Pin note', title: 'Pin' }, '📌');
    const remove = h('button', { type: 'button', class: 'icon-btn small', 'aria-label': 'Delete note', title: 'Delete' }, '🗑');
    const body = h('textarea', { class: 'note-body', 'aria-label': 'Note text', placeholder: 'Start writing or paste your notes…\n\nFlashcards are made automatically from what you write.' });
    body.value = note.body;
    // Select text in the note and a small toolbar appears: bold, italic, heading, list, flashcard.
    requestAnimationFrame(() => { if (body.isConnected) selectionToolbar(body); });
    const status = h('span', { class: 'save-status', 'aria-live': 'polite' }, 'Saved');
    const meta = h('span', { class: 'note-meta' });
    const preview = h('div', { class: 'note-preview', hidden: true });
    const previewToggle = h('button', { type: 'button', class: 'ghost small-btn', 'aria-pressed': 'false' }, 'Preview');
    const aiTools = supabaseConfigured ? h('button', { type: 'button', class: 'ghost small-btn', 'data-note-ai': '' }, '✨ AI') : null;
    aiTools?.addEventListener('click', () => openNoteTools(body, (text, how) => {
      const before = body.value;
      body.value = text;
      queueSave(0);
      toast(how === 'replace' ? 'Note updated by AI' : 'AI version added below', { actionLabel: 'Undo', duration: 6000, onAction: () => { body.value = before; queueSave(0); } });
    }));
    const tools = [['B', 'Bold', '**', '**'], ['•', 'Bullet list', '\n- ', ''], ['☐', 'Checklist item', '\n- [ ] ', ''], ['H', 'Heading', '\n## ', ''], ['::', 'Make a flashcard', ' :: ', '']].map(([label, name, before, after]) => {
      const button = h('button', { type: 'button', class: 'tool', 'aria-label': name, title: name }, label);
      button.addEventListener('click', () => { insert(body, before, after); queueSave(); });
      return button;
    });
    const cardPanel = h('details', { class: 'card-panel' });
    let panelOpen = false;
    cardPanel.addEventListener('toggle', () => { panelOpen = cardPanel.open; });
    const currentNote = () => ({ ...(notes().find(item => item.id === note.id) || note), body: body.value });
    const renderCardPanel = () => {
      const candidates = noteCardCandidates(currentNote());
      const active = candidates.filter(card => !card.skipped);
      const hidden = candidates.length - active.length;
      const usingAi = Boolean(currentNote().aiCards?.length);
      const toggleSkip = card => {
        update(state => {
          const item = state.studyNotes.find(entry => entry.id === note.id);
          const skip = new Set(item.skipCards || []);
          if (skip.has(card.id)) skip.delete(card.id); else skip.add(card.id);
          item.skipCards = [...skip];
        });
        renderCardPanel();
        updateMeta();
        renderList();
        document.dispatchEvent(new CustomEvent('cards-changed'));
      };
      const aiButton = h('button', { type: 'button', class: 'ghost small-btn' }, usingAi ? 'Use automatic cards' : '✨ Improve with AI');
      aiButton.addEventListener('click', async () => {
        if (usingAi) {
          update(state => { delete state.studyNotes.find(entry => entry.id === note.id).aiCards; });
          renderCardPanel(); updateMeta(); document.dispatchEvent(new CustomEvent('cards-changed'));
          return;
        }
        if (!(await confirmAiStudy())) return;
        aiButton.disabled = true;
        aiButton.setAttribute('aria-busy', 'true');
        aiButton.textContent = 'Writing cards…';
        const result = await aiCardsFor(body.value);
        if (result.cards?.length) {
          update(state => { state.studyNotes.find(entry => entry.id === note.id).aiCards = result.cards; });
          toast(`AI wrote ${result.cards.length} flashcards`);
          document.dispatchEvent(new CustomEvent('cards-changed'));
        } else {
          toast(AI_CARD_ERRORS[result.error] || AI_CARD_ERRORS.failed, { duration: 7000 });
        }
        renderCardPanel();
        updateMeta();
      });
      cardPanel.replaceChildren(
        h('summary', {}, h('span', {}, `Flashcards from this note (${active.length})`), hidden ? h('small', {}, `${hidden} hidden`) : null),
        h('p', { class: 'card-panel-hint' }, usingAi ? 'These cards were written by AI from your note.' : 'Made automatically from your note. Hide any you don’t want.', supabaseConfigured ? aiButton : null),
        active.length ? noteStudyActions(note.id, active.length) : null,
        candidates.length ? h('ul', { class: 'card-panel-list' }, candidates.map(card => {
          const button = h('button', { type: 'button', class: 'icon-btn small', 'aria-label': `${card.skipped ? 'Restore' : 'Hide'} card: ${card.front}`, title: card.skipped ? 'Restore' : 'Hide' }, card.skipped ? '↺' : '×');
          button.addEventListener('click', () => toggleSkip(card));
          return h('li', { class: card.skipped ? 'is-skipped' : '' }, h('span', { class: 'card-kind' }, KIND_LABELS[card.kind] || 'Card'), h('div', { class: 'card-qa' }, h('strong', {}, card.front), h('span', {}, card.back)), button);
        })) : emptyState('p', 'No flashcards yet. Write notes with definitions (“Term: meaning”) and they turn into cards.', 'Open notes', () => { location.hash = 'notes'; }));
      cardPanel.open = panelOpen;
    };
    const updateMeta = () => {
      const words = body.value.trim() ? body.value.trim().split(/\s+/).length : 0;
      const cards = cardsFromNote(currentNote()).length;
      meta.replaceChildren(`${words} word${words === 1 ? '' : 's'}`);
      if (cards) {
        const link = h('button', { type: 'button', class: 'link-btn' }, `${cards} flashcard${cards === 1 ? '' : 's'} → Study`);
        link.addEventListener('click', () => { location.hash = 'study'; });
        meta.append(' · ', link);
      }
    };
    function queueSave(delay = 400) {
      status.textContent = 'Saving…';
      window.clearTimeout(saveTimer);
      waiting = () => {
        update(state => { const item = state.studyNotes.find(entry => entry.id === note.id); if (item) { item.title = title.value.trim(); item.body = body.value.slice(0, 20000); item.updatedAt = Date.now(); } });
      };
      saveTimer = window.setTimeout(() => {
        flushNote();
        status.textContent = 'Saved';
        updateMeta();
        renderCardPanel();
        renderList();
        document.dispatchEvent(new CustomEvent('cards-changed'));
      }, delay);
    }
    // Notes save as you type; Ctrl/Cmd+S or Ctrl/Cmd+Enter saves right away and confirms it.
    const saveShortcut = event => {
      if (!(event.ctrlKey || event.metaKey) || !(event.key === 's' || event.key === 'S' || event.key === 'Enter')) return;
      event.preventDefault();
      queueSave(0);
      saved('Note saved.', { duration: 2000 });
    };
    title.addEventListener('keydown', saveShortcut);
    body.addEventListener('keydown', saveShortcut);
    title.addEventListener('input', queueSave);
    body.addEventListener('input', () => { queueSave(); updateMeta(); });
    body.addEventListener('paste', () => window.setTimeout(() => {
      const count = cardsFromNote(currentNote()).length;
      if (count) { panelOpen = true; toast(`Found ${count} flashcard${count === 1 ? '' : 's'} in your notes`, { duration: 2500 }); }
    }, 450));
    body.addEventListener('keydown', event => { if (event.key === 'Enter') continueList(event, body) && queueSave(); });
    notebook.addEventListener('change', () => {
      if (notebook.value === '__new') { promptNotebook(name => { update(state => { state.studyNotes.find(item => item.id === note.id).notebook = name; }); renderChips(); renderList(); renderEditor(); }, () => { notebook.value = note.notebook; }); return; }
      update(state => { state.studyNotes.find(item => item.id === note.id).notebook = notebook.value; });
      renderList();
      toast(`Moved to ${notebook.value}`, { duration: 1500 });
    });
    pin.addEventListener('click', () => { update(state => { const item = state.studyNotes.find(entry => entry.id === note.id); item.pinned = !item.pinned; }); renderList(); renderEditor(); });
    remove.addEventListener('click', async () => {
      const saved = notes().find(item => item.id === note.id);
      update(state => { state.studyNotes = state.studyNotes.filter(item => item.id !== note.id); });
      currentId = null;
      renderList();
      renderEditor();
      layout.dataset.view = 'list';
      document.dispatchEvent(new CustomEvent('cards-changed'));
      toast('Note deleted', { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => { state.studyNotes.unshift(saved); }); currentId = saved.id; renderList(); renderEditor(); document.dispatchEvent(new CustomEvent('cards-changed')); } });
    });
    previewToggle.addEventListener('click', () => {
      const on = preview.hidden;
      preview.hidden = !on;
      body.hidden = on;
      previewToggle.setAttribute('aria-pressed', String(on));
      previewToggle.textContent = on ? 'Edit' : 'Preview';
      if (on) renderPreview(preview, body.value);
    });
    updateMeta();
    renderCardPanel();
    editor.replaceChildren(back,
      h('div', { class: 'note-head' }, title, h('div', { class: 'note-actions' }, pin, remove)),
      h('div', { class: 'note-bar' }, notebook, unit, unitList, h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'Formatting' }, tools), aiTools, previewToggle),
      body, preview, cardPanel,
      h('div', { class: 'note-foot' }, meta, status));
  }
  function promptNotebook(onCreate, onCancel = () => {}) {
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'nb-title' });
    const input = h('input', { type: 'text', maxlength: '40', required: true, 'aria-label': 'Class name', placeholder: 'e.g. Biology, AP History, Romans study' });
    const form = h('form', { method: 'dialog' }, h('h2', { id: 'nb-title' }, 'New class'), input, h('div', { class: 'dialog-actions' }, h('button', { value: 'cancel', class: 'ghost', formnovalidate: true }, 'Cancel'), h('button', { value: 'ok' }, 'Create')));
    dialog.append(form);
    document.body.append(dialog);
    dialog.addEventListener('close', () => {
      const name = input.value.trim();
      dialog.remove();
      if (dialog.returnValue !== 'ok' || !name) { onCancel(); return; }
      update(state => { if (!state.studyNotebooks.includes(name)) state.studyNotebooks.push(name); });
      onCreate(name);
    });
    dialog.showModal();
    input.focus();
  }
}

function insert(textarea, before, after) {
  const { selectionStart: start, selectionEnd: end, value } = textarea;
  const selected = value.slice(start, end);
  textarea.setRangeText(`${before}${selected}${after}`, start, end, 'end');
  if (!selected && after) textarea.setSelectionRange(start + before.length, start + before.length);
  textarea.focus();
}

// Pressing Enter on a list line continues the list, like most note apps.
function continueList(event, textarea) {
  const { selectionStart: position, value } = textarea;
  const lineStart = value.lastIndexOf('\n', position - 1) + 1;
  const line = value.slice(lineStart, position);
  const match = line.match(/^(\s*)(- \[[ x]\] |- |\* |\d+\. )/);
  if (!match) return false;
  event.preventDefault();
  if (line.trim() === match[2].trim()) { textarea.setRangeText('', lineStart, position, 'end'); return true; }
  const marker = match[2].startsWith('- [') ? '- [ ] ' : /^\d+\. /.test(match[2]) ? `${Number.parseInt(match[2], 10) + 1}. ` : match[2];
  textarea.setRangeText(`\n${match[1]}${marker}`, position, position, 'end');
  return true;
}

// Builds the preview with DOM nodes (never innerHTML), so note text can't inject markup.
function renderPreview(container, text) {
  container.replaceChildren();
  let list = null;
  const inline = line => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
    return parts.map(part => part.startsWith('**') && part.endsWith('**') ? h('strong', {}, part.slice(2, -2)) : part);
  };
  text.split('\n').forEach(raw => {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-*] (\[( |x)\] )?(.*)$/);
    if (bullet) {
      if (!list) { list = h('ul', {}); container.append(list); }
      const item = h('li', {}, inline(bullet[3]));
      if (bullet[1]) item.prepend(h('span', { class: 'check', 'aria-hidden': 'true' }, bullet[2] === 'x' ? '☑ ' : '☐ '));
      list.append(item);
      return;
    }
    list = null;
    const card = line.match(/^(.+?)\s*::\s*(.+)$/);
    if (card) { container.append(h('div', { class: 'preview-card' }, h('span', {}, card[1]), h('span', {}, card[2]))); return; }
    if (/^#{1,3} /.test(line)) { container.append(h(line.startsWith('# ') ? 'h2' : 'h3', {}, inline(line.replace(/^#+ /, '')))); return; }
    if (line.trim()) container.append(h('p', {}, inline(line)));
  });
  if (!container.childNodes.length) container.append(h('p', { class: 'empty' }, 'Nothing to preview yet.'));
}

/* ---------------- Study ---------------- */

export function initStudy(onChange = () => {}) {
  const root = $('#study-root');
  let session = null;
  document.addEventListener('cards-changed', () => { if (!session) renderOverview(); onChange(); });
  document.addEventListener('notes-changed', () => { if (!session) renderOverview(); onChange(); });
  document.addEventListener('focus-tab', event => { if (event.detail === 'study' && !session) renderOverview(); });
  document.addEventListener('keydown', handleKeys);
  document.addEventListener('shared-quiz', event => { void openSharedQuiz(event.detail, { onAdded: renderOverview }); });
  document.addEventListener('study-note', event => {
    const { noteId, mode } = event.detail;
    if (mode === 'quiz') startQuiz(null, noteId); else startSession(null, true, noteId);
  });
  renderOverview();

  function decks() {
    const cards = allCards();
    const names = [...new Set(cards.map(card => card.deck))];
    return names.map(name => {
      const deckCards = cards.filter(card => card.deck === name);
      const testIn = daysUntilTest(name);
      const learned = deckCards.filter(isLearned).length;
      // Before a test, everything not yet learned is fair game, spread across the days left.
      const perDay = testIn === null ? 0 : Math.ceil((deckCards.length - learned) / Math.max(1, testIn));
      return { name, total: deckCards.length, due: deckCards.filter(card => card.schedule?.reps && isDue(card)).length, fresh: deckCards.filter(card => !card.schedule?.reps).length, learned, mastered: deckCards.filter(isMastered).length, testIn, perDay };
    }).sort((a, b) => (a.testIn ?? 999) - (b.testIn ?? 999) || (b.due + b.fresh) - (a.due + a.fresh));
  }

  /** A practice test or lesson you left partway: go on from there, or let it go. */
  function continueCard() {
    const run = readStudyRun();
    if (!run) return null;
    const { data } = run;
    const resume = h('button', { type: 'button' }, 'Continue');
    resume.addEventListener('click', () => {
      if (run.kind === 'test') runTest(data.testId, { root, back: renderOverview, resume: data });
      else if (run.kind === 'tutor') runTutor({ root, back: renderOverview, ...data.setup, resume: data.session });
      else { session = { ...data, quiz: true }; renderQuestion(); }
    });
    const discard = h('button', { type: 'button', class: 'ghost' }, 'Discard');
    discard.addEventListener('click', () => { clearStudyRun(); renderOverview(); });
    return h('section', { class: 'card study-continue', 'data-continue': run.kind },
      h('div', {}, h('h2', {}, 'Continue where you left off'), h('p', {}, `${run.title} · ${run.place}`)),
      h('div', { class: 'study-hero-actions' }, resume, discard));
  }

  function renderOverview() {
    const cards = allCards();
    const due = cards.filter(card => card.schedule?.reps && isDue(card)).length;
    const fresh = cards.filter(card => !card.schedule?.reps).length;
    const ready = due + Math.min(NEW_PER_SESSION, fresh);
    const start = h('button', { type: 'button', class: ready ? 'start-btn' : 'start-btn ghost', disabled: !ready }, ready ? `Study now · ${ready} card${ready === 1 ? '' : 's'}` : 'All caught up');
    start.addEventListener('click', () => startSession(null, false));
    const practice = h('button', { type: 'button', class: 'ghost', disabled: !cards.length }, 'Practice all (no scheduling)');
    practice.addEventListener('click', () => startSession(null, true));
    const quiz = h('button', { type: 'button', class: 'ghost', disabled: cards.length < 4, title: cards.length < 4 ? 'Needs at least 4 cards' : '' }, 'Practice test');
    quiz.addEventListener('click', () => startQuiz(null));
    const deckList = decks();
    // replaceChildren prints null as the text "null", so drop the empty slots first.
    root.replaceChildren(...[
      continueCard(),
      h('section', { class: 'card study-hero' },
        h('div', {}, h('h2', {}, cards.length ? (ready ? 'Ready to review' : 'You’re all caught up') : 'Remember what you study'),
          h('p', {}, cards.length ? `${due} due · ${fresh} new · ${cards.length} total. Cards come back right before you’d forget them.` : 'Flashcards here are scheduled with spaced repetition, so you review each one right before you’d forget it.'),
          cards.length ? h('p', { class: 'study-tip' }, 'Best for grades: short daily reviews plus a practice test before the exam. Testing yourself beats rereading.') : null),
        h('div', { class: 'study-hero-actions' }, start, cards.length || getState().studyMissed.length || getState().studyTests.length ? dailyTenButton({ root, back: renderOverview }) : null, quiz, practice, cards.length ? pasteButton('ghost') : null)),
      studyJumpRow(),
      tutorSection({ root, back: renderOverview }),
      studyToolsSection({ root, back: renderOverview, decks: deckList, dueCards: due, glossary: glossarySection() }),
      masterySection({ root, back: renderOverview, cards: () => allCards() }),
      cards.length ? null : h('section', { class: 'card study-how' },
        h('h3', {}, 'Make cards from your notes'),
        h('p', {}, 'Paste notes in any format: class notes, a sermon outline, a vocab list. Alterity finds the definitions, key terms, verses and questions and turns them into flashcards.'),
        h('p', {}, 'Have a Quizlet or Anki set? Export it as text and paste it: each “term, tab, definition” or “term;definition” line becomes a card.'),
        pasteButton()),
      deckList.length ? h('div', { class: 'deck-grid' }, deckList.map(deck => {
        const cramming = deck.testIn !== null && deck.learned < deck.total;
        const ready = deck.due + deck.fresh || cramming;
        const study = h('button', { type: 'button', class: 'ghost', disabled: !deck.total }, cramming ? 'Study for test' : ready ? 'Study' : 'Practice');
        study.addEventListener('click', () => startSession(deck.name, !ready));
        const quizButton = h('button', { type: 'button', class: 'ghost', disabled: deck.total < 4, title: deck.total < 4 ? 'Needs at least 4 cards' : '' }, 'Quiz me');
        quizButton.addEventListener('click', () => startQuiz(deck.name));
        const percent = deck.total ? Math.round(deck.learned / deck.total * 100) : 0;
        const testLine = deck.testIn === null ? null : h('p', { class: 'deck-test' }, deck.testIn === 0 ? 'Test is today. Quick quiz, then rest.' : `Test in ${deck.testIn} day${deck.testIn === 1 ? '' : 's'} · ${deck.learned < deck.total ? `about ${deck.perDay} card${deck.perDay === 1 ? '' : 's'} a day to be ready` : 'every card learned'}`);
        const counts = h('p', {}, h('span', { class: 'due' }, `${deck.due} due`), ' · ', h('span', { class: 'new' }, `${deck.fresh} new`), ` · ${deck.total} total`);
        const body = [
          h('div', { class: 'meter deck-meter', role: 'progressbar', 'aria-label': `${deck.name}: ${percent}% learned`, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent) }, h('div', { style: `width:${percent}%` })),
          h('p', { class: 'deck-learned' }, `${deck.learned} of ${deck.total} learned${deck.mastered ? ` · ${deck.mastered} mastered` : ''}`),
          testLine, testDateControl(deck),
          h('div', { class: 'deck-actions' }, study, quizButton), manageDeck(deck.name)];
        // Up to 3 classes: show everything. More (a full AP schedule): one tap-to-open row per class,
        // with the counts and countdown on the row, and this week's tests already open.
        if (deckList.length <= 3) return h('article', { class: 'deck' }, h('h3', {}, deck.name), counts, ...body);
        const countdown = deck.testIn === null ? null : h('span', { class: 'deck-soon' }, deck.testIn === 0 ? 'Test today' : `Test in ${deck.testIn} day${deck.testIn === 1 ? '' : 's'}`);
        return h('details', { class: 'deck deck-row', ...(deck.testIn !== null && deck.testIn <= 7 ? { open: '' } : {}) },
          h('summary', {}, h('h3', {}, deck.name), counts, countdown), ...body);
      })) : null,
      addCardForm()].filter(Boolean));
  }

  // Manage a deck: delete cards you added by hand, or the whole class.
  function manageDeck(name) {
    const manual = Object.entries(getState().studyCards).filter(([, card]) => card.manual && (card.deck || 'General') === name);
    const rows = manual.map(([id, card]) => {
      const remove = h('button', { type: 'button', class: 'link-btn', 'data-delete-card': id, 'aria-label': `Delete card: ${card.front}` }, 'Delete');
      remove.addEventListener('click', () => { const undo = deleteCard(id); toast('Card deleted', { actionLabel: 'Undo', duration: 6000, onAction: undo }); });
      return h('li', {}, h('span', {}, h('strong', {}, card.front), ' ', h('small', {}, card.back.length > 80 ? `${card.back.slice(0, 77)}…` : card.back)), remove);
    });
    const removeClass = h('button', { type: 'button', class: 'danger small-btn', 'data-delete-deck': name }, name === 'General' ? 'Empty General' : `Delete ${name}`);
    removeClass.addEventListener('click', () => confirmDeleteClass(name));
    return h('details', { class: 'deck-manage' }, h('summary', {}, 'Manage'),
      ...[rows.length ? h('p', { class: 'field-note' }, 'Cards you added:') : null, rows.length ? h('ul', { class: 'deck-manage-cards' }, rows) : null,
        h('p', { class: 'field-note' }, 'Cards made from notes go when you delete or edit the note, or hide them in the note’s flashcard panel.'), removeClass].filter(Boolean));
  }

  // Set or clear a deck's test date; scheduling and the daily target adapt to it.
  function testDateControl(deck) {
    const id = `test-${hash(deck.name)}`;
    const input = h('input', { type: 'date', id, value: getState().studyExams?.[deck.name] || '', min: getDayKey() });
    input.addEventListener('change', () => {
      update(state => { if (input.value) state.studyExams[deck.name] = input.value; else delete state.studyExams[deck.name]; });
      saved(input.value ? `Test date set for ${deck.name}.` : `Test date cleared for ${deck.name}.`);
      renderOverview();
    });
    return h('div', { class: 'deck-date' }, h('label', { for: id }, 'Test date'), input);
  }

  function pasteButton(style = '') {
    const button = h('button', { type: 'button', class: style }, 'Paste notes');
    button.addEventListener('click', openPasteDialog);
    return button;
  }

  function addCardForm() {
    const front = h('textarea', { rows: '2', maxlength: '500', required: true, placeholder: 'e.g. What does “steward” mean?', id: 'card-front' });
    const back = h('textarea', { rows: '2', maxlength: '1000', required: true, placeholder: 'e.g. Someone who manages what belongs to another', id: 'card-back' });
    const deck = h('select', { id: 'card-deck' }, getState().studyNotebooks.map(book => h('option', { value: book }, book)));
    const form = h('form', { class: 'add-card' }, h('label', { for: 'card-front' }, 'Front'), front, h('label', { for: 'card-back' }, 'Back'), back, h('label', { for: 'card-deck' }, 'Class'), deck, h('button', {}, 'Add card'));
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (!front.value.trim() || !back.value.trim()) return;
      update(state => { state.studyCards[uid('c')] = { manual: true, front: front.value.trim(), back: back.value.trim(), deck: deck.value }; });
      front.value = '';
      back.value = '';
      front.focus();
      toast('Card added');
      onChange();
      document.dispatchEvent(new CustomEvent('cards-changed'));
    });
    return h('details', { class: 'card add-card-wrap' }, h('summary', {}, 'Add a card'), form);
  }

  function soonestFirst(list) {
    const rank = new Map();
    const testIn = deck => { if (!rank.has(deck)) rank.set(deck, daysUntilTest(deck) ?? 9999); return rank.get(deck); };
    return [...list].sort((a, b) => testIn(a.deck) - testIn(b.deck));
  }

  function startSession(deckName, practice, noteId = null) {
    const now = Date.now();
    let cards = allCards().filter(card => (!deckName || card.deck === deckName) && (!noteId || card.noteId === noteId));
    if (!practice) {
      const reviews = cards.filter(card => card.schedule?.reps && isDue(card, now));
      const testIn = deckName ? daysUntilTest(deckName) : null;
      // Before a test, add cards not learned yet (even if not due) so the whole deck is covered in time.
      const extra = testIn === null ? [] : cards.filter(card => card.schedule?.reps && !isDue(card, now) && !isLearned(card));
      const freshLimit = testIn === null ? NEW_PER_SESSION : Math.max(NEW_PER_SESSION, Math.ceil(cards.filter(card => !isLearned(card)).length / Math.max(1, testIn)));
      // New cards from the class with the nearest test come first.
      const fresh = soonestFirst(cards.filter(card => !card.schedule?.reps)).slice(0, freshLimit);
      cards = [...reviews, ...extra, ...fresh];
    }
    // Shuffle so cards interleave, then put the nearest test's cards first (the sort keeps the shuffle within a class).
    cards = soonestFirst(cards.sort(() => Math.random() - 0.5));
    if (!cards.length) return;
    session = { queue: cards, done: 0, total: cards.length, practice, revealed: false, again: 0 };
    renderCard();
  }

  function renderCard() {
    const card = session.queue[0];
    if (!card) { renderFinished(); return; }
    const exit = h('button', { type: 'button', class: 'ghost' }, 'End session');
    exit.addEventListener('click', () => { session = null; renderOverview(); onChange(); });
    const progress = Math.round(session.done / session.total * 100);
    const face = h('div', { class: `flashcard${session.revealed ? ' is-revealed' : ''}` },
      h('p', { class: 'flash-label' }, card.deck),
      h('p', { class: 'flash-front' }, card.front),
      session.revealed ? h('div', { class: 'flash-back' }, card.back) : null);
    let actions;
    if (!session.revealed) {
      const show = h('button', { type: 'button', class: 'start-btn' }, 'Show answer');
      show.addEventListener('click', reveal);
      actions = h('div', { class: 'grade-row' }, show, h('small', { class: 'kbd-hint' }, 'or press Space'));
    } else if (session.practice) {
      const next = h('button', { type: 'button', class: 'start-btn' }, 'Next');
      next.addEventListener('click', () => grade('good'));
      actions = h('div', { class: 'grade-row' }, next);
    } else {
      actions = h('div', { class: 'grade-row grades' }, ['again', 'hard', 'good', 'easy'].map((id, index) => {
        const preview = nextSchedule(card.schedule, id, Date.now(), daysUntilTest(card.deck));
        const button = h('button', { type: 'button', class: `grade grade-${id}` }, h('strong', {}, id[0].toUpperCase() + id.slice(1)), h('span', {}, describeInterval(preview)), h('kbd', { 'aria-hidden': 'true' }, String(index + 1)));
        button.addEventListener('click', () => grade(id));
        return button;
      }));
    }
    root.replaceChildren(h('section', { class: 'study-session' },
      h('div', { class: 'session-top' }, h('span', {}, `${session.done} / ${session.total}${session.practice ? ' · practice' : ''}`), exit),
      h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Session progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(progress) }, h('div', { style: `width:${progress}%` })),
      face, actions));
    $('.study-session button.start-btn, .study-session .grade-good')?.focus({ preventScroll: true });
    // On a small phone the buttons under the card would sit behind the bottom bar: bring the card up to the top.
    const bar = document.querySelector('.dock')?.getBoundingClientRect();
    if ($('.study-session .grade-row').getBoundingClientRect().bottom > (bar?.height ? bar.top : innerHeight) - 4) $('.study-session').scrollIntoView({ behavior: 'instant', block: 'start' });
  }
  function reveal() { session.revealed = true; renderCard(); }
  function grade(id) {
    const card = session.queue.shift();
    if (!session.practice) {
      const schedule = nextSchedule(card.schedule, id, Date.now(), daysUntilTest(card.deck));
      update(state => { state.studyCards[card.id] = { ...(state.studyCards[card.id] || {}), ...schedule }; });
      logStudyReview();
      if (id === 'again') { session.queue.push({ ...card, schedule }); session.again += 1; } else session.done += 1;
    } else session.done += 1;
    session.revealed = false;
    renderCard();
  }
  function renderFinished() {
    const { total, practice } = session;
    session = null;
    onChange();
    const upcoming = allCards().filter(card => card.schedule?.due).map(card => card.schedule.due).sort((a, b) => a - b)[0];
    const back = h('button', { type: 'button' }, 'Back to Study');
    back.addEventListener('click', renderOverview);
    root.replaceChildren(h('section', { class: 'card study-done' },
      h('div', { class: 'done-icon', 'aria-hidden': 'true' }, '🎉'),
      h('h2', {}, practice ? 'Practice complete' : 'Session complete'),
      h('p', {}, `You went through ${total} card${total === 1 ? '' : 's'}.${!practice && upcoming ? ` Next review: ${new Date(upcoming).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}.` : ''}`),
      back));
    back.focus();
  }
  // Practice test: multiple choice from the deck's own answers. Missed cards come back soon in Study.
  function startQuiz(deckName, noteId = null) {
    const pool = allCards().filter(card => (!deckName || card.deck === deckName) && (!noteId || card.noteId === noteId));
    if (pool.length < 4) return;
    // Weakest first: never studied, then most lapses, then shortest interval.
    const weakness = card => (card.schedule?.reps ? 0 : 1000) + (card.schedule?.lapses || 0) * 10 - (card.schedule?.interval || 0);
    const picked = [...pool].sort(() => Math.random() - 0.5).sort((a, b) => weakness(b) - weakness(a)).slice(0, 10).sort(() => Math.random() - 0.5);
    const questions = picked.map(card => {
      const others = [...new Set(pool.filter(other => other.id !== card.id && other.back !== card.back).map(other => other.back))].sort(() => Math.random() - 0.5).slice(0, 3);
      const choices = [...others, card.back].sort(() => Math.random() - 0.5);
      return { card, choices };
    });
    session = { quiz: true, deckName, noteId, questions, index: 0, answered: null, missed: [], correct: 0 };
    renderQuestion();
  }
  const short = text => text.length > 180 ? `${text.slice(0, 177)}…` : text;
  function renderQuestion() {
    const question = session.questions[session.index];
    if (!question) { renderQuizResult(); return; }
    const exit = h('button', { type: 'button', class: 'ghost' }, 'End test');
    exit.addEventListener('click', () => { session = null; clearStudyRun(); renderOverview(); });
    saveStudyRun({ kind: 'quiz', title: session.deckName ? `${session.deckName} practice test` : 'Practice test', place: `question ${session.index + 1} of ${session.questions.length}`, data: session });
    const answered = session.answered;
    const choices = h('div', { class: 'quiz-choices', role: 'group', 'aria-label': 'Answer choices' }, question.choices.map((choice, index) => {
      const isRight = choice === question.card.back;
      const state = answered === null ? '' : isRight ? ' is-right' : answered === index ? ' is-wrong' : '';
      const button = h('button', { type: 'button', class: `quiz-choice${state}`, disabled: answered !== null }, h('kbd', { 'aria-hidden': 'true' }, String(index + 1)), h('span', {}, short(choice)));
      button.addEventListener('click', () => answer(index));
      return button;
    }));
    const feedback = answered === null ? null : h('p', { class: 'quiz-feedback', role: 'status' }, question.choices[answered] === question.card.back ? '✓ Correct' : `✗ The answer is: ${short(question.card.back)}`);
    const next = answered === null ? null : h('button', { type: 'button', class: 'start-btn' }, session.index + 1 < session.questions.length ? 'Next question' : 'See my score');
    next?.addEventListener('click', () => { session.index += 1; session.answered = null; renderQuestion(); });
    const progress = Math.round(session.index / session.questions.length * 100);
    root.replaceChildren(h('section', { class: 'study-session quiz' },
      h('div', { class: 'session-top' }, h('span', {}, `Question ${session.index + 1} of ${session.questions.length} · practice test`), exit),
      h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Test progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(progress) }, h('div', { style: `width:${progress}%` })),
      h('div', { class: 'flashcard' }, h('p', { class: 'flash-label' }, question.card.deck), h('p', { class: 'flash-front' }, question.card.front)),
      ...[choices, feedback, next, answered === null ? h('small', { class: 'kbd-hint' }, 'Press 1–4 to answer') : null].filter(Boolean)));
    (next || $('.quiz-choice', root))?.focus({ preventScroll: true });
  }
  function answer(index) {
    if (session.answered !== null) return;
    const question = session.questions[session.index];
    session.answered = index;
    logStudyReview();
    if (question.choices[index] === question.card.back) session.correct += 1;
    else {
      session.missed.push(question.card);
      // A miss means the card isn't known yet: bring it back in the next Study session.
      update(state => { state.studyCards[question.card.id] = { ...(state.studyCards[question.card.id] || {}), ...nextSchedule(question.card.schedule, 'again') }; });
    }
    renderQuestion();
  }
  function renderQuizResult() {
    const { correct, questions, missed, deckName, noteId } = session;
    session = null;
    clearStudyRun();
    onChange();
    const score = Math.round(correct / questions.length * 100);
    const again = h('button', { type: 'button' }, 'Take another test');
    again.addEventListener('click', () => startQuiz(deckName, noteId));
    const review = missed.length ? h('button', { type: 'button', class: 'ghost' }, `Study the ${missed.length} I missed`) : null;
    review?.addEventListener('click', () => { session = { queue: missed.map(card => ({ ...card })), done: 0, total: missed.length, practice: false, revealed: false, again: 0 }; renderCard(); });
    const back = h('button', { type: 'button', class: 'ghost' }, 'Back to Study');
    back.addEventListener('click', renderOverview);
    const message = score >= 90 ? 'Excellent. You know this well.' : score >= 70 ? 'Solid. Review the misses and you’re close.' : 'Good practice. Every miss now is one you won’t miss on the test.';
    root.replaceChildren(h('section', { class: 'card study-done' },
      h('div', { class: 'done-icon', 'aria-hidden': 'true' }, score >= 70 ? '🎯' : '💪'),
      h('h2', {}, `${correct} of ${questions.length} correct (${score}%)`),
      h('p', {}, message),
      missed.length ? h('ul', { class: 'quiz-missed' }, missed.map(card => h('li', {}, h('strong', {}, card.front), h('span', {}, short(card.back))))) : null,
      h('div', { class: 'study-hero-actions' }, ...[review, again, back].filter(Boolean))));
    (review || again).focus();
  }

  function handleKeys(event) {
    if (session?.quiz) {
      if ($('#fpanel-study').hidden || event.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
      if (session.answered === null && ['1', '2', '3', '4'].includes(event.key)) { event.preventDefault(); answer(Number(event.key) - 1); }
      return;
    }
    if (!session || $('#fpanel-study').hidden || event.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
    if (event.code === 'Space' && !session.revealed) { event.preventDefault(); reveal(); }
    else if (session.revealed && !session.practice && ['1', '2', '3', '4'].includes(event.key)) grade(['again', 'hard', 'good', 'easy'][Number(event.key) - 1]);
    else if (session.revealed && session.practice && (event.code === 'Space' || event.key === 'Enter')) { event.preventDefault(); grade('good'); }
  }
}

// Your own glossary: the words you're learning, with your definitions, by class. Searchable from the
// search bar, and any term can become a flashcard.
let glossaryFilter = '';
function glossarySection() {
  const state = getState();
  const classes = studyClasses(state, allCards());
  const term = h('input', { type: 'text', id: 'glossary-term', maxlength: '80', placeholder: 'Term, e.g. Impedance', 'aria-label': 'Term', autocomplete: 'off' });
  const definition = h('textarea', { id: 'glossary-definition', rows: '2', maxlength: '600', placeholder: 'What it means, in your own words', 'aria-label': 'Definition' });
  const deck = h('select', { 'aria-label': 'Class' }, h('option', { value: '' }, 'No class'), ...classes.map(name => h('option', { value: name }, name)));
  const add = h('button', { type: 'submit' }, 'Add term');
  const form = h('form', { class: 'glossary-form' }, term, definition, h('div', { class: 'glossary-row' }, deck, add));
  const list = h('dl', { class: 'glossary-list' });
  const search = h('input', { type: 'search', placeholder: 'Filter your glossary', 'aria-label': 'Filter glossary', value: glossaryFilter });
  const render = () => {
    const words = glossaryFilter.toLowerCase().split(/\s+/).filter(Boolean);
    const entries = [...getState().glossary].sort((a, b) => a.term.localeCompare(b.term)).filter(entry => words.every(word => `${entry.term} ${entry.definition} ${entry.deck}`.toLowerCase().includes(word)));
    list.replaceChildren(...(entries.length ? entries.flatMap(entry => {
      const card = h('button', { type: 'button', class: 'link-btn', 'data-glossary-card': '' }, 'Make a flashcard');
      card.addEventListener('click', () => {
        update(draft => { draft.studyCards[uid('c')] = { manual: true, front: `What does “${entry.term}” mean?`, back: entry.definition || entry.term, deck: entry.deck || 'General' }; });
        card.replaceWith(h('span', { class: 'field-note' }, '✓ Card added'));
      });
      const remove = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Delete ${entry.term}` }, 'Delete');
      remove.addEventListener('click', () => {
        const before = getState().glossary;
        update(draft => { draft.glossary = draft.glossary.filter(item => item.id !== entry.id); });
        toast(`Deleted “${entry.term}”`, { actionLabel: 'Undo', onAction: () => { update(draft => { draft.glossary = before; }); render(); } });
        render();
      });
      return [h('dt', {}, entry.term, entry.deck ? h('small', {}, entry.deck) : ''), h('dd', {}, entry.definition || h('em', {}, 'No definition yet'), h('span', { class: 'glossary-tools' }, card, remove))];
    }) : [h('p', { class: 'field-note' }, getState().glossary.length ? 'No terms match.' : 'Add the words you keep meeting in class. Your own definitions stick better than copied ones.')]));
  };
  search.addEventListener('input', () => { glossaryFilter = search.value; render(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = term.value.trim();
    if (!name) { term.focus(); return; }
    if (getState().glossary.some(entry => entry.term.toLowerCase() === name.toLowerCase() && entry.deck === deck.value)) { toast(`“${name}” is already in your glossary`); return; }
    update(draft => { draft.glossary = [...draft.glossary, { id: uid('term'), term: name, definition: definition.value.trim(), deck: deck.value, at: Date.now() }]; });
    term.value = ''; definition.value = '';
    saved(`Added “${name}”`);
    render();
    term.focus();
  });
  render();
  // Folded so the Study tab stays short; it opens straight away from a search result or #glossary.
  const count = getState().glossary.length;
  // One of the Study tools folds, so the Study tab stays short.
  const fold = h('details', { class: 'tool-fold glossary', id: 'glossary', open: glossaryOpen || location.hash === '#glossary' },
    h('summary', {}, h('span', { class: 'tool-title', id: 'glossary-title' }, 'My glossary'), h('span', { class: 'tool-sum' }, count ? `${count} term${count === 1 ? '' : 's'}` : 'words you’re learning')),
    form, count > 6 ? search : null, list);
  fold.addEventListener('toggle', () => { glossaryOpen = fold.open; });
  return fold;
}
let glossaryOpen = false;

// A row of shortcuts at the top of Study, so folded parts (glossary, tools) are easy to find.
function studyJumpRow() {
  const targets = [['Tutor', 'tutor'], ['Today’s plan', 'study-tools'], ['Glossary', 'glossary'], ['My classes', 'study-classes']];
  return h('nav', { class: 'study-jump', 'aria-label': 'Jump to a part of Study' }, ...targets.map(([label, id]) => {
    const button = h('button', { type: 'button', class: 'chip', 'data-jump': id }, label);
    button.addEventListener('click', () => {
      const target = document.getElementById(id) || (id === 'study-classes' ? document.querySelector('.deck-grid') : null);
      if (!target) { toast('Nothing here yet.'); return; }
      const fold = target.matches('details') ? target : target.querySelector('details');
      if (fold && id !== 'study-tools') fold.open = true;
      target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    });
    return button;
  }));
}
