import { getState } from './store.js';
import { MILESTONES, habitChain, habitHistory } from './habit-utils.js';
import { toast } from './ui.js';

// Call after a habit is marked done for today. Celebrates milestone chains and first-time wins.
export function celebrate(habitId) {
  const state = getState();
  const habit = state.habitDefinitions.find(item => item.id === habitId);
  if (!habit) return false;
  const chain = habitChain(habit, state.habitLogs);
  const { total, best } = habitHistory(habit, state.habitLogs);
  if (MILESTONES.includes(chain)) {
    toast(`🎉 ${chain}-day chain on “${habit.title}”! ${chain >= best ? 'Your best yet.' : 'Keep it going.'}`, { success: true, duration: 6000 });
    return true;
  }
  if (total === 1) {
    toast(`First check-off for “${habit.title}”. That’s how every streak starts.`, { success: true, duration: 5000 });
    return true;
  }
  return false;
}

// Gentle wording for a missed day: the record stays, and the advice is "don't miss twice".
export function missedMessage(habitId) {
  const state = getState();
  const habit = state.habitDefinitions.find(item => item.id === habitId);
  if (!habit) return 'Marked no.';
  const { total } = habitHistory(habit, state.habitLogs);
  return total ? `No worries. Your ${total} done day${total === 1 ? '' : 's'} still count. Just try not to miss twice in a row.` : 'No worries. Tomorrow is a fresh start.';
}
