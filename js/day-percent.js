// How much of today is done, as one number: the Daily Three plus the habits scheduled for today.
import { doneCount } from './daily-three.js';
import { isScheduled } from './habit-utils.js';
import { getDayKey } from './store.js';

export function dayPercent(state, now = new Date()) {
  const day = getDayKey(now);
  const habits = (state.habitDefinitions || []).filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs));
  const habitsDone = habits.filter(habit => state.habitLogs?.[day]?.[habit.id]?.status === 'yes').length;
  const three = doneCount(state, day);
  const total = 3 + habits.length;
  return { percent: Math.round((three + habitsDone) / total * 100), three, habits: habits.length, habitsDone };
}
