// The Daily Three: one action from each of the three areas a person picked.
// An area counts as done automatically when the matching thing happens anywhere in the app
// (a devotional, a logged workout, a focus session, a study review), or by a manual check-off.
import { getDayKey, getState } from './store.js';
import { daysUntilTest, dueCount } from './study.js';
import { weeklyPlan } from './workout-plan.js';
import { formatRanges, planStatus } from './bible-plans.js';

const HABIT_HINTS = {
  faith: /pray|scripture|bible|devotion|worship|church|psalm|gratitude/i,
  fitness: /work ?out|exercise|run|walk|gym|lift|yoga|stretch|train|steps/i,
  focus: /focus|deep work|pomodoro/i,
  study: /study|homework|revis|flashcard|read(ing)? notes|exam/i
};
const HABIT_IDS = { faith: ['scripture', 'prayer'], fitness: ['workout'], focus: ['focus'], study: ['study'] };

export const AREA_INFO = {
  faith: { label: 'Faith', icon: 'faith' },
  fitness: { label: 'Fitness', icon: 'workouts' },
  focus: { label: 'Focus', icon: 'focus' },
  study: { label: 'Study', icon: 'study' }
};

export const TRACKS = [
  { id: 'everyday', label: 'Faith · Fitness · Focus', picks: ['faith', 'fitness', 'focus'] },
  { id: 'student', label: 'Student: Faith · Study · Focus', picks: ['faith', 'study', 'focus'] },
  { id: 'athlete', label: 'Student athlete: Faith · Fitness · Study', picks: ['faith', 'fitness', 'study'] },
  { id: 'grind', label: 'Fitness · Focus · Study', picks: ['fitness', 'focus', 'study'] }
];
export const trackOf = picks => TRACKS.find(track => track.picks.every(area => picks.includes(area))) || TRACKS[0];

function habitDone(state, day, area) {
  const logs = state.habitLogs[day] || {};
  return state.habitDefinitions.some(habit => (HABIT_IDS[area].includes(habit.id) || HABIT_HINTS[area].test(habit.title)) && logs[habit.id]?.status === 'yes');
}

export function autoDone(area, state = getState(), day = getDayKey()) {
  if (area === 'faith') return Boolean(state.devotionalRead[day]) || state.prayerEntries.some(entry => entry.date === day) || state.gratitude.some(entry => entry.date === day) || habitDone(state, day, area);
  if (area === 'fitness') return state.workoutLogs.some(log => log.date === day) || state.workoutSessions.some(session => session.date === day) || habitDone(state, day, area);
  if (area === 'focus') return state.focusSessions.some(session => session.type === 'focus' && session.date === day) || habitDone(state, day, area);
  if (area === 'study') return Number(state.studyDays[day]) > 0 || habitDone(state, day, area);
  return false;
}

export const isDone = (area, state = getState(), day = getDayKey()) => Boolean(state.dailyChecks[day]?.[area]) || autoDone(area, state, day);
export const doneCount = (state = getState(), day = getDayKey()) => state.dailyPicks.filter(area => isDone(area, state, day)).length;

/**
 * The full-day streak: days in a row (ending today, or yesterday if today isn't finished yet) with all three done.
 * Two kinds of grace keep one off day from wiping out a long run:
 *  - the planned rest day (Settings → Profile) is skipped when it's empty, and counts when it's full;
 *  - one missed day per calendar month is bridged automatically (a "streak saver"), as long as the run
 *    picks up again on the far side of it. Two misses in a row still end the streak.
 */
export function streakInfo(state = getState(), today = new Date()) {
  const date = new Date(today);
  date.setHours(12, 0, 0, 0);
  const full = () => doneCount(state, getDayKey(date)) === 3;
  if (!full()) date.setDate(date.getDate() - 1);
  let streak = 0;
  let pending = '';
  const saved = [];
  const months = new Set();
  for (let step = 0; step < 800 && streak < 400; step += 1) {
    if (full()) {
      streak += 1;
      if (pending) { saved.push(pending); pending = ''; }
    } else if (!(state.restDay >= 0 && date.getDay() === state.restDay)) {
      const key = getDayKey(date);
      if (pending || months.has(key.slice(0, 7))) break;
      months.add(key.slice(0, 7));
      pending = key;
    }
    date.setDate(date.getDate() - 1);
  }
  return { streak, saved };
}
export const threeStreak = (state = getState(), today = new Date()) => streakInfo(state, today).streak;
export const isRestDay = (state = getState(), date = new Date()) => state.restDay >= 0 && date.getDay() === state.restDay;

function nextTest(state) {
  const decks = Object.keys(state.studyExams || {})
    .map(deck => ({ deck, days: daysUntilTest(deck, state) }))
    .filter(item => item.days !== null && item.days >= 0)
    .sort((a, b) => a.days - b.days);
  return decks[0] || null;
}

/** What to do for each area today: a title, a one-line detail and where the button goes. */
export function suggestion(area, state = getState(), now = new Date()) {
  if (area === 'faith') {
    const bible = planStatus(state.biblePlan, getDayKey(now));
    if (bible && !bible.complete) return { title: `Day ${bible.next}: ${formatRanges(bible.ranges)}`, detail: `${bible.plan.title} · about ${bible.plan.minutes} minutes.`, href: 'faith.html#bible-plan', action: 'Read' };
    const plan = state.faithPlan;
    const length = Number(plan.planId) || 0;
    if (length && plan.completedDays.length < length) return { title: `Reading plan · day ${plan.completedDays.length + 1} of ${length}`, detail: 'About 5 minutes of Scripture and a short prayer.', href: 'faith.html', action: 'Read today' };
    return { title: 'Today’s verse and prayer', detail: 'A verse, one question to reflect on, and a prayer prompt.', href: '#devotional', action: 'Read & pray' };
  }
  if (area === 'fitness') {
    const today = weeklyPlan(state.workoutRoutines).find(entry => entry.day === now.getDay());
    // A workout skipped for today on the calendar doesn't show here.
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const routine = today?.type === 'train' ? today.sessions.find(session => !(session.skip || []).includes(todayKey)) : null;
    if (routine) {
      return { title: routine.title, detail: `${routine.exercises.length} exercise${routine.exercises.length === 1 ? '' : 's'}`, href: 'workouts.html#plan', action: 'Start workout' };
    }
    if (today?.type === 'recovery') return { title: 'Active recovery', detail: 'A 15-minute walk or stretch counts today.', href: 'workouts.html#plan', action: 'See ideas' };
    return { title: '10-minute movement', detail: 'Any workout, walk or stretch you log counts.', href: '#workout', action: 'Pick a workout' };
  }
  if (area === 'focus') {
    const minutes = state.focusPrefs.focusMinutes || 25;
    return { title: `One ${minutes}-minute focus session`, detail: 'Pick one task and work on only that until the timer ends.', href: 'focus.html', action: 'Start timer' };
  }
  const due = dueCount(state);
  const test = nextTest(state);
  const testLine = test ? (test.days === 0 ? `${test.deck} test is today.` : `${test.deck} test in ${test.days} day${test.days === 1 ? '' : 's'}.`) : '';
  if (due) return { title: `Review ${due} flashcard${due === 1 ? '' : 's'}`, detail: testLine || 'Spaced review: cards come back right before you’d forget them.', href: 'focus.html#study', action: 'Study now' };
  return { title: 'Turn today’s notes into cards', detail: testLine || 'Write or paste class notes; the app makes the flashcards.', href: 'focus.html#notes', action: 'Open notes' };
}
