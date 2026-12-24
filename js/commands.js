// Natural-language commands for Meridian. "Create a physics study session for tomorrow at 4pm",
// "Add learning electrical circuits to my goals", "Show me the goals I haven't finished",
// "Add a habit: read 10 pages". These are understood on this device (no AI, nothing sent anywhere),
// and nothing changes until you review the proposal and tap to confirm.
import { addCalendarEvent, getDayKey, getState, logHabit, update } from './store.js';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const key = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const tidy = text => text.trim().replace(/^["“']|["”'.!?]+$/g, '').replace(/\s+/g, ' ');
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);
const nice = (dateKey, time) => {
  const date = new Date(`${dateKey}T${time || '12:00'}`);
  const day = date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  return time ? `${day} at ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : day;
};

/** "today", "tomorrow", "friday", "next monday", "on the 12th" → yyyy-mm-dd (or null). */
export function parseDay(text, now = new Date()) {
  const lower = text.toLowerCase();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (/\btoday|tonight\b/.test(lower)) return key(base);
  if (/\btomorrow\b/.test(lower)) { base.setDate(base.getDate() + 1); return key(base); }
  const named = DAYS.findIndex(day => new RegExp(`\\b${day}\\b`).test(lower));
  if (named >= 0) {
    let ahead = (named - base.getDay() + 7) % 7 || 7;
    if (/\bnext\b/.test(lower) && ahead < 7) ahead += 0;
    base.setDate(base.getDate() + ahead);
    return key(base);
  }
  const nth = /\b(?:on the )?(\d{1,2})(?:st|nd|rd|th)\b/.exec(lower);
  if (nth) {
    const day = Number(nth[1]);
    const date = new Date(base.getFullYear(), base.getMonth(), day);
    if (date < base) date.setMonth(date.getMonth() + 1);
    return key(date);
  }
  return null;
}

/** "at 4", "at 4pm", "at 16:30", "7:15 am" → "HH:MM" (or ''). Bare small hours are read as afternoon. */
export function parseTime(text) {
  const match = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\b/i.exec(text.replace(/\b\d{1,2}(st|nd|rd|th)\b/gi, ''));
  if (!match || (!match[2] && !match[3] && !/\bat\s+\d/i.test(text))) return '';
  let hour = Number(match[1]);
  const minutes = match[2] || '00';
  const half = (match[3] || '').toLowerCase().replace(/\./g, '');
  if (hour > 23) return '';
  if (half === 'pm' && hour < 12) hour += 12;
  if (half === 'am' && hour === 12) hour = 0;
  if (!half && hour >= 1 && hour <= 7) hour += 12; // "at 4" means 4 in the afternoon
  return `${String(hour).padStart(2, '0')}:${minutes}`;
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

  // Study session.
  const study = /^(?:please\s+)?(?:create|schedule|plan|add|make|set up|book)\s+(?:me\s+)?(?:a|an)?\s*(.*?)\s*study (?:session|block|time)\b(.*)$/i.exec(text)
    || /^(?:please\s+)?(?:create|schedule|plan|add|make|book)\s+(?:a|an)?\s*study (?:session|block)\s+(?:for|on)\s+([a-z][\w &-]*?)(\s+(?:today|tomorrow|tonight|on|at|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday).*)?$/i.exec(text);
  if (study) {
    const subject = capital(tidy(study[1] || '').replace(/^(for|on)\s+/i, '')) || 'Study';
    const rest = study[2] || '';
    const date = parseDay(rest, now) || parseDay(text, now) || key(now);
    const time = parseTime(rest) || getState().studyPrefs?.time || '16:00';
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
    || /^(?:new goal|add (?:a )?goal|goal)\s*[:\-–]?\s+(.+?)(\s+by\s+.+)?$/i.exec(text);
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
    const time = parseTime(remind[1]) || (parseDay(remind[1], now) ? '09:00' : '');
    const title = capital(stripWhen(remind[1])) || 'Reminder';
    return {
      kind: 'event',
      summary: `Remind you: “${title}” on ${nice(date, time || '18:00')}${time ? '' : ' (no time given, so 6 pm)'}.`,
      confirm: 'Set reminder',
      href: 'calendar.html',
      apply() {
        addCalendarEvent({ title, date, time: time || '18:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: true, remindedFor: '', source: 'meridian' });
        return `Reminder set for ${nice(date, time || '18:00')}. You’ll get it while Alterity is open, or by notification if you allowed them.`;
      }
    };
  }

  // Any event with a day: "schedule chem for friday", "put dentist on the 12th at 3pm", "add youth group to my calendar tuesday 7pm".
  const event = /^(?:please\s+)?(?:schedule|plan|put|add|block(?:\s+out)?|set)\s+(.+)$/i.exec(text);
  // "Plan my day tomorrow" is asking for help planning: leave it to Meridian.
  if (event && !/^(?:out\s+)?(?:my|the|a)\s+(?:day|week|weekend|morning|evening|night|schedule|time|life|month)\b/i.test(event[1]) && (parseDay(event[1], now) || /\b(?:to|on|in)\s+(?:my\s+)?calendar\b/i.test(event[1]))) {
    const raw = event[1].replace(/\b(?:to|on|in)\s+(?:my\s+)?calendar\b/i, '');
    const date = parseDay(raw, now) || key(now);
    const time = parseTime(raw);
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
  return tidy(text
    .replace(/\b(?:on\s+|this\s+|next\s+)?(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, '')
    .replace(/\b(?:on\s+)?the\s+\d{1,2}(?:st|nd|rd|th)\b|\b\d{1,2}(?:st|nd|rd|th)\b/gi, '')
    .replace(/\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)\b|\bat\s+\d{1,2}(?::\d{2})?\b/gi, '')
    .replace(/\b(?:for|on|at)\s*$/i, '')
    .replace(/^(?:a|an|the|my)\s+/i, '')
    .replace(/\s+(?:for|on|at)$/i, ''));
}

export const COMMAND_EXAMPLES = ['Create a physics study session for tomorrow at 4pm', 'Add learning electrical circuits to my goals', 'Show me the goals I haven’t finished', 'Add a habit: read 10 pages'];
