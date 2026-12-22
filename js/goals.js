// Goals you can measure: a target ("24 books"), progress you log, a pace check against the due date,
// steps toward it, and a quarter-by-quarter plan for the year. No imports, so the store can use the
// cleaning function and tests can run it directly.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LOG = 400;
const MAX_STEPS = 20;
const toDate = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const keyOf = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const clean = (text, max) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const number = (value, max = 1e7) => { const n = Number(value); return Number.isFinite(n) ? Math.max(0, Math.min(max, Math.round(n * 100) / 100)) : 0; };

/** Whole-number goals (24 books) get whole-number checkpoints, rounded up; others keep one decimal. */
export const roundFor = (goal, value) => (Number.isInteger(goal.target) ? Math.ceil(value - 1e-9) : Math.round(value * 10) / 10);

/** 1–4 for a date key. */
export const quarterOf = key => Math.floor((Number(key.slice(5, 7)) - 1) / 3) + 1;
/** The last day of a quarter, as a date key. */
export const quarterEnd = (year, quarter) => keyOf(new Date(year, quarter * 3, 0));
export const QUARTER_NAMES = ['Jan–Mar', 'Apr–Jun', 'Jul–Sep', 'Oct–Dec'];

/** Cleans one saved goal. Old goals (title, done, dueDate) keep working as simple checkbox goals. */
export function normalizeGoal(value, index = 0) {
  const goal = value && typeof value === 'object' ? value : {};
  const title = clean(goal.title || goal.t, 120);
  const target = number(goal.target);
  const log = (Array.isArray(goal.log) ? goal.log : [])
    .filter(entry => entry && DAY.test(entry.date || '') && Number.isFinite(Number(entry.amount)))
    .slice(-MAX_LOG)
    .map(entry => ({ date: entry.date, amount: Math.max(-1e6, Math.min(1e6, Math.round(Number(entry.amount) * 100) / 100)) }));
  const plan = Array.isArray(goal.plan) && goal.plan.length === 4 && goal.plan.every(value => Number.isFinite(Number(value))) ? goal.plan.map(value => number(value)) : null;
  return {
    ...goal,
    // Same fallback as the sync key for old goals saved without an id, so they don't duplicate in the cloud.
    id: typeof goal.id === 'string' && goal.id ? goal.id.slice(0, 80) : `goal-${index}-${goal.title || goal.t}`,
    title,
    done: Boolean(goal.done),
    date: DAY.test(goal.date || goal.d || '') ? goal.date || goal.d : '',
    dueDate: DAY.test(goal.dueDate || '') ? goal.dueDate : '',
    doneAt: DAY.test(goal.doneAt || '') ? goal.doneAt : '',
    target,
    unit: clean(goal.unit, 24),
    log,
    plan: target && plan ? plan : null,
    steps: (Array.isArray(goal.steps) ? goal.steps : []).filter(step => step && clean(step.text, 120)).slice(0, MAX_STEPS).map((step, at) => ({
      id: typeof step.id === 'string' && step.id ? step.id.slice(0, 60) : `step-${at}`,
      text: clean(step.text, 120),
      done: Boolean(step.done),
      quarter: [1, 2, 3, 4].includes(Number(step.quarter)) ? Number(step.quarter) : 0
    }))
  };
}

/** Total logged so far (optionally up to and including a date). */
export function progressOf(goal, until = '') {
  return Math.max(0, Math.round((goal.log || []).filter(entry => !until || entry.date <= until).reduce((sum, entry) => sum + entry.amount, 0) * 100) / 100);
}

/** 0–100. Measured goals use progress / target; checkbox goals use their steps, or done. */
export function percentOf(goal) {
  if (goal.target) return Math.min(100, Math.round((progressOf(goal) / goal.target) * 100));
  if (goal.done) return 100;
  const steps = goal.steps || [];
  return steps.length ? Math.round((steps.filter(step => step.done).length / steps.length) * 100) : 0;
}

/** Where a measured goal should be by a date: a straight line from its start to its due date (or year end). */
export function expectedBy(goal, today) {
  if (!goal.target) return 0;
  const start = goal.date || today;
  const end = goal.dueDate || `${today.slice(0, 4)}-12-31`;
  if (today >= end) return goal.target;
  if (today <= start) return 0;
  const total = toDate(end) - toDate(start);
  return total > 0 ? Math.round(goal.target * ((toDate(today) - toDate(start)) / total) * 10) / 10 : goal.target;
}

/** 'done', 'ahead', 'on-track', 'behind' or 'none' (no target or no time passed), with a short label. */
export function paceOf(goal, today) {
  if (goal.done || (goal.target && progressOf(goal) >= goal.target)) return { status: 'done', label: 'Done' };
  if (!goal.target) return { status: 'none', label: '' };
  const expected = expectedBy(goal, today);
  const have = progressOf(goal);
  if (!expected) return { status: 'none', label: 'Just started' };
  const gap = roundFor(goal, expected - have);
  if (have >= expected * 1.1) return { status: 'ahead', label: 'Ahead of pace' };
  if (have >= expected * 0.9) return { status: 'on-track', label: 'On track' };
  return { status: 'behind', label: `Behind by ${gap}${goal.unit ? ` ${goal.unit}` : ''}` };
}

/**
 * Where a measured goal should be at the end of each quarter of a year (running totals).
 * Uses the goal's own plan if it has one; otherwise spreads the target evenly over the quarters
 * between its start and due date.
 */
export function quarterPlan(goal, year) {
  if (!goal.target) return null;
  if (goal.plan) return goal.plan;
  return [1, 2, 3, 4].map(quarter => {
    const end = quarterEnd(year, quarter);
    return Math.min(goal.target, roundFor(goal, expectedBy(goal, end)));
  });
}

/** True when a goal belongs in a year's plan: due that year, started that year, or ongoing through it. */
export function inYear(goal, year) {
  const y = String(year);
  const start = goal.date || `${y}-01-01`;
  const due = goal.dueDate || '';
  if (due) return due.slice(0, 4) === y || (start.slice(0, 4) <= y && due.slice(0, 4) >= y);
  return !goal.done && start.slice(0, 4) <= y;
}

/**
 * The year's plan, quarter by quarter: for each quarter, each goal's checkpoint and the steps tagged
 * to that quarter, plus whether the quarter is past, now or ahead.
 */
export function yearPlan(goals, year, today) {
  const current = today.slice(0, 4) === String(year) ? quarterOf(today) : today.slice(0, 4) > String(year) ? 5 : 0;
  return [1, 2, 3, 4].map(quarter => {
    const end = quarterEnd(year, quarter);
    const when = quarter < current ? 'past' : quarter === current ? 'now' : 'ahead';
    const start = `${year}-${String(quarter * 3 - 2).padStart(2, '0')}-01`;
    // A goal drops out of the quarters after the one it's due in.
    const items = goals.filter(goal => inYear(goal, year) && !(goal.dueDate && goal.dueDate < start)).map(goal => {
      const plan = quarterPlan(goal, year);
      const checkpoint = plan ? plan[quarter - 1] : null;
      const have = progressOf(goal, end);
      const steps = (goal.steps || []).filter(step => step.quarter === quarter);
      const dueHere = goal.dueDate && goal.dueDate.slice(0, 4) === String(year) && quarterOf(goal.dueDate) === quarter;
      if (checkpoint === null && !steps.length && !dueHere) return null;
      const reached = checkpoint !== null ? have >= checkpoint : steps.length ? steps.every(step => step.done) : goal.done;
      return { id: goal.id, title: goal.title, unit: goal.unit, checkpoint, have, steps, dueHere, reached };
    }).filter(Boolean);
    return { quarter, name: QUARTER_NAMES[quarter - 1], end, when, items };
  });
}

/** The year a new plan is for: next year from December on, otherwise this year. */
export const planYear = today => Number(today.slice(0, 4)) + (today.slice(5, 7) === '12' ? 1 : 0);
