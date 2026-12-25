// Meridian's tools: the AI may *propose* one action per reply, as a line "ACTION: {json}". This file
// checks it against a fixed list of tools and turns it into a review card. An AI tool call is a
// request, not permission:
//   • only the tools listed here exist (no deleting, no settings, no sharing);
//   • a tool for something you've hidden from Meridian (Settings › What Meridian can see) is refused;
//   • every argument is checked (lengths, dates within a year, known pages), anything else is refused;
//   • nothing changes until you press the button, and the reply says "saved" only after it is.
// Every proposal and its outcome goes into a local log you can read in Settings › Meridian.
import { addCalendarEvent, getDayKey, getState, logHabit, recordWorkout, update } from './store.js';
import { deleteProposal, findEvent, moveProposal, parseCommand, parseDay, parseTime } from './commands.js';
import { understand } from './meridian-answers.js';

const LOG_KEY = 'alterity-ai-actions';
const PAGES = {
  today: ['index.html', 'Today'], habits: ['habits.html', 'Habits'], workouts: ['workouts.html', 'Workouts'], focus: ['focus.html', 'Focus'],
  study: ['focus.html#study', 'Study'], faith: ['faith.html', 'Faith'], calendar: ['calendar.html', 'Calendar'], goals: ['future.html', 'Goals'],
  progress: ['progress.html', 'Progress'], settings: ['settings.html', 'Settings']
};
/** Each tool and the "What Meridian can see" switch it needs (none = always allowed). */
export const TOOLS = {
  add_goal: 'goals', update_goal: 'goals', complete_goal: 'goals', add_habit: 'progress', check_habit: 'progress',
  add_event: 'calendar', move_event: 'calendar', delete_event: 'calendar', study_plan: 'calendar', log_workout: 'workouts', do: null, open_page: null
};
// What the AI may ask for in plain words ("do"), and the switch each needs. Not here on purpose: deleting goals or
// habits, your name, and settings. Those only happen when you type them yourself.
const DO_KINDS = {
  event: 'calendar', events: 'calendar', 'event-move': 'calendar', 'event-skip': 'calendar', 'event-delete': 'calendar', 'event-remind': 'calendar',
  goal: 'goals', 'goal-log': 'goals', 'goal-done': 'goals', 'goal-target': 'goals', habit: 'progress', 'habit-done': 'progress', 'habits-done': 'progress', 'habit-undo': 'progress', water: 'progress', faith: 'progress', devotional: 'progress',
  workout: 'workouts', cardio: 'workouts', 'workout-skip': 'workouts', grade: 'study', note: 'study', task: null, timer: null
};
/** The tools this person allows, sent to the server so it only describes those. */
export function allowedTools(state = getState()) {
  const access = state.appPrefs.aiAccess || {};
  const level = state.appPrefs.aiLevel || 'personalized';
  if (level === 'minimal') return ['open_page'];
  return Object.entries(TOOLS).filter(([, gate]) => !gate || access[gate] !== false).map(([name]) => name).filter(name => !(state.hiddenSections || []).includes('calendar') || !['add_event', 'move_event', 'delete_event', 'study_plan'].includes(name));
}

const clean = (value, max = 80) => String(value ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const keyOf = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
/** A date the AI gave: yyyy-mm-dd or words like "friday", from today up to a year ahead. */
export function checkDate(value, now = new Date()) {
  const text = clean(value, 30);
  if (!text) return '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : parseDay(text, now);
  if (!day) return null;
  const date = new Date(`${day}T12:00`);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (Number.isNaN(date.getTime()) || keyOf(date) !== day || date < today || date - today > 366 * 864e5) return null;
  return day;
}
export function checkTime(value) {
  const text = clean(value, 12);
  if (!text) return '';
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) return text;
  return parseTime(`at ${text}`) || null;
}
const when = (day, time) => {
  const date = new Date(`${day}T${time || '12:00'}`);
  const text = date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return time ? `${text} at ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : text;
};
const similar = (a, b) => { const x = a.toLowerCase(); const y = b.toLowerCase(); return x === y || (x.length > 5 && y.includes(x)) || (y.length > 5 && x.includes(y)); };

/** Splits Meridian's reply into the text to show, one ACTION (raw JSON) and up to 3 NEXT follow-ups. */
export function splitReply(text) {
  let action = null;
  let next = [];
  const kept = [];
  for (const line of String(text).split('\n')) {
    const actionLine = /^\s*ACTION:\s*(\{.*\})\s*$/i.exec(line);
    const nextLine = /^\s*NEXT:\s*(.+)$/i.exec(line);
    if (actionLine && !action) { try { action = JSON.parse(actionLine[1]); } catch { action = { invalid: true }; } continue; }
    if (actionLine) continue;
    if (nextLine) { next = nextLine[1].split('|').map(item => clean(item, 60)).filter(item => item.length > 2).slice(0, 3); continue; }
    kept.push(line);
  }
  return { text: kept.join('\n').trim(), action, next };
}

export function readLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY) || '[]'); } catch { return []; } }
export function logAction(tool, summary, status, reason = '') {
  const entry = { at: Date.now(), tool: clean(tool, 30), summary: clean(summary, 200), status, ...(reason ? { reason: clean(reason, 120) } : {}) };
  try { localStorage.setItem(LOG_KEY, JSON.stringify([...readLog(), entry].slice(-100))); } catch { /* Log is best-effort. */ }
  return entry;
}
export const clearLog = () => localStorage.removeItem(LOG_KEY);

const refuse = (tool, reason) => { logAction(tool || 'unknown', '', 'rejected', reason); return { error: reason }; };

/**
 * Checks an action and returns a proposal { kind, tool, summary, confirm, href, apply(), sessions? },
 * or { error } (logged as rejected). `apply` returns the message to show once it has been saved.
 */
export function buildAction(raw, state = getState(), now = new Date()) {
  if (!raw || typeof raw !== 'object' || raw.invalid) return refuse('unknown', 'The action wasn’t in a form Alterity understands.');
  const tool = clean(raw.tool, 30);
  const args = raw.args && typeof raw.args === 'object' ? raw.args : {};
  if (!Object.hasOwn(TOOLS, tool)) return refuse(tool, 'Meridian asked for something it isn’t allowed to do.');
  if (!allowedTools(state).includes(tool)) return refuse(tool, 'You’ve turned off Meridian’s access to this part of the app.');
  const open = state.goals.filter(goal => !goal.done);

  if (tool === 'do') {
    // Plain commands, read by the same reader as what you type, so each one is checked the same way.
    const said = Array.isArray(args.commands) ? args.commands.map(item => clean(item, 160)).filter(Boolean) : [];
    if (!said.length || said.length > 4) return refuse(tool, 'There was nothing it could do there.');
    const access = state.appPrefs.aiAccess || {};
    const read = said.map(text => { const found = parseCommand(text, now) || understand(text, now); return { text, found: found?.apply && Object.hasOwn(DO_KINDS, found.kind) && (!DO_KINDS[found.kind] || access[DO_KINDS[found.kind]] !== false) ? found : null }; });
    const ready = read.filter(item => item.found).map(item => item.found);
    if (!ready.length) return refuse(tool, 'It asked for something Alterity can’t do from the chat, or that you’ve turned off.');
    if (said.length === 1) return { ...ready[0], tool };
    const missed = read.filter(item => !item.found).map(item => `“${item.text}”`);
    return {
      kind: 'do', tool, confirm: ready.length === 1 ? ready[0].confirm : `Do all ${ready.length}`, href: ready[0].href,
      summary: `${ready.map(item => `• ${item.summary}`).join('\n')}${missed.length ? `\nNot included, because I couldn’t read it: ${missed.join(', ')}` : ''}`,
      apply() {
        const results = ready.map(item => item.apply()).map(result => (typeof result === 'object' ? result : { text: result }));
        const undos = results.map(result => result.undo);
        return { text: results.map(result => result.text).join(' '), ...(undos.every(Boolean) ? { undo: () => undos.reverse().forEach(undo => undo()) } : {}) };
      }
    };
  }

  if (tool === 'add_goal') {
    const title = clean(args.title);
    const due = checkDate(args.due, now);
    if (!title || due === null) return refuse(tool, 'The goal needs a title and a real date.');
    const twin = open.find(goal => similar(goal.title, title));
    return {
      kind: 'goal', tool, href: 'future.html',
      summary: `Save “${title}” as a goal${due ? `, due ${when(due)}` : ''}.${twin ? ` You already have “${twin.title}”.` : ''}`,
      confirm: twin ? 'Add anyway' : 'Save goal',
      apply() {
        update(draft => draft.goals.push({ id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(now), dueDate: due || '', target: 0, unit: '', log: [], steps: [], source: 'meridian' }));
        return getState().goals.some(goal => goal.title === title && !goal.done) ? `Saved “${title}” to your goals.` : 'That didn’t save. Try again from Goals.';
      }
    };
  }
  if (tool === 'update_goal') {
    // Follow-ups like "change the deadline to Friday" or "call it Learn circuits".
    const title = clean(args.title);
    const goal = open.find(item => item.title.toLowerCase() === title.toLowerCase()) || open.find(item => similar(item.title, title));
    if (!goal) return refuse(tool, `There’s no open goal called “${title}”.`);
    const renamed = clean(args.new_title);
    const due = args.due === undefined ? undefined : checkDate(args.due, now);
    if (due === null) return refuse(tool, 'That deadline isn’t a real date in the next year.');
    if (!renamed && due === undefined) return refuse(tool, 'Nothing to change.');
    const changes = [renamed && `rename it “${renamed}”`, due !== undefined && (due ? `set the deadline to ${when(due)}` : 'remove the deadline')].filter(Boolean).join(' and ');
    return {
      kind: 'goal-edit', tool, href: 'future.html', summary: `For “${goal.title}”: ${changes}.`, confirm: 'Save changes',
      apply() {
        update(draft => { const item = draft.goals.find(entry => entry.id === goal.id); if (!item) return; if (renamed) item.title = renamed; if (due !== undefined) item.dueDate = due; });
        return `Updated “${renamed || goal.title}”.`;
      }
    };
  }
  if (tool === 'complete_goal') {
    const title = clean(args.title);
    const goal = open.find(item => item.title.toLowerCase() === title.toLowerCase()) || open.find(item => similar(item.title, title));
    if (!goal) return refuse(tool, `There’s no open goal called “${title}”.`);
    return {
      kind: 'goal-done', tool, href: 'future.html', summary: `Mark “${goal.title}” as finished.`, confirm: 'Mark finished',
      apply() { update(draft => { const item = draft.goals.find(entry => entry.id === goal.id); if (item) { item.done = true; item.doneAt = getDayKey(now); } }); return `“${goal.title}” is finished. Well done.`; }
    };
  }
  if (tool === 'add_habit' || tool === 'check_habit') {
    const title = clean(args.title, 60);
    if (!title) return refuse(tool, 'The habit needs a name.');
    const habits = state.habitDefinitions.filter(habit => !habit.archived);
    const existing = habits.find(habit => similar(habit.title, title));
    if (tool === 'check_habit') {
      if (!existing) return refuse(tool, `There’s no habit called “${title}”.`);
      return { kind: 'habit-done', tool, href: 'habits.html', summary: `Check off “${existing.title}” for today.`, confirm: 'Check it off', apply() { logHabit(existing.id, 'yes'); return `“${existing.title}” is checked off for today.`; } };
    }
    if (existing) return refuse(tool, `You already have the habit “${existing.title}”.`);
    return {
      kind: 'habit', tool, href: 'habits.html', summary: `Add the daily habit “${title}”.`, confirm: 'Add habit',
      apply() { update(draft => draft.habitDefinitions.push({ id: `habit-${crypto.randomUUID()}`, title, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: draft.habitDefinitions.length })); return `Added the habit “${title}”.`; }
    };
  }
  if (tool === 'add_event') {
    const title = clean(args.title);
    const date = checkDate(args.date || 'today', now);
    const time = checkTime(args.time);
    if (!title || !date || time === null) return refuse(tool, 'The event needs a title and a real date and time.');
    return {
      kind: 'event', tool, href: 'calendar.html', summary: `Add “${title}” to your calendar on ${when(date, time)}${time ? '' : ' (all day)'}.`, confirm: 'Add to calendar',
      apply() { addCalendarEvent({ title, date, time, type: /study|review|homework|test|exam/i.test(title) ? 'focus' : 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: Boolean(time), remindedFor: '', source: 'meridian' }); return `Added “${title}” on ${when(date, time)}.`; }
    };
  }
  if (tool === 'move_event' || tool === 'delete_event') {
    const title = clean(args.title);
    const event = findEvent(title, state, now);
    if (!event) return refuse(tool, `There’s no event called “${title}” on your calendar.`);
    if (tool === 'delete_event') return { ...deleteProposal(event), tool };
    const date = args.date === undefined || args.date === '' ? '' : checkDate(args.date, now);
    const time = args.time === undefined || args.time === '' ? '' : checkTime(args.time);
    if (date === null || time === null) return refuse(tool, 'That isn’t a real day and time.');
    if (!date && !time) return refuse(tool, 'Nothing to change.');
    const moved = moveProposal(event, [date, time && `at ${time}`].filter(Boolean).join(' '), now, { exact: true });
    return moved ? { ...moved, tool } : refuse(tool, 'That isn’t a real day and time.');
  }
  if (tool === 'study_plan') {
    // A plan you can edit before saving: each session can be unticked or changed.
    const list = Array.isArray(args.sessions) ? args.sessions.slice(0, 8) : [];
    const sessions = list.map(item => ({ title: clean(item?.title, 60), date: checkDate(item?.date, now), time: checkTime(item?.time), minutes: Math.min(120, Math.max(5, Math.round(Number(item?.minutes) || 25))) }))
      .filter(item => item.title && item.date && item.time !== null);
    if (!sessions.length) return refuse(tool, 'The study plan had no sessions with real dates.');
    const name = clean(args.name, 60) || 'Study plan';
    return {
      kind: 'plan', tool, href: 'calendar.html', name, sessions,
      summary: `${name}: ${sessions.length} session${sessions.length === 1 ? '' : 's'}. Untick or edit any before saving.`, confirm: 'Save to calendar',
      apply(edited = sessions) {
        const chosen = edited.filter(item => item.keep !== false && item.title && item.date);
        chosen.forEach(item => addCalendarEvent({ title: item.title, date: item.date, time: item.time || '', minutes: item.minutes, type: 'focus', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: Boolean(item.time), remindedFor: '', source: 'meridian' }));
        return chosen.length ? `Saved ${chosen.length} study session${chosen.length === 1 ? '' : 's'} to your calendar.` : 'Nothing was saved: every session was unticked.';
      }
    };
  }
  if (tool === 'log_workout') {
    const title = clean(args.title, 60) || 'Workout';
    const minutes = Math.round(Number(args.minutes));
    if (!(minutes >= 1 && minutes <= 300)) return refuse(tool, 'The workout needs minutes between 1 and 300.');
    return { kind: 'workout', tool, href: 'workouts.html#history', summary: `Log “${title}”, ${minutes} minutes, for today.`, confirm: 'Log workout', apply() { recordWorkout(title, minutes); return `Logged “${title}” (${minutes} min). Fitness counts for today.`; } };
  }
  if (tool === 'open_page') {
    const page = PAGES[clean(args.page, 20).toLowerCase()];
    if (!page) return refuse(tool, 'That page doesn’t exist.');
    return { kind: 'show', tool, text: '', links: [{ label: `Open ${page[1]}`, href: page[0] }] };
  }
  return refuse(tool, 'Unknown action.');
}

// ---------- Preference learning ----------
const ASKS = { short: /\b(shorter|too long|tl;?dr|briefer|less text|summari[sz]e)\b/i, simple: /\b(simpler|simple words|too complicated|explain like|eli5|easier words|less technical)\b/i, detailed: /\b(more detail|go deeper|longer|elaborate|more examples|step[- ]by[- ]step)\b/i };
/** Two or more similar asks in your recent messages → suggest a style ("short", "simple", "detailed"). Never changes it by itself. */
export function styleSuggestion(history, current = 'balanced') {
  const recent = history.filter(item => item.role === 'user').slice(-8).map(item => item.text);
  for (const [style, pattern] of Object.entries(ASKS)) {
    if (style === current) continue;
    if (recent.filter(text => pattern.test(text)).length >= 2) return style;
  }
  return null;
}

// ---------- Long chats ----------
/** A compact note of what came before the messages that are sent: earlier questions and what was done. */
export function earlierSummary(history, sentCount) {
  const older = history.slice(0, Math.max(0, history.length - sentCount));
  if (!older.length) return '';
  const asked = older.filter(item => item.role === 'user').slice(-6).map(item => clean(item.text, 70));
  const done = older.filter(item => item.proposal?.status === 'done').slice(-4).map(item => clean(item.proposal.result || item.proposal.summary, 80));
  return [asked.length && `Earlier they asked about: ${asked.join('; ')}`, done.length && `Already done in this chat: ${done.join('; ')}`].filter(Boolean).join('. ');
}

// ---------- Context: only what this message needs ----------
const words = text => new Set(String(text).toLowerCase().match(/[a-z0-9]{4,}/g) || []);
/** The remembered facts most related to the message (by shared words), newest first on ties. */
export function relevantFacts(facts, message, limit = 6) {
  const asked = words(message);
  return facts.map((text, index) => ({ text, index, score: [...words(text)].filter(word => asked.has(word)).length }))
    .sort((a, b) => b.score - a.score || b.index - a.index).slice(0, limit).map(item => item.text);
}

// ---------- How your things connect ----------
/** Links each open goal to the habits, classes and calendar items that serve it, e.g.
 *  "Become an electrical engineer ← habits: Physics 20 min; classes: Physics (test 2027-01-12)". */
export function connections(state = getState(), now = new Date()) {
  const access = state.appPrefs.aiAccess || {};
  if (access.goals === false) return [];
  const today = getDayKey(now);
  const stop = new Set(['learn', 'learning', 'become', 'better', 'every', 'study', 'with', 'more', 'about', 'from', 'this', 'that', 'your', 'start', 'daily']);
  const terms = text => [...words(text)].filter(word => !stop.has(word));
  const touches = (a, b) => { const set = new Set(terms(b)); return terms(a).some(word => set.has(word) || [...set].some(other => other.length > 4 && (other.startsWith(word) || word.startsWith(other)))); };
  const habits = (state.habitDefinitions || []).filter(habit => !habit.archived);
  const classes = access.study === false ? [] : Object.entries(state.studyExams || {}).filter(([, date]) => date >= today);
  const events = access.calendar === false ? [] : (state.calendarEvents || []).filter(event => event.date >= today).slice(0, 40);
  return (state.goals || []).filter(goal => !goal.done).slice(0, 6).map(goal => {
    const linked = habits.filter(habit => habit.schedule?.goal === goal.id || touches(habit.title, goal.title)).slice(0, 3).map(habit => habit.title);
    const studies = classes.filter(([name]) => touches(name, goal.title)).slice(0, 2).map(([name, date]) => `${name} (test ${date})`);
    const planned = events.filter(event => touches(event.title, goal.title)).slice(0, 2).map(event => `${event.title} ${event.date}`);
    const parts = [linked.length && `habits: ${linked.join(', ')}`, studies.length && `classes: ${studies.join(', ')}`, planned.length && `planned: ${planned.join(', ')}`].filter(Boolean);
    return parts.length ? `${goal.title} ← ${parts.join('; ')}` : '';
  }).filter(Boolean);
}
