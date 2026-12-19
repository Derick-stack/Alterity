// The Daily Three: one action from each of the three areas a person picked.
// An area counts as done automatically when the matching thing happens anywhere in the app
// (a devotional, a logged workout, a focus session, a study review), or by a manual check-off.
import { getDayKey, getState } from './store.js';
import { daysUntilTest, dueCount } from './study.js';
import { estimateMinutes, weeklyPlan } from './workout-plan.js';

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

/** Days in a row (ending today, or yesterday if today isn't finished yet) with all three done. */
export function threeStreak(state = getState(), today = new Date()) {
  const date = new Date(today);
  date.setHours(12, 0, 0, 0);
  if (doneCount(state, getDayKey(date)) < 3) date.setDate(date.getDate() - 1);
  let streak = 0;
  while (streak < 400 && doneCount(state, getDayKey(date)) === 3) { streak += 1; date.setDate(date.getDate() - 1); }
  return streak;
}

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
    const plan = state.faithPlan;
    const length = Number(plan.planId) || 0;
    if (length && plan.completedDays.length < length) return { title: `Reading plan · day ${plan.completedDays.length + 1} of ${length}`, detail: 'About 5 minutes of Scripture and a short prayer.', href: 'faith.html', action: 'Read today' };
    return { title: 'Today’s verse and prayer', detail: 'A verse, one question to reflect on, and a prayer prompt.', href: '#devotional', action: 'Read & pray' };
  }
  if (area === 'fitness') {
    const today = weeklyPlan(state.workoutRoutines).find(entry => entry.day === now.getDay());
    if (today?.type === 'train') {
      const routine = today.sessions[0];
      return { title: routine.title, detail: `${routine.exercises.length} exercises · about ${estimateMinutes(routine)} min`, href: 'workouts.html#plan', action: 'Start workout' };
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
