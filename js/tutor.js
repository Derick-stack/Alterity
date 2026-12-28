// Tutor: learn a topic step by step, the way a good tutor runs a session.
//   1 Cheat sheet  2 Teach (the why + a worked example)  3 Try it (hints, your work graded line by line)
//   4 Quiz (multiple choice, one at a time, in rounds)   5 Review (re-quiz what you missed)
// The AI writes each step. This file keeps the score, the progress and the missed questions, because
// models lose count. Missed questions are saved in your data (synced to your account when signed in)
// and come back for review 1, 3 and 7 days later; right on all three clears one, a miss starts it over.
import { supabaseConfigured } from './config.js';
import { aiLocked, getState, update } from './store.js';
import { askAiConsent } from './ai-consent.js';
import { confirmDialog, h, toast } from './ui.js';
import { confirmAiStudy, videoSearch } from './mastery.js';
import { photoWorkButton } from './study-files.js';
import { richText } from './rich-text.js';
import { checkArithmetic } from './calc.js';
import { clearDraft, keepDraft } from './drafts.js';
import { clearStudyRun, saveStudyRun } from './in-progress.js';

export const STEPS = ['Cheat sheet', 'Teach', 'Try it', 'Quiz', 'Review'];
export const MISS_REASONS = [['concept', 'Didn’t get it'], ['careless', 'Careless'], ['misread', 'Misread']];
const studyPrefs = () => getState().studyPrefs;
const setStudyPref = (name, value) => update(state => { state.studyPrefs[name] = value; });
const rich = value => (typeof value === 'string' ? richText(value) : value);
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
export function recordMiss(question, deck, topic, now = Date.now(), { sureWrong = false, guessed = false } = {}) {
  update(state => {
    const existing = state.studyMissed.find(item => key(item.question) === key(question.question));
    if (existing) { existing.misses += 1; existing.stage = 0; existing.lastMissed = now; existing.due = now + DAY; existing.sureWrong ||= sureWrong; existing.guessed ||= guessed; return; }
    state.studyMissed.push({ id: `m-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`, deck, topic, question: question.question, choices: question.choices, answer: question.answer, explanations: question.explanations, misses: 1, stage: 0, lastMissed: now, due: now + DAY, reasons: { concept: 0, careless: 0, misread: 0 }, sureWrong, guessed });
  });
}

/** The student's own label for a miss: 'concept' (didn't get it), 'careless' or 'misread'. */
export function labelMiss(question, reason) {
  if (!MISS_REASONS.some(([id]) => id === reason)) return;
  update(state => {
    const item = state.studyMissed.find(entry => key(entry.question) === key(question));
    if (item) item.reasons[reason] = (item.reasons[reason] || 0) + 1;
  });
}

/** Totals of the miss labels across saved questions: { concept, careless, misread }. */
export const missReasons = (missed = getState().studyMissed) => missed.reduce((sum, item) => {
  MISS_REASONS.forEach(([id]) => { sum[id] += item.reasons?.[id] || 0; });
  return sum;
}, { concept: 0, careless: 0, misread: 0 });

/** One line of advice from the miss labels, or ''. */
export function reasonAdvice(totals) {
  const top = MISS_REASONS.map(([id]) => [id, totals[id]]).sort((a, b) => b[1] - a[1])[0];
  if (!top || !top[1]) return '';
  return { concept: 'Most misses are ideas that didn’t click: reteach those topics before more quizzes.', careless: 'Most misses are careless: slow down, and check each answer once before you pick.', misread: 'Most misses are misreads: underline what the question asks before you answer.' }[top[0]];
}

/** Sure-but-wrong first (the biggest surprise on a test), then the rest. Stable otherwise. */
export const sureWrongFirst = list => [...list.filter(item => item.sureWrong), ...list.filter(item => !item.sureWrong)];

/**
 * A review answer. Right on a due question moves it on (back in 3 days, then 7); right at the last
 * stage clears it. Wrong starts it over (back tomorrow). Right on a question that isn't due yet is
 * practice and changes nothing. Returns 'cleared', 'next' (with the next due time) or 'practice'.
 */
export function recordReview(id, right, now = Date.now(), { sure = null } = {}) {
  let result = 'practice';
  update(state => {
    const item = state.studyMissed.find(entry => entry.id === id);
    if (!item) return;
    if (!right) { item.stage = 0; item.misses += 1; item.lastMissed = now; item.due = now + DAY; if (sure === true) item.sureWrong = true; result = 'reset'; return; }
    if (sure === true && isDueNow(item, now)) item.sureWrong = false;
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
    // A photo in the chat is part of the chat (Groq or Claude); everything else here is a study tool.
    if (!(await (body.kind === 'photo' ? askAiConsent(session.user.id) : confirmAiStudy()))) return { error: 'declined' };
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body });
    if (error) return { error: error?.context?.status === 429 ? 'busy' : error?.context?.status === 413 ? 'too-big' : error?.context?.status === 415 ? 'no-pdf' : 'failed' };
    return { data };
  } catch {
    return { error: 'failed' };
  }
}
const ask = (step, payload) => askCoach({ task: 'tutor', step, ...payload });

/** Up to 3 YouTube videos for a search (strict safe search), or [] without a YouTube key or on error. */
const videoCache = new Map();
export async function findVideos(query) {
  const phrase = String(query).trim().slice(0, 100);
  if (!phrase) return [];
  if (videoCache.has(phrase)) return videoCache.get(phrase);
  const { data } = await askCoach({ task: 'videos', query: phrase });
  const videos = (Array.isArray(data?.videos) ? data.videos : []).filter(video => /^[\w-]{11}$/.test(video?.id || '') && video.title).slice(0, 3);
  videoCache.set(phrase, videos);
  return videos;
}
export const videoList = videos => h('div', { 'data-videos': '' }, h('p', { class: 'field-note' }, 'Videos from a YouTube search (safe search on, not checked by a person):'),
  h('ul', { class: 'video-list' }, ...videos.map(video => h('li', {}, h('a', { href: `https://www.youtube.com/watch?v=${video.id}`, target: '_blank', rel: 'noopener noreferrer' }, `▶ ${video.title}`, video.channel ? h('small', {}, video.channel) : null)))));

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
  'no-pdf': 'PDFs can’t be read right now. Take a photo or screenshot of the page, or paste the text.',
  'too-big': 'That file is too big. Try a smaller photo or fewer pages (up to 4 MB).'
};
export const aiError = code => ERRORS[code] || ERRORS.failed;

/** The Tutor card on the Study overview. `root` is where a session is drawn; `back` redraws Study. */
export function tutorSection({ root, back }) {
  const state = getState();
  const classes = state.studyNotebooks.filter(name => name !== 'Parking lot');
  const subject = h('select', { id: 'tutor-class' }, ...(classes.length ? classes : ['General']).map(name => h('option', { value: name }, name)));
  const unitList = h('datalist', { id: 'tutor-units' });
  const topic = h('input', { id: 'tutor-topic', type: 'text', maxlength: '160', required: '', placeholder: 'e.g. Mole ratios', autocomplete: 'off', list: 'tutor-units' });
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
  const teachBack = h('button', { type: 'button', class: 'ghost', 'data-teach-back': '' }, 'Teach it back');
  // Options for every session: ask how sure before each answer; no hints (test conditions).
  const option = (id, label, name) => {
    const box = h('input', { id, type: 'checkbox', ...(studyPrefs()[name] ? { checked: '' } : {}) });
    box.addEventListener('change', () => setStudyPref(name, box.checked));
    return h('label', { class: 'option-row', for: id }, box, h('span', {}, label));
  };
  const form = h('form', { class: 'tutor-form' },
    h('div', { class: 'tutor-fields' }, h('div', {}, h('label', { for: 'tutor-class' }, 'Class'), subject), h('div', {}, h('label', { for: 'tutor-topic' }, 'Topic or unit'), topic, unitList)),
    h('div', { class: 'tutor-actions' }, start, teachBack, notesRow),
    h('details', { class: 'tutor-more', id: 'tutor-options', ...(studyPrefs().confidence || studyPrefs().noHints ? { open: '' } : {}) }, h('summary', {}, 'Options: confidence check, no hints'),
      h('div', { class: 'tutor-options' }, option('tutor-confidence', 'Ask how sure I am before each answer', 'confidence'), option('tutor-nohints', 'No hints (test mode)', 'noHints'))));
  const begin = extra => {
    if (!topic.value.trim()) { topic.focus(); return; }
    const notes = useNotes.checked && !notesRow.hidden ? classNotes(subject.value, topic.value) : '';
    runTutor({ root, back, subject: subject.value, topic: topic.value.trim(), notes, ...extra });
  };
  form.addEventListener('submit', event => { event.preventDefault(); begin(); });
  teachBack.addEventListener('click', () => begin({ teachBack: true }));

  // Work checker: any problem, your steps (typed or from a photo), checked line by line.
  const problem = h('textarea', { id: 'check-problem', rows: '2', maxlength: '1200', placeholder: 'e.g. Solve 2x + 5 = 17' });
  const work = h('textarea', { id: 'check-work', rows: '5', maxlength: '3000', placeholder: 'Your steps, one per line' });
  keepDraft(problem, 'check-problem');
  keepDraft(work, 'check-work');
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
  const review = h('button', { type: 'button', class: 'ghost', 'data-review-missed': '' }, due.length ? `Retry missed (${due.length} due)` : `Practice missed (${missed.length})`);
  review.addEventListener('click', () => runTutor({ root, back, subject: '', topic: '', reviewOnly: true }));
  const clear = h('button', { type: 'button', class: 'link-btn' }, 'Clear');
  clear.addEventListener('click', async () => {
    const saved = getState().studyMissed;
    update(state => { state.studyMissed = []; });
    back();
    toast('Missed questions cleared. Scores and flashcards stay.', { actionLabel: 'Undo', duration: 6000, onAction: () => { update(state => { state.studyMissed = saved; }); back(); } });
  });
  const when = time => new Date(time).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return h('section', { class: 'card tutor', id: 'tutor' },
    h('div', { class: 'section-heading' }, h('h2', {}, 'Tutor')),
    h('p', { class: 'tutor-flow' }, 'Cheat sheet → teach → practice → quiz → review. Your score and missed questions are saved.'),
    form,
    missed.length ? h('div', { class: 'tutor-missed' },
      h('p', {}, h('strong', {}, `${missed.length} missed question${missed.length === 1 ? '' : 's'} saved`), ' · ', Object.entries(byClass).map(([name, count]) => `${name} ${count}`).join(' · ')),
      h('p', { class: 'field-note', 'data-review-when': '' }, due.length ? `${due.length} due for review now.` : `Next review ${when(nextDue)}.`, ' Each one comes back after 1, 3 and 7 days; right all three times clears it.'),
      reasonsLine(missed),
      h('div', { class: 'tutor-actions' }, review, clear)) : null,
    h('details', { class: 'tutor-checker', id: 'work-checker' }, h('summary', {}, 'Check my work'), h('p', { class: 'field-note' }, 'Type a problem and your steps, or snap a photo of handwritten work. The tutor finds the exact step that went wrong.'), checkForm),
    h('p', { class: 'field-note' }, 'AI can be wrong: check anything odd with your teacher. Study text goes to an AI company: Google Gemini, Groq or Anthropic (', h('a', { href: 'privacy.html' }, 'Privacy'), ').'));
}

function reasonsLine(missed) {
  const totals = missReasons(missed);
  const sure = missed.filter(item => item.sureWrong).length;
  const parts = MISS_REASONS.filter(([id]) => totals[id]).map(([id, label]) => `${label.toLowerCase()} ${totals[id]}`);
  if (!parts.length && !sure) return null;
  return h('p', { class: 'field-note', 'data-miss-reasons': '' }, sure ? h('strong', {}, `${sure} sure-but-wrong (reviewed first). `) : null, parts.length ? `Why you missed: ${parts.join(' · ')}. ${reasonAdvice(totals)}` : '');
}

/** Short and late, or a long session: a nudge to stop. Returns '' when there's nothing to say. */
export function restNudge(answered, now = new Date()) {
  const hour = now.getHours();
  if (hour >= 23 || hour < 4) return 'It’s late. Sleep locks in what you just studied better than another round. Stop for the night?';
  if (answered >= 40) return `That’s ${answered} questions this session. Take a real break: a rested brain remembers more.`;
  return '';
}

/**
 * A tutoring session. With reviewOnly, it goes straight to re-quizzing saved missed questions;
 * daily is a ready-made list of questions (Daily 10); teachBack starts with the student explaining;
 * mixed starts at the quiz with questions mixed across several units; resume picks up a lesson you left.
 */
export function runTutor({ root, back, subject, topic, notes = '', reviewOnly = false, checkOnly = null, daily = null, teachBack = false, mixed = false, resume = null }) {
  if (daily) reviewOnly = true;
  const session = { step: reviewOnly ? 4 : checkOnly ? 2 : mixed ? 3 : teachBack ? 1 : 0, lesson: null, problems: [], problem: 0, quiz: [], index: 0, picked: null, sure: null, answers: [], asked: [], missed: [], stuck: null, run: { right: 0, wrong: 0 }, teachBack, taught: null, ...resume };
  // Lessons are kept as you go. Reviews and one-off checks are short, and what they save is saved already.
  const keeps = !reviewOnly && !checkOnly;
  const remember = () => {
    if (!keeps || !(session.lesson || session.problems.length || session.quiz.length || session.taught)) return;
    const place = session.step === 3 && session.quiz.length ? `Quiz, question ${Math.min(session.index + 1, session.quiz.length)} of ${session.quiz.length}` : session.teachBack ? 'Teach it back' : STEPS[session.step];
    saveStudyRun({ kind: 'tutor', title: `${subject} · ${mixed ? 'mixed quiz' : topic}`, place, data: { setup: { subject, topic, notes, teachBack, mixed }, session } });
  };
  const leave = () => { if (keeps) clearStudyRun(); back(); };
  const base = { subject, topic, ...(notes ? { notes } : {}), ...(mixed ? { mixed: true } : {}) };
  const noHints = () => studyPrefs().noHints;
  const confidence = () => studyPrefs().confidence;
  // Adapting: two misses in a row make the next problems easier; three right make them harder.
  const track = right => { session.run = right ? { right: session.run.right + 1, wrong: 0 } : { right: 0, wrong: session.run.wrong + 1 }; };
  const level = () => (session.run.wrong >= 2 ? 'easier' : session.run.right >= 3 ? 'harder' : '');
  const withLevel = payload => (level() ? { ...payload, level: level() } : payload);
  // Speed: the next step is asked for while you work on this one.
  // A round fetched ahead at another difficulty (two misses or three right since) is thrown away.
  const pending = {};
  const prefetch = (name, make) => { if (!pending[name]) pending[name] = { promise: make(), level: level() }; };
  const fetchOnce = (name, make) => { const ahead = pending[name]; delete pending[name]; return ahead && ahead.level === level() ? ahead.promise : make(); };
  const askPractice = () => ask('practice', withLevel(base));
  const askRound = () => ask('quiz', withLevel({ ...base, count: ROUND, avoid: session.asked.slice(-30) }));

  const frame = (...children) => {
    const end = h('button', { type: 'button', class: 'ghost small' }, 'End session');
    end.addEventListener('click', leave);
    const steps = h('ol', { class: 'tutor-steps', 'aria-label': 'Session steps' }, ...STEPS.map((label, index) => h('li', { class: index === session.step ? 'is-current' : index < session.step ? 'is-done' : '', ...(index === session.step ? { 'aria-current': 'step' } : {}) }, label)));
    root.replaceChildren(h('section', { class: 'card tutor-session', 'data-tutor-step': STEPS[session.step] },
      h('div', { class: 'tutor-top' }, h('div', {}, h('p', { class: 'eyebrow' }, daily ? 'Daily 10' : reviewOnly ? 'Review' : checkOnly ? 'Work checker' : mixed ? `${subject} · mixed quiz` : `${subject} · ${topic}`)), end),
      reviewOnly || checkOnly ? null : steps, ...children));
    root.querySelector('.tutor-session')?.scrollIntoView({ block: 'start' });
    remember();
  };
  const loading = text => frame(h('p', { class: 'tutor-loading', role: 'status' }, text));
  const failed = (error, retry) => {
    const again = h('button', { type: 'button' }, 'Try again');
    again.addEventListener('click', retry);
    frame(h('p', { role: 'alert' }, ERRORS[error] || ERRORS.failed), error === 'signed-out' ? h('a', { class: 'btn', href: 'login.html' }, 'Sign in') : again);
  };
  const go = step => { session.step = step; draw(); };
  const table = (rows, heads) => h('table', { class: 'tutor-table' }, h('thead', {}, h('tr', {}, ...heads.map(head => h('th', { scope: 'col' }, head)))), h('tbody', {}, ...rows.map(row => h('tr', {}, ...row.map((cell, index) => (index ? h('td', {}, rich(cell)) : h('th', { scope: 'row' }, rich(cell))))))));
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
      clearDraft('check-problem');
      clearDraft('check-work');
      drawGrade(session.problems[0], checkOnly.work, data);
      return;
    }
    if (session.teachBack) { drawTeachback(session.taught); return; }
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
      const explain = h('button', { type: 'button', class: 'ghost', 'data-teach-back': '' }, 'Teach it back');
      explain.addEventListener('click', () => { session.teachBack = true; session.taught = null; draw(); });
      prefetch('practice', askPractice);
      frame(h('h2', {}, 'How it works'), table(lesson.teach.map(row => [row.step, row.why]), ['Step', 'Why']),
        lesson.example.problem ? h('div', { class: 'tutor-example' }, h('h3', {}, 'Worked example'), richText(lesson.example.problem, 'p'),
          table(lesson.example.steps.map(row => [row.step, row.why]), ['Step', 'Why']), h('p', {}, h('strong', {}, 'Answer: '), rich(lesson.example.answer))) : null,
        h('p', { class: 'field-note' }, 'Best check: explain it back in your own words. The tutor finds the holes.'),
        h('div', { class: 'tutor-actions' }, stuckButton(topic), explain, next));
      return;
    }
    if (session.step === 2) { await drawPractice(); return; }
    if (session.step === 3) { await drawQuiz(); return; }
    drawReview();
  }

  async function drawPractice(graded = null) {
    if (!session.problems.length) {
      loading('Writing practice problems…');
      const { data, error } = await fetchOnce('practice', askPractice);
      if (error) { failed(error, () => drawPractice()); return; }
      session.problems = data.problems;
    }
    const problem = session.problems[session.problem];
    if (!problem) { if (checkOnly) leave(); else go(3); return; }
    if (!checkOnly && session.problem === session.problems.length - 1) prefetch('quiz', askRound);
    const hint = h('p', { class: 'tutor-hint', hidden: '' }, h('strong', {}, 'Hint: '), problem.hint || 'Start with what the question gives you.');
    const showHint = h('button', { type: 'button', class: 'ghost' }, 'Show hint');
    showHint.addEventListener('click', () => { hint.hidden = false; showHint.disabled = true; });
    const work = h('textarea', { id: 'tutor-work', rows: '6', maxlength: '3000', placeholder: 'Show your work, one step per line.' });
    const draft = `work: ${problem.question.slice(0, 80)}`;
    keepDraft(work, draft);
    const check = h('button', {}, 'Check my work');
    const skip = h('button', { type: 'button', class: 'link-btn' }, session.problem + 1 < session.problems.length ? 'Skip to next problem' : checkOnly ? 'Done' : 'Skip to the quiz');
    skip.addEventListener('click', () => { session.problem += 1; drawPractice(); });
    const form = h('form', { class: 'tutor-work' }, h('label', { for: 'tutor-work' }, 'Your work'), work, h('div', { class: 'tutor-actions' }, noHints() ? null : showHint, noHints() ? null : stuckButton(problem.question), photoWorkButton(work), check), skip);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!work.value.trim()) { work.focus(); return; }
      check.disabled = true;
      check.textContent = 'Checking…';
      const { data, error } = await ask('grade', { ...base, question: problem.question, answer: work.value.trim() });
      if (error) { check.disabled = false; check.textContent = 'Check my work'; toast(ERRORS[error] || ERRORS.failed); return; }
      clearDraft(draft);
      if (!checkOnly && data.verdict !== 'unsure') track(data.verdict === 'correct');
      drawGrade(problem, work.value.trim(), data);
    });
    frame(h('h2', {}, `Practice ${session.problem + 1} of ${session.problems.length}`), noHints() ? h('p', { class: 'field-note', 'data-no-hints': '' }, 'No-hints mode: you’re on your own, like a test.') : null, richText(problem.question, 'p', 'tutor-problem'), hint, graded, form);
  }

  function drawGrade(problem, work, result) {
    const labels = { correct: '✓ Correct', partly: '◐ Partly right', incorrect: '✗ Not yet', unsure: '? The tutor couldn’t verify this. Check with your teacher.' };
    const similar = h('button', { type: 'button' }, 'Try a similar one');
    similar.addEventListener('click', () => { session.problems.splice(session.problem + 1, 0, result.similar); session.problem += 1; drawPractice(); });
    const next = h('button', { type: 'button', class: result.verdict === 'correct' ? '' : 'ghost' }, session.problem + 1 < session.problems.length ? 'Next problem' : checkOnly ? 'Done' : 'Start the quiz');
    next.addEventListener('click', () => { session.problem += 1; drawPractice(); });
    const arithmetic = checkArithmetic(work);
    const calc = arithmetic.length ? h('div', { class: 'calc-check', 'data-calc-check': '' }, h('h3', {}, 'Calculator check'),
      h('ul', {}, ...arithmetic.map(item => h('li', { class: item.ok ? 'is-ok' : 'is-off' }, `${item.ok ? '✓' : '✗'} Line ${item.line}: ${item.expression} = ${item.exact}${item.ok ? '' : ` (you wrote ${item.written})`}`))),
      h('p', { class: 'field-note' }, 'Exact arithmetic, worked out by the app (not AI). Rounded answers count as right.')) : null;
    frame(h('h2', {}, 'Your work, checked'), richText(problem.question, 'p', 'tutor-problem'),
      h('p', { class: `tutor-verdict is-${result.verdict}`, role: 'status' }, labels[result.verdict]),
      result.lines.length ? h('table', { class: 'tutor-table tutor-lines' }, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, ''), h('th', { scope: 'col' }, 'Your line'), h('th', { scope: 'col' }, 'Note'))),
        h('tbody', {}, ...result.lines.map(line => h('tr', { class: line.ok ? 'is-ok' : 'is-off' }, h('td', { 'aria-label': line.ok ? 'OK' : 'Needs work' }, line.ok ? '✓' : '✗'), h('td', {}, rich(line.line)), h('td', {}, rich(line.note)))))) : h('pre', { class: 'tutor-mywork' }, work),
      calc,
      result.wrong_step ? h('p', {}, h('strong', {}, 'Where it went wrong: '), rich(result.wrong_step)) : null,
      result.why ? h('p', {}, h('strong', {}, 'Why: '), rich(result.why)) : null,
      result.checked_solution ? h('details', { class: 'tutor-solution' }, h('summary', {}, 'See a full solution'), richText(result.checked_solution, 'p')) : null,
      h('div', { class: 'tutor-actions' }, result.verdict !== 'correct' && result.similar?.question ? similar : null, noHints() ? null : stuckButton(problem.question), next));
  }

  async function loadRound() {
    loading('Writing quiz questions…');
    const { data, error } = await fetchOnce('quiz', askRound);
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
    if (session.index === session.quiz.length - 1) prefetch('quiz', askRound);
    drawQuestion(session.quiz[session.index], {
      label: `Question ${session.index + 1} of ${session.quiz.length}`,
      progress: (session.index + (session.picked === null ? 0 : 1)) / session.quiz.length,
      redraw: drawQuiz,
      onPick: (right, sure) => {
        session.answers.push({ right });
        session.roundAnswers.push({ right });
        track(right);
        const item = session.quiz[session.index];
        const missTopic = mixed ? 'Mixed quiz' : topic;
        if (!right) { recordMiss(item, subject, missTopic, Date.now(), { sureWrong: sure === true }); session.missed.push(item); }
        // A lucky guess isn't knowing it yet: it's saved for review too.
        else if (sure === false) { recordMiss(item, subject, missTopic, Date.now(), { guessed: true }); session.missed.push(item); }
      },
      onNext: () => { session.index += 1; session.picked = null; session.sure = null; drawQuiz(); }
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
      level() ? h('p', { class: 'field-note', 'data-level': level() }, level() === 'easier' ? 'Two misses in a row: the next round goes back to basics.' : 'Three right in a row: the next round is harder.') : null,
      restNudge(session.answers.length) ? h('p', { class: 'tutor-flag', 'data-rest-nudge': '' }, restNudge(session.answers.length)) : null,
      h('div', { class: 'tutor-actions' }, review, more));
  }

  function drawReview() {
    const sessionIds = new Set(session.missed.map(item => key(item.question)));
    const saved = getState().studyMissed;
    const now = Date.now();
    // From the card: due questions first (these move on the 1/3/7-day schedule), then the rest as practice.
    const queue = daily || (reviewOnly ? [...sureWrongFirst(shuffle(saved.filter(item => isDueNow(item, now)))), ...sureWrongFirst(shuffle(saved.filter(item => !isDueNow(item, now))))] : sureWrongFirst(saved.filter(item => sessionIds.has(key(item.question)))));
    session.review ||= { queue: queue.map(item => ({ ...item, order: shuffle([0, 1, 2, 3]) })), index: 0, answers: [], cleared: 0, moved: 0, reset: 0 };
    const review = session.review;
    if (!review.queue.length) {
      const done = h('button', {}, 'Back to Study');
      done.addEventListener('click', leave);
      frame(h('h2', {}, 'Nothing to review'), h('p', {}, daily ? 'Nothing to practice yet. Make flashcards or take a quiz first.' : reviewOnly ? 'No missed questions saved. Nice.' : 'You didn’t miss anything this session.'), h('div', { class: 'tutor-actions' }, done));
      return;
    }
    if (review.index >= review.queue.length) {
      const result = score(review.answers);
      const done = h('button', {}, 'Back to Study');
      done.addEventListener('click', leave);
      const left = getState().studyMissed.length;
      const parts = [review.cleared && `${review.cleared} cleared for good`, review.moved && `${review.moved} moved on (back in 3 or 7 days)`, review.reset && `${review.reset} ${daily ? 'saved for' : 'start over'} tomorrow`].filter(Boolean);
      frame(h('h2', {}, `Review: ${result.right} of ${result.total}`), scoreBar(result.percent, `${result.percent}% right`),
        h('p', {}, `${parts.length ? `${parts.join(', ')}. ` : ''}${left ? `${left} still saved.` : 'No missed questions left.'}`),
        reviewOnly && !daily ? null : h('p', { class: 'field-note' }, 'Misses come back tomorrow, then after 3 and 7 days.'),
        restNudge(review.answers.length) ? h('p', { class: 'tutor-flag', 'data-rest-nudge': '' }, restNudge(review.answers.length)) : null,
        h('div', { class: 'tutor-actions' }, done));
      return;
    }
    const item = review.queue[review.index];
    // Daily 10 also has questions from tests and flashcards: those aren't saved until missed.
    const saved_ = Boolean(item.id) && getState().studyMissed.some(entry => entry.id === item.id);
    const isDue = saved_ && isDueNow(item, now);
    drawQuestion(item, {
      label: `${item.deck}${item.topic ? ` · ${item.topic}` : ''} · ${review.index + 1} of ${review.queue.length}`,
      progress: (review.index + (session.picked === null ? 0 : 1)) / review.queue.length,
      redraw: drawReview,
      note: !saved_ ? (item.from ? `From your ${item.from}. A miss is saved for review.` : '') : isDue ? `Review ${item.stage + 1} of 3 · missed ${item.misses} time${item.misses === 1 ? '' : 's'}.${item.sureWrong ? ' You were sure last time.' : ''}` : 'Not due yet: practice only, it won’t move the schedule.',
      onPick: (right, sure) => {
        review.answers.push({ right });
        if (!saved_) { if (!right) { recordMiss(item, item.deck || 'General', item.topic || '', Date.now(), { sureWrong: sure === true }); review.reset += 1; } return; }
        const outcome = recordReview(item.id, right, Date.now(), { sure });
        if (outcome === 'cleared') review.cleared += 1; else if (outcome === 'next') review.moved += 1; else if (outcome === 'reset') review.reset += 1;
      },
      onNext: () => { review.index += 1; session.picked = null; session.sure = null; drawReview(); }
    });
  }

  function scoreBar(percent, label) {
    return h('div', { class: 'tutor-score' }, h('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(percent) }, h('div', { style: `width:${percent}%` })), h('p', {}, label));
  }

  function drawQuestion(item, { label, progress, note = '', onPick, onNext, redraw }) {
    const answered = session.picked !== null;
    // Confidence check: say how sure you are first. Sure but wrong is the most useful thing to find.
    const askSure = confidence() && !answered && session.sure === null;
    const choices = h('div', { class: 'quiz-choices', role: 'group', 'aria-label': 'Answer choices' }, ...item.order.map((choice, position) => {
      const mark = !answered ? '' : choice === item.answer ? ' is-right' : choice === session.picked ? ' is-wrong' : '';
      const button = h('button', { type: 'button', class: `quiz-choice${mark}`, ...(answered || askSure ? { disabled: '' } : {}) }, h('kbd', { 'aria-hidden': 'true' }, String(position + 1)), rich(item.choices[choice]));
      button.addEventListener('click', () => { session.picked = choice; onPick(choice === item.answer, session.sure); redraw(); });
      return button;
    }));
    const sureRow = confidence() && !answered ? h('div', { class: 'tutor-sure', role: 'group', 'aria-label': 'How sure are you?', 'data-confidence': '' }, h('span', {}, 'How sure are you?'),
      ...[[true, 'Sure'], [false, 'Guessing']].map(([value, text]) => {
        const button = h('button', { type: 'button', class: 'ghost small', 'aria-pressed': String(session.sure === value) }, text);
        button.addEventListener('click', () => { session.sure = value; redraw(); });
        return button;
      })) : null;
    const parts = [];
    if (answered) {
      const right = session.picked === item.answer;
      parts.push(h('p', { class: 'quiz-feedback', role: 'status' }, right ? '✓ Correct' : '✗ The answer is: ', right ? null : rich(item.choices[item.answer])));
      if (!right && session.sure === true) parts.push(h('p', { class: 'tutor-flag', 'data-sure-wrong': '' }, 'You were sure, but it’s wrong. That’s the most important kind of miss to fix: it comes first in your reviews.'));
      if (right && session.sure === false) parts.push(h('p', { class: 'field-note', 'data-guessed': '' }, 'Right, but you guessed. It’s saved for review so it sticks.'));
      // Explain every answer, right or wrong.
      parts.push(h('ul', { class: 'tutor-explain' }, ...item.order.map(choice => item.explanations[choice] ? h('li', { class: choice === item.answer ? 'is-right' : choice === session.picked ? 'is-wrong' : '' }, h('strong', {}, rich(`${item.choices[choice]}: `)), rich(item.explanations[choice])) : null)));
      if (!right) parts.push(missWhy(item));
      if (!right && session.step !== 4 && session.run.wrong === 2) parts.push(h('p', { class: 'field-note', 'data-level': 'easier' }, 'Two misses in a row. Let’s slow down: the next questions go back to basics.', noHints() ? null : ' ', noHints() ? null : stuckButton(item.question)));
      if (!right && !noHints()) parts.push(h('a', { class: 'link-btn', href: videoSearch(item.topic || topic || item.question.slice(0, 60), item.deck || subject), target: '_blank', rel: 'noopener noreferrer' }, '▶ Search for a video on this'));
      const next = h('button', { type: 'button' }, 'Next');
      next.addEventListener('click', onNext);
      parts.push(h('div', { class: 'tutor-actions' }, next));
    }
    const now = score(session.step === 4 ? session.review?.answers || [] : session.answers);
    frame(h('div', { class: 'tutor-progress' }, h('span', {}, label), h('span', { 'data-tutor-score': '' }, `Score ${now.right}/${now.total}${now.total ? ` (${now.percent}%)` : ''}`)),
      h('div', { class: 'meter', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(Math.min(1, progress) * 100)) }, h('div', { style: `width:${Math.round(Math.min(1, progress) * 100)}%` })),
      note ? h('p', { class: 'field-note' }, note) : null,
      h('h2', { class: 'tutor-question' }, rich(item.question)), sureRow, choices, ...parts);
    if (!answered) root.querySelector(askSure ? '.tutor-sure button' : '.quiz-choice')?.focus({ preventScroll: true });
  }

  // Mistake labels: the student says why they missed it, so they know what to fix.
  function missWhy(item) {
    const row = h('div', { class: 'miss-why', role: 'group', 'aria-label': 'Why did you miss it?', 'data-miss-why': '' }, h('span', {}, 'Why did you miss it?'));
    MISS_REASONS.forEach(([id, text]) => {
      const button = h('button', { type: 'button', class: 'ghost small', 'aria-pressed': 'false', 'data-reason': id }, text);
      button.addEventListener('click', () => {
        labelMiss(item.question, id);
        row.querySelectorAll('button').forEach(other => { other.disabled = true; other.setAttribute('aria-pressed', String(other === button)); });
        row.append(h('span', { class: 'field-note' }, id === 'concept' ? 'Saved. Tap “I still don’t get it” on the next one, or ask the tutor to reteach it.' : id === 'careless' ? 'Saved. Slow down and check once before you pick.' : 'Saved. Underline what the question asks first.'));
      });
      row.append(button);
    });
    return row;
  }

  // Teach-back: the student explains the topic; the tutor lists what's right, wrong and missing,
  // then asks one follow-up on the weakest point (answered and checked right here).
  function drawTeachback(result = null) {
    const done = h('button', { type: 'button', class: result ? 'ghost' : 'link-btn' }, session.lesson ? 'Back to the lesson' : 'Teach me this topic');
    done.addEventListener('click', () => { session.teachBack = false; session.taught = null; go(session.lesson ? 1 : 0); });
    const onward = h('button', { type: 'button' }, 'Practice problems');
    onward.addEventListener('click', () => { session.teachBack = false; session.taught = null; go(2); });
    if (!result) {
      const box = h('textarea', { id: 'teachback-text', rows: '7', maxlength: '3000', placeholder: 'Explain it like you’re teaching a friend: what it is, why it works, and an example.' });
      const draft = `explain: ${subject} ${topic}`.slice(0, 90);
      keepDraft(box, draft);
      const send = h('button', {}, 'Check my explanation');
      const form = h('form', { class: 'tutor-work' }, h('label', { for: 'teachback-text' }, `Explain ${topic} in your own words`), box, h('div', { class: 'tutor-actions' }, send, done));
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (box.value.trim().length < 20) { box.focus(); toast('Write a few sentences first.'); return; }
        send.disabled = true;
        send.textContent = 'Reading your explanation…';
        const { data, error } = await ask('teachback', { ...base, explanation: box.value.trim() });
        if (error) { send.disabled = false; send.textContent = 'Check my explanation'; toast(ERRORS[error] || ERRORS.failed); return; }
        session.explained = box.value.trim();
        session.taught = data;
        clearDraft(draft);
        drawTeachback(data);
      });
      frame(h('h2', {}, 'Teach it back'), h('p', {}, 'No hints, no corrections until you finish. Then you’ll see what you got right, what was off, and what you left out.'), form);
      return;
    }
    const list = (title, items, mark, render = item => rich(item)) => items.length ? [h('h3', {}, title), h('ul', { class: `teachback-list ${mark}` }, ...items.map(item => h('li', {}, render(item))))] : [];
    const answer = h('textarea', { id: 'followup-answer', rows: '3', maxlength: '3000', placeholder: 'Your answer' });
    const check = h('button', {}, 'Check my answer');
    const follow = result.followup ? h('form', { class: 'tutor-work', 'data-followup': '' }, h('h3', {}, 'One follow-up'), richText(result.followup, 'p', 'tutor-problem'), h('label', { for: 'followup-answer' }, 'Your answer'), answer, h('div', { class: 'tutor-actions' }, check)) : null;
    follow?.addEventListener('submit', async event => {
      event.preventDefault();
      if (!answer.value.trim()) { answer.focus(); return; }
      check.disabled = true;
      check.textContent = 'Checking…';
      const { data, error } = await ask('grade', { ...base, question: result.followup, answer: answer.value.trim() });
      if (error) { check.disabled = false; check.textContent = 'Check my answer'; toast(ERRORS[error] || ERRORS.failed); return; }
      session.problems = [{ question: result.followup, hint: '' }];
      session.problem = 0;
      session.teachBack = false;
      session.taught = null;
      session.step = 2;
      drawGrade(session.problems[0], answer.value.trim(), data);
    });
    frame(h('h2', {}, 'Your explanation, checked'),
      ...list('✓ What you got right', result.right, 'is-right'),
      ...list('✗ What was off', result.wrong, 'is-wrong', item => h('span', {}, item.said ? h('q', {}, item.said) : null, item.said ? ' → ' : null, rich(item.fix))),
      ...list('○ What you left out', result.missing, 'is-missing'),
      follow, h('div', { class: 'tutor-actions' }, onward, done));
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
    // Real videos, when the site has a YouTube key; otherwise the search links above are all there is.
    const found = await findVideos(phrase);
    if (found.length && dialog.open) dialog.querySelector('.dialog-actions')?.before(videoList(found));
  }

  draw();
}

