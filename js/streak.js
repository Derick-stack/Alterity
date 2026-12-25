// What counts as done, and the one streak in the app: days in a row with all of your Daily Three done.
// Today, Progress, the weekly note and Meridian all read it from here, so they always agree.
import { getDayKey, getState } from './store.js';

const HABIT_HINTS = {
  faith: /pray|scripture|bible|devotion|worship|church|psalm|gratitude/i,
  fitness: /work ?out|exercise|run|walk|gym|lift|yoga|stretch|train|steps/i,
  focus: /focus|deep work|pomodoro/i,
  study: /study|homework|revis|flashcard|read(ing)? notes|exam/i
};
const HABIT_IDS = { faith: ['scripture', 'prayer'], fitness: ['workout'], focus: ['focus'], study: ['study'] };

function habitDone(state, day, area) {
  const logs = state.habitLogs[day] || {};
  return state.habitDefinitions.some(habit => (HABIT_IDS[area].includes(habit.id) || HABIT_HINTS[area].test(habit.title)) && logs[habit.id]?.status === 'yes');
}

export function autoDone(area, state = getState(), day = getDayKey()) {
  if (area === 'faith') return Boolean(state.devotionalRead[day]) || state.prayerEntries.some(entry => entry.date === day) || state.gratitude.some(entry => entry.date === day) || habitDone(state, day, area);
  if (area === 'fitness') return state.workoutLogs.some(log => log.date === day) || state.workoutSessions.some(session => session.date === day) || habitDone(state, day, area);
  if (area === 'focus') return state.focusSessions.some(session => session.type === 'focus' && session.date === day) || habitDone(state, day, area);
  if (area === 'study') return Number(state.studyDays[day]) > 0 || habitDone(state, day, area);
  if (area === 'habits') return Object.values(state.habitLogs[day] || {}).some(entry => entry?.status === 'yes');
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

/** Every day you did something in the app: a habit, one of your three, a reflection, prayer minutes. */
export function activeDays(state = getState()) {
  const days = new Set();
  const add = day => { if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) days.add(day); };
  const marked = [state.habits, state.dailyChecks];
  marked.forEach(byDay => Object.entries(byDay).forEach(([day, marks]) => { if (Object.values(marks || {}).some(Boolean)) add(day); }));
  Object.entries(state.habitLogs).forEach(([day, logs]) => { if (Object.values(logs || {}).some(entry => entry?.status === 'yes')) add(day); });
  [state.devotionalRead, state.studyDays, state.prayer].forEach(byDay => Object.entries(byDay).forEach(([day, value]) => { if (Number(value) > 0) add(day); }));
  [state.workoutLogs, state.workoutSessions, state.prayerEntries, state.gratitude, state.journal].forEach(list => list.forEach(entry => add(entry.date || entry.d)));
  state.focusSessions.forEach(session => { if (session.type === 'focus') add(session.date); });
  return days;
}
/** A number that only ever grows. */
export const activeDayCount = (state = getState()) => activeDays(state).size;
export const anythingDone = (state = getState(), day = getDayKey()) => activeDays(state).has(day);
