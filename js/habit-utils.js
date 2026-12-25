export const habitDateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const parseHabitDate = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day, 12); };
export const mondayOf = date => { const result = new Date(date); result.setHours(12, 0, 0, 0); result.setDate(result.getDate() - ((result.getDay() + 6) % 7)); return result; };
export const weekKey = date => habitDateKey(mondayOf(date));

export function isScheduled(habit, date, logs = {}) {
  const schedule = habit.schedule || { type: 'daily' };
  if (schedule.type === 'daily') return true;
  if (schedule.type === 'weekdays') return (schedule.days || []).includes(date.getDay());
  const start = mondayOf(date);
  let completed = 0;
  for (let offset = 0; offset < 7; offset += 1) {
    const loggedDate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset, 12);
    if (habitDateKey(loggedDate) > habitDateKey(date)) break;
    const key = habitDateKey(loggedDate);
    if (logs[key]?.[habit.id]?.status === 'yes') completed += 1;
  }
  return completed < (schedule.target || 3);
}

export function habitChain(habit, logs, today = new Date(), lookback = 365) {
  const schedule = habit.schedule || { type: 'daily' };
  let date = new Date(today);
  date.setHours(12, 0, 0, 0);
  const todayStatus = logs[habitDateKey(date)]?.[habit.id]?.status;
  if (!todayStatus && isScheduled(habit, date, logs)) date.setDate(date.getDate() - 1);
  let chain = 0;
  if (schedule.type === 'weekly') {
    const visited = new Set();
    for (let offset = 0; offset < lookback; offset += 1) {
      const key = weekKey(date);
      if (visited.has(key)) { date.setDate(date.getDate() - 7); continue; }
      visited.add(key);
      let yes = 0;
      let skips = 0;
      for (let day = 0; day < 7; day += 1) {
        const log = logs[habitDateKey(new Date(mondayOf(date).getFullYear(), mondayOf(date).getMonth(), mondayOf(date).getDate() + day, 12))]?.[habit.id];
        if (log?.status === 'yes') yes += 1;
        if (log?.status === 'skip') skips += 1;
      }
      if (yes >= (schedule.target || 3) || yes + skips >= (schedule.target || 3)) chain += 1;
      else if (key !== weekKey(today)) break;
      date.setDate(date.getDate() - 7);
    }
    return chain;
  }
  for (let offset = 0; offset < lookback; offset += 1) {
    if (!isScheduled(habit, date, logs)) { date.setDate(date.getDate() - 1); continue; }
    const status = logs[habitDateKey(date)]?.[habit.id]?.status;
    if (status === 'yes') chain += 1;
    else if (status === 'skip') { /* A skipped day preserves, but does not extend, the chain. */ }
    else break;
    date.setDate(date.getDate() - 1);
  }
  return chain;
}

/**
 * The last 7 days of one habit, oldest first, and the same thing in words ("5 of the last 7 days").
 * Skipped days, days it wasn't planned for, days before you started and an unfinished today don't count
 * against you. A times-per-week habit counts this week (from Monday) instead.
 */
export function habitWeek(habit, logs, today = new Date()) {
  const schedule = habit.schedule || { type: 'daily' };
  const end = new Date(today);
  end.setHours(12, 0, 0, 0);
  const todayKey = habitDateKey(end);
  const statusOn = key => logs[key]?.[habit.id]?.status;
  const first = Object.keys(logs).filter(statusOn).sort()[0];
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6 + index, 12);
    const key = habitDateKey(date);
    const status = statusOn(key) || (!first || key < first ? 'before' : !isScheduled(habit, date, logs) ? 'off' : key === todayKey ? 'open' : schedule.type === 'weekly' ? 'off' : 'missed');
    return { key, date, status };
  });
  const done = days.filter(day => day.status === 'yes').length;
  const due = done + days.filter(day => day.status === 'no' || day.status === 'missed').length;
  let text = '';
  if (first && schedule.type === 'weekly') {
    const monday = habitDateKey(mondayOf(end));
    text = `${days.filter(day => day.key >= monday && day.status === 'yes').length} of ${schedule.target || 3} this week`;
  } else if (due) text = `${done} of the last ${due} ${schedule.type === 'weekdays' ? 'planned ' : ''}day${due === 1 ? '' : 's'}`;
  return { days, done, due, text };
}

export function lastTwelveWeeks(today = new Date()) {
  const currentMonday = mondayOf(today);
  return Array.from({ length: 84 }, (_, index) => {
    const date = new Date(currentMonday);
    date.setDate(date.getDate() - 77 + index);
    return date;
  });
}

// Lifetime numbers that never reset: total days done and the longest chain so far.
// Shown next to the current chain so one missed day doesn't erase the visible record.
export function habitHistory(habit, logs, today = new Date()) {
  const keys = Object.keys(logs).filter(key => logs[key]?.[habit.id]).sort();
  const total = keys.filter(key => logs[key][habit.id].status === 'yes').length;
  if (!keys.length || (habit.schedule?.type === 'weekly')) return { total, best: habitChain(habit, logs, today) };
  const todayKey = habitDateKey(today);
  let best = 0;
  let run = 0;
  const date = parseKey(keys[0]);
  for (let guard = 0; guard < 3660 && habitDateKey(date) <= todayKey; guard += 1) {
    const key = habitDateKey(date);
    if (isScheduled(habit, date, logs)) {
      const status = logs[key]?.[habit.id]?.status;
      if (status === 'yes') { run += 1; best = Math.max(best, run); }
      else if (status !== 'skip' && key !== todayKey) run = 0;
    }
    date.setDate(date.getDate() + 1);
  }
  return { total, best };
}

const parseKey = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day, 12); };

// Chains worth a small celebration (habit apps report short, frequent wins keep people going).
export const MILESTONES = [3, 7, 14, 21, 30, 50, 75, 100, 150, 200, 365];
