// Year in review: totals for one calendar year from what's already saved. No imports.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const inYear = (key, year) => typeof key === 'string' && key.slice(0, 4) === String(year);
const yearOf = at => (at ? String(new Date(at).getFullYear()) : ''); // where you are, not in London

/** Every year that has something saved, newest first, always including this one. */
export function reviewYears(state, today) {
  const years = new Set([today.slice(0, 4)]);
  const add = key => { if (typeof key === 'string' && /^\d{4}-/.test(key)) years.add(key.slice(0, 4)); };
  Object.keys(state.habitLogs || {}).forEach(add);
  (state.workoutSessions || []).forEach(item => add(item.date));
  (state.focusSessions || []).forEach(item => add(item.date));
  Object.keys(state.prayer || {}).forEach(add);
  return [...years].filter(year => year >= '2000').sort().reverse().map(Number);
}

/** The days in a year when something was done: a habit checked yes, a workout, a focus session, or a Daily Three day. */
export function activeDays(state, year) {
  const days = new Set();
  Object.entries(state.habitLogs || {}).forEach(([date, logs]) => {
    if (inYear(date, year) && Object.values(logs || {}).some(log => log?.status === 'yes')) days.add(date);
  });
  (state.workoutSessions || []).forEach(item => { if (inYear(item.date, year)) days.add(item.date); });
  (state.focusSessions || []).forEach(item => { if (inYear(item.date, year) && item.type !== 'break' && !item.withered) days.add(item.date); });
  Object.entries(state.dailyDone || {}).forEach(([date, done]) => { if (done && inYear(date, year)) days.add(date); });
  return [...days].sort();
}

function longestRun(days) {
  let best = 0;
  let run = 0;
  let previous = null;
  days.forEach(key => {
    const date = new Date(`${key}T12:00:00`);
    run = previous && Math.round((date - previous) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = date;
  });
  return best;
}

/** All the year's numbers, plus a few plain-language highlights. */
export function yearReview(state, year) {
  const days = activeDays(state, year);
  const byMonth = Array(12).fill(0);
  days.forEach(key => { byMonth[Number(key.slice(5, 7)) - 1] += 1; });
  const bestMonthIndex = byMonth.indexOf(Math.max(...byMonth));
  const habitYes = Object.entries(state.habitLogs || {}).filter(([date]) => inYear(date, year))
    .reduce((sum, [, logs]) => sum + Object.values(logs || {}).filter(log => log?.status === 'yes').length, 0);
  const workouts = (state.workoutSessions || []).filter(item => inYear(item.date, year));
  const workoutMinutes = Math.round(workouts.reduce((sum, item) => sum + Math.max(0, (Number(item.finishedAt) - Number(item.startedAt)) / 60000 || 0), 0));
  const sets = workouts.reduce((sum, item) => sum + (item.exercises || []).reduce((total, exercise) => total + (exercise.sets?.length || 0), 0), 0);
  const focus = (state.focusSessions || []).filter(item => inYear(item.date, year) && item.type !== 'break' && !item.withered);
  const focusMinutes = Math.round(focus.reduce((sum, item) => sum + (Number(item.focusMinutes) || 0), 0));
  const prayerMinutes = Math.round(Object.entries(state.prayer || {}).filter(([date]) => inYear(date, year)).reduce((sum, [, minutes]) => sum + (Number(minutes) || 0), 0));
  const bibleDays = Object.values(state.biblePlan?.done || {}).filter(date => inYear(date, year)).length;
  const journal = (state.journal || []).filter(item => inYear(item.date || item.d, year)).length;
  const gratitude = (state.gratitude || []).filter(item => inYear(item.date, year)).length;
  const goalsDone = (state.goals || []).filter(goal => goal.done && inYear(goal.doneAt || goal.dueDate || goal.date, year));
  const milestones = (state.miles || []).filter(item => inYear(item.date || item.d, year));
  const studyDays = Object.keys(state.studyDays || {}).filter(date => inYear(date, year)).length;
  const tests = (state.studyTests || []).filter(test => inYear(test.date || yearOf(test.createdAt), year)).length;
  const highlights = [];
  if (days.length) highlights.push(`You showed up on ${days.length} day${days.length === 1 ? '' : 's'}, most in ${MONTHS[bestMonthIndex]} (${byMonth[bestMonthIndex]}).`);
  if (longestRun(days) >= 3) highlights.push(`Your longest run was ${longestRun(days)} days in a row.`);
  if (goalsDone.length) highlights.push(`You finished ${goalsDone.length} goal${goalsDone.length === 1 ? '' : 's'}: ${goalsDone.slice(0, 3).map(goal => goal.title).join(', ')}${goalsDone.length > 3 ? '…' : ''}.`);
  if (bibleDays) highlights.push(`You read ${bibleDays} day${bibleDays === 1 ? '' : 's'} of your Bible plan.`);
  return {
    year,
    activeDays: days.length,
    longestRun: longestRun(days),
    byMonth,
    bestMonth: days.length ? MONTHS[bestMonthIndex] : '',
    habitYes,
    workouts: workouts.length,
    workoutMinutes,
    sets,
    focusSessions: focus.length,
    focusMinutes,
    prayerMinutes,
    bibleDays,
    journal,
    gratitude,
    studyDays,
    tests,
    goalsDone: goalsDone.map(goal => goal.title),
    milestones: milestones.map(item => item.title || item.t),
    highlights
  };
}

export { MONTHS };
