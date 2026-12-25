import { clearHabitLog, completeWorkoutHabit, findWorkoutHabit, getDayKey, getState } from './store.js';
import { saved } from './ui.js';

// After any workout is saved, check off the "Workout" habit so the same win isn't logged twice.
// With the setting off, the toast offers a one-tap button instead. Returns the habit it checked off, if any.
export function announceWorkout(message, date = getDayKey()) {
  const state = getState();
  const habit = findWorkoutHabit(state);
  if (!habit || state.habitLogs[date]?.[habit.id]?.status === 'yes') { saved(message); return null; }
  if (state.workoutPrefs.autoHabit) {
    completeWorkoutHabit(date);
    saved(`${message} “${habit.title}” habit checked off too.`, { actionLabel: 'Undo habit', duration: 6000, onAction: () => clearHabitLog(habit.id, date) });
    return habit;
  }
  saved(message, { actionLabel: `Mark “${habit.title}” done`, duration: 8000, onAction: () => { if (completeWorkoutHabit(date)) saved(`“${habit.title}” habit checked off.`); } });
  return null;
}
