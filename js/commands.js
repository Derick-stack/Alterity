// Natural-language commands for Meridian. "Create a physics study session for tomorrow at 4pm",
// "Add learning electrical circuits to my goals", "Show me the goals I haven't finished",
// "Add a habit: read 10 pages". These are understood on this device (no AI, nothing sent anywhere),
// and nothing changes until you review the proposal and tap to confirm.
import { addCalendarEvent, getDayKey, getState, logHabit, update, updateCalendarEvent } from './store.js';
import { readWhen } from './study-plan.js';
import { isCrisis } from './crisis.js';
import { ensureEventPush } from './push.js';

// The confirm tap is a user gesture, so this is a fair moment to ask for notifications.
function allowReminders() {
  try {
    if (typeof Notification === 'undefined') return;
    const after = () => { if (Notification.permission === 'granted') void ensureEventPush(); };
    if (Notification.permission === 'default') Notification.requestPermission().then(after, () => {}); else after();
  } catch { /* no notifications here: in-app reminders still work */ }
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const key = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const tidy = text => text.trim().replace(/^["“']|["”'.!?]+$/g, '').replace(/\s+/g, ' ');
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const nice = (dateKey, time) => {
  const date = new Date(`${dateKey}T${time || '12:00'}`);
  const day = date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return time ? `${day} at ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : day;
};

/** "today", "tomorrow", "friday", "January 12", "the 12th" → yyyy-mm-dd (or null). Same reader as the Calendar's quick add. */
export function parseDay(text, now = new Date()) {
  const { date } = readWhen(text, now);
  if (!date) return null;
  // "Wednesday" said on a Wednesday means next week (the Calendar's box keeps today, where you can see it).
  const named = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(text);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (named && !/\bthis\b|\btoday\b|\bevery\b/i.test(text) && date.getTime() === todayStart.getTime()) return key(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7));
  return key(date);
}

/** "at 4", "at 4pm", "16:30", "tonight at 8" → "HH:MM" (or ''). Bare 1–7 is afternoon; with "tonight", evening. */
export function parseTime(text, now = new Date()) {
  return readWhen(text, now).time;
}

// ---------- Changing calendar events: "move chem to 5", "push dentist to Friday", "delete chem test" ----------
const words = text => new Set(String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(word => word.length > 1 && !['the', 'my', 'a', 'an', 'study', 'session'].includes(word)));
/** The calendar event someone means by a name ("chem"), soonest upcoming first; on a named day if given. */
export function findEvent(name, state = getState(), now = new Date(), onDate = '') {
  const wanted = String(name || '').toLowerCase().trim();
  if (wanted.length < 2) return null;
  const today = key(now);
  const want = words(wanted);
  const score = event => {
    const title = String(event.title || '').toLowerCase();
    if (title === wanted) return 3;
    if (title.startsWith(wanted) || title.includes(wanted)) return 2;
    const have = words(title);
    return want.size && [...want].every(word => [...have].some(other => other.startsWith(word))) ? 1 : 0;
  };
  const ranked = (state.calendarEvents || []).map(event => ({ event, score: score(event) })).filter(item => item.score && (!onDate || item.event.date === onDate || (item.event.recurrence?.frequency && item.event.recurrence.frequency !== 'none')));
  if (!ranked.length) return null;
  const upcoming = ranked.filter(item => item.event.date >= today);
  const pool = upcoming.length ? upcoming : ranked;
  pool.sort((a, b) => b.score - a.score || (upcoming.length ? `${a.event.date}${a.event.time}`.localeCompare(`${b.event.date}${b.event.time}`) : `${b.event.date}`.localeCompare(`${a.event.date}`)));
  return pool[0].event;
}
const repeats = event => event.recurrence?.frequency && event.recurrence.frequency !== 'none';
/** A proposal to move an event to a new day and/or time ("to 5", "to friday", "to tomorrow at 4pm"). */
export function moveProposal(event, target, now = new Date(), { exact = false } = {}) {
  const phrase = String(target || '').trim().replace(/^(?:to|until|till|for)\s+/i, '');
  const spoken = /^\d{1,2}(?::\d{2})?$/.test(phrase) ? `at ${phrase}` : phrase;
  const when = readWhen(spoken, now);
  let time = when.time;
  // "Move chem to 5" / "to 4:30" with no am or pm: keep it in the afternoon if the event already is
  // (or for 1–7, which nobody means as morning).
  const hour = Number(time.slice(0, 2));
  if (time && !exact && !/\b(am|pm|a\.m\.|p\.m\.|noon|midnight|morning)\b/i.test(phrase) && hour < 12 && (hour < 8 || Number(String(event.time || '00').slice(0, 2)) >= 12)) time = `${String(hour + 12).padStart(2, '0')}:${time.slice(3)}`;
  const date = when.date ? key(when.date) : event.date;
  if (!when.date && !time) return null;
  if (date === event.date && (time || event.time) === event.time) return { kind: 'show', text: `“${event.title}” is already on ${nice(event.date, event.time)}.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  const next = { date, time: time || event.time || '' };
  return {
    kind: 'event-move', href: 'calendar.html',
    summary: `Move “${event.title}” from ${nice(event.date, event.time)} to ${nice(next.date, next.time)}${repeats(event) ? ' (it repeats, so every repeat moves)' : ''}.`,
    confirm: 'Move it',
    apply() {
      const before = { date: event.date, time: event.time };
      updateCalendarEvent(event.id, { ...next, remindedFor: '' });
      return { text: `Moved “${event.title}” to ${nice(next.date, next.time)}.`, undo: () => updateCalendarEvent(event.id, before) };
    }
  };
}
/** A proposal to delete an event. */
export function deleteProposal(event) {
  return {
    kind: 'event-delete', href: 'calendar.html',
    summary: `Delete “${event.title}” on ${nice(event.date, event.time)}${repeats(event) ? ' (it repeats: every repeat is deleted)' : ''}.`,
    confirm: 'Delete it',
    apply() {
      const saved = getState().calendarEvents.find(item => item.id === event.id);
      update(state => { state.calendarEvents = state.calendarEvents.filter(item => item.id !== event.id); });
      return { text: `Deleted “${event.title}”.`, undo: () => { if (saved) update(state => { state.calendarEvents.unshift(saved); }); } };
    }
  };
}

const unfinishedGoals = (state = getState()) => (state.goals || []).filter(goal => !goal.done);

/**
 * Reads a message and, if it is a command, returns a proposal:
 * { kind, summary, confirm: label, apply(): string } for changes, or { kind: 'show', text, links } for lists.
 * Returns null for anything else (Meridian then answers normally).
 */
export function parseCommand(input, now = new Date()) {
  // Phone keyboards type curly quotes (haven’t); treat them like straight ones.
  const text = input.trim().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
  const lower = text.toLowerCase();
  // Never turn a cry for help into a goal or an event (the chat answers these first anyway).
  if (isCrisis(text)) return null;

  // Show unfinished goals / projects.
  if (/^(show|list|what are|which are|see)\b.*\b(goals?|projects?)\b/.test(lower) && /(haven'?t|not|un)\s*(yet\s*)?(finish|done|complete)|open|left|unfinished|incomplete|in progress|remaining|all/.test(lower)) {
    const goals = unfinishedGoals();
    return {
      kind: 'show',
      text: goals.length
        ? `Not finished yet (${goals.length}):\n${goals.slice(0, 10).map(goal => `• ${goal.title}${goal.dueDate ? ` · due ${nice(goal.dueDate)}` : ''}${goal.steps?.length ? ` · ${goal.steps.filter(step => step.done).length}/${goal.steps.length} steps` : ''}`).join('\n')}${goals.length > 10 ? `\n…and ${goals.length - 10} more.` : ''}`
        : 'Every goal is finished (or you haven’t added one yet). Want to add one? Try “Add learning electrical circuits to my goals”.',
      links: [{ label: 'Open goals', href: 'future.html' }]
    };
  }

  // Move an event: "move chem to 5", "reschedule the dentist to Friday at 3pm", "push youth group to next week".
  const move = /^(?:please\s+|can you\s+)?(?:move|reschedule|push|shift|bump|change)\s+(?:my\s+|the\s+)?(.+?)\s+(?:to|until|till)\s+(.+?)\??$/i.exec(text);
  if (move) {
    const named = readWhen(move[1], now);
    const event = findEvent(tidy(named.rest), getState(), now, named.date ? key(named.date) : '');
    if (event) return moveProposal(event, move[2], now) || { kind: 'show', text: `When should “${event.title}” move to? Try “move ${tidy(named.rest)} to Friday at 5”.`, links: [] };
  }
  // Delete an event: "delete chem test", "cancel the dentist on friday", "remove youth group from my calendar".
  const remove = /^(?:please\s+|can you\s+)?(?:delete|cancel|remove|clear|take off)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:from|off|on)\s+(?:my\s+|the\s+)?calendar)?\??$/i.exec(text);
  if (remove && !/\b(goal|habit|note|account|chat|history|everything|all)\b/i.test(remove[1])) {
    const named = readWhen(remove[1], now);
    const event = findEvent(tidy(named.rest), getState(), now, named.date ? key(named.date) : '');
    if (event) return deleteProposal(event);
  }

  // Study session.
  const study = /^(?:please\s+)?(?:create|schedule|plan|add|make|set up|book)\s+(?:me\s+)?(?:a|an)?\s*(.*?)\s*study (?:session|block|time)\b(.*)$/i.exec(text)
    || /^(?:please\s+)?(?:create|schedule|plan|add|make|book)\s+(?:a|an)?\s*study (?:session|block)\s+(?:for|on)\s+([a-z][\w &-]*?)(\s+(?:today|tomorrow|tonight|on|at|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday).*)?$/i.exec(text);
  if (study) {
    const subject = capital(tidy(study[1] || '').replace(/^(for|on)\s+/i, '')) || 'Study';
    const rest = study[2] || '';
    const date = parseDay(rest, now) || parseDay(text, now) || key(now);
    const time = parseTime(rest, now) || getState().studyPrefs?.time || '16:00';
    const minutes = Number(/(\d{2,3})\s*(?:min|minutes?)\b/i.exec(text)?.[1]) || 0;
    const title = `${subject === 'Study' ? 'Study' : `${subject} study`}${minutes ? ` (${minutes} min)` : ''}`;
    return {
      kind: 'event',
      summary: `Add “${title}” to your calendar on ${nice(date, time)}.`,
      confirm: 'Add to calendar',
      href: 'calendar.html',
      apply() {
        addCalendarEvent({ title, date, time, type: 'focus', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '', source: 'meridian' });
        return `Added “${title}” on ${nice(date, time)}.`;
      }
    };
  }

  // Add a goal.
  const goal = /^(?:please\s+)?(?:add|put|set|make)\s+(.+?)\s+(?:to|as|on)\s+(?:my\s+)?(?:goals?|goal list|projects?)\b(.*)$/i.exec(text)
    || /^(?:new goal|add (?:a )?goal|goal|add to (?:my )?goals?)\s*[:\-–]?\s+(.+?)(\s+by\s+.+)?$/i.exec(text);
  if (goal) {
    const title = capital(tidy(goal[1]));
    const by = goal[2] ? /by\s+(.+)$/i.exec(goal[2])?.[1] : '';
    const dueDate = by ? parseDay(by, now) || '' : '';
    if (!title) return null;
    return {
      kind: 'goal',
      summary: `Add the goal “${title}”${dueDate ? `, due ${nice(dueDate)}` : ''}. You can add steps on the Future page.`,
      confirm: 'Add goal',
      href: 'future.html',
      apply() {
        update(state => state.goals.push({ id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate, target: 0, unit: '', log: [], steps: [], source: 'meridian' }));
        return `Added “${title}” to your goals.`;
      }
    };
  }

  // Add a habit.
  const habit = /^(?:please\s+)?(?:add|create|start|new)\s+(?:a\s+)?(?:daily\s+)?habit\s*(?:of|to|called|:|-|–)?\s+(.+)$/i.exec(text);
  if (habit) {
    const title = capital(tidy(habit[1]));
    if (!title) return null;
    return {
      kind: 'habit',
      summary: `Add the daily habit “${title}”. You can change the schedule on Habits.`,
      confirm: 'Add habit',
      href: 'habits.html',
      apply() {
        update(state => state.habitDefinitions.push({ id: `habit-${crypto.randomUUID()}`, title, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: state.habitDefinitions.length }));
        return `Added the habit “${title}”.`;
      }
    };
  }

  // Mark a goal done: "mark build a radio done", "I finished my essay goal".
  const finished = /^(?:mark|set)\s+(.+?)\s+(?:as\s+)?(?:done|finished|complete)$/i.exec(text) || /^i\s+(?:finished|completed|did)\s+(?:my\s+)?(.+?)(?:\s+goal)?$/i.exec(text);
  if (finished) {
    const wanted = tidy(finished[1]).toLowerCase().replace(/^(the|my)\s+/, '').replace(/\s+goal$/, '');
    const goal = unfinishedGoals().find(item => item.title.toLowerCase() === wanted) || unfinishedGoals().find(item => item.title.toLowerCase().includes(wanted) && wanted.length >= 3);
    if (goal) return {
      kind: 'goal-done',
      summary: `Mark the goal “${goal.title}” as finished.`,
      confirm: 'Mark finished',
      href: 'future.html',
      apply() {
        update(state => { const item = state.goals.find(entry => entry.id === goal.id); if (item) { item.done = true; item.doneAt = getDayKey(); } });
        return `Nice work. “${goal.title}” is finished.`;
      }
    };
    // No goal by that name: a habit with that name gets checked off for today instead.
    const habit = (getState().habitDefinitions || []).filter(item => !item.archived).find(item => item.title.toLowerCase() === wanted || (wanted.length >= 4 && item.title.toLowerCase().includes(wanted)) || (item.title.length >= 4 && wanted.includes(item.title.toLowerCase())));
    if (habit) return {
      kind: 'habit-done',
      summary: `Check off your habit “${habit.title}” for today.`,
      confirm: 'Check it off',
      href: 'habits.html',
      apply() { logHabit(habit.id, 'yes'); return `“${habit.title}” is checked off for today.`; }
    };
    // Still worth celebrating, and saying what was looked for, so it never seems ignored.
    if (/^(?:i\s+)?(?:finished|completed)\b/i.test(text) && wanted.length >= 3 && !/^(?:it|that|this|them|everything)$/.test(wanted)) return {
      kind: 'show',
      text: `Nice work finishing ${wanted}! I didn’t find a goal or habit called “${wanted}”, so nothing was changed. Want to track it? Try “Add ${wanted} to my goals”.`,
      links: [{ label: 'Open goals', href: 'future.html' }]
    };
  }

  // "I want to learn guitar", "My goal is to run a 5K by June".
  const want = /^(?:i\s+want\s+to|i'd\s+like\s+to|my\s+(?:new\s+)?goal\s+is\s+to|i\s+wanna)\s+(.+?)(\s+by\s+.+)?$/i.exec(text);
  // Not for questions or talking ("I want to know…", "I want to talk about…"): those go to Meridian.
  if (want && want[1].split(' ').length <= 10 && !/\?/.test(text) && !/^(?:know|understand|ask|talk|chat|vent|say|tell|see|share|figure|get\s+help|quit|give\s+up|die|hurt|kill)\b/i.test(want[1])) {
    const title = capital(tidy(want[1]));
    const dueDate = want[2] ? parseDay(want[2], now) || '' : '';
    return {
      kind: 'goal',
      summary: `Save “${title}” as a goal${dueDate ? `, due ${nice(dueDate)}` : ''}? Then ask me to help plan the first step.`,
      confirm: 'Save as goal',
      href: 'future.html',
      apply() {
        update(state => state.goals.push({ id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate, target: 0, unit: '', log: [], steps: [], source: 'meridian' }));
        return `Saved “${title}” as a goal.`;
      }
    };
  }

  // Reminders: "remind me to call grandma tomorrow at 6", "remind me friday to pay the fee".
  // "Remind me what a mole is" is a question, not a reminder.
  const remind = /^(?:please\s+)?remind\s+me\s+(?:to\s+|about\s+)?(.+)$/i.exec(text);
  if (remind && !/^(?:what|how|why|who|when|where|which|of)\b/i.test(remind[1])) {
    const date = parseDay(remind[1], now) || key(now);
    const time = parseTime(remind[1], now) || (parseDay(remind[1], now) ? '09:00' : '');
    const title = capital(stripWhen(remind[1])) || 'Reminder';
    return {
      kind: 'event',
      summary: `Remind you: “${title}” on ${nice(date, time || '18:00')}${time ? '' : ' (no time given, so 6 pm)'}.`,
      confirm: 'Set reminder',
      href: 'calendar.html',
      apply() {
        addCalendarEvent({ title, date, time: time || '18:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: true, remindedFor: '', source: 'meridian' });
        allowReminders();
        return `Reminder set for ${nice(date, time || '18:00')}. You’ll get a notification, even with Alterity closed if you’re signed in and allowed notifications.`;
      }
    };
  }

  // Any event with a day: "schedule chem for friday", "put dentist on the 12th at 3pm", "add youth group to my calendar tuesday 7pm".
  const event = /^(?:please\s+)?(?:schedule|plan|put|add|block(?:\s+out)?|set)\s+(.+)$/i.exec(text);
  // "Plan my day tomorrow" is asking for help planning: leave it to Meridian.
  if (event && !/^(?:out\s+)?(?:my|the|a)\s+(?:day|week|weekend|morning|evening|night|schedule|time|life|month)\b/i.test(event[1]) && (parseDay(event[1], now) || /\b(?:to|on|in)\s+(?:my\s+)?calendar\b/i.test(event[1]))) {
    const raw = event[1].replace(/\b(?:to|on|in)\s+(?:my\s+)?calendar\b\s*[:\-–]?/i, ' ');
    const date = parseDay(raw, now) || key(now);
    const time = parseTime(raw, now);
    let title = capital(stripWhen(raw));
    if (!title) return null;
    const classes = [...new Set([...(getState().studyNotebooks || []), ...Object.keys(getState().studyExams || {})])].map(name => name.toLowerCase());
    const studyish = classes.includes(title.toLowerCase()) || /\b(study|homework|review|revision|exam prep|reading)\b/i.test(title);
    if (classes.includes(title.toLowerCase())) title = `${title} study`;
    return {
      kind: 'event',
      summary: `Add “${title}” to your calendar on ${nice(date, time)}${time ? '' : ' (all day)'}.`,
      confirm: 'Add to calendar',
      href: 'calendar.html',
      apply() {
        addCalendarEvent({ title, date, time, type: studyish ? 'focus' : 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '', source: 'meridian' });
        return `Added “${title}” on ${nice(date, time)}.`;
      }
    };
  }

  // Shortcuts to the right page.
  if (/^(?:start|begin|open)\s+(?:a\s+)?(?:focus|pomodoro)(?:\s+(?:session|timer))?$/i.test(text)) return { kind: 'show', text: 'Here’s the focus timer. Pick what you’re working on and press Start.', links: [{ label: 'Open the focus timer', href: 'focus.html#timer' }] };
  if (/^(?:log|record|start)\s+(?:a\s+|my\s+|today'?s\s+)?(?:workout|run|lift|gym session)$/i.test(text)) return { kind: 'show', text: 'Open Workouts to start today’s session or log one you did.', links: [{ label: 'Open Workouts', href: 'workouts.html#plan' }] };
  if (/^(?:what'?s|show(?:\s+me)?)\s+(?:on\s+)?(?:my\s+)?(?:calendar|schedule)(?:\s+today|\s+this week)?$/i.test(text)) {
    const today = key(now);
    const soon = (getState().calendarEvents || []).filter(item => item.date >= today).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 6);
    return { kind: 'show', text: soon.length ? `Coming up:\n${soon.map(item => `• ${item.title} · ${nice(item.date, item.time)}`).join('\n')}` : 'Nothing on your calendar yet. Try “Schedule chem for Friday at 4”.', links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  }
  return null;
}

// Removes the "when" words, leaving what the thing is: "call grandma tomorrow at 6" → "call grandma".
function stripWhen(text) {
  return tidy(readWhen(text).rest
    .replace(/\s+/g, ' ')
    .replace(/[,\s]+(?:please|pls|thanks|thank you)\s*[.!]*\s*$/i, '')
    .replace(/\b(?:for|on|at|by)\s*$/i, '')
    .replace(/^(?:a|an|the|my)\s+/i, '')
    .replace(/\s+(?:for|on|at|by)$/i, ''));
}

export const COMMAND_EXAMPLES = ['Create a physics study session for tomorrow at 4pm', 'Add learning electrical circuits to my goals', 'Show me the goals I haven’t finished', 'Add a habit: read 10 pages'];
