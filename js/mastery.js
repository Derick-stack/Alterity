// Mastery tests: take a practice test to see what you know, then get retested on only what you
// missed, round after round, until you've answered everything right. Then take the full test again
// for a 100. Questions come from AI (signed in) or are built from your flashcards (always works).
import { supabaseConfigured } from './config.js';
import { aiLocked, getState, logStudyReview, update } from './store.js';
import { h, confirmDialog, toast } from './ui.js';
import { showShareDialog } from './study-tools.js';
import { clearStudyRun, saveStudyRun } from './in-progress.js';

export const REASONS = { misread: 'Misread the question', forgot: 'Forgot it', time: 'Rushed', concept: 'Didn’t know the concept' };
export const LEVELS = { easy: 'Easy', medium: 'Medium', hard: 'Hard', mixed: 'Mixed' };
const shuffle = list => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };
const uid = () => `t-${crypto.randomUUID().slice(0, 12)}`;

/** A YouTube search for a weak topic. A search, not a specific video: no AI can promise a video exists. */
export const videoSearch = (topic, deck = '') => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${topic} ${deck && deck !== 'General' ? deck : ''} explained`.replace(/\s+/g, ' ').trim())}`;

/** Multiple-choice questions from flashcards: the right back plus three other backs from the same pool. */
export function questionsFromCards(cards, count = 10) {
  const usable = cards.filter(card => card.front && card.back);
  const backs = [...new Set(usable.map(card => card.back))];
  if (backs.length < 4) return [];
  return shuffle(usable).slice(0, count).map((card, index) => {
    const wrong = shuffle(backs.filter(back => back !== card.back)).slice(0, 3);
    const choices = shuffle([card.back, ...wrong]);
    return { id: `q${index}`, q: card.front, choices, answer: choices.indexOf(card.back), explain: '', topic: card.front.replace(/[?:].*$/, '').slice(0, 60), level: 'medium' };
  });
}

/** Round logic, kept pure so it can be tested: who's left after a round, and whether a full pass was perfect. */
export function nextRound(round, results) {
  const missed = round.filter(id => results[id] === false);
  return { missed, perfect: missed.length === 0 };
}

/** Totals across every test: where points go (habits vs. content). */
export function mistakeRadar(tests = getState().studyTests) {
  const totals = Object.fromEntries(Object.keys(REASONS).map(reason => [reason, 0]));
  tests.forEach(test => Object.entries(test.mistakes || {}).forEach(([reason, count]) => { if (reason in totals) totals[reason] += count; }));
  const all = Object.values(totals).reduce((sum, count) => sum + count, 0);
  const habits = totals.misread + totals.time;
  return { totals, all, habitShare: all ? Math.round(habits / all * 100) : 0 };
}

async function aiQuestions(text, difficulty, count) {
  if (!supabaseConfigured) return { error: 'unavailable' };
  if (aiLocked()) return { error: 'locked' };
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: 'signed-out' };
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body: { task: 'quiz', text: text.slice(0, 12000), difficulty, count } });
    if (error || !Array.isArray(data?.questions) || !data.questions.length) return { error: 'failed' };
    return { questions: data.questions.map((question, index) => ({ ...question, id: `q${index}` })) };
  } catch {
    return { error: 'failed' };
  }
}

/** Asks once before the first AI study tool sends a note to an AI company. Google is named because it may still read study text (see supabase/README.md, section 7). */
export async function confirmAiStudy() {
  if (localStorage.getItem('alterity-ai-cards-ok') === '1') return true;
  const ok = await confirmDialog({ title: 'Send this to an AI company?', message: 'AI study tools (tutor, flashcards, practice tests, note clean-up, reading files) send your study text or file to Google Gemini, Groq or Anthropic (Claude). If Google reads it, Google may use it to improve its products, and people may review it. Use them for study notes, not prayers or personal entries.', confirmLabel: 'Allow', cancelLabel: 'No thanks' });
  if (ok) localStorage.setItem('alterity-ai-cards-ok', '1');
  return ok;
}

/**
 * The Mastery tests card on the Study overview, plus the test runner. `root` is where a running
 * test is drawn; `back` redraws the Study overview; `cards()` returns all flashcards.
 */
export function masterySection({ root, back, cards }) {
  const tests = getState().studyTests;
  const radar = mistakeRadar(tests);
  const create = h('button', { type: 'button', class: 'ghost' }, 'New mastery test');
  create.addEventListener('click', () => openCreate({ root, back, cards }));
  const list = tests.length ? h('ul', { class: 'mastery-list' }, ...tests.map(test => {
    const start = h('button', { type: 'button', class: 'ghost small' }, test.mastered ? 'Retake' : test.attempts ? 'Keep going' : 'Start');
    start.addEventListener('click', () => runTest(test.id, { root, back }));
    const share = supabaseConfigured && test.source !== 'shared' ? h('button', { type: 'button', class: 'link-btn', 'data-share-test': test.id }, 'Share') : null;
    share?.addEventListener('click', () => showShareDialog(test));
    const remove = h('button', { type: 'button', class: 'link-btn' }, 'Delete');
    remove.addEventListener('click', async () => {
      const index = getState().studyTests.findIndex(item => item.id === test.id);
      update(state => { state.studyTests = state.studyTests.filter(item => item.id !== test.id); });
      back();
      toast(`Deleted “${test.title}”. Notes and flashcards stay.`, { actionLabel: 'Undo', duration: 6000, onAction: () => { update(state => { state.studyTests.splice(index, 0, test); }); back(); } });
    });
    return h('li', { class: 'mastery-item', 'data-test': test.id },
      h('div', {}, h('strong', {}, test.title), h('small', {}, `${test.deck} · ${LEVELS[test.difficulty]} · ${test.questions.length} question${test.questions.length === 1 ? "" : "s"}${test.source === 'ai' ? ' · AI' : test.source === 'shared' ? ' · shared' : ''}${test.timer ? ` · ⏱ ${test.timer}s a question` : ''}`),
        h('small', { class: 'mastery-score' }, test.mastered ? '✓ Mastered: 100% on the full test' : test.attempts ? `Best full test: ${test.best}%` : 'Not taken yet')),
      h('div', { class: 'mastery-actions' }, start, ...[share, remove].filter(Boolean)));
  })) : h('p', {}, 'Take a test to see what you know. You’re retested on only what you miss, round after round, until you can score 100.');
  const radarBox = radar.all ? h('div', { class: 'mistake-radar', 'aria-label': 'Why you miss questions' },
    h('h3', {}, 'Mistake radar'),
    h('ul', {}, ...Object.entries(REASONS).map(([reason, label]) => h('li', {}, h('span', {}, label), h('span', { class: 'radar-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.round(radar.totals[reason] / radar.all * 100)}%` })), h('b', {}, String(radar.totals[reason]))))),
    h('p', { class: 'field-note' }, radar.habitShare >= 50 ? `${radar.habitShare}% of misses are test habits (misreading, rushing), not content. Slow down and reread each question.` : 'Most misses are content. Retest rounds and flashcards fix those.')) : null;
  return h('section', { class: 'card mastery', id: 'mastery' }, h('div', { class: 'section-heading' }, h('h2', {}, 'Mastery tests'), create), list, radarBox);
}

function openCreate({ root, back, cards }) {
  const state = getState();
  const classes = state.studyNotebooks;
  const notes = state.studyNotes.filter(note => note.body.trim().length > 40);
  const source = h('select', { id: 'mastery-source' },
    ...classes.map(name => h('option', { value: `class:${name}` }, `Class: ${name}`)),
    ...notes.map(note => h('option', { value: `note:${note.id}` }, `Note: ${note.title || 'Untitled'}`)));
  const level = h('select', { id: 'mastery-level' }, ...Object.entries(LEVELS).map(([value, label]) => h('option', { value, ...(value === 'mixed' ? { selected: '' } : {}) }, label)));
  const count = h('select', { id: 'mastery-count' }, ...[5, 10, 15, 20].map(value => h('option', { value: String(value), ...(value === 10 ? { selected: '' } : {}) }, `${value} questions`)));
  const timer = h('select', { id: 'mastery-timer' }, ...[[0, 'No timer'], [30, '30 seconds a question'], [60, '1 minute a question'], [90, '90 seconds a question']].map(([value, label]) => h('option', { value: String(value) }, label)));
  const status = h('p', { class: 'field-note', 'aria-live': 'polite' });
  const useAi = h('button', { type: 'button' }, '✨ Write with AI');
  const fromCards = h('button', { type: 'button', class: 'ghost' }, 'Use my flashcards');
  const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
  const dialog = h('dialog', { class: 'dialog mastery-dialog', 'aria-labelledby': 'mastery-title' },
    h('h2', { id: 'mastery-title' }, 'New mastery test'),
    h('label', { for: 'mastery-source' }, 'What to test'), source,
    h('label', { for: 'mastery-level' }, 'Difficulty'), level,
    h('label', { for: 'mastery-count' }, 'Length'), count,
    h('label', { for: 'mastery-timer' }, 'Timed practice'), timer, status,
    h('p', { class: 'field-note' }, 'AI writes new questions from your notes at the level you pick (sign-in needed). “Use my flashcards” works offline and turns your cards into multiple choice.'),
    h('div', { class: 'dialog-actions' }, ...[cancel, fromCards, supabaseConfigured ? useAi : null].filter(Boolean)));
  const scope = () => {
    const [kind, value] = source.value.split(/:(.*)/s);
    const picked = kind === 'note' ? getState().studyNotes.filter(note => note.id === value) : getState().studyNotes.filter(note => note.notebook === value);
    const deck = kind === 'note' ? picked[0]?.notebook || 'General' : value;
    const title = kind === 'note' ? picked[0]?.title || 'Untitled note' : value;
    return { kind, value, picked, deck, title };
  };
  const save = (questions, from) => {
    const { deck, title } = scope();
    const test = { id: uid(), title: `${title} · ${LEVELS[level.value]}`, deck, difficulty: level.value, source: from, timer: Number(timer.value), createdAt: Date.now(), best: 0, mastered: false, attempts: 0, mistakes: {}, weak: {}, questions };
    update(draft => { draft.studyTests.unshift(test); });
    dialog.close();
    runTest(getState().studyTests[0].id, { root, back });
  };
  fromCards.addEventListener('click', () => {
    const { kind, value } = scope();
    const pool = cards().filter(card => (kind === 'note' ? card.noteId === value : card.deck === value));
    const questions = questionsFromCards(pool, Number(count.value));
    if (!questions.length) { status.textContent = 'This needs at least 4 flashcards with different answers. Add notes or cards first, or use AI.'; return; }
    save(questions, 'cards');
  });
  useAi.addEventListener('click', async () => {
    const { picked } = scope();
    const text = picked.map(note => `# ${note.title}\n${note.body}`).join('\n\n').trim();
    if (text.length < 40) { status.textContent = 'There aren’t enough notes here yet. Paste some notes first.'; return; }
    if (!(await confirmAiStudy())) return;
    useAi.disabled = true; useAi.setAttribute('aria-busy', 'true'); status.textContent = 'Writing your questions…';
    const result = await aiQuestions(text, level.value, Number(count.value));
    useAi.disabled = false; useAi.removeAttribute('aria-busy');
    if (!result.questions) { status.textContent = result.error === 'signed-out' ? 'Sign in to use AI questions, or use your flashcards.' : result.error === 'locked' ? 'AI is off (Family controls). Use your flashcards.' : 'AI couldn’t write questions right now. Try “Use my flashcards”.'; return; }
    save(result.questions, 'ai');
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  source.focus();
}

/** Runs a test: full round first, then rounds of only the misses, then an optional full retake for a 100. `resume` picks up one you left. */
export function runTest(testId, { root, back, resume = null }) {
  const test = () => getState().studyTests.find(item => item.id === testId);
  if (!test()) { back(); return; }
  if (!resume) update(draft => { const item = draft.studyTests.find(entry => entry.id === testId); if (item) item.attempts += 1; });
  let { full = true, round = shuffle(test().questions.map(question => question.id)), roundNumber = 1, index = 0, results = {}, picked = null, order = {} } = resume || {};

  const question = () => test().questions.find(item => item.id === round[index]);
  // Timed practice: the whole round gets (questions × seconds a question); unanswered ones count as missed.
  // Like a real test, the clock doesn't stop when you leave.
  let deadline = Number(resume?.deadline) || null;
  let tick = null;
  let timedOut = false;
  const left = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const clockText = () => { const seconds = left(); return `⏱ ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`; };
  const stopClock = () => { window.clearInterval(tick); tick = null; deadline = null; };
  const startClock = () => {
    if (!test().timer || tick) return;
    deadline ??= Date.now() + round.length * test().timer * 1000;
    tick = window.setInterval(() => {
      const clock = root.querySelector('[data-test-clock]');
      if (!clock) { stopClock(); return; }
      clock.textContent = clockText();
      clock.classList.toggle('is-low', left() <= 30);
      if (left() > 0) return;
      round.forEach(id => { if (!(id in results)) results[id] = false; });
      timedOut = true;
      finishRound();
    }, 1000);
  };
  const exit = () => { stopClock(); clearStudyRun(); back(); };
  const remember = () => saveStudyRun({ kind: 'test', title: test().title, place: `question ${index + 1} of ${round.length}`, data: { testId, full, round, roundNumber, index, results, picked, order, deadline } });

  function draw() {
    const item = question();
    if (!item) { finishRound(); return; }
    startClock();
    order[item.id] ||= shuffle([0, 1, 2, 3]);
    remember();
    const end = h('button', { type: 'button', class: 'ghost' }, 'End test');
    end.addEventListener('click', exit);
    const choices = h('div', { class: 'quiz-choices', role: 'group', 'aria-label': 'Answer choices' }, ...order[item.id].map((choice, position) => {
      const right = choice === item.answer;
      const mark = picked === null ? '' : right ? ' is-right' : picked === choice ? ' is-wrong' : '';
      const button = h('button', { type: 'button', class: `quiz-choice${mark}`, ...(picked !== null ? { disabled: '' } : {}) }, h('kbd', { 'aria-hidden': 'true' }, String(position + 1)), h('span', {}, item.choices[choice]));
      button.addEventListener('click', () => choose(choice));
      return button;
    }));
    const parts = [choices];
    if (picked !== null) {
      const correct = picked === item.answer;
      parts.push(h('p', { class: 'quiz-feedback', role: 'status' }, correct ? '✓ Correct' : `✗ The answer is: ${item.choices[item.answer]}`));
      if (item.explain) parts.push(h('p', { class: 'field-note' }, item.explain));
      if (!correct) {
        parts.push(h('div', { class: 'why-missed', role: 'group', 'aria-label': 'Why did you miss this?' }, h('span', {}, 'Why did I miss this?'),
          ...Object.entries(REASONS).map(([reason, label]) => {
            const chip = h('button', { type: 'button', class: 'nb-chip', 'aria-pressed': 'false' }, label);
            chip.addEventListener('click', () => {
              update(draft => { const entry = draft.studyTests.find(row => row.id === testId); if (entry) entry.mistakes[reason] = (entry.mistakes[reason] || 0) + 1; });
              chip.parentElement.querySelectorAll('button').forEach(other => { other.disabled = true; other.setAttribute('aria-pressed', String(other === chip)); });
            });
            return chip;
          })));
        if (item.topic) parts.push(h('a', { class: 'link-btn', href: videoSearch(item.topic, test().deck), target: '_blank', rel: 'noopener noreferrer' }, `▶ Find a video on “${item.topic}”`));
      }
      const next = h('button', { type: 'button', class: 'start-btn' }, index + 1 < round.length ? 'Next question' : 'See my score');
      next.addEventListener('click', () => { index += 1; picked = null; draw(); });
      parts.push(next);
    } else parts.push(h('small', { class: 'kbd-hint' }, 'Press 1–4 to answer'));
    const progress = Math.round(index / round.length * 100);
    root.replaceChildren(h('section', { class: 'study-session quiz mastery-run' },
      h('div', { class: 'session-top' }, h('span', {}, `${full ? (roundNumber === 1 ? 'Full test' : 'Full retake') : `Retest round ${roundNumber}`} · question ${index + 1} of ${round.length}`), deadline !== null ? h('span', { class: `test-clock${left() <= 30 ? ' is-low' : ''}`, 'data-test-clock': '', role: 'timer', 'aria-label': 'Time left' }, clockText()) : null, end),
      h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Test progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(progress) }, h('div', { style: `width:${progress}%` })),
      h('div', { class: 'flashcard' }, h('p', { class: 'flash-label' }, `${test().deck} · ${LEVELS[item.level] || 'Medium'}`), h('p', { class: 'flash-front' }, item.q)),
      ...parts));
    (root.querySelector('.start-btn') || root.querySelector('.quiz-choice'))?.focus({ preventScroll: true });
  }

  function choose(choice) {
    if (picked !== null) return;
    const item = question();
    picked = choice;
    results[item.id] = choice === item.answer;
    logStudyReview();
    if (choice !== item.answer && item.topic) update(draft => { const entry = draft.studyTests.find(row => row.id === testId); if (entry) entry.weak[item.topic] = (entry.weak[item.topic] || 0) + 1; });
    draw();
  }

  function finishRound() {
    stopClock();
    clearStudyRun();
    const wasTimedOut = timedOut;
    timedOut = false;
    const { missed, perfect } = nextRound(round, results);
    const total = round.length;
    const score = Math.round((total - missed.length) / total * 100);
    if (full) update(draft => { const entry = draft.studyTests.find(row => row.id === testId); if (entry) { entry.best = Math.max(entry.best, score); if (perfect) entry.mastered = true; } });
    const actions = [];
    let heading;
    let message;
    if (!perfect) {
      heading = `${total - missed.length} of ${total} right (${score}%)`;
      message = `Next: a retest of just the ${missed.length} you missed. Keep going until they’re all right.`;
      const retest = h('button', { type: 'button', class: 'start-btn' }, `Retest the ${missed.length} I missed`);
      retest.addEventListener('click', () => { full = false; roundNumber += 1; round = shuffle(missed); index = 0; results = {}; picked = null; missed.forEach(id => { order[id] = null; }); draw(); });
      actions.push(retest);
    } else if (!full) {
      heading = 'Every miss fixed ✓';
      message = 'You can answer every question now. Take the full test once more to lock in a 100.';
      const retake = h('button', { type: 'button', class: 'start-btn' }, 'Take the full test for a 100');
      retake.addEventListener('click', () => { full = true; roundNumber += 1; round = shuffle(test().questions.map(item => item.id)); index = 0; results = {}; picked = null; order = {}; draw(); });
      actions.push(retake);
    } else {
      heading = '100% · Mastered 🎯';
      message = 'You got every question right on the full test. Come back before the exam for a quick retake.';
    }
    const weak = Object.entries(test().weak).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (missed.length) {
      const toCards = h('button', { type: 'button', class: 'ghost' }, 'Add misses to flashcards');
      toCards.addEventListener('click', () => {
        update(draft => { missed.forEach(id => { const item = test().questions.find(entry => entry.id === id); draft.studyCards[`c-${testId}-${id}`] = { manual: true, front: item.q, back: item.choices[item.answer], deck: test().deck }; }); });
        document.dispatchEvent(new CustomEvent('cards-changed'));
        toCards.disabled = true; toCards.textContent = 'Added to flashcards ✓';
        toast(`${missed.length} card${missed.length === 1 ? '' : 's'} added to ${test().deck}.`);
      });
      actions.push(toCards);
    }
    const done = h('button', { type: 'button', class: 'ghost' }, 'Back to Study');
    done.addEventListener('click', exit);
    actions.push(done);
    root.replaceChildren(h('section', { class: 'card study-done mastery-result' },
      h('div', { class: 'done-icon', 'aria-hidden': 'true' }, perfect ? '🎯' : '💪'),
      h('h2', {}, heading), wasTimedOut ? h('p', { class: 'time-up', role: 'status' }, '⏱ Time’s up. Questions you didn’t reach count as missed.') : null, h('p', {}, message),
      weak.length ? h('div', { class: 'mastery-videos' }, h('h3', {}, 'Stuck on a topic? Find a video'),
        h('ul', {}, ...weak.map(([topic]) => h('li', {}, h('a', { href: videoSearch(topic, test().deck), target: '_blank', rel: 'noopener noreferrer' }, `▶ ${topic}`)))),
        h('p', { class: 'field-note' }, 'Opens a YouTube search in a new tab. Pick a video from a teacher or channel you trust.')) : null,
      h('div', { class: 'study-hero-actions' }, ...actions)));
    root.querySelector('.start-btn, button')?.focus();
  }

  const keys = event => {
    if (!root.querySelector('.mastery-run') || event.target.closest('input, textarea, select') || document.querySelector('dialog[open]')) return;
    if (picked === null && ['1', '2', '3', '4'].includes(event.key)) { event.preventDefault(); choose(order[question().id][Number(event.key) - 1]); }
  };
  document.addEventListener('keydown', keys);
  const observer = new MutationObserver(() => { if (!root.querySelector('.mastery-run, .mastery-result')) { stopClock(); document.removeEventListener('keydown', keys); observer.disconnect(); } });
  observer.observe(root, { childList: true });
  draw();
}

