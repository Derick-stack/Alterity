// Momentum over streaks. Each habit has a charge from 0 to 100 instead of a chain that snaps to zero:
// - a full rep adds charge, more when you've shown up several days running (compounding);
// - a missed day cools the charge by about 12%, so one chaotic Tuesday never erases a month;
// - a floor rep (the small version, like 10 minutes instead of 45) adds a little and stops the cooling;
// - a skipped or unscheduled day changes nothing.
import { habitDateKey, isScheduled } from './habit-utils.js';

export const GAIN = 8;
export const FLOOR_GAIN = 3;
export const COOL = 0.88;
const DAYS = 120;

const atNoon = date => { const copy = new Date(date); copy.setHours(12, 0, 0, 0); return copy; };

/** { charge, run, trend } for one habit. trend compares with a week ago. */
export function habitMomentum(habit, logs, floorLogs = {}, today = new Date()) {
  const end = atNoon(today);
  const date = atNoon(today);
  date.setDate(date.getDate() - DAYS);
  let charge = 0;
  let run = 0;
  let weekAgo = 0;
  const todayKey = habitDateKey(end);
  const weekKey = habitDateKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 7, 12));
  let started = false;
  while (date <= end) {
    const key = habitDateKey(date);
    const status = logs[key]?.[habit.id]?.status;
    if (status) started = true;
    if (status === 'yes' && floorLogs[key]?.[habit.id]) charge += FLOOR_GAIN;
    else if (status === 'yes') { run += 1; charge += GAIN * (1 + Math.min(run - 1, 5) * 0.12); }
    else if (status === 'skip') { /* no change */ }
    else if (started && key !== todayKey && isScheduled(habit, date, logs) && habit.schedule?.type !== 'weekly') { charge *= COOL; run = 0; }
    charge = Math.max(0, Math.min(100, charge));
    if (key === weekKey) weekAgo = charge;
    date.setDate(date.getDate() + 1);
  }
  const rounded = Math.round(charge);
  return { charge: rounded, run, trend: rounded - Math.round(weekAgo) };
}

/** Share of scheduled habits done each day, oldest first, plus a 14-day moving average. */
export function dailyCompletion(habits, logs, today = new Date(), days = 84) {
  const end = atNoon(today);
  const rows = [];
  // A habit only counts from the first day you logged it, so the weeks before you started aren't zeros.
  const firstLog = {};
  Object.keys(logs).sort().forEach(key => Object.keys(logs[key] || {}).forEach(id => { firstLog[id] ??= key; }));
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset, 12);
    const key = habitDateKey(date);
    const due = habits.filter(habit => !habit.archived && (firstLog[habit.id] && key >= firstLog[habit.id] && (isScheduled(habit, date, logs) || logs[key]?.[habit.id])));
    const done = due.filter(habit => logs[key]?.[habit.id]?.status === 'yes').length;
    rows.push({ key, date, due: due.length, done, share: due.length ? done / due.length : null });
  }
  rows.forEach((row, index) => {
    const window = rows.slice(Math.max(0, index - 13), index + 1).filter(item => item.share !== null);
    row.average = window.length ? window.reduce((sum, item) => sum + item.share, 0) / window.length : null;
  });
  return rows;
}

/**
 * A habit that was due at least 4 times in the last 7 days and never done (or skipped) has stalled.
 * It only counts once you've been tracking it a week, so a brand-new habit is never flagged.
 * Strata-style, the app asks one question instead of nagging.
 */
export function isStalled(habit, logs, today = new Date()) {
  const end = atNoon(today);
  const weekStart = habitDateKey(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 7, 12));
  const keys = Object.keys(logs).filter(key => logs[key]?.[habit.id]).sort();
  if (!keys.length || keys[0] > weekStart) return false;
  let due = 0;
  for (let offset = 1; offset <= 7; offset += 1) {
    const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - offset, 12);
    const status = logs[habitDateKey(date)]?.[habit.id]?.status;
    if (status === 'yes' || status === 'skip') return false;
    if (isScheduled(habit, date, logs)) due += 1;
  }
  return due >= 4;
}

export const chargeWord = charge => (charge >= 80 ? 'On fire' : charge >= 55 ? 'Building' : charge >= 25 ? 'Warming up' : charge > 0 ? 'Cooling' : 'Not started');
