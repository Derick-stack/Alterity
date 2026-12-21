// Tutor: learn a topic step by step, the way a good tutor runs a session.
//   1 Cheat sheet  2 Teach (the why + a worked example)  3 Try it (hints, your work graded line by line)
//   4 Quiz (multiple choice, one at a time, in rounds)   5 Review (re-quiz what you missed)
// The AI writes each step. This file keeps the score, the progress and the missed questions, because
// models lose count. Missed questions are saved in your data (synced to your account when signed in)
// and come back for review 1, 3 and 7 days later; right on all three clears one, a miss starts it over.
import { supabaseConfigured } from './config.js';
import { aiLocked, getState, update } from './store.js';
import { confirmDialog, h, toast } from './ui.js';
import { confirmAiStudy, videoSearch } from './mastery.js';
import { photoWorkButton } from './study-files.js';

export const STEPS = ['Cheat sheet', 'Teach', 'Try it', 'Quiz', 'Review'];
const ROUND = 5;
const shuffle = list => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };
const key = text => String(text).trim().toLowerCase().replace(/\s+/g, ' ');
const khanSearch = phrase => `https://www.khanacademy.org/search?page_search_query=${encodeURIComponent(phrase)}`;

/** Score for a list of answered questions: { right, total, percent }. */
export function score(answers) {
  const right = answers.filter(answer => answer.right).length;
  return { right, total: answers.length, percent: answers.length ? Math.round(right / answers.length * 100) : 0 };
}

const DAY = 864e5;
/** Days until the next review after a right answer at each stage: 1 day, then 3, then 7. */
export const REVIEW_DAYS = [1, 3, 7];
export const isDueNow = (item, now = Date.now()) => (item.due || 0) <= now;

/** Saves a missed quiz question (or counts another miss). It comes back for review tomorrow. */
export function recordMiss(question, deck, topic, now = Date.now()) {
  update(state => {
    const existing = state.studyMissed.find(item => key(item.question) === key(question.question));
    if (existing) { existing.misses += 1; existing.stage = 0; existing.lastMissed = now; existing.due = now + DAY; return; }
    state.studyMissed.push({ id: `m-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, deck, topic, question: question.question, choices: question.choices, answer: question.answer, explanations: question.explanations, misses: 1, stage: 0, lastMissed: now, due: now + DAY });
  });
}

/**
 * A review answer. Right on a due question moves it on (back in 3 days, then 7); right at the last
 * stage clears it. Wrong starts it over (back tomorrow). Right on a question that isn't due yet is
 * practice and changes nothing. Returns 'cleared', 'next' (with the next due time) or 'practice'.
 */
export function recordReview(id, right, now = Date.now()) {
  let result = 'practice';
  update(state => {
    const item = state.studyMissed.find(entry => entry.id === id);
    if (!item) return;
    if (!right) { item.stage = 0; item.misses += 1; item.lastMissed = now; item.due = now + DAY; result = 'reset'; return; }
    if (!isDueNow(item, now)) return;
    if (item.stage >= REVIEW_DAYS.length - 1) { state.studyMissed = state.studyMissed.filter(entry => entry.id !== id); result = 'cleared'; return; }
    item.stage += 1;
    item.due = now + REVIEW_DAYS[item.stage] * DAY;
    result = 'next';
  });
  return result;
}

/** Calls the AI study function after the usual checks (set up, Family controls, signed in, consent). */
export async function askCoach(body) {
  if (!supabaseConfigured) return { error: 'unavailable' };
  if (aiLocked()) return { error: 'locked' };
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { error: 'signed-out' };
    if (!(await confirmAiStudy())) return { error: 'declined' };
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body });
    if (error) return { error: error?.context?.status === 429 ? 'busy' : error?.context?.status === 413 ? 'too-big' : 'failed' };
    return { data };
  } catch {
    return { error: 'failed' };
  }
}
const ask = (step, payload) => askCoach({ task: 'tutor', step, ...payload });

/** Notes for a class, or just one unit of it when the topic is that unit's name. */
export function classNotes(subject, topic = '') {
  const notes = getState().studyNotes.filter(note => note.notebook === subject);
  const unit = notes.filter(note => note.unit && key(note.unit) === key(topic));
  return (unit.length ? unit : notes).map(note => `${note.title}\n${note.body}`).join('\n\n').slice(0, 12000);
}
export const unitsOf = subject => [...new Set(getState().studyNotes.filter(note => note.notebook === subject && note.unit).map(note => note.unit))].sort();

const ERRORS = {
  'signed-out': 'Sign in to use the tutor. Reviewing your missed questions works without it.',
  locked: 'AI is turned off in Settings › Family controls.',
  unavailable: 'The tutor isn’t set up on this site yet.',
  declined: 'Okay. Nothing was sent.',
  busy: 'The tutor is busy right now. Try again in a minute.',
  failed: 'The tutor couldn’t answer right now. Try again.',
  'too-big': 'That file is too big. Try a smaller photo or fewer pages (up to 4 MB).'
};
export const aiError = code => ERRORS[code] || ERRORS.failed;

/** The Tutor card on the Study overview. `root` is where a session is drawn; `back` redraws Study. */
export function tutorSection({ root, back }) {
  const state = getState();
  const classes = state.studyNotebooks.filter(name => name !== 'Parking lot');
  const subject = h('select', { id: 'tutor-class' }, ...(classes.length ? classes : ['General']).map(name => h('option', { value: name }, name)));
  const unitList = h('datalist', { id: 'tutor-units' });
  const topic = h('input', { id: 'tutor-topic', type: 'text', maxlength: '160', required: '', placeholder: 'e.g. Stoichiometry: mole ratios', autocomplete: 'off', list: 'tutor-units' });
  const useNotes = h('input', { id: 'tutor-notes', type: 'checkbox' });
  const notesLabel = h('span', {}, 'Use my notes for this class');
  const notesRow = h('label', { class: 'check-row', for: 'tutor-notes' }, useNotes, notesLabel);
  const syncNotes = () => {
    notesRow.hidden = !getState().studyNotes.some(note => note.notebook === subject.value && note.body.trim().length > 20);
    unitList.replaceChildren(...unitsOf(subject.value).map(unit => h('option', { value: unit })));
    const unit = unitsOf(subject.value).find(name => key(name) === key(topic.value));
    notesLabel.textContent = unit ? `Use my ${unit} notes` : 'Use my notes for this class';
  };
  subject.addEventListener('change', syncNotes);
  topic.addEventListener('input', syncNotes);
  syncNotes();
  const start = h('button', {}, 'Start session');
  const form = h('form', { class: 'tutor-form' },
    h('div', { class: 'tutor-fields' }, h('div', {}, h('label', { for: 'tutor-class' }, 'Class'), subject), h('div', {}, h('label', { for: 'tutor-topic' }, 'Topic or unit'), topic, unitList)),
    h('div', { class: 'tutor-actions' }, start, notesRow));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (!topic.value.trim()) { topic.focus(); return; }
    const notes = useNotes.checked && !notesRow.hidden ? classNotes(subject.value, topic.value) : '';
    runTutor({ root, back, subject: subject.value, topic: topic.value.trim(), notes });
  });

  // Work checker: any problem, your steps (typed or from a photo), checked line by line.
  const problem = h('textarea', { id: 'check-problem', rows: '2', maxlength: '1200', placeholder: 'e.g. Solve 2x + 5 = 17' });
  const work = h('textarea', { id: 'check-work', rows: '5', maxlength: '3000', placeholder: 'Your steps, one per line' });
  const checkForm = h('form', { class: 'tutor-check' },
    h('label', { for: 'check-problem' }, 'Problem'), problem,
    h('label', { for: 'check-work' }, 'Your work'), work,
    h('div', { class: 'tutor-actions' }, h('button', {}, 'Check my work'), photoWorkButton(work)));
  checkForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!problem.value.trim()) { problem.focus(); return; }
    if (!work.value.trim()) { work.focus(); return; }
    runTutor({ root, back, subject: subject.value, topic: problem.value.trim().slice(0, 160), checkOnly: { question: problem.value.trim(), work: work.value.trim() } });
  });

  const missed = state.studyMissed;
  const now = Date.now();
  const due = missed.filter(item => isDueNow(item, now));
  const nextDue = missed.filter(item => !isDueNow(item, now)).map(item => item.due).sort((a, b) => a - b)[0];
  const byClass = missed.reduce((counts, item) => ({ ...counts, [item.deck]: (counts[item.deck] || 0) + 1 }), {});
  const review = h('button', { type: 'button', class: due.length ? '' : 'ghost', 'data-review-missed': '' }, due.length ? `Retry missed (${due.length} due)` : `Practice missed (${missed.length})`);
  review.addEventListener('click', () => runTutor({ root, back, subject: '', topic: '', reviewOnly: true }));
  const clear = h('button', { type: 'button', class: 'link-btn' }, 'Clear');
  clear.addEventListener('click', async () => {
    if (!(await confirmDialog({ title: 'Clear all missed questions?', message: 'Your saved missed questions are removed. Scores and flashcards stay.', confirmLabel: 'Clear', danger: true }))) return;
    update(state => { state.studyMissed = []; });
    back();
  });
  const when = time => new Date(time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return h('section', { class: 'card tutor', id: 'tutor' },
    h('div', { class: 'section-heading' }, h('h2', {}, 'Tutor')),
    h('p', { class: 'tutor-flow' }, 'Cheat sheet → teach → practice → quiz → review. Your score and missed questions are saved.'),
    form,
    missed.length ? h('div', { class: 'tutor-missed' },
      h('p', {}, h('strong', {}, `${missed.length} missed question${missed.length === 1 ? '' : 's'} saved`), ' · ', Object.entries(byClass).map(([name, count]) => `${name} ${count}`).join(' · ')),
      h('p', { class: 'field-note', 'data-review-when': '' }, due.length ? `${due.length} due for review now.` : `Next review ${when(nextDue)}.`, ' Each one comes back after 1, 3 and 7 days; right all three times clears it.'),
      h('div', { class: 'tutor-actions' }, review, clear)) : null,
    h('details', { class: 'tutor-checker', id: 'work-checker' }, h('summary', {}, 'Check my work'), h('p', { class: 'field-note' }, 'Type a problem and your steps, or snap a photo of handwritten work. The tutor finds the exact step that went wrong.'), checkForm),
    h('p', { class: 'field-note' }, 'AI can be wrong: check anything odd with your teacher. Study text goes to Google Gemini (', h('a', { href: 'privacy.html' }, 'Privacy'), ').'));
}

/** A tutoring session. With reviewOnly, it goes straight to re-quizzing saved missed questions. */
export function runTutor({ root, back, subject, topic, notes = '', reviewOnly = false, checkOnly = null }) {
  const session = { step: reviewOnly ? 4 : checkOnly ? 2 : 0, lesson: null, problems: [], problem: 0, quiz: [], index: 0, picked: null, answers: [], asked: [], missed: [], stuck: null };
  const base = { subject, topic, ...(notes ? { notes } : {}) };

  const frame = (...children) => {
    const end = h('button', { type: 'button', class: 'ghost small' }, 'End session');
    end.addEventListener('click', back);
    const steps = h('ol', { class: 'tutor-steps', 'aria-label': 'Session steps' }, ...STEPS.map((label, index) => h('li', { class: index === session.step ? 'is-current' : index < session.step ? 'is-done' : '', ...(index === session.step ? { 'aria-current': 'step' } : {}) }, label)));
    root.replaceChildren(h('section', { class: 'card tutor-session', 'data-tutor-step': STEPS[session.step] },
      h('div', { class: 'tutor-top' }, h('div', {}, h('p', { class: 'eyebrow' }, reviewOnly ? 'Review' : checkOnly ? 'Work checker' : `${subject} · ${topic}`)), end),
      reviewOnly || checkOnly ? null : steps, ...children));
    root.querySelector('.tutor-session')?.scrollIntoView({ block: 'start' });
  };
  const loading = text => frame(h('p', { class: 'tutor-loading', role: 'status' }, text));
  const failed = (error, retry) => {
    const again = h('button', { type: 'button' }, 'Try again');
    again.addEventListener('click', retry);
    frame(h('p', { role: 'alert' }, ERRORS[error] || ERRORS.failed), error === 'signed-out' ? h('a', { class: 'btn', href: 'login.html' }, 'Sign in') : again);
  };
  const go = step => { session.step = step; draw(); };
  const table = (rows, heads) => h('table', { class: 'tutor-table' }, h('thead', {}, h('tr', {}, ...heads.map(head => h('th', { scope: 'col' }, head)))), h('tbody', {}, ...rows.map(row => h('tr', {}, ...row.map((cell, index) => (index ? h('td', {}, cell) : h('th', { scope: 'row' }, cell)))))));
  const stuckButton = about => {
    const button = h('button', { type: 'button', class: 'ghost' }, 'I still don’t get it');
    button.addEventListener('click', () => showSimpler(about));
    return button;
  };

  async function draw() {
    if (checkOnly && !session.problems.length) {
      session.problems = [{ question: checkOnly.question, hint: '' }];
      loading('Checking your work line by line…');
      const { data, error } = await ask('grade', { ...base, question: checkOnly.question, answer: checkOnly.work });
      if (error) { failed(error, draw); session.problems = []; return; }
      drawGrade(session.problems[0], checkOnly.work, data);
      return;
    }
    if (session.step === 0 || session.step === 1) {
      if (!session.lesson) {
        loading('Writing your cheat sheet…');
        const { data, error } = await ask('lesson', base);
        if (error) { failed(error, draw); return; }
        session.lesson = data;
      }
      const lesson = session.lesson;
      if (session.step === 0) {
        const next = h('button', {}, 'Teach me');
        next.addEventListener('click', () => go(1));
        frame(h('h2', {}, lesson.title || topic), table(lesson.sheet.map(row => [row.label, row.text]), ['Key idea', 'What to know']), h('div', { class: 'tutor-actions' }, next));
        return;
      }
      const next = h('button', {}, 'Try it');
      next.addEventListener('click', () => go(2));
      frame(h('h2', {}, 'How it works'), table(lesson.teach.map(row => [row.step, row.why]), ['Step', 'Why']),
        lesson.example.problem ? h('div', { class: 'tutor-example' }, h('h3', {}, 'Worked example'), h('p', {}, lesson.example.problem),
          table(lesson.example.steps.map(row => [row.step, row.why]), ['Step', 'Why']), h('p', {}, h('strong', {}, 'Answer: '), lesson.example.answer)) : null,
        h('div', { class: 'tutor-actions' }, stuckButton(topic), next));
      return;
    }
    if (session.step === 2) { await drawPractice(); return; }
    if (session.step === 3) { await drawQuiz(); return; }
    drawReview();
  }

  async function drawPractice(graded = null) {
    if (!session.problems.length) {
      loading('Writing practice problems…');
      const { data, error } = await ask('practice', base);
      if (error) { failed(error, () => drawPractice()); return; }
      session.problems = data.problems;
    }
    const problem = session.problems[session.problem];
    if (!problem) { if (checkOnly) back(); else go(3); return; }
    const hint = h('p', { class: 'tutor-hint', hidden: '' }, h('strong', {}, 'Hint: '), problem.hint || 'Start with what the question gives you.');
    const showHint = h('button', { type: 'button', class: 'ghost' }, 'Show hint');
    showHint.addEventListener('click', () => { hint.hidden = false; showHint.disabled = true; });
    const work = h('textarea', { id: 'tutor-work', rows: '6', maxlength: '3000', placeholder: 'Show your work, one step per line.' });
    const check = h('button', {}, 'Check my work');
    const skip = h('button', { type: 'button', class: 'link-btn' }, session.problem + 1 < session.problems.length ? 'Skip to next problem' : checkOnly ? 'Done' : 'Skip to the quiz');
    skip.addEventListener('click', () => { session.problem += 1; drawPractice(); });
    const form = h('form', { class: 'tutor-work' }, h('label', { for: 'tutor-work' }, 'Your work'), work, h('div', { class: 'tutor-actions' }, showHint, stuckButton(problem.question), photoWorkButton(work), check), skip);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!work.value.trim()) { work.focus(); return; }
      check.disabled = true;
      check.textContent = 'Checking…';
      const { data, error } = await ask('grade', { ...base, question: problem.question, answer: work.value.trim() });
      if (error) { check.disabled = false; check.textContent = 'Check my work'; toast(ERRORS[error] || ERRORS.failed); return; }
      drawGrade(problem, work.value.trim(), data);
    });
    frame(h('h2', {}, `Practice ${session.problem + 1} of ${session.problems.length}`), h('p', { class: 'tutor-problem' }, problem.question), hint, graded, form);
  }

  function drawGrade(problem, work, result) {
    const labels = { correct: '✓ Correct', partly: '◐ Partly right', incorrect: '✗ Not yet', unsure: '? The tutor couldn’t verify this. Check with your teacher.' };
    const similar = h('button', { type: 'button' }, 'Try a similar one');
    similar.addEventListener('click', () => { session.problems.splice(session.problem + 1, 0, result.similar); session.problem += 1; drawPractice(); });
    const next = h('button', { type: 'button', class: result.verdict === 'correct' ? '' : 'ghost' }, session.problem + 1 < session.problems.length ? 'Next problem' : checkOnly ? 'Done' : 'Start the quiz');
    next.addEventListener('click', () => { session.problem += 1; drawPractice(); });
    frame(h('h2', {}, 'Your work, checked'), h('p', { class: 'tutor-problem' }, problem.question),
      h('p', { class: `tutor-verdict is-${result.verdict}`, role: 'status' }, labels[result.verdict]),
      result.lines.length ? h('table', { class: 'tutor-table tutor-lines' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), h('th', { scope: 'col' }, 'Your line'), h('th', { scope: 'col' }, 'Note'))),
        h('tbody', {}, ...result.lines.map(line => h('tr', { class: line.ok ? 'is-ok' : 'is-off' }, h('td', { 'aria-label': line.ok ? 'OK' : 'Needs work' }, line.ok ? '✓' : '✗'), h('td', {}, line.line), h('td', {}, line.note))))) : h('pre', { class: 'tutor-mywork' }, work),
      result.wrong_step ? h('p', {}, h('strong', {}, 'Where it went wrong: '), result.wrong_step) : null,
      result.why ? h('p', {}, h('strong', {}, 'Why: '), result.why) : null,
      result.checked_solution ? h('details', { class: 'tutor-solution' }, h('summary', {}, 'See a full solution'), h('p', {}, result.checked_solution)) : null,
      h('div', { class: 'tutor-actions' }, result.verdict !== 'correct' && result.similar?.question ? similar : null, stuckButton(problem.question), next));
  }

  async function loadRound() {
    loading('Writing quiz questions…');
    const { data, error } = await ask('quiz', { ...base, count: ROUND, avoid: session.asked.slice(-30) });
    if (error) { failed(error, loadRound); return false; }
    const fresh = data.questions.filter(question => !session.asked.some(asked => key(asked) === key(question.question)));
    session.quiz = fresh.map(question => ({ ...question, order: shuffle([0, 1, 2, 3]) }));
    session.asked.push(...fresh.map(question => question.question));
    session.index = 0;
    session.picked = null;
    session.roundAnswers = [];
    session.roundDone = false;
    if (!session.quiz.length) { failed('failed', loadRound); return false; }
    return true;
  }

  async function drawQuiz() {
    if (!session.quiz.length || (session.index >= session.quiz.length && session.roundDone)) {
      if (!(await loadRound())) return;
    }
    if (session.index >= session.quiz.length) { drawRoundEnd(); return; }
    drawQuestion(session.quiz[session.index], {
      label: `Question ${session.index + 1} of ${session.quiz.length}`,
      progress: (session.index + (session.picked === null ? 0 : 1)) / session.quiz.length,
      redraw: drawQuiz,
      onPick: right => {
        session.answers.push({ right });
        session.roundAnswers.push({ right });
        if (!right) { const item = session.quiz[session.index]; recordMiss(item, subject, topic); session.missed.push(item); }
      },
      onNext: () => { session.index += 1; session.picked = null; drawQuiz(); }
    });
  }

  function drawRoundEnd() {
    const round = score(session.roundAnswers);
    const total = score(session.answers);
    const more = h('button', { type: 'button', class: round.percent === 100 ? '' : 'ghost' }, 'Another round');
    more.addEventListener('click', () => { session.roundDone = true; drawQuiz(); });
    const review = h('button', { type: 'button', class: round.percent === 100 ? 'ghost' : '' }, `Review what I missed (${session.missed.length})`);
    review.addEventListener('click', () => go(4));
    review.disabled = !session.missed.length;
    frame(h('h2', {}, `Round score: ${round.right} of ${round.total}`), scoreBar(total.percent, `Session: ${total.right} of ${total.total} right (${total.percent}%)`),
      h('p', {}, round.percent === 100 ? 'Perfect round. One more round makes it stick.' : round.percent >= 80 ? 'Close. Review the misses, then go again.' : 'Review the misses first. Every miss is saved for later too.'),
      h('div', { class: 'tutor-actions' }, review, more));
  }

  function drawReview() {
    const sessionIds = new Set(session.missed.map(item => key(item.question)));
    const saved = getState().studyMissed;
    const now = Date.now();
    // From the card: due questions first (these move on the 1/3/7-day schedule), then the rest as practice.
    const queue = reviewOnly ? [...shuffle(saved.filter(item => isDueNow(item, now))), ...shuffle(saved.filter(item => !isDueNow(item, now)))] : saved.filter(item => sessionIds.has(key(item.question)));
    session.review ||= { queue: queue.map(item => ({ ...item, order: shuffle([0, 1, 2, 3]) })), index: 0, answers: [], cleared: 0, moved: 0, reset: 0 };
    const review = session.review;
    if (!review.queue.length) {
      const done = h('button', {}, 'Back to Study');
      done.addEventListener('click', back);
      frame(h('h2', {}, 'Nothing to review'), h('p', {}, reviewOnly ? 'No missed questions saved. Nice.' : 'You didn’t miss anything this session.'), h('div', { class: 'tutor-actions' }, done));
      return;
    }
    if (review.index >= review.queue.length) {
      const result = score(review.answers);
      const done = h('button', {}, 'Back to Study');
      done.addEventListener('click', back);
      const left = getState().studyMissed.length;
      const parts = [review.cleared && `${review.cleared} cleared for good`, review.moved && `${review.moved} moved on (back in 3 or 7 days)`, review.reset && `${review.reset} start over tomorrow`].filter(Boolean);
      frame(h('h2', {}, `Review: ${result.right} of ${result.total}`), scoreBar(result.percent, `${result.percent}% right`),
        h('p', {}, `${parts.length ? `${parts.join(', ')}. ` : ''}${left ? `${left} still saved.` : 'No missed questions left.'}`),
        reviewOnly ? null : h('p', { class: 'field-note' }, 'Today’s misses come back tomorrow, then after 3 and 7 days.'),
        h('div', { class: 'tutor-actions' }, done));
      return;
    }
    const item = review.queue[review.index];
    const isDue = isDueNow(item, now);
    drawQuestion(item, {
      label: `${item.deck}${item.topic ? ` · ${item.topic}` : ''} · ${review.index + 1} of ${review.queue.length}`,
      progress: (review.index + (session.picked === null ? 0 : 1)) / review.queue.length,
      redraw: drawReview,
      note: isDue ? `Review ${item.stage + 1} of 3 · missed ${item.misses} time${item.misses === 1 ? '' : 's'}.` : 'Not due yet: practice only, it won’t move the schedule.',
      onPick: right => {
        review.answers.push({ right });
        const outcome = recordReview(item.id, right);
        if (outcome === 'cleared') review.cleared += 1; else if (outcome === 'next') review.moved += 1; else if (outcome === 'reset') review.reset += 1;
      },
      onNext: () => { review.index += 1; session.picked = null; drawReview(); }
    });
  }

  function scoreBar(percent, label) {
    return h('div', { class: 'tutor-score' }, h('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent) }, h('div', { style: `width:${percent}%` })), h('p', {}, label));
  }

  function drawQuestion(item, { label, progress, note = '', onPick, onNext, redraw }) {
    const answered = session.picked !== null;
    const choices = h('div', { class: 'quiz-choices', role: 'group', 'aria-label': 'Answer choices' }, ...item.order.map((choice, position) => {
      const mark = !answered ? '' : choice === item.answer ? ' is-right' : choice === session.picked ? ' is-wrong' : '';
      const button = h('button', { type: 'button', class: `quiz-choice${mark}`, ...(answered ? { disabled: '' } : {}) }, h('kbd', { 'aria-hidden': 'true' }, String(position + 1)), h('span', {}, item.choices[choice]));
      button.addEventListener('click', () => { session.picked = choice; onPick(choice === item.answer); redraw(); });
      return button;
    }));
    const parts = [];
    if (answered) {
      const right = session.picked === item.answer;
      parts.push(h('p', { class: 'quiz-feedback', role: 'status' }, right ? '✓ Correct' : `✗ The answer is: ${item.choices[item.answer]}`));
      // Explain every answer, right or wrong.
      parts.push(h('ul', { class: 'tutor-explain' }, ...item.order.map(choice => item.explanations[choice] ? h('li', { class: choice === item.answer ? 'is-right' : choice === session.picked ? 'is-wrong' : '' }, h('strong', {}, `${item.choices[choice]}: `), item.explanations[choice]) : null)));
      if (!right) parts.push(h('a', { class: 'link-btn', href: videoSearch(item.topic || topic || item.question.slice(0, 60), item.deck || subject), target: '_blank', rel: 'noopener noreferrer' }, '▶ Search for a video on this'));
      const next = h('button', { type: 'button' }, 'Next');
      next.addEventListener('click', onNext);
      parts.push(h('div', { class: 'tutor-actions' }, next));
    }
    const now = score(session.step === 4 ? session.review?.answers || [] : session.answers);
    frame(h('div', { class: 'tutor-progress' }, h('span', {}, label), h('span', { 'data-tutor-score': '' }, `Score ${now.right}/${now.total}${now.total ? ` (${now.percent}%)` : ''}`)),
      h('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(Math.min(1, progress) * 100)) }, h('div', { style: `width:${Math.round(Math.min(1, progress) * 100)}%` })),
      note ? h('p', { class: 'field-note' }, note) : null,
      h('h2', { class: 'tutor-question' }, item.question), choices, ...parts);
    if (!answered) root.querySelector('.quiz-choice')?.focus({ preventScroll: true });
  }

  async function showSimpler(about) {
    const dialog = h('dialog', { class: 'dialog tutor-stuck', 'aria-labelledby': 'stuck-title' }, h('h2', { id: 'stuck-title' }, 'Another way to see it'), h('p', { role: 'status' }, 'Thinking of a simpler way…'));
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    dialog.showModal();
    const { data, error } = await ask('simpler', { ...base, stuckOn: about });
    const close = h('button', { type: 'button' }, 'Got it');
    close.addEventListener('click', () => dialog.close());
    if (error) { dialog.replaceChildren(h('h2', { id: 'stuck-title' }, 'Stuck?'), h('p', {}, ERRORS[error] || ERRORS.failed), h('div', { class: 'dialog-actions' }, close)); return; }
    const phrase = data.search || `${topic} ${subject} explained`;
    dialog.replaceChildren(...[h('h2', { id: 'stuck-title' }, 'Another way to see it'), h('p', {}, data.explanation),
      data.analogy ? h('p', { class: 'tutor-analogy' }, h('strong', {}, 'Think of it like this: '), data.analogy) : null,
      h('p', { class: 'field-note' }, 'Still not clicking? Try a video. These are searches, not specific videos picked by AI:'),
      h('div', { class: 'tutor-actions' },
        h('a', { class: 'btn ghost small', href: videoSearch(phrase), target: '_blank', rel: 'noopener noreferrer' }, '▶ YouTube'),
        h('a', { class: 'btn ghost small', href: khanSearch(phrase), target: '_blank', rel: 'noopener noreferrer' }, 'Khan Academy')),
      h('p', { class: 'field-note' }, `Search: “${phrase}”`),
      h('div', { class: 'dialog-actions' }, close)].filter(Boolean));
  }

  draw();
}

