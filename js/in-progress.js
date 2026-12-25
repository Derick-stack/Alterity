// What you've started and not finished: the focus timer, a guided workout, and a practice test or tutor
// lesson. All are saved in this browser as they go, so opening another page, a reload, or the phone closing the app never loses them.
// They belong to this device and aren't synced; the finished session is what goes to your account.
import { RUN_KEYS, finishFocusSession, getDayKey, getState } from './store.js';

const { focus: FOCUS_KEY, workout: WORKOUT_KEY, study: STUDY_KEY } = RUN_KEYS;
const drop = key => { try { localStorage.removeItem(key); } catch { /* storage blocked: nothing was saved either */ } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full: it still runs on this page */ } };
function read(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
}
const whole = (value, min, max) => { const number = Math.round(Number(value)); return Number.isFinite(number) && number >= min && number <= max ? number : null; };
const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');

// ---------- Focus timer ----------
// { phase, cycles, total, remaining, running, endsAt, startedAt, withered, taskId, leftAt, savedAt }, times in ms, lengths in seconds.

/** The saved timer, or null when there is none (or what's saved is damaged). */
export function readFocusRun() {
  const run = read(FOCUS_KEY);
  const total = whole(run?.total, 60, 120 * 60);
  const remaining = whole(run?.remaining, 0, total || 0);
  if (!run || !['focus', 'short', 'long'].includes(run.phase) || total === null || remaining === null || (run.running && !(Number(run.endsAt) > 0))) { if (run) drop(FOCUS_KEY); return null; }
  return {
    phase: run.phase, cycles: whole(run.cycles, 0, 9999) || 0, total, remaining, running: Boolean(run.running),
    endsAt: Number(run.endsAt) || 0, startedAt: Number(run.startedAt) || 0, withered: Boolean(run.withered), taskId: text(run.taskId, 80), leftAt: Number(run.leftAt) || 0, savedAt: Number(run.savedAt) || 0
  };
}
export const saveFocusRun = run => write(FOCUS_KEY, run);
export const clearFocusRun = () => drop(FOCUS_KEY);
export const secondsLeft = (run, now = Date.now()) => (run.running ? Math.max(0, Math.ceil((run.endsAt - now) / 1000)) : run.remaining);
/** Something to come back to: counting, or paused partway. */
export const focusUnderway = run => Boolean(run) && (run.running || run.remaining < run.total);

const phaseSeconds = (phase, prefs) => (phase === 'short' ? prefs.shortBreakMinutes : phase === 'long' ? prefs.longBreakMinutes : prefs.focusMinutes) * 60;

/**
 * If the running interval's time is up, saves it (once, at the time it really ended) and lines up the
 * next one. Returns { phase, minutes, withered, next }, or null when nothing has finished.
 */
export function finishFocusRun(now = Date.now(), run = readFocusRun()) {
  if (!run?.running || run.endsAt > now) return null;
  const { focusPrefs: prefs, focusSessions } = getState();
  const minutes = Math.round(run.total / 60);
  const begun = run.startedAt || run.endsAt - run.total * 1000;
  let phase = 'focus';
  let cycles = run.cycles;
  if (run.phase === 'focus') {
    cycles += 1;
    phase = cycles % prefs.longBreakEvery === 0 ? 'long' : 'short';
    const id = `focus-${begun}`;
    if (!focusSessions.some(session => session.id === id)) finishFocusSession({ id, type: 'focus', date: getDayKey(new Date(begun)), startedAt: begun, finishedAt: run.endsAt, focusMinutes: minutes, durationSeconds: run.total, taskId: run.taskId, withered: run.withered });
  } else {
    const started = run.endsAt - run.total * 1000;
    finishFocusSession({ id: `break-${started}`, type: 'break', date: getDayKey(new Date(run.endsAt)), startedAt: started, finishedAt: run.endsAt, durationSeconds: run.total });
  }
  const total = phaseSeconds(phase, prefs);
  const next = { phase, cycles, total, remaining: total, running: false, endsAt: 0, startedAt: 0, withered: false, taskId: run.taskId, leftAt: 0, savedAt: now };
  saveFocusRun(next);
  return { phase: run.phase, minutes, withered: run.withered, next };
}

/** Alterity went out of sight (another app, a locked phone, or between two pages). */
export function noteFocusLeft(now = Date.now()) {
  const run = readFocusRun();
  if (run?.running && run.phase === 'focus') saveFocusRun({ ...run, leftAt: now });
}
/** Back in sight. If you turned on "wither when I leave" and were gone too long, the tree withers. Returns the seconds away when it did. */
export function noteFocusBack(now = Date.now()) {
  const run = readFocusRun();
  if (!run?.leftAt) return 0;
  const { witherOnLeave, witherAfterSeconds } = getState().focusPrefs;
  // Only time inside the interval counts: coming back an hour after it ended isn't leaving it for an hour.
  const away = Math.max(0, (Math.min(now, run.endsAt) - run.leftAt) / 1000);
  const withers = witherOnLeave && run.running && run.phase === 'focus' && !run.withered && away >= witherAfterSeconds;
  saveFocusRun({ ...run, leftAt: 0, withered: run.withered || withers });
  return withers ? away : 0;
}

// ---------- Guided workout ----------
// { id, routineId, title, startedAt, activeAt, awayMs, index, warmUp, rest: { endsAt, next } | null, exercises: [{ …routine exercise, plannedSets, sets }] }
const LONG_GAP = 10 * 60_000; // longer than any rest: time away past this isn't training time
const STALE = 6 * 3600_000; // left this long ago: ask instead of just carrying on

/** The saved workout, or null when there is none (or what's saved is damaged). */
export function readWorkoutRun() {
  const run = read(WORKOUT_KEY);
  if (!run) return null;
  const exercises = (Array.isArray(run.exercises) ? run.exercises : []).slice(0, 60).filter(item => item && typeof item === 'object' && typeof item.id === 'string').map(item => ({
    ...item, plannedSets: whole(item.plannedSets, 1, 50) || 3, reps: whole(item.reps, 1, 3600) || 10,
    sets: (Array.isArray(item.sets) ? item.sets : []).slice(0, 50).filter(set => set && Number(set.reps) > 0).map(set => ({ reps: Number(set.reps), weight: Math.max(0, Number(set.weight) || 0), unit: set.unit === 'seconds' ? 'seconds' : 'reps', completedAt: Number(set.completedAt) || 0 }))
  }));
  if (!exercises.length || typeof run.id !== 'string' || !(Number(run.startedAt) > 0)) { drop(WORKOUT_KEY); return null; }
  return {
    id: run.id, routineId: text(run.routineId, 80), title: text(run.title, 80) || 'Workout', startedAt: Number(run.startedAt), activeAt: Number(run.activeAt) || Number(run.startedAt), awayMs: Math.max(0, Number(run.awayMs) || 0),
    index: whole(run.index, 0, exercises.length - 1) || 0, warmUp: Boolean(run.warmUp), rest: Number(run.rest?.endsAt) > 0 ? { endsAt: Number(run.rest.endsAt), next: Boolean(run.rest.next) } : null, exercises
  };
}
export const saveWorkoutRun = (run, now = Date.now()) => write(WORKOUT_KEY, { ...run, activeAt: now });
export const clearWorkoutRun = () => drop(WORKOUT_KEY);
export const setsLogged = run => run.exercises.reduce((count, item) => count + item.sets.length, 0);
export const setsLabel = run => `${setsLogged(run)} set${setsLogged(run) === 1 ? '' : 's'}`;
export const isStaleWorkout = (run, now = Date.now()) => now - run.activeAt > STALE;
/** The workout as it should carry on now: a long gap since you were last here is left out of its time. */
export function resumedWorkout(run, now = Date.now()) {
  const gap = now - run.activeAt;
  return gap > LONG_GAP ? { ...run, awayMs: run.awayMs + gap } : run;
}
export const trainingSeconds = (run, finishedAt) => Math.max(1, Math.round((finishedAt - run.startedAt - (run.awayMs || 0)) / 1000));

// ---------- Practice tests and tutor lessons ----------
// { kind, title, place, at, data }: one at a time, the latest, for a week.
//   'test': a saved mastery test { testId, round, index, … } · 'quiz': a quick test from your cards · 'tutor': { setup, session }
const WEEK = 7 * 864e5;
const isList = value => Array.isArray(value) && value.length > 0;
const USABLE = {
  test: data => isList(data.round) && data.round.every(id => getState().studyTests.find(test => test.id === data.testId)?.questions.some(question => question.id === id)) && data.round.includes(data.round[data.index]),
  quiz: data => isList(data.questions) && data.questions.every(item => item?.card && typeof item.card.front === 'string' && isList(item.choices)) && Boolean(data.questions[data.index]) && Array.isArray(data.missed),
  tutor: data => typeof data.setup?.subject === 'string' && typeof data.setup.topic === 'string' && whole(data.session?.step, 0, 4) !== null
};
/** The test or lesson you left partway, or null (nothing, over a week old, or damaged). */
export function readStudyRun(now = Date.now()) {
  const run = read(STUDY_KEY);
  if (!run) return null;
  let usable = false;
  try { usable = now - Number(run.at) < WEEK && Boolean(run.data && USABLE[run.kind]?.(run.data)); } catch { /* damaged: dropped below */ }
  if (!usable) { drop(STUDY_KEY); return null; }
  return { kind: run.kind, title: text(run.title, 160), place: text(run.place, 80), data: run.data };
}
export const saveStudyRun = (run, now = Date.now()) => write(STUDY_KEY, { ...run, at: now });
export const clearStudyRun = () => drop(STUDY_KEY);
