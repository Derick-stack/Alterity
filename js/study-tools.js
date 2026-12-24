// Study tools on the Study tab, each in a fold so the page stays short:
//   Today's plan (from test dates) · streak and study level · units and cheat sheets · weak topics ·
//   grade calculator · speaking practice · shared quizzes.
import { supabaseConfigured } from './config.js';
import { fromKey, occursOn } from './calendar-utils.js';
import { planStudy } from './study-plan.js';
import { getDayKey, getState, update } from './store.js';
import { confirmDialog, h, toast } from './ui.js';
import { copyWithFeedback } from './interactions.js';
import { aiError, askCoach, classNotes, isDueNow, runTutor, sureWrongFirst, unitsOf } from './tutor.js';
import { forgetFact } from './tutor-context.js';
import { videoSearch } from './mastery.js';
import { allCards, dismissTopic } from './study.js';

const DAY = 864e5;
const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
const fold = (id, title, summary, body, open = false) => h('details', { class: 'tool-fold', id, ...(open ? { open: '' } : {}) },
  h('summary', {}, h('span', { class: 'tool-title' }, title), summary ? h('span', { class: 'tool-sum' }, summary) : null), ...[body].flat().filter(Boolean));

// ---------- Streak and study level ----------
/** Days in a row with at least one study review, counting today if you've studied, else up to yesterday. */
export function studyStreak(days = getState().studyDays, today = new Date()) {
  const date = new Date(today);
  if (!(Number(days[getDayKey(date)]) > 0)) date.setDate(date.getDate() - 1);
  let streak = 0;
  while (Number(days[getDayKey(date)]) > 0) { streak += 1; date.setDate(date.getDate() - 1); }
  return streak;
}
export const STUDY_LEVEL_EVERY = 50;
/** Study level: one level per 50 questions or cards reviewed. */
export function studyLevel(days = getState().studyDays) {
  const total = Object.values(days).reduce((sum, count) => sum + (Number(count) || 0), 0);
  return { level: Math.floor(total / STUDY_LEVEL_EVERY) + 1, total, toNext: STUDY_LEVEL_EVERY - (total % STUDY_LEVEL_EVERY) };
}

// ---------- Today's plan ----------
/** What to study today: planned blocks from test dates, due flashcards and missed questions due. */
export function todayPlan(state = getState(), { dueCards = 0, now = new Date() } = {}) {
  const busyOn = key => state.calendarEvents.filter(event => occursOn(event, fromKey(key))).map(event => ({ time: event.time, type: event.type, minutes: event.minutes }));
  const { byDate, summary } = planStudy({ exams: state.studyExams, weights: state.studyWeights, busyOn, preferred: state.studyPrefs.time, today: now });
  const blocks = (byDate[getDayKey(now)] || []).sort((a, b) => a.time.localeCompare(b.time));
  const missedDue = state.studyMissed.filter(item => isDueNow(item, now.getTime())).length;
  const nextTest = summary[0] || null;
  return { blocks, dueCards, missedDue, nextTest };
}
const clock = time => { const [hours, minutes] = time.split(':').map(Number); return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
const daysTo = date => Math.round((fromKey(date) - fromKey(getDayKey())) / DAY);

// ---------- Weak topics ----------
/** Topics you miss most, from tutor misses, mastery tests and flashcards you keep forgetting. */
export function weakTopics(state = getState(), limit = 6) {
  const topics = new Map();
  const add = (deck, topic, weight, source) => {
    const label = String(topic || '').trim().slice(0, 80);
    if (!label) return;
    const id = `${deck}\u0000${label.toLowerCase()}`;
    const entry = topics.get(id) || { deck, topic: label, misses: 0, sources: new Set() };
    entry.misses += weight;
    entry.sources.add(source);
    topics.set(id, entry);
  };
  state.studyMissed.forEach(item => add(item.deck, item.topic || item.question.slice(0, 60), item.misses, 'tutor'));
  state.studyTests.forEach(test => Object.entries(test.weak).forEach(([topic, count]) => add(test.deck, topic, count, 'tests')));
  allCards(state).forEach(card => { const lapses = card.schedule?.lapses || 0; if (lapses >= 2 && card.front) add(card.deck || 'General', card.front.slice(0, 60), lapses, 'cards'); });
  return [...topics.values()].sort((a, b) => b.misses - a.misses).slice(0, limit).map(entry => ({ ...entry, sources: [...entry.sources] }));
}

// ---------- Grade calculator ----------
export const GRADE_PARTS = [['tests', 'Tests'], ['quizzes', 'Quizzes'], ['homework', 'Homework']];
const average = list => (list.length ? list.reduce((sum, score) => sum + score, 0) / list.length : null);
/** Weighted grade from the categories that have scores (weights rescale to the ones you've filled in). */
export function weightedGrade(entry) {
  let weight = 0;
  let total = 0;
  GRADE_PARTS.forEach(([part]) => {
    const avg = average(entry.scores[part]);
    if (avg === null || !entry.weights[part]) return;
    weight += entry.weights[part];
    total += entry.weights[part] * avg;
  });
  return weight ? total / weight : null;
}
/** The score you need on your next test to reach `target` overall, or null with no test weight. */
export function neededOnNextTest(entry, target = entry.target) {
  const testWeight = entry.weights.tests;
  if (!testWeight) return null;
  const tests = entry.scores.tests;
  let weight = testWeight;
  let others = 0;
  GRADE_PARTS.slice(1).forEach(([part]) => {
    const avg = average(entry.scores[part]);
    if (avg === null || !entry.weights[part]) return;
    weight += entry.weights[part];
    others += entry.weights[part] * avg;
  });
  const sum = tests.reduce((total, score) => total + score, 0);
  return ((target * weight - others) * (tests.length + 1)) / testWeight - sum;
}
export const letter = percent => (percent >= 93 ? 'A' : percent >= 90 ? 'A−' : percent >= 87 ? 'B+' : percent >= 83 ? 'B' : percent >= 80 ? 'B−' : percent >= 77 ? 'C+' : percent >= 73 ? 'C' : percent >= 70 ? 'C−' : percent >= 67 ? 'D+' : percent >= 60 ? 'D' : 'F');
const parseScores = text => text.split(/[\s,;]+/).map(value => Number(value.replace('%', ''))).filter(value => Number.isFinite(value) && value >= 0 && value <= 150).slice(0, 60);
const blankGrades = () => ({ weights: { tests: 55, quizzes: 35, homework: 10 }, scores: { tests: [], quizzes: [], homework: [] }, target: 90 });

// ---------- Speaking practice ----------
export const PHRASES = {
  'fr-FR': { name: 'French', list: [
    ['Bonjour, comment ça va ?', 'Hello, how are you?'], ['Je m’appelle Alex.', 'My name is Alex.'], ['J’ai seize ans.', 'I am sixteen.'],
    ['Où est la bibliothèque ?', 'Where is the library?'], ['Je voudrais un café, s’il vous plaît.', 'I would like a coffee, please.'],
    ['Il fait beau aujourd’hui.', 'The weather is nice today.'], ['Qu’est-ce que tu fais ce week-end ?', 'What are you doing this weekend?'],
    ['Je ne comprends pas.', 'I don’t understand.'], ['Pouvez-vous répéter, s’il vous plaît ?', 'Can you repeat, please?'],
    ['J’aime lire et faire du sport.', 'I like reading and playing sports.'], ['Nous allons au cinéma ce soir.', 'We are going to the movies tonight.'],
    ['Hier, je suis allé au marché.', 'Yesterday, I went to the market.'], ['Quelle heure est-il ?', 'What time is it?'],
    ['Ma matière préférée est l’histoire.', 'My favorite subject is history.'], ['Je dois étudier pour mon examen.', 'I have to study for my exam.'],
    ['Combien ça coûte ?', 'How much does it cost?'], ['Je suis désolé, je suis en retard.', 'I’m sorry, I’m late.'],
    ['Si j’avais le temps, je voyagerais.', 'If I had time, I would travel.'], ['Il faut que je finisse mes devoirs.', 'I have to finish my homework.'],
    ['Merci beaucoup, à bientôt !', 'Thank you very much, see you soon!']
  ] },
  'es-ES': { name: 'Spanish', list: [
    ['Hola, ¿cómo estás?', 'Hello, how are you?'], ['Me llamo Alex.', 'My name is Alex.'], ['¿Dónde está la biblioteca?', 'Where is the library?'],
    ['No entiendo.', 'I don’t understand.'], ['¿Puede repetir, por favor?', 'Can you repeat, please?'], ['Tengo que estudiar para mi examen.', 'I have to study for my exam.'],
    ['Hace buen tiempo hoy.', 'The weather is nice today.'], ['¿Qué hora es?', 'What time is it?'], ['Me gusta leer y hacer deporte.', 'I like reading and playing sports.'],
    ['Muchas gracias, ¡hasta luego!', 'Thank you very much, see you later!']
  ] }
};
const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, ' ').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
/** How close what you said is to the target: { percent, words: [{ word, heard }] } (accents and punctuation ignored). */
export function speechMatch(target, said) {
  const want = plain(target);
  const got = plain(said);
  // Longest common subsequence of words, so one missed word doesn't sink the rest.
  const table = Array.from({ length: want.length + 1 }, () => new Array(got.length + 1).fill(0));
  for (let i = want.length - 1; i >= 0; i -= 1) for (let j = got.length - 1; j >= 0; j -= 1) table[i][j] = want[i] === got[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const heard = new Set();
  for (let i = 0, j = 0; i < want.length && j < got.length;) {
    if (want[i] === got[j]) { heard.add(i); i += 1; j += 1; } else if (table[i + 1][j] >= table[i][j + 1]) i += 1; else j += 1;
  }
  const longest = Math.max(want.length, got.length) || 1;
  return { percent: Math.round(table[0][0] / longest * 100), words: want.map((word, index) => ({ word, heard: heard.has(index) })) };
}

// ---------- Shared quizzes ----------
async function client() {
  if (!supabaseConfigured) return { error: 'unavailable' };
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    return session ? { supabase } : { error: 'signed-out' };
  } catch { return { error: 'failed' }; }
}
const SHARE_ERRORS = { unavailable: 'Sharing isn’t set up on this site yet.', 'signed-out': 'Sign in to share or open quizzes.', failed: 'That didn’t work. Try again.' };
const cleanError = message => (/Too many codes|20 shared quizzes|title/i.test(message || '') ? message.replace(/^.*?:\s*/, '') : SHARE_ERRORS.failed);

/** Shares a mastery test: returns { code } or { error }. Only someone with the code can open it. */
export async function shareTest(test) {
  const { supabase, error } = await client();
  if (error) return { error: SHARE_ERRORS[error] };
  const questions = test.questions.map(({ q, choices, answer, explain, topic, level }) => ({ q, choices, answer, explain, topic, level }));
  const { data, error: failure } = await supabase.rpc('share_quiz', { p_title: test.title, p_deck: test.deck, p_questions: questions });
  return failure || typeof data !== 'string' ? { error: cleanError(failure?.message) } : { code: data };
}
export const shareLink = code => new URL(`focus.html#quiz=${code}`, location.href).href;

export function showShareDialog(test) {
  void (async () => {
    if (!(await confirmDialog({ title: `Share “${test.title}”?`, message: 'Anyone you give the code to can take this quiz (they need to sign in). It’s just the questions: not your name, scores or notes. Check the questions have nothing personal in them. The code works for 30 days.', confirmLabel: 'Share' }))) return;
    const result = await shareTest(test);
    if (result.error) { toast(result.error); return; }
    const link = shareLink(result.code);
    const copy = h('button', { type: 'button' }, 'Copy link');
    copy.addEventListener('click', async () => { if (!(await copyWithFeedback(copy, link))) toast(`Code: ${result.code}`); });
    const send = navigator.share ? h('button', { type: 'button', class: 'ghost' }, 'Send…') : null;
    send?.addEventListener('click', () => navigator.share({ title: test.title, text: `Try my ${test.deck} quiz on Alterity (code ${result.code})`, url: link }).catch(() => {}));
    const close = h('button', { type: 'button', class: 'ghost' }, 'Done');
    const dialog = h('dialog', { class: 'dialog share-dialog', 'aria-labelledby': 'share-title' },
      h('h2', { id: 'share-title' }, 'Quiz shared'),
      h('p', {}, 'Give friends this code, or send the link:'),
      h('p', { class: 'share-code', 'data-share-code': '' }, result.code),
      h('div', { class: 'dialog-actions' }, close, ...[send, copy].filter(Boolean)));
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  })();
}

/** Opens a shared quiz by code: preview, then add it to your mastery tests, or report it. */
export async function openSharedQuiz(code, { onAdded = () => {} } = {}) {
  const { supabase, error } = await client();
  if (error) { toast(SHARE_ERRORS[error]); return; }
  const { data, error: failure } = await supabase.rpc('open_shared_quiz', { p_code: code });
  if (failure) { toast(cleanError(failure.message)); return; }
  const quiz = Array.isArray(data) ? data[0] : null;
  if (!quiz) { toast('No quiz has that code, or it expired.'); return; }
  const questions = (Array.isArray(quiz.questions) ? quiz.questions : []).filter(item => item && typeof item.q === 'string' && Array.isArray(item.choices) && item.choices.length === 4 && Number.isInteger(item.answer) && item.answer >= 0 && item.answer <= 3).slice(0, 40);
  if (!questions.length) { toast('That quiz is empty.'); return; }
  const add = h('button', { type: 'button' }, 'Add to my tests');
  const report = h('button', { type: 'button', class: 'link-btn' }, 'Report this quiz');
  const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
  const dialog = h('dialog', { class: 'dialog shared-quiz-dialog', 'aria-labelledby': 'shared-title' },
    h('h2', { id: 'shared-title' }, String(quiz.title).slice(0, 80)),
    h('p', {}, `${quiz.deck} · ${plural(questions.length, 'question')}${quiz.mine ? ' · your quiz' : ''}`),
    h('ol', { class: 'shared-preview' }, ...questions.slice(0, 3).map(item => h('li', {}, String(item.q).slice(0, 200)))),
    h('p', { class: 'field-note' }, 'Made by another student, so answers may be wrong. Check anything odd with your teacher.'),
    h('div', { class: 'dialog-actions' }, report, cancel, add));
  add.addEventListener('click', () => {
    update(state => {
      if (!state.studyNotebooks.includes(quiz.deck)) state.studyNotebooks.push(quiz.deck);
      state.studyTests.unshift({ id: `t-${crypto.randomUUID().slice(0, 12)}`, title: `${String(quiz.title).slice(0, 70)} (shared)`, deck: quiz.deck, difficulty: 'mixed', source: 'shared', createdAt: Date.now(), best: 0, mastered: false, attempts: 0, mistakes: {}, weak: {}, questions: questions.map((item, index) => ({ ...item, id: `q${index}` })) });
    });
    dialog.close();
    toast('Added to your mastery tests');
    onAdded();
  });
  report.addEventListener('click', async () => {
    const { error: reportError } = await supabase.from('content_reports').insert({ kind: 'quiz', target: code, reason: 'Reported from a shared quiz', snapshot: String(quiz.title).slice(0, 400) });
    toast(reportError ? SHARE_ERRORS.failed : 'Thanks. The site owner will review it.');
    dialog.close();
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- Daily 10 ----------
const qkey = text => String(text).trim().toLowerCase().replace(/\s+/g, ' ');
const mix = list => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };

/**
 * Ten questions from your weak spots, built on this device with no AI: missed questions that are due
 * (sure-but-wrong first), then other missed ones, then mastery-test questions on weak topics, then
 * flashcards turned into multiple choice. Each item has question, choices (4), answer, explanations.
 */
export function dailyTen(state = getState(), cards = allCards(state), { now = Date.now(), size = 10 } = {}) {
  const picked = [];
  const seen = new Set();
  const add = item => { if (picked.length < size && !seen.has(qkey(item.question))) { seen.add(qkey(item.question)); picked.push({ ...item, order: mix([0, 1, 2, 3]) }); } };
  const missed = state.studyMissed;
  sureWrongFirst(mix(missed.filter(item => isDueNow(item, now)))).forEach(add);
  sureWrongFirst(mix(missed.filter(item => !isDueNow(item, now)))).forEach(add);
  const weak = new Set(weakTopics(state, 12).map(item => qkey(item.topic)));
  const testQuestions = state.studyTests.flatMap(test => test.questions.map(question => ({ test, question })));
  const fromTest = ({ test, question }) => {
    const explanations = ['', '', '', ''];
    explanations[question.answer] = question.explain || '';
    return { question: question.q, choices: question.choices, answer: question.answer, explanations, deck: test.deck, topic: question.topic, from: 'practice test' };
  };
  mix(testQuestions.filter(({ question }) => question.topic && weak.has(qkey(question.topic)))).map(fromTest).forEach(add);
  // Flashcards: the card's back is the answer; three other backs from the same class are the wrong choices.
  const byDeck = cards.reduce((groups, card) => ({ ...groups, [card.deck]: [...(groups[card.deck] || []), card] }), {});
  const hard = cards.filter(card => card.schedule?.lapses >= 1 || (card.schedule?.due && card.schedule.due <= now));
  for (const card of [...mix(hard), ...mix(cards.filter(card => !hard.includes(card)))]) {
    if (picked.length >= size) break;
    const others = [...new Set((byDeck[card.deck] || []).concat(byDeck[card.deck]?.length >= 4 ? [] : cards).map(other => other.back).filter(back => back && qkey(back) !== qkey(card.back)))];
    if (!card.front || !card.back || others.length < 3) continue;
    const wrong = mix(others).slice(0, 3);
    const answer = Math.floor(Math.random() * 4);
    const choices = [...wrong];
    choices.splice(answer, 0, card.back);
    add({ question: card.front, choices: choices.map(choice => String(choice).slice(0, 300)), answer, explanations: ['', '', '', ''], deck: card.deck, topic: '', from: 'flashcards' });
  }
  mix(testQuestions).map(fromTest).forEach(add);
  return picked;
}

/** The Daily 10 button: one tap, ten questions, no planning. */
export function dailyTenButton({ root, back }) {
  const button = h('button', { type: 'button', class: 'ghost daily-ten', 'data-daily-ten': '' }, 'Daily 10');
  button.addEventListener('click', () => {
    const queue = dailyTen();
    if (!queue.length) { toast('Make a few flashcards or take a quiz first, then Daily 10 has something to ask.'); return; }
    runTutor({ root, back, subject: '', topic: '', daily: queue });
  });
  return button;
}

// ---------- The card ----------
/** The Study tools card. `root` draws sessions; `back` redraws Study; `decks` are the flashcard decks. */
export function studyToolsSection({ root, back, decks, dueCards, glossary = null }) {
  const state = getState();
  return h('section', { class: 'card study-tools', id: 'study-tools', 'aria-labelledby': 'tools-title' },
    h('h2', { id: 'tools-title', class: 'sr' }, 'Study tools'),
    planFold(state, dueCards),
    unitsFold(state, root, back),
    weakFold(state, root, back, decks),
    gradesFold(state),
    speakingFold(state),
    sharedFold(back),
    glossary,
    memoryFold(state, back));
}

// What the tutor chat remembers (facts it was asked to keep). Each can be deleted.
function memoryFold(state, back) {
  const facts = state.studyMemory;
  const body = facts.length ? [h('ul', { class: 'memory-list' }, ...facts.map(fact => {
    const remove = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Forget: ${fact.text}`, 'data-forget-fact': fact.id }, 'Forget');
    remove.addEventListener('click', () => { forgetFact(fact.id); back(); });
    return h('li', {}, h('span', {}, fact.text), remove);
  })), h('p', { class: 'field-note' }, 'Tutor mode in the Meridian chat saves study facts here (up to 20) and uses them in later chats. Only study facts: anything that looks like contact details is never saved.')]
    : [h('p', {}, 'Nothing yet. In tutor mode, Meridian can remember study facts you mention (your classes, test dates, what you find hard) so you don’t repeat yourself. They show up here, and you can delete any of them.')];
  return fold('tutor-memory', 'What Meridian remembers', facts.length ? plural(facts.length, 'fact') : '', body);
}

function planFold(state, dueCards) {
  const plan = todayPlan(state, { dueCards });
  const streak = studyStreak(state.studyDays);
  const { level, toNext } = studyLevel(state.studyDays);
  const items = [
    ...plan.blocks.map(block => h('li', {}, h('strong', {}, `${block.name}: ${block.kind.toLowerCase()}`), ` · ${block.minutes} min at ${clock(block.time)} · test in ${plural(daysTo(block.examDate), 'day')}`)),
    plan.dueCards ? h('li', {}, h('strong', {}, plural(plan.dueCards, 'flashcard')), ' due') : null,
    plan.missedDue ? h('li', {}, h('strong', {}, plural(plan.missedDue, 'missed question')), ' due for review (Tutor)') : null
  ].filter(Boolean);
  const count = plan.blocks.length + (plan.dueCards ? 1 : 0) + (plan.missedDue ? 1 : 0);
  const body = [
    h('p', { class: 'study-streak', 'data-study-streak': '' }, streak ? `🔥 ${plural(streak, 'day')} in a row` : 'Study today to start a streak', ` · Study level ${level} (${toNext} more reviews to level ${level + 1})`),
    items.length ? h('ul', { class: 'plan-list' }, ...items) : h('p', {}, 'Nothing planned today.'),
    // Say which classes aren't in today's plan, so nothing seems forgotten.
    (() => { const today = getDayKey(); const planned = new Set(plan.blocks.map(block => block.name)); const later = Object.entries(state.studyExams || {}).filter(([name, date]) => date >= today && !planned.has(name)).map(([name]) => name); return later.length ? h('p', { class: 'field-note', 'data-plan-later': '' }, `Not today: ${later.join(', ')}. Their sessions are on other days before each test, so no day gets overloaded.`) : null; })(),
    plan.nextTest ? h('p', { class: 'field-note' }, `Next test: ${plan.nextTest.name} in ${plural(daysTo(plan.nextTest.date), 'day')}. Sessions are spread out before it and fit around your calendar. `, h('a', { href: 'calendar.html' }, 'See the plan')) : h('p', { class: 'field-note' }, 'Add a test date to a class (in its row below) and a daily plan builds itself, working back from the test.')
  ];
  const first = plan.blocks[0];
  const summary = first ? `${first.name} · ${first.minutes} min${count > 1 ? ` +${count - 1}` : ''}` : count ? plural(count, 'thing') : streak ? `🔥 ${streak}` : '';
  return fold('today-plan', 'Today’s plan', summary, body);
}

function unitsFold(state, root, back) {
  const classes = state.studyNotebooks.filter(name => name !== 'Parking lot' && unitsOf(name).length);
  const rows = classes.flatMap(name => unitsOf(name).map(unit => {
    const notes = state.studyNotes.filter(note => note.notebook === name && note.unit === unit);
    const tutor = h('button', { type: 'button', class: 'ghost small' }, 'Tutor');
    tutor.addEventListener('click', () => runTutor({ root, back, subject: name, topic: unit, notes: classNotes(name, unit) }));
    const sheet = h('button', { type: 'button', class: 'small', 'data-cheat-sheet': unit }, 'Cheat sheet');
    sheet.addEventListener('click', () => makeCheatSheet(name, unit, sheet));
    return h('li', { class: 'unit-row' }, h('div', {}, h('strong', {}, unit), h('small', {}, `${name} · ${plural(notes.length, 'note')}`)), h('div', { class: 'unit-actions' }, sheet, tutor));
  }));
  // Mixed quiz: questions from every unit of a class, shuffled, so you practice picking the method.
  const mixed = classes.filter(name => unitsOf(name).length >= 2).map(name => {
    const button = h('button', { type: 'button', class: 'small', 'data-mixed-quiz': name }, `Mixed quiz: ${name}`);
    button.addEventListener('click', () => runTutor({ root, back, subject: name, topic: unitsOf(name).join(', ').slice(0, 160), notes: classNotes(name), mixed: true }));
    return button;
  });
  const body = rows.length ? [h('ul', { class: 'unit-list' }, ...rows), mixed.length ? h('div', { class: 'tutor-actions' }, ...mixed) : null, h('p', { class: 'field-note' }, `A cheat sheet is written from that unit’s notes and saved as a new note in the unit.${mixed.length ? ' A mixed quiz mixes old and new units without naming the method, like a real test.' : ''}`)]
    : [h('p', {}, 'Split a class into units: give a note a unit (next to its class in the editor), like Chemistry › Stoichiometry. Then make a cheat sheet or start the tutor for each unit here.')];
  return fold('units', 'Units & cheat sheets', rows.length ? plural(rows.length, 'unit') : '', body);
}

async function makeCheatSheet(subject, unit, button) {
  button.disabled = true;
  button.textContent = 'Writing…';
  const { data, error } = await askCoach({ task: 'tutor', step: 'lesson', subject, topic: unit, notes: classNotes(subject, unit) });
  button.disabled = false;
  button.textContent = 'Cheat sheet';
  if (error) { toast(error === 'signed-out' ? 'Sign in to write cheat sheets.' : aiError(error)); return; }
  const body = [`# ${data.title || unit}`, '', ...data.sheet.map(row => `${row.label}: ${row.text}`), '', '## How it works', ...data.teach.map(row => `- ${row.step} (why: ${row.why})`),
    ...(data.example?.problem ? ['', '## Worked example', data.example.problem, ...data.example.steps.map(row => `- ${row.step} (${row.why})`), `Answer: ${data.example.answer}`] : []),
    '', '_Written by AI from your notes. Check anything odd with your teacher._'].join('\n');
  const note = { id: `note-${crypto.randomUUID()}`, title: `Cheat sheet: ${unit}`.slice(0, 120), body: body.slice(0, 20000), notebook: subject, unit, pinned: true, createdAt: Date.now(), updatedAt: Date.now() };
  update(state => { state.studyNotes.unshift(note); });
  document.dispatchEvent(new CustomEvent('notes-changed'));
  toast('Cheat sheet saved to your notes', { actionLabel: 'Open', duration: 6000, onAction: () => { location.hash = 'notes'; document.dispatchEvent(new CustomEvent('open-note', { detail: note.id })); } });
}

function weakFold(state, root, back, decks) {
  const topics = weakTopics(state);
  const list = topics.length ? h('ul', { class: 'weak-list' }, ...topics.map(item => {
    const tutor = h('button', { type: 'button', class: 'small' }, 'Tutor me');
    tutor.addEventListener('click', () => runTutor({ root, back, subject: item.deck, topic: item.topic, notes: classNotes(item.deck, item.topic) }));
    const dismiss = h('button', { type: 'button', class: 'x', 'data-dismiss-topic': item.topic, 'aria-label': `Remove ${item.topic} from weak topics` }, '×');
    dismiss.addEventListener('click', () => { const undo = dismissTopic(item.deck, item.topic); toast(`${item.topic} removed from weak topics`, { actionLabel: 'Undo', duration: 6000, onAction: undo }); });
    return h('li', {}, h('div', {}, h('strong', {}, item.topic), h('small', {}, `${item.deck} · missed ${item.misses}×`)),
      h('div', { class: 'unit-actions' }, tutor, h('a', { class: 'btn ghost small', href: videoSearch(item.topic, item.deck), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Video search: ${item.topic}` }, '▶'), dismiss));
  })) : h('p', {}, 'Nothing weak yet. Topics you miss in the tutor, mastery tests and flashcards show up here.');
  // The six classes with the least learned, weakest first.
  const weakest = [...decks].sort((a, b) => a.learned / (a.total || 1) - b.learned / (b.total || 1)).slice(0, 6);
  const mastery = weakest.length ? h('ul', { class: 'mastery-bars', 'aria-label': 'Flashcards learned per class' }, ...weakest.map(deck => {
    const percent = deck.total ? Math.round(deck.learned / deck.total * 100) : 0;
    return h('li', {}, h('span', {}, deck.name), h('span', { class: 'radar-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${percent}%` })), h('b', {}, `${percent}%`));
  })) : null;
  return fold('weak-topics', 'Weak topics', topics.length ? plural(topics.length, 'topic') : '', [list, mastery ? h('h3', {}, decks.length > 6 ? 'Least learned classes' : 'Learned by class') : null, mastery]);
}

function gradesFold(state) {
  const classes = state.studyNotebooks.filter(name => name !== 'Parking lot');
  const pick = h('select', { id: 'grade-class', 'aria-label': 'Class' }, ...classes.map(name => h('option', { value: name }, name)));
  const box = h('div', { class: 'grade-calc' });
  const draw = () => {
    const name = pick.value;
    const entry = getState().studyGrades[name] || blankGrades();
    const save = next => update(draft => { draft.studyGrades[name] = next; });
    const result = h('div', { class: 'grade-result', 'aria-live': 'polite' });
    const show = current => {
      const grade = weightedGrade(current);
      const need = neededOnNextTest(current);
      const weights = GRADE_PARTS.reduce((sum, [part]) => sum + current.weights[part], 0);
      result.replaceChildren(...[
        h('p', { class: 'grade-now', 'data-grade-now': '' }, grade === null ? 'Add scores to see your grade.' : `Current grade: ${grade.toFixed(1)}% (${letter(grade)})`),
        weights !== 100 ? h('p', { class: 'field-note' }, `Weights add up to ${weights}%, not 100%. They’re scaled to fit.`) : null,
        grade === null || need === null ? null : h('p', { 'data-grade-need': '' }, need > 100 ? `Even 100 on the next test won’t reach ${current.target} yet. Every quiz and homework point helps.` : need <= 0 ? `You’re above ${current.target} whatever the next test score is. Keep it up.` : `To reach ${current.target}: you need ${Math.ceil(need)} on your next test.`)].filter(Boolean));
    };
    const rows = GRADE_PARTS.map(([part, label]) => {
      const weight = h('input', { type: 'number', min: '0', max: '100', step: '1', value: String(entry.weights[part]), id: `grade-w-${part}`, 'aria-label': `${label} weight (percent)`, inputmode: 'numeric' });
      const scores = h('input', { type: 'text', value: entry.scores[part].join(', '), id: `grade-s-${part}`, placeholder: 'e.g. 92, 85, 78', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `${label} scores` });
      const onInput = () => {
        const next = structuredClone(getState().studyGrades[name] || blankGrades());
        next.weights[part] = Math.max(0, Math.min(100, Number(weight.value) || 0));
        next.scores[part] = parseScores(scores.value);
        save(next);
        show(next);
      };
      weight.addEventListener('input', onInput);
      scores.addEventListener('input', onInput);
      return h('div', { class: 'grade-row' }, h('label', { for: `grade-s-${part}` }, label), h('span', { class: 'grade-weight' }, weight, '%'), scores);
    });
    const target = h('select', { id: 'grade-target', 'aria-label': 'Goal' }, ...[[90, 'A (90)'], [80, 'B (80)'], [70, 'C (70)']].map(([value, label]) => h('option', { value: String(value), ...(entry.target === value ? { selected: '' } : {}) }, label)));
    target.addEventListener('change', () => { const next = structuredClone(getState().studyGrades[name] || blankGrades()); next.target = Number(target.value); save(next); show(next); });
    box.replaceChildren(...rows, h('div', { class: 'grade-row' }, h('label', { for: 'grade-target' }, 'Goal'), target), result);
    show(entry);
  };
  pick.addEventListener('change', draw);
  draw();
  return fold('grade-calculator', 'Grade calculator', '55 / 35 / 10', [h('div', { class: 'grade-pick' }, h('label', { for: 'grade-class' }, 'Class'), pick), box,
    h('p', { class: 'field-note' }, 'Change the weights to match your syllabus. Scores are percents, separated by commas.')]);
}

function speakingFold(state) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const french = state.studyNotebooks.find(name => /french|fran[cç]ais/i.test(name));
  const language = h('select', { id: 'speak-lang', 'aria-label': 'Language' }, ...Object.entries(PHRASES).map(([code, { name }]) => h('option', { value: code }, name)));
  const decks = state.studyNotebooks.filter(name => Object.values(state.studyCards).some(card => card.deck === name) || state.studyNotes.some(note => note.notebook === name));
  const source = h('select', { id: 'speak-source', 'aria-label': 'Phrases from' }, h('option', { value: '' }, 'Everyday phrases'), ...decks.map(name => h('option', { value: name, ...(name === french ? { selected: '' } : {}) }, `My ${name} flashcards`)));
  const side = h('select', { id: 'speak-side', 'aria-label': 'Which side to say' }, h('option', { value: 'front' }, 'Say the front'), h('option', { value: 'back' }, 'Say the back'));
  const sideWrap = h('div', { hidden: '' }, h('label', { for: 'speak-side' }, 'Side'), side);
  const stage = h('div', { class: 'speak-stage' });
  let index = 0;
  let deckCards = [];
  const phrases = () => {
    if (!source.value) return PHRASES[language.value].list;
    return deckCards.map(card => (side.value === 'back' ? [card.back, card.front] : [card.front, card.back])).filter(([say]) => say && say.length <= 160);
  };
  const speak = text => {
    if (!('speechSynthesis' in window)) { toast('This browser can’t read text aloud.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language.value;
    utterance.rate = 0.85;
    const voice = window.speechSynthesis.getVoices().find(item => item.lang?.replace('_', '-').startsWith(language.value.slice(0, 2)));
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  };
  const draw = (feedback = null) => {
    const list = phrases();
    if (!list.length) { stage.replaceChildren(h('p', {}, 'No short flashcards in that class yet. Pick everyday phrases, or add cards with the target language on the back.')); return; }
    const [say, meaning] = list[index % list.length];
    const listen = h('button', { type: 'button', class: 'ghost' }, '🔊 Listen');
    listen.addEventListener('click', () => speak(say));
    const next = h('button', { type: 'button', class: 'ghost' }, 'Next phrase');
    next.addEventListener('click', () => { index += 1; draw(); });
    const actions = [listen];
    if (Recognition) {
      const mic = h('button', { type: 'button', 'data-speak': '' }, '🎤 Say it');
      mic.addEventListener('click', () => {
        const recognizer = new Recognition();
        recognizer.lang = language.value;
        recognizer.maxAlternatives = 3;
        recognizer.interimResults = false;
        mic.disabled = true;
        mic.textContent = 'Listening…';
        recognizer.onresult = event => {
          const options = [...event.results[0]].map(alt => alt.transcript);
          const best = options.map(text => ({ text, ...speechMatch(say, text) })).sort((a, b) => b.percent - a.percent)[0];
          draw(best);
        };
        recognizer.onerror = event => { draw({ error: event.error === 'not-allowed' ? 'Microphone blocked. Allow it in your browser settings to practice speaking.' : 'Didn’t catch that. Try again a little louder.' }); };
        recognizer.onend = () => { mic.disabled = false; mic.textContent = '🎤 Say it'; };
        recognizer.start();
      });
      actions.push(mic);
    } else {
      const good = h('button', { type: 'button' }, 'I said it right');
      good.addEventListener('click', () => { index += 1; draw(); });
      actions.push(good);
    }
    actions.push(next);
    const result = !feedback ? null : feedback.error ? h('p', { role: 'alert' }, feedback.error)
      : h('div', { class: 'speak-result', role: 'status' },
        h('p', {}, h('strong', {}, feedback.percent >= 85 ? `✓ Great: ${feedback.percent}%` : feedback.percent >= 60 ? `◐ Close: ${feedback.percent}%` : `✗ Try again: ${feedback.percent}%`), ` · Heard: “${feedback.text}”`),
        h('p', { class: 'speak-words' }, ...feedback.words.map(word => h('span', { class: word.heard ? 'is-heard' : 'is-missed' }, `${word.word} `))),
        feedback.percent < 85 ? h('p', { class: 'field-note' }, 'Underlined words weren’t heard. Tap Listen, then try again.') : null);
    stage.replaceChildren(...[h('p', { class: 'speak-target', lang: language.value }, say), meaning ? h('p', { class: 'field-note' }, meaning) : null, h('div', { class: 'tutor-actions' }, ...actions), result].filter(Boolean));
  };
  const reload = () => {
    index = 0;
    deckCards = source.value ? allCards().filter(card => card.deck === source.value && card.front && card.back) : [];
    sideWrap.hidden = !source.value;
    draw();
  };
  language.addEventListener('change', reload);
  source.addEventListener('change', reload);
  side.addEventListener('change', reload);
  reload();
  return fold('speaking', 'Speaking practice', PHRASES[language.value].name, [
    h('div', { class: 'tutor-fields' }, h('div', {}, h('label', { for: 'speak-lang' }, 'Language'), language), h('div', {}, h('label', { for: 'speak-source' }, 'Phrases'), source), sideWrap),
    stage,
    h('p', { class: 'field-note' }, Recognition ? 'Your browser turns your voice into text with its own speech service (Google in Chrome, Apple in Safari), not Alterity. Nothing is saved.' : 'This browser can’t listen, so say each phrase out loud and rate yourself. Chrome, Edge and Safari can check your speaking.')]);
}

function sharedFold(back) {
  const code = h('input', { type: 'text', id: 'shared-code', maxlength: '12', placeholder: '12-letter code', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false' });
  const form = h('form', { class: 'shared-open' }, h('label', { for: 'shared-code' }, 'Friend’s quiz code'), h('div', { class: 'inline-form' }, code, h('button', {}, 'Open')));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const value = code.value.trim().toUpperCase();
    if (!/^[A-Z0-9]{12}$/.test(value)) { toast('Codes are 12 letters and numbers.'); code.focus(); return; }
    void openSharedQuiz(value, { onAdded: back });
  });
  return fold('shared-quizzes', 'Shared quizzes', '', [form, h('p', { class: 'field-note' }, 'To share one of yours, tap Share on a mastery test. Sharing needs you to be signed in.')]);
}
