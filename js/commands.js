// Natural-language commands for Meridian. "Create a physics study session for tomorrow at 4pm",
// "Add learning electrical circuits to my goals", "Show me the goals I haven't finished",
// "Add a habit: read 10 pages". These are understood on this device (no AI, nothing sent anywhere),
// and nothing changes until you review the proposal and tap to confirm.
import { addCalendarEvent, getDayKey, getState, update } from './store.js';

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
  return null;
}

export const COMMAND_EXAMPLES = ['Create a physics study session for tomorrow at 4pm', 'Add learning electrical circuits to my goals', 'Show me the goals I haven’t finished', 'Add a habit: read 10 pages'];
