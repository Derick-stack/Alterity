// Natural-language commands for Meridian. "Create a physics study session for tomorrow at 4pm",
// "Add learning electrical circuits to my goals", "Show me the goals I haven't finished",
// "Add a habit: read 10 pages". These are understood on this device (no AI, nothing sent anywhere),
// and nothing changes until you review the proposal and tap to confirm.
import { addCalendarEvent, getDayKey, getState, logHabit, update, updateCalendarEvent } from './store.js';
import { WEIGHTS, parseQuickAdd, readLength, readWhen } from './study-plan.js';
import { addDays, dateKey, dayCodes, fromKey, occursOn, startOfWeek } from './calendar-utils.js';
import { saveQuickEvent } from './quick-event.js';
import { isCrisis } from './crisis.js';
import { safetyReply } from './safety.js';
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
export const nice = (key, time) => {
  const date = new Date(`${key}T${time || '12:00'}`);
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

// ---------- Events, one-time or repeating ----------
export const clock = time => new Date(`2000-01-01T${time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
/** "every day", "every weekday", "every Tuesday and Thursday", "every year on May 3", or '' for something that happens once. */
const ORDINAL = ['last', 'first', 'second', 'third', 'fourth'];
export function howOften(repeat, days = [], date = '', interval = 1, nth = null) {
  if (repeat === 'monthly' && nth?.length) {
    const day = capital(DAYS[dayCodes.indexOf(days[0] || dayCodes[fromKey(date).getDay()])]);
    const which = nth.map(count => ORDINAL[count]);
    return `the ${which.length > 1 ? `${which.slice(0, -1).join(', ')} and ${which.at(-1)}` : which[0]} ${day} of ${interval === 2 ? 'every other month' : interval > 2 ? `every ${interval} months` : 'every month'}`;
  }
  if (interval > 1 && repeat && repeat !== 'none') {
    const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[repeat];
    const on = repeat === 'weekly' ? howOften('weekly', days, date).replace(/^every /, '') : '';
    return interval === 2 ? `every other ${on || unit}` : `every ${interval} ${unit}s${on ? ` on ${on}` : ''}`;
  }
  if (repeat === 'daily') return 'every day';
  if (repeat === 'monthly') { const day = fromKey(date).getDate(); return `every month on the ${day}${[, 'st', 'nd', 'rd'][day % 100 > 10 && day % 100 < 14 ? 0 : day % 10] || 'th'}`; }
  if (repeat === 'yearly') return `every year on ${fromKey(date).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`;
  if (repeat !== 'weekly') return '';
  const codes = days.length ? days : [dayCodes[fromKey(date).getDay()]];
  if (codes.length === 5 && !codes.includes('SA') && !codes.includes('SU')) return 'every weekday';
  const names = codes.map(code => capital(DAYS[dayCodes.indexOf(code)]));
  return `every ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}`;
}
/** The next day an event happens (for one that's over, the day it was). */
export function nextDay(event, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (event.recurrence?.frequency && event.recurrence.frequency !== 'none') for (let ahead = 0; ahead < 400; ahead += 1) { const day = addDays(today, ahead); if (occursOn(event, day)) return dateKey(day); }
  return event.date;
}
const whenOf = (event, now) => { const often = howOften(event.recurrence?.frequency, event.recurrence?.days, event.date, event.recurrence?.interval, event.recurrence?.nth); return often ? `${often}${event.time ? ` at ${clock(event.time)}` : ''}` : `on ${nice(event.date, event.time)}`; };
/** "on Friday, Mar 12 at 8:00 AM", "every Tuesday at 5:00 PM, starting…, until…", "every day from Monday, Jun 14 to Friday, Jun 18" */
/** " for 1 hour 30 minutes", when a length was given. */
export const longFor = ({ minutes, time }) => { const h = Math.floor(minutes / 60); const m = minutes % 60; return time && minutes > 0 ? ` for ${[h && `${h} hour${h === 1 ? '' : 's'}`, m && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' ')}` : ''; };
function whenAll({ repeat, days, date, time, until, interval, nth, minutes = 0 }) {
  const long = longFor({ minutes, time });
  const often = howOften(repeat, days, date, interval, nth); const at = time ? ` at ${clock(time)}${long}` : '';
  if (!often) return `on ${nice(date, time)}${long}`;
  if (repeat === 'daily' && until && !(interval > 1)) return `every day from ${nice(date)} to ${nice(until)}${at}`;
  return `${often}${at}, starting ${nice(date)}${until ? `, until ${nice(until)}` : ''}`;
}
/** Asked for "the first Sunday of every month", which the calendar can't do (js/study-plan.js: `once`): say it's just the next one. */
const justNext = ({ once }) => (once ? ` That’s just the next one: I can’t repeat on the ${once} of every month yet.` : '');
/** "First week of June" is a week: say which day was picked, and that another is fine. */
const pickedDay = ({ vague }) => (vague ? ` That day is my pick for “${vague}”: say “make it Thursday” to change it.` : '');
/** A card to confirm an event read from a sentence: `parsed` is what parseQuickAdd returns. */
export function eventProposal(parsed, { remind = false, ring = false, defaulted = '' } = {}) {
  const when = whenAll(parsed);
  const followable = { parsed, options: { remind, ring } }; // what "make it 7 instead" changes
  const plan = parsed.exam && !remind ? ` It also plans ${WEIGHTS[parsed.weight].offsets.length} study sessions before it.` : '';
  return {
    kind: 'event', confirm: remind ? 'Set reminder' : 'Add to calendar', href: 'calendar.html', followable,
    summary: (remind ? `Remind you: “${parsed.title}” ${when}${defaulted}.` : `Add “${parsed.title}” to your calendar ${when}${parsed.time ? '' : ' (all day)'}.${plan}${ring ? ` I’ll remind you ${parsed.time ? 'when it starts' : 'at 9:00 AM that day'}.` : ''}`) + justNext(parsed) + pickedDay(parsed),
    apply() {
      const undo = saveQuickEvent(parsed, { source: 'meridian', ...(remind || ring ? { reminder: true } : {}), ...(remind ? { type: 'custom' } : {}) });
      if (remind || ring) allowReminders();
      return { eventId: undo.eventId, text: (remind ? `Reminder set: ${when.replace(/^on /, '')}. You’ll get a notification, even with Alterity closed if you’re signed in and allowed notifications.` : `Added “${parsed.title}” ${when}.`) + justNext(parsed), undo };
    }
  };
}

/**
 * "Church tomorrow at 10 and then lunch with grandma at 1": one card for both. Every part needs a day or a time of its own.
 * With no day at all ("soccer at 4 and piano at 6") it's today, when `happens(title)` says it's a thing people schedule.
 */
export function severalEvents(text, now = new Date(), { ring = false, happens = () => false } = {}) {
  if (readWhen(text, now).days.length > 1) return null; // "practice Monday and Wednesday" is one thing on two days
  const parts = text.split(/\s*(?:,\s*(?:and\s+)?(?:then\s+)?|;\s*|\band\s+(?:then|also)\b|\bthen\b|\band\b)\s*/i).filter(Boolean);
  if (parts.length < 2 || parts.length > 5) return null;
  const events = [];
  for (const said of parts) {
    // "…and remind me to call mom at 6": a reminder in the middle of a list is one.
    const nudge = /^(?:remind me|set a reminder)\s+(?:to|about|for)\s+(?=\S)/i.exec(said)?.[0] || '';
    const part = said.slice(nudge.length);
    const when = readWhen(part, now);
    // "Study for it": for the thing before it.
    const own = capital(stripWhen(part.replace(/^(?:(?:i|we)(?:'ve| have)?(?: got)?\s+)(?=\S+)/i, ''))).replace(/\b(for|about) (?:it|that)$/i, (all, word) => (events.length ? `${word} ${events.at(-1).title.charAt(0).toLowerCase()}${events.at(-1).title.slice(1)}` : all));
    const title = !own && events.length ? events.at(-1).title : own; // "practice Friday at 5 and Saturday at 9"
    if ((!when.date && !when.time && when.repeat === 'none') || !/[a-z]{3}/i.test(title) || title.split(' ').length > 7) return null;
    const read = parseQuickAdd(own ? part : `${title} ${part}`, now);
    // "Lunch at 1", after "church tomorrow at 10", is that same day.
    const date = when.repeat !== 'none' ? read.date : when.date ? parseDay(part, now) || read.date : events.at(-1)?.date || (happens(title) ? read.date : '');
    if (!date) return null;
    events.push({ ...read, title, date, ...(nudge ? { remind: true } : {}) });
  }
  return {
    kind: 'events', confirm: `Add all ${events.length}`, href: 'calendar.html',
    summary: `Add to your calendar:\n${events.map(event => `• “${event.title}” ${whenAll(event)}${event.once ? ` (just the next one: I can’t repeat on the ${event.once} of every month yet)` : ''}${event.remind && !ring ? ' (I’ll remind you)' : ''}`).join('\n')}${ring ? '\nI’ll remind you about each.' : ''}`,
    apply() {
      const undos = events.map(event => saveQuickEvent(event, { source: 'meridian', ...(ring || event.remind ? { reminder: true } : {}), ...(event.remind ? { type: 'custom' } : {}) }));
      if (ring || events.some(event => event.remind)) allowReminders();
      return { text: `Added ${events.length} events.`, undo: () => undos.reverse().forEach(undo => undo()) };
    }
  };
}

// ---------- Reminders about something already on the calendar ----------
const NUMBER = { the: 1, a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5 };
/** "remind me about the science fair": its own reminder, rather than a second event with the same name. */
function ringProposal(event, now) {
  const often = howOften(event.recurrence?.frequency, event.recurrence?.days, event.date, event.recurrence?.interval, event.recurrence?.nth);
  const when = often ? `${often} at ${clock(event.time || '09:00')}` : nice(nextDay(event, now), event.time || '09:00');
  if (event.reminder) return { kind: 'show', text: `I’ll already remind you about “${event.title}”: ${when}.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  return {
    kind: 'event-remind', href: 'calendar.html', confirm: 'Set reminder', summary: `Remind you about “${event.title}”: ${when}${event.time ? '' : ' (it’s all day)'}.`,
    apply() { updateCalendarEvent(event.id, { reminder: true, remindedFor: '' }); allowReminders(); return { text: `Reminder on for “${event.title}”.`, undo: () => updateCalendarEvent(event.id, { reminder: false, remindedFor: event.remindedFor || '' }) }; }
  };
}
/** "an hour before my chemistry test", "about practice 30 minutes before" */
function remindBefore(said, now) {
  const first = /^(?:(half an?|the|an?|one|two|three|four|five|\d{1,3})\s+)?(min(?:ute)?|hour|hr|day|night|evening|week)s?\s+before\s+(.+)$/i.exec(said);
  const last = first ? null : /^(?:about\s+|for\s+|of\s+)?(.+?)\s+(half an?|the|an?|one|two|three|four|five|\d{1,3})\s+(min(?:ute)?|hour|hr|day|night|evening|week)s?\s+before(?:hand)?$/i.exec(said);
  // "Remind me before practice to grab water", "remind me to grab water before practice": 30 minutes before.
  const plain = first || last ? null : /^(?:right\s+|just\s+)?before\s+(?:my\s+|the\s+|our\s+)?(.+?)\s+to\s+(.+)$/i.exec(said) || /^(?:to\s+)?(.+?)\s+(?:right\s+|just\s+)?before\s+(?:my\s+|the\s+|our\s+)?(.+)$/i.exec(said);
  if (plain) {
    const [name, todo] = /^(?:right\s+|just\s+)?before\b/i.test(said) ? [plain[1], plain[2]] : [plain[2], plain[1]];
    const event = findEvent(tidy(name), getState(), now);
    if (!event || readWhen(name, now).date) return null;
    return remindBefore(`30 minutes before ${tidy(name)} to ${todo}`, now);
  }
  if (!first && !last) return null;
  const [howMany, unit, name] = first ? [first[1], first[2], first[3]] : [last[2], last[3], last[1]];
  let wanted = tidy(name).replace(/^(?:my|the|our)\s+/i, '');
  let event = findEvent(wanted, getState(), now);
  // "…before my chemistry test to pack a calculator"
  const split = event ? null : /^(.+?)\s+to\s+(.+)$/i.exec(wanted);
  if (split) { wanted = split[1]; event = findEvent(wanted, getState(), now); }
  if (!event) return { kind: 'show', text: `I don’t see “${wanted}” on your calendar. Add it first, like “${capital(wanted)} Friday at 8”, and then I can remind you before it.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  return beforeEvent(event, howMany, unit, now, split ? capital(tidy(split[2])) : '');
}
/** A reminder some time before one event: "an hour before", "the night before". */
function beforeEvent(event, howMany, unit, now, todo = '') {
  const count = /^half/i.test(howMany || '') ? 0.5 : NUMBER[(howMany || 'the').toLowerCase()] || Number(howMany);
  const day = nextDay(event, now);
  const at = new Date(`${day}T${event.time || '09:00'}`);
  let title = event.time ? `${event.title} at ${clock(event.time)}` : `${event.title} is today`;
  if (/^(?:min|h)/i.test(unit)) at.setMinutes(at.getMinutes() - Math.round(count * (/^h/i.test(unit) ? 60 : 1)));
  else {
    const days = count * (/^week/i.test(unit) ? 7 : 1);
    at.setDate(at.getDate() - days);
    at.setHours(days > 1 || /^morning/i.test(unit) ? 9 : /^night/i.test(unit) ? 20 : 18, 0, 0, 0); // the evening before, or the morning when it's further ahead
    title = `${event.title} is ${days === 1 ? 'tomorrow' : `in ${days === 7 ? 'a week' : `${days} days`}`}`;
  }
  if (todo) title = todo;
  if (at <= now) return { kind: 'show', text: `That time has already passed: “${event.title}” is ${nice(day, event.time)}.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  return eventProposal({ title, date: key(at), time: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`, minutes: 0, type: 'custom', repeat: 'none', days: [], exam: false, weight: '' }, { remind: true });
}

const EARLY = new RegExp('[,;\\s]+(?:and\\s+|&\\s+|then\\s+|also\\s+)*(?:(?:can|could|will|would)\\s+(?:you|u)\\s+)?(?:please\\s+|pls\\s+)?remind me\\s+'
  + '(?:(?:(the)\\s+(night|evening|day|morning)|(an?|half an|\\d{1,3}|one|two|three|five|ten|fifteen|thirty)\\s*(hours?|hrs?|min(?:ute)?s?|days?|weeks?))\\s+(?:before(?:\\s*hand)?|earlier|early|ahead)(?:\\s+(?:it|that|it starts))?'
  + '|at\\s+(\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?))(?:\\s+(?:please|pls))?\\s*[.?!]?$', 'i');
const WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
/** "Dentist Tuesday at 4 and remind me an hour before": the event and its early reminder on one card. `read` understands the first half. */
export function withEarlyReminder(said, now, read) {
  const match = EARLY.exec(said);
  const card = match ? read(said.slice(0, match.index).trim()) : null;
  if (card?.kind === 'events') return { ...card, summary: `${card.summary}\nFor an early reminder, add these first, then ask for one at a time, like “remind me an hour before…”.` };
  if (card?.kind !== 'event' || !card.followable?.parsed) return null;
  const word = { five: 5, ten: 10, fifteen: 15, thirty: 30 }[(match[3] || '').toLowerCase()];
  return withEarly(card, match[5] ? { at: match[5] } : { count: word ? String(word) : match[3], unit: match[2] === 'evening' ? 'night' : match[2] || match[4] }, now);
}
/** An event's card with an early reminder on it: { count, unit } before it, or { at: '3pm' } on its day. */
export function withEarly(card, early, now = new Date()) {
  const event = card?.kind === 'event' && card.followable?.parsed;
  if (!event || !early) return card;
  const followable = { ...card.followable, options: { ...card.followable.options, early } }; // "make it 5" moves the reminder too
  const once = { ...event, recurrence: { frequency: 'none', interval: 1, days: [], until: '' } };
  const one = early.at ? sameDay(event, readWhen(`at ${early.at}`, now).time, now) : beforeEvent(once, early.count, early.unit, now);
  if (one.kind !== 'event') return { ...card, followable, summary: `${card.summary} No early reminder: that time has already passed.` };
  // Something weekly (or daily, at a time) is worth a reminder each time, on the day it falls.
  const first = one.followable.parsed;
  const ahead = Math.round((fromKey(event.date) - fromKey(first.date)) / 864e5);
  const each = event.repeat === 'weekly' || (event.repeat === 'daily' && event.time && !ahead);
  const back = day => { const date = fromKey(day); date.setDate(date.getDate() - ahead); return key(date); };
  const ring = each ? eventProposal({ ...first, repeat: event.repeat, interval: event.interval, until: event.until ? back(event.until) : event.until, days: (event.days || []).map(code => WEEK[(WEEK.indexOf(code) - ahead % 7 + 7) % 7]) }, { remind: true }) : one;
  return { ...card, followable, summary: `${card.summary} And I’ll remind you ${ring.summary.replace(/^Remind you: “[^”]*” /, '')}`,
    apply() { const done = card.apply(); const set = ring.apply(); return { ...done, text: `${done.text} Your reminder is set too.`, undo: () => { set.undo?.(); done.undo?.(); } }; } };
}
/** "…and remind me at 3": that time, on the day itself. */
function sameDay(event, time, now) {
  if (!time || new Date(`${event.date}T${time}`) <= now) return { kind: 'show' };
  return eventProposal({ title: event.time ? `${event.title} at ${clock(event.time)}` : `${event.title} is today`, date: event.date, time, minutes: 0, type: 'custom', repeat: 'none', days: [], exam: false, weight: '' }, { remind: true });
}

// ---------- Changing calendar events: "move chem to 5", "push dentist to Friday", "delete chem test" ----------
const words = text => new Set(String(text).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(word => word.length > 1 && !['the', 'my', 'a', 'an', 'study', 'session'].includes(word)));
/** The calendar event someone means by a name ("chem"), soonest upcoming first; on a named day if given. */
export function findEvent(name, state = getState(), now = new Date(), onDate = '') {
  const wanted = String(name || '').toLowerCase().trim();
  if (wanted.length < 2) return null;
  const today = key(now);
  const want = words(wanted);
  const next = event => nextDay(event, now); // a repeating event counts by its next time, not the first
  const score = event => {
    const title = String(event.title || '').toLowerCase();
    if (title === wanted) return 3;
    if (title.startsWith(wanted) || title.includes(wanted)) return 2;
    const have = words(title);
    return want.size && [...want].every(word => [...have].some(other => other.startsWith(word))) ? 1 : 0;
  };
  const ranked = (state.calendarEvents || []).map(event => ({ event, score: score(event) })).filter(item => item.score && (!onDate || item.event.date === onDate || (item.event.recurrence?.frequency && item.event.recurrence.frequency !== 'none')));
  if (!ranked.length) return null;
  const upcoming = ranked.filter(item => next(item.event) >= today);
  const pool = upcoming.length ? upcoming : ranked;
  pool.sort((a, b) => b.score - a.score || (upcoming.length ? `${next(a.event)}${a.event.time}`.localeCompare(`${next(b.event)}${b.event.time}`) : `${b.event.date}`.localeCompare(`${a.event.date}`)));
  return pool[0].event;
}
const repeats = event => event.recurrence?.frequency && event.recurrence.frequency !== 'none';
// A test on the calendar usually has its date in Study too ("Chemistry" on the day of "Chemistry test"): they go together.
const examOf = event => Object.entries(getState().studyExams || {}).find(([name, day]) => day === event.date && String(event.title).toLowerCase().includes(name.toLowerCase()))?.[0];
const setExam = (name, date, weight) => update(state => { if (date) { state.studyExams[name] = date; if (weight) state.studyWeights[name] = weight; } else { delete state.studyExams[name]; delete state.studyWeights[name]; } });
/** A proposal to leave out one day of something that repeats. */
export function skipProposal(event, day) {
  return {
    kind: 'event-skip', href: 'calendar.html', confirm: 'Skip that day',
    summary: `Skip “${event.title}” on ${nice(day, event.time)}. The other days stay.`,
    apply() {
      const before = event.skip || [];
      updateCalendarEvent(event.id, { skip: [...new Set([...before, day])] });
      return { text: `“${event.title}” is off on ${nice(day)}.`, undo: () => updateCalendarEvent(event.id, { skip: before }) };
    }
  };
}
// "…this week only", "just this once", "today only": one day of something that repeats, not all of them.
const ONLY = /(?:^|\s)(?:but\s+)?(?:(?:just|only)\s+(?:for\s+)?(today|tonight|tomorrow)|(?:for\s+)?(today|tonight|tomorrow)\s+only|(?:(?:just|only)\s+)?(?:for\s+)?(?:(this|next)\s+week|this\s+time|this\s+once|one\s+time)(?:'s)?(?:\s+only)?|just\s+once)(?=$|[\s,.!?])/i;
/** Takes those words out: { rest, once, week: 'this' | 'next' | '', day: 'today' | 'tomorrow' | '' }. "To next week" is where it goes, so it stays. */
function justOnce(text) {
  const found = { once: false, week: '', day: '' };
  const rest = String(text || '').replace(ONLY, (all, just, only, week, at) => {
    if (/\b(?:to|until|till)$/i.test(text.slice(0, at))) return all;
    Object.assign(found, { once: true, week: (week || '').toLowerCase(), day: (just || only || '').toLowerCase().replace('tonight', 'today') });
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  return rest ? { ...found, rest } : { rest: String(text || ''), once: false, week: '', day: '' };
}
const midnight = now => new Date(now.getFullYear(), now.getMonth(), now.getDate());
/** The day of a repeating event that's meant by `one` ({ week, day } from justOnce, or a `date`), or null when it isn't on then. */
function whichDay(event, { week, day, date }, now) {
  const today = midnight(now);
  if (date || day) { const only = date ? fromKey(date) : addDays(today, day === 'tomorrow' ? 1 : 0); return occursOn(event, only) ? only : null; }
  const over = event.time && event.time <= `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`; // today's has been
  // "This week" is what's left of it; "next week" is Sunday to Saturday after it; otherwise it's the next one.
  const [first, count] = week === 'next' ? [addDays(startOfWeek(today), 7), 7] : [over ? addDays(today, 1) : today, week === 'this' ? 7 - today.getDay() - (over ? 1 : 0) : 400];
  return Array.from({ length: count }, (_, ahead) => addDays(first, ahead)).find(then => occursOn(event, then)) || null;
}
const openCalendar = [{ label: 'Open calendar', href: 'calendar.html' }];
const DATED = /\b(?:today|tonight|tomorrow|the\s+\d{1,2}|\d{1,2}(?:st|nd|rd|th)|\d{1,2}\/\d{1,2}|in\s+\w+\s+(?:day|week)s?|next\s+(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?\s+\d)/i;
const WEEKDAY = /\b(?:sun|mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur)(?:day)?\b/i;
// "Dentist to Tuesday next week", for something that happens once, is where it goes. "Dentist to 4 next week", when it's on then, says which one.
const goesNextWeek = (event, week, target, now) => week === 'next' && !repeats(event) && (WEEKDAY.test(target) || dateKey(startOfWeek(fromKey(event.date))) !== dateKey(addDays(startOfWeek(midnight(now)), 7)));

/** A proposal to move an event to a new day and/or time ("to 5", "to friday", "to tomorrow at 4pm"). `one`: which day of a repeating one. */
export function moveProposal(event, target, now = new Date(), { exact = false, one = null } = {}) {
  const only = exact ? null : justOnce(target); // "…got moved to 6 this week"
  const said = only?.once && !goesNextWeek(event, only.week, target, now) ? only.rest : target;
  const phrase = String(said || '').trim().replace(/^(?:to|until|till|for)\s+/i, '');
  const weekly = repeats(event) && ['daily', 'weekly'].includes(event.recurrence.frequency);
  if (!exact && /^next\s+week$/i.test(phrase)) {
    if (weekly && !(event.recurrence.interval > 1)) return { kind: 'show', text: `“${event.title}” is ${whenOf(event)}, so it’s already on next week. To leave out this week’s, say “skip ${event.title.toLowerCase()} this week”.`, links: openCalendar };
    if (!repeats(event)) return moveProposal(event, dateKey(addDays(startOfWeek(midnight(now)), 7 + fromKey(event.date).getDay())), now, { exact: true });
  }
  // A weekly thing moved to one date ("to the 20th", "to tomorrow") is moved that once; "to Friday" is every week.
  const single = exact || !repeats(event) ? null : one || (only.once ? only : weekly && DATED.test(phrase) ? { week: '', day: '', date: '' } : null);
  const spoken = /^\d{1,2}(?::\d{2})?$/.test(phrase) ? `at ${phrase}` : phrase;
  const when = readWhen(spoken, now);
  let time = when.time;
  // "Move chem to 5" / "to 4:30" with no am or pm: keep it in the afternoon if the event already is
  // (or for 1–7, which nobody means as morning).
  const hour = Number(time.slice(0, 2));
  if (time && !exact && !/\b(am|pm|a\.m\.|p\.m\.|noon|midnight|morning)\b/i.test(phrase) && hour < 12 && (hour < 8 || Number(String(event.time || '00').slice(0, 2)) >= 12)) time = `${String(hour + 12).padStart(2, '0')}:${time.slice(3)}`;
  if (!when.date && !time) return null;
  if (single) {
    const from = whichDay(event, single, now);
    if (!from) return { kind: 'show', text: `“${event.title}” isn’t on ${single.date ? nice(single.date) : single.day || (single.week ? `${single.week} week${single.week === 'this' ? ' anymore' : ''}` : 'anymore')}. It’s ${whenOf(event)}.`, links: openCalendar };
    let to = when.date || from;
    // "Next week's practice to Thursday" is that week's Thursday, or the first one still to come.
    if (when.date && WEEKDAY.test(phrase) && !DATED.test(phrase)) { to = addDays(startOfWeek(from), to.getDay()); if (to <= midnight(now)) to = addDays(to, 7); }
    return moveOne(event, key(from), { date: key(to), time: time || event.time || '' });
  }
  const date = when.date ? key(when.date) : event.date;
  const there = { kind: 'show', text: `“${event.title}” is already ${whenOf(event)}.`, links: openCalendar };
  if (date === event.date && (time || event.time) === event.time) return there;
  const next = { date, time: time || event.time || '' };
  if (repeats(event) && date !== event.date) {
    const { frequency, days = [] } = event.recurrence;
    // "Move choir to Friday", when choir is on Mondays and Wednesdays: no telling which one is meant.
    if (frequency === 'daily' || days.length > 1) return { kind: 'show', text: `“${event.title}” is ${whenOf(event)}. To change its days, open it on the calendar. For one time only, say which day, like “move ${days.length ? DAYS[dayCodes.indexOf(days[0])].replace(/^./, letter => letter.toUpperCase()) : 'tomorrow'}’s ${event.title.toLowerCase()} to ${fromKey(date).toLocaleDateString('en-US', { weekday: 'long' })}”.`, links: openCalendar };
    // A weekly one goes to the new weekday from its first week on, so the days it already happened stay about right.
    if (frequency === 'weekly') {
      const [from, target] = [fromKey(event.date), fromKey(date)];
      next.date = dateKey(addDays(from, (target.getDay() - from.getDay() + 7) % 7));
      next.recurrence = { ...event.recurrence, days: days.length ? [dayCodes[target.getDay()]] : [] };
    }
  }
  const [was, will] = repeats(event) ? [whenOf(event), whenOf({ ...event, ...next })] : [nice(event.date, event.time), nice(next.date, next.time)];
  if (was === will) return there;
  return {
    kind: 'event-move', href: 'calendar.html',
    summary: `Move “${event.title}” from ${was} to ${will}.${repeats(event) ? ` That changes all of them.${weekly && !exact ? ` (Just one? Add “${event.recurrence.frequency === 'daily' ? 'today' : 'this week'} only”.)` : ''}` : ''}`,
    confirm: 'Move it',
    apply() {
      const before = { date: event.date, time: event.time, recurrence: event.recurrence, remindedFor: event.remindedFor || '' };
      const exam = examOf(event);
      updateCalendarEvent(event.id, { ...next, remindedFor: '' });
      if (exam) setExam(exam, next.date);
      return { text: `Moved “${event.title}” to ${will}.`, undo: () => { updateCalendarEvent(event.id, before); if (exam) setExam(exam, before.date); } };
    }
  };
}
/** One day of a repeating event, on another day or at another time: that day is left out, and a copy takes its place. */
function moveOne(event, day, next) {
  if (next.date === day ? next.time === (event.time || '') : occursOn(event, fromKey(next.date))) return { kind: 'show', text: `“${event.title}” is already on ${nice(next.date, event.time)}.${next.date === day ? '' : ` To leave out ${nice(day)}, delete it from that day on the calendar.`}`, links: openCalendar };
  return {
    kind: 'event-move', href: 'calendar.html', confirm: 'Move it',
    summary: `Move “${event.title}” just this once: from ${nice(day, event.time)} to ${nice(next.date, next.time)}. The other days stay.`,
    apply() {
      const { skip = [], ...own } = getState().calendarEvents.find(item => item.id === event.id) || event;
      const id = `event-${crypto.randomUUID()}`;
      updateCalendarEvent(event.id, { skip: [...new Set([...skip, day])] });
      addCalendarEvent({ ...own, ...next, id, recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, remindedFor: '' });
      return { text: `“${event.title}” is on ${nice(next.date, next.time)}, just this once.`, undo: () => { update(state => { state.calendarEvents = state.calendarEvents.filter(item => item.id !== id); }); updateCalendarEvent(event.id, { skip }); } };
    }
  };
}
/** A proposal to delete an event. */
export function deleteProposal(event) {
  return {
    kind: 'event-delete', href: 'calendar.html',
    summary: `Delete “${event.title}” ${whenOf(event)}${repeats(event) ? ' (all of them)' : ''}.`,
    confirm: 'Delete it',
    apply() {
      const saved = getState().calendarEvents.find(item => item.id === event.id);
      const exam = examOf(event);
      const weight = getState().studyWeights[exam];
      update(state => { state.calendarEvents = state.calendarEvents.filter(item => item.id !== event.id); });
      if (exam) setExam(exam, '');
      return { text: `Deleted “${event.title}”.`, undo: () => { if (saved) update(state => { state.calendarEvents.unshift(saved); }); if (exam) setExam(exam, saved.date, weight); } };
    }
  };
}

// ---------- To-dos ----------
const bare = text => String(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The open to-do someone means by "essay" or "the lab write up", or undefined. */
export function findTask(name, state = getState()) {
  const wanted = bare(name).replace(/^(?:my|the|that) /, '');
  if (wanted.length < 3) return undefined;
  const open = (state.focusTasks || []).filter(task => !task.done);
  return open.find(task => bare(task.title) === wanted) || open.find(task => ` ${bare(task.title)} `.includes(` ${wanted} `));
}
/** A card that checks a to-do off. */
export function checkTask(task) {
  const set = done => update(state => { const item = state.focusTasks.find(entry => entry.id === task.id); if (item) item.done = done; });
  return { kind: 'task-done', confirm: 'Check it off', href: 'focus.html#timer', summary: `Check off “${task.title}” on your to-do list.`, apply() { set(true); return { text: `Done: “${task.title}”. Nice work!`, undo: () => set(false) }; } };
}

/** "Chem quiz got moved to Thursday", "practice is at 5 now", "make youth group start at 7" */
function moved(text, now) {
  // "Practice is at 6 today", "choir is on Thursday this week": when it's on the calendar every week, that's one of them.
  const that = /^(?:my\s+|the\s+|our\s+)?(.+?)\s+(?:is|starts|will be)\s+((?:at|on)\s+.+?)\s+(?:(this\s+week)|(today|tonight|tomorrow))(?:\s+only)?[.!]?$/i.exec(text);
  const weekly = that && findEvent(tidy(that[1]), getState(), now);
  if (weekly && repeats(weekly)) {
    const one = { week: that[3] ? 'this' : '', day: (that[4] || '').toLowerCase().replace('tonight', 'today'), date: '' };
    if (one.week || whichDay(weekly, one, now)) return moveProposal(weekly, that[2], now, { one });
  }
  const changed = /^(?:my\s+|the\s+|our\s+)?(.+?)\s+(?:(?:is|was|got|has been|gets?)\s+(?:being\s+)?)?(?:moved|changed|pushed|rescheduled|switched|postponed)(?:\s+(?:back|up))?\s+(?:to|until|till)\s+(.+?)[.!]?$/i.exec(text);
  const nowAt = /^(?:my\s+|the\s+|our\s+)?(.+?)\s+(?:is|starts|will be)\s+(?:now\s+)?((?:at|on)\s+.+?)(?:\s+(?:now|instead))+[.!]?$/i.exec(text) || /^(?:my\s+|the\s+|our\s+)?(.+?)\s+(?:is|starts)\s+now\s+((?:at|on)\s+.+?)[.!]?$/i.exec(text);
  const make = /^(?:please\s+)?(?:make|set)\s+(?:my\s+|the\s+)?(.+?)\s+(?:start\s+|be\s+)?((?:at|on|to|for)\s+.+?)[.!]?$/i.exec(text);
  const match = changed || nowAt || make;
  if (!match || /^(?:i|we|he|she|they|you|it|that|this)\b/i.test(match[1])) return null;
  const event = findEvent(tidy(match[1]), getState(), now);
  if (event) return moveProposal(event, match[2], now);
  if (!changed) return null;
  const read = parseQuickAdd(`${match[1]} ${/^\d/.test(match[2]) ? 'at ' : ''}${match[2]}`, now);
  return read && readWhen(match[2], now).date ? eventProposal({ ...read, date: parseDay(match[2], now) || read.date }) : null;
}

// A second net under the crisis check (js/crisis.js): things people say in a roundabout way when they may not be safe.
// They get the same caring reply, and are never turned into a goal, an event or a joke.
const HEAVY = [
  /\b(?:what(?:'?s| is) the|no|see the|see any) point (?:of|in|to) (?:living|life|being (?:alive|here)|going on|any of it|anything)\b/, /\b(?:nobody|no ?one|none of you|everyone|they|people) (?:would|will|wouldn'?t|won'?t) (?:even )?(?:care|notice|miss me|be better off)\b.*\b(?:gone|dead|died|disappeared|left|without me|here)\b/, /\bbetter off without me\b/,
  /\b(?:want|wish|wanna|like) (?:to |i could )?(?:just )?(?:disappear|vanish|stop existing|not exist|never wake up)\b/, /\bdisappear forever\b/, /\b(?:don'?t|do not) (?:want|wanna) (?:to )?wake up(?: (?:anymore|any more|again|tomorrow|ever))?\s*[.!]*$/, /\b(?:tired|sick) of (?:living|life|being alive|existing)\b/, /\bhate (?:my life|myself|being alive)\b/, /\bcan'?t (?:do|take) (?:this|it) any ?more\b/, /\bgive up on life\b/, /\bdid something (?:really |so )?(?:bad|stupid|terrible|awful|dumb|wrong|horrible) to myself\b/
];
export const mayNeedHelp = text => { const said = String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'"); return HEAVY.some(pattern => pattern.test(said)); };

// "I want to be skinny", "I want to eat less": never saved as a goal to chase. ("Eat less sugar" is fine.)
const BODY_WISH = /\b(?:skinn(?:y|ier|iest)|thin(?:ner)?|size (?:0|zero)|thigh gap)\b|\b(?:stop|quit) eating(?: so much| food)?\s*$|\beat (?:way |a lot |much )?less\s*$|\bskip(?:ping)? (?:meals|breakfast|lunch|dinner)\b/i;

const unfinishedGoals = (state = getState()) => (state.goals || []).filter(goal => !goal.done);

// "Plan my day", "schedule my Saturday": asking for a plan, not adding something called "My".
const WHOLE_DAY = /^(?:out\s+)?(?:my|the|a)\s+(?:(?:whole|entire|next)\s+)?(?:day|week|weekend|morning|afternoon|evening|night|schedule|time|life|month|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day(?!\s+(?:night|morning|evening|afternoon)?\s*[a-z]+))\b/i;
/** "3 study sessions this week": the AI can place them; by itself the app adds one at a time. */
export const manySessions = text => /^(?:please\s+)?(?:schedule|plan|add|make|create|book|set up|put)\b/i.test(text) && /\bstud(?:y|ying)\b/i.test(text) && /\b(?:\d{1,2}|two|three|four|five|six|some|a few|several|a couple(?: of)?)\s+(?:[\w']+\s+){0,3}?(?:sessions|blocks)\b/i.test(text);

// Slips that aren't words of their own, so they're safe to put right anywhere.
const SLIPS = { tst: 'test', tets: 'test', tset: 'test', quizz: 'quiz', qiuz: 'quiz', exma: 'exam', wendsday: 'wednesday', wensday: 'wednesday', wendesday: 'wednesday', thrusday: 'thursday', tusday: 'tuesday', teusday: 'tuesday', saterday: 'saturday' };
const REMIND_TOO = /[,\s]+(?:and|&|then|also)\s+(?:also\s+)?remind me(?:\s+(?:about it|of it|too|then|when it starts))?[.!]?$/i;
/** Something new in one of the app's lists, with an undo that takes out just that. */
const addTo = (list, item) => { update(state => { state[list].push(item); }); return () => update(state => { state[list] = state[list].filter(entry => entry.id !== item.id); }); };

/**
 * Reads a message and, if it is a command, returns a proposal:
 * { kind, summary, confirm: label, apply(): string or { text, undo } } for changes, or { kind: 'show', text, links } for lists.
 * Returns null for anything else (Meridian then answers normally).
 */
export function parseCommand(input, now = new Date()) {
  const paired = withEarlyReminder(String(input).trim(), now, first => parseCommand(first, now));
  if (paired) return paired;
  // Phone keyboards type curly quotes (haven’t); treat them like straight ones.
  const typed = input.trim().replace(/[^\S\n]+/g, ' ').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[A-Za-z]{3,10}/g, word => SLIPS[word.toLowerCase()] || word);
  // "Don't let me forget to…" and "text grandma at 5" (which the app can't do itself) are reminders.
  const asked = typed
    // "Set a reminder for 8 tonight to text Jess" → "remind me to text Jess 8 tonight"; "remind me 2 call grandpa".
    .replace(/^(?:please\s+)?(?:set|make|add)\s+(?:me\s+)?(?:a|an)\s+reminder\s+(?:for|at)\s+(.+?)\s+to\s+(.+)$/i, (all, when, what) => `remind me to ${what} ${/^\d/.test(when) ? `at ${when}` : when}`)
    .replace(/^(remind me)\s+2\s+(?=[a-z])/i, '$1 to ')
    .replace(/^(?:please\s+)?(?:add|make|create|set)\s+(?:me\s+)?(?:a|another)\s+reminder\s+(to|for|about|that)\s+/i, (all, word) => `remind me ${/^(?:for|that)$/i.test(word) ? 'about' : word} `)
    .replace(/^(?:please\s+)?(?:ping|notify|alert|nudge|buzz)\s+me\s+/i, 'remind me ')
    // "I'm done with the project" says the same as "I finished the project".
    .replace(/^(?:(?:i'm|im|i am)\s+)?(?:all\s+)?(?:done|finished)\s+(?:with\s+)(?=\S)/i, 'I finished ')
    .replace(/^(?:please\s+)?(?:don'?t let me forget|i (?:need|have) to remember|make sure i remember|help me remember)\s+/i, 'remind me ')
    .replace(/^(?:please\s+)?((?:text|call|email|message|facetime)\s+(?!me\b|it\b|of\b|for\b|him\b.*\band\b)[\w' .]+|send\s+(?:an?\s+)?(?:text|email|message)\s+to\s+[\w' .]+)$/i, (all, what) => { const { date, time, repeat } = readWhen(what, now); return date || time || repeat !== 'none' ? `remind me to ${what}` : all; });
  // "Add tryouts Friday at 3 and remind me"
  const ring = !/^(?:please\s+)?remind\b/i.test(asked) && REMIND_TOO.test(asked);
  const text = ring ? asked.replace(REMIND_TOO, '') : asked;
  const lower = text.toLowerCase();
  // Never turn a cry for help into a goal or an event (the chat answers these first anyway).
  if (isCrisis(text) || mayNeedHelp(text) || safetyReply(text)) return null;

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
  const once = justOnce(text);
  for (const [said, which] of once.once ? [[once.rest, once], [text, null]] : [[text, null]]) {
    const move = /^(?:please\s+|can you\s+)?(?:move|reschedule|push|shift|bump|change)\s+(?:my\s+|the\s+)?(.+?)\s+(?:to|until|till)\s+(.+?)\??$/i.exec(said);
    if (!move) continue;
    const named = readWhen(move[1].replace(/\b(\w+day|tonight|tomorrow)'s\b/gi, '$1'), now);
    const event = findEvent(tidy(named.rest), getState(), now, named.date ? key(named.date) : '');
    if (!event || goesNextWeek(event, which?.week, move[2], now)) continue;
    // "Friday's practice", "practice on Friday" is that one; so is "Friday practice" when it's on other days too.
    const day = named.date && (/\b(?:\w+day|tonight|tomorrow)'s\b|\bon\s|\b(?:today|tonight|tomorrow)\b/i.test(move[1]) || event.recurrence?.days?.length > 1) ? key(named.date) : '';
    return moveProposal(event, move[2], now, { one: which || day ? { week: '', day: '', ...which, date: day } : null }) || { kind: 'show', text: `When should “${event.title}” move to? Try “move ${tidy(named.rest)} to Friday at 5”.`, links: [] };
  }
  const shifted = moved(text, now);
  if (shifted) return shifted;
  // One day off: "cancel youth group this week", "no practice friday". Then deleting: "delete chem test", "cancel the dentist".
  const away = /^(?:please\s+|can you\s+)?take\s+(?!(?:an?|the|some|this|next)\s+(?:day|week|time|morning|night)|(?:sun|mon|tues|wednes|thurs|fri|satur)day\b|today\b|tomorrow\b)(?:my\s+|the\s+)?(.+?)\s+off(?:\s+(?:of\s+)?(?:my\s+|the\s+)?calendar)?(?=\s|$)(.*)$/i.exec(text); // "take the science fair off my calendar"
  // "Practice got cancelled today": the same as cancelling it, for the next time when it repeats.
  const called = /^(?:my\s+|the\s+|our\s+)?(?!(?:i|we|he|she|they|you|it|that|this|who|what)\b)(.+?)(?:\s+(?:got|gets|was|is|has been)|'s)\s+(?:cancell?ed|called off)(?!\s+(?:on|by|because|due|my|your)\b)(?:\s+(.+?))?[.!]?$/i.exec(text);
  const off = called ? [text, 'cancel', `${called[1]} ${called[2] || ''}`.trim()] : away ? [text, 'remove', `${away[1]}${away[2]}`] : /^(?:please\s+|can you\s+)?(?:(delete|cancel|remove|clear|take off|skip)|no)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:from|off|on)\s+(?:my\s+|the\s+)?calendar)?\??$/i.exec(text);
  if (off && !/\b(goal|habit|note|account|chat|history|everything|all)\b/i.test(off[2])) {
    const week = /\b(this|next)\s+week\b/i.exec(off[2]);
    const named = readWhen(week ? off[2].replace(week[0], ' ') : off[2], now);
    const event = findEvent(tidy(named.rest), getState(), now, named.date ? key(named.date) : '') || findEvent(tidy(named.rest).replace(/\s+(?:thing|stuff|event|appointment|appt|one)$/i, ''), getState(), now, named.date ? key(named.date) : '');
    if (called && !event && /^(?:school|class(?:es)?|work)$/i.test(tidy(named.rest)) && named.date) return eventProposal({ ...parseQuickAdd(off[2], now), title: `No ${tidy(named.rest).toLowerCase()}`, date: parseDay(off[2], now), type: 'custom', exam: false }, { ring: false });
    if (event && repeats(event) && (named.date || week || called || /^skip$/i.test(off[1] || ''))) {
      // "This week" is what's left of it; "next week" is Sunday to Saturday after it. "Skip practice" is the next one.
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const [first, count] = named.date ? [named.date, 1] : /^next$/i.test(week?.[1] || '') ? [addDays(startOfWeek(today), 7), 7] : [today, week ? 7 - today.getDay() : 60];
      const day = Array.from({ length: count }, (_, ahead) => addDays(first, ahead)).find(date => occursOn(event, date));
      return day ? skipProposal(event, key(day)) : { kind: 'show', text: `“${event.title}” isn’t on ${named.date ? nice(key(first)) : `${week[1].toLowerCase()} week`}${/^this$/i.test(week?.[1] || '') ? ' anymore' : ''}. It’s ${whenOf(event)}.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
    }
    if (event && off[1] && !/^skip$/i.test(off[1])) return deleteProposal(event);
    // Asked to call off something with a day, and it isn't there: say so.
    if (!event && off[1] && (named.date || week || /\b(?:appointment|practice|game|match|meeting|class|lesson|rehearsal|test|quiz|exam|dentist|doctor|party|church|event|session)\b/i.test(off[2])) && (!away || /\bcalendar\b/i.test(text)) && /^(?:delete|cancel|remove|skip)$/i.test(off[1]) && !/\b(?:work ?out|reminders?)\b/i.test(off[2])) return { kind: 'show', text: `I don’t see “${tidy(named.rest).toLowerCase()}” on your calendar${named.date ? ` on ${nice(key(named.date))}` : ''}.`, links: [{ label: 'Open calendar', href: 'calendar.html' }] };
  }

  // Study session.
  const study = /^(?:please\s+)?(?:create|schedule|plan|add|make|set up|book)\s+(?:me\s+)?(?:a|an)?\s*(.*?)\s*study (?:session|block|time)\b(.*)$/i.exec(text)
    || /^(?:please\s+)?(?:create|schedule|plan|add|make|book)\s+(?:a|an)?\s*study (?:session|block)\s+(?:for|on)\s+([a-z][\w &-]*?)(\s+(?:today|tomorrow|tonight|on|at|this|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday).*)?$/i.exec(text);
  if (study) {
    // "A study session for chemistry on Sunday": the subject can come after.
    const after = study[1] ? null : /^\s*for\s+(?:my\s+)?(?!an?\s+(?:hour|minute)|\d)(.+)$/i.exec(readWhen(study[2] || '', now).rest);
    const subject = capital(tidy(study[1] || after?.[1] || '').replace(/^(for|on)\s+/i, '').replace(/\s+(?:for|on|at)$/i, '')) || 'Study';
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
        const id = `event-${crypto.randomUUID()}`;
        addCalendarEvent({ id, title, date, time, type: 'focus', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: ring, remindedFor: '', source: 'meridian' });
        return { text: `Added “${title}” on ${nice(date, time)}.`, undo: () => update(state => { state.calendarEvents = state.calendarEvents.filter(event => event.id !== id); }) };
      }
    };
  }

  // Add a goal.
  const goal = /^(?:please\s+)?(?:add|put|set|make)\s+(.+?)\s+(?:to|as|on)\s+(?:my\s+)?(?:goals?|goal list|projects?)\b(.*)$/i.exec(text)
    || /^(?:new goal|add (?:a )?goal|goal|add to (?:my )?goals?)\s*[:\-–]?\s+(.+?)(\s+by\s+.+)?$/i.exec(text)
    // "Set a goal to run a 5k by April", "my goal is to read more", "make it my goal to sleep earlier"
    || /^(?:please\s+)?(?:i\s+(?:want\s+to\s+|wanna\s+)?)?(?:(?:set|make|create|add|have|start)\s+(?:it\s+)?(?:a|my|myself a)\s+(?:new\s+)?|my\s+(?:new\s+)?|a\s+)goal\s+(?:is\s+|for myself\s+)?(?:to|of)\s+(.+?)(\s+by\s+.+)?[.!]?$/i.exec(text);
  if (goal) {
    const title = capital(tidy(goal[1]).replace(/^to\s+(?=[a-z]{3})/i, ''));
    // "…to my goals for next month", "…by March": next month is until it ends.
    const by = goal[2] ? /\bnext month\b/i.test(goal[2]) ? key(new Date(now.getFullYear(), now.getMonth() + 2, 0)) : /\b(?:by|for|before|in)\s+.+$/i.exec(goal[2])?.[0].replace(/^(?:for|before)\s/i, 'by ') : '';
    const dueDate = by ? parseDay(by, now) || '' : '';
    if (!title) return null;
    return {
      kind: 'goal',
      summary: `Add the goal “${title}”${dueDate ? `, due ${nice(dueDate)}` : ''}. You can add steps on the Goals page.`,
      confirm: 'Add goal',
      href: 'future.html',
      apply() {
        const undo = addTo('goals', { id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate, target: 0, unit: '', log: [], steps: [], source: 'meridian' });
        return { text: `Added “${title}” to your goals.`, undo };
      }
    };
  }

  // Add a habit.
  const habit = /^(?:please\s+)?(?:add|create|start|new)\s+(?:a\s+)?(?:daily\s+)?habit\s*(?:of|to|called|:|-|–)?\s+(.+)$/i.exec(text)
    || /^(?:please\s+)?(?:add|put)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+)?(?:daily\s+)?habits?(?:\s+list)?$/i.exec(text)
    || /^(?:please\s+)?(?:i\s+(?:want|wanna|need)\s+(?:to\s+)?)?make\s+(.+?)\s+(?:an?|my)\s+(?:new\s+|daily\s+|everyday\s+)?habit$/i.exec(text)
    || /^(?:please\s+)?(?:add|track|start|save|put|set)\s+(.+?)\s+as\s+(?:an?\s+|my\s+)?(?:new\s+|daily\s+)?habits?$/i.exec(text)
    || /^(?:please\s+)?(?:i\s+(?:want|wanna|need)\s+(?:to\s+)?)?(?:start|begin|build|create|form|add|make)\s+(?:a\s+|the\s+|another\s+)?(?:new\s+|daily\s+|good\s+)?habit\s+(?:of|to)\s+(.+)$/i.exec(text);
  if (habit) {
    const when = readWhen(habit[1], now);
    const picked = when.repeat === 'weekly' && when.days.length > 0;
    const title = capital(tidy(picked || when.repeat === 'daily' ? stripWhen(habit[1], { keepLength: true }) : habit[1]));
    if (!title) return null;
    const often = picked ? howOften('weekly', when.days) : 'every day';
    const schedule = { type: picked ? 'weekdays' : 'daily', days: picked ? when.days.map(code => dayCodes.indexOf(code)) : [], target: 3 };
    return {
      kind: 'habit',
      summary: picked ? `Add the habit “${title}”, ${often}.` : `Add the daily habit “${title}”. You can change the schedule on Habits.`,
      confirm: 'Add habit',
      href: 'habits.html',
      apply() {
        const undo = addTo('habitDefinitions', { id: `habit-${crypto.randomUUID()}`, title, schedule, archived: false, order: getState().habitDefinitions.length });
        return { text: `Added the habit “${title}”.`, undo };
      }
    };
  }

  // Mark a goal done: "mark build a radio done", "I finished my essay goal".
  const finished = /^(?:mark|set)\s+(.+?)\s+(?:as\s+)?(?:done|finished|complete)$/i.exec(text) || /^i\s+(?:finished|completed|did)\s+(?:my\s+)?(.+?)(?:\s+goal)?$/i.exec(text);
  // "I did my workout" is for the workout log (js/meridian-logs.js).
  if (finished && !/\b(?:work ?out|habits)\b/i.test(finished[1])) {
    const wanted = tidy(finished[1]).toLowerCase().replace(/^(the|my)\s+/, '').replace(/\s+goal$/, '');
    // One book of "Read 12 books" isn't the whole goal: js/meridian-answers.js adds it to the count.
    if (/^(?:an? |another |one )?[a-z]+$/.test(wanted) && unfinishedGoals().some(item => item.target > 1 && item.unit && item.unit.toLowerCase().replace(/s$/, '') === wanted.replace(/^(?:an?|another|one) /, ''))) return null;
    const goal = unfinishedGoals().find(item => item.title.toLowerCase() === wanted) || unfinishedGoals().find(item => item.title.toLowerCase().includes(wanted) && wanted.length >= 3);
    if (goal) return {
      kind: 'goal-done',
      summary: `Mark the goal “${goal.title}” as finished.`,
      confirm: 'Mark finished',
      href: 'future.html',
      apply() {
        update(state => { const item = state.goals.find(entry => entry.id === goal.id); if (item) { item.done = true; item.doneAt = getDayKey(); } });
        return { text: `Nice work. “${goal.title}” is finished.`, undo: () => update(state => { const item = state.goals.find(entry => entry.id === goal.id); if (item) { item.done = false; if (goal.doneAt === undefined) delete item.doneAt; else item.doneAt = goal.doneAt; } }) };
      }
    };
    const task = findTask(wanted);
    if (task) return checkTask(task);
    // No goal by that name: a habit with that name gets checked off for today instead.
    const habit = (getState().habitDefinitions || []).filter(item => !item.archived).find(item => item.title.toLowerCase() === wanted || (wanted.length >= 4 && item.title.toLowerCase().includes(wanted)) || (item.title.length >= 4 && wanted.includes(item.title.toLowerCase())));
    if (habit && getState().habitLogs[getDayKey(now)]?.[habit.id]?.status === 'yes') return { kind: 'show', text: `“${habit.title}” is already checked off today. Nice.`, links: [{ label: 'Open habits', href: 'habits.html' }] };
    if (habit) return {
      kind: 'habit-done',
      summary: `Check off your habit “${habit.title}” for today.`,
      confirm: 'Check it off',
      href: 'habits.html',
      apply() { logHabit(habit.id, 'yes'); return `“${habit.title}” is checked off for today.`; }
    };
    if (/^(?:an? )?goals?$/.test(wanted) && unfinishedGoals().length) return { kind: 'show', text: 'Well done! Which one?', links: unfinishedGoals().slice(0, 6).map(item => ({ label: item.title, ask: `Mark ${item.title} as done` })) };
    // Still worth celebrating, and saying what was looked for, so it never seems ignored.
    if (/^(?:i\s+)?(?:finished|completed)\b/i.test(text) && wanted.length >= 3 && !/^(?:it|that|this|them|everything)$/.test(wanted)) return {
      kind: 'show',
      text: `Nice work finishing ${new RegExp(`\\bmy\\s+${wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(text) ? 'your ' : ''}${wanted}! I didn’t find a goal or habit called “${wanted}”, so nothing was changed. Want to track it? Try “Add ${wanted} to my goals”.`,
      links: [{ label: 'Open goals', href: 'future.html' }]
    };
  }

  // "I need to study for my math test on Friday": the test goes on the calendar, and its study sessions are planned.
  const test = /^i(?:'ve| have)?\s+(?:need to|have to|gotta|got to|should|want to|wanna)\s+study\s+for\s+(?:my\s+|the\s+|an?\s+)?(.+)$/i.exec(text);
  if (test && /\b(?:test|quiz|exam|final|midterm)\b/i.test(test[1]) && readWhen(test[1], now).date && !findEvent(stripWhen(test[1]), getState(), now)) return eventProposal({ ...parseQuickAdd(test[1], now), title: capital(stripWhen(test[1])), date: parseDay(test[1], now) }, { ring });

  // "I want to learn guitar", "My goal is to run a 5K by June".
  const want = /^(?:i\s+want\s+to|i'd\s+like\s+to|my\s+(?:new\s+)?goal\s+is\s+to|i\s+wanna)\s+(.+?)(\s+by\s+.+)?$/i.exec(text);
  // Not for questions or talking ("I want to know…", "I want to talk about…"): those go to Meridian.
  const soon = want ? readWhen(want[1], now).date : null; // "I want to take tomorrow off" is a plan for one day, not a goal
  if (want && !BODY_WISH.test(want[1]) && !(soon && soon - now < 14 * 864e5) && want[1].split(' ').length <= 10 && !/\?/.test(text) && !/^(?:know|understand|ask|talk|chat|vent|say|tell|see|share|figure|get\s+help|quit|give\s+up|die|hurt|kill)\b/i.test(want[1])) {
    const title = capital(tidy(want[1]));
    const dueDate = want[2] ? parseDay(want[2], now) || '' : '';
    return {
      kind: 'goal',
      summary: `Save “${title}” as a goal${dueDate ? `, due ${nice(dueDate)}` : ''}? Then ask me to help plan the first step.`,
      confirm: 'Save as goal',
      href: 'future.html',
      apply() {
        const undo = addTo('goals', { id: `goals-${crypto.randomUUID()}`, title, done: false, date: getDayKey(), dueDate, target: 0, unit: '', log: [], steps: [], source: 'meridian' });
        return { text: `Saved “${title}” as a goal.`, undo };
      }
    };
  }

  // Reminders: "remind me to call grandma tomorrow at 6", "remind me friday to pay the fee".
  // "Remind me what a mole is" is a question, not a reminder.
  if (/^(?:please\s+)?(?:remind me|(?:set|add|make)\s+(?:me\s+)?a reminder)[.!?]?$/i.test(text)) return { kind: 'show', text: 'What should I remind you about, and when? Try “Remind me to call mom tonight at 8”.', links: [{ label: 'Remind me to…', fill: 'Remind me to ' }] };
  const remind = /^(?:please\s+)?(?:remind\s+me|set\s+(?:me\s+)?a\s+reminder)\s+(?:to\s+|about\s+|for\s+)?(.+)$/i.exec(text);
  if (remind && !/^(?:what|how|why|who|when|where|which|of)\b/i.test(remind[1])) {
    const before = remindBefore(remind[1], now);
    if (before) return before;
    const when = readWhen(remind[1], now);
    const day = parseDay(remind[1], now);
    const known = !when.time && !when.date && when.repeat === 'none' && /\b(?:about|of|for)\s/i.test(text) ? findEvent(tidy(remind[1]).replace(/^(?:my|the|our)\s+/i, ''), getState(), now) : null;
    if (known && nextDay(known, now) >= key(now)) return ringProposal(known, now);
    const named = Boolean(when.time);
    // No time given: 9 in the morning on another day, 6 in the evening today.
    const time = when.time || ((day && when.repeat === 'none') || when.nth ? '09:00' : '18:00');
    const title = capital(stripWhen(remind[1], { keepLength: true })) || 'Reminder';
    const parsed = { title, date: when.repeat === 'none' ? day || key(now) : key(when.date || now), time, minutes: 0, type: 'custom', repeat: when.repeat, days: when.repeat === 'weekly' && !when.days.length ? [dayCodes[(when.date || now).getDay()]] : when.days, exam: false, weight: '', once: when.once, ...(when.nth ? { nth: when.nth } : {}), ...(when.vague ? { vague: when.vague } : {}) };
    return eventProposal(parsed, { remind: true, defaulted: named || day ? '' : ' (no time given, so 6 pm)' });
  }

  // Any event with a day: "schedule chem for friday", "put dentist on the 12th at 3pm", "add youth group to my calendar tuesday 7pm".
  // "Block 2 hours for studying tomorrow" has no time yet: js/meridian-plan.js finds one.
  const event = /^(?:please\s+)?(?:block|schedule)\b(?:\s+(?:off|out))?\s+(?:(?:\d{1,3}(?:\.\d)?|an?|half an?|one|two|three)\s*(?:h|hrs?|hours?|min(?:ute)?s?))\s+(?:for|to|of)\b(?!.*\b(?:at\s+\d|\d\s*(?:am|pm)|noon))/i.test(text) ? null
    : /^(?:please\s+)?(?:schedule|plan|put|add|block(?:\s+out)?|set)\s+(.+)$/i.exec(text);
  const both = event ? severalEvents(event[1].replace(/\s+(?:to|on|in)\s+(?:my\s+)?calendar\b/i, ''), now, { ring, happens: () => true }) : null;
  if (both) return both;
  // No day yet: ask for it, rather than guessing today.
  const undated = /^(?:please\s+)?(?:schedule|book(?=\s+(?:me|an?|my|the)\b))\s+(?:me\s+)?(.+)$|^(?:please\s+)?(?:put|add)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+|the\s+)?calendar$/i.exec(text);
  if (undated && !manySessions(text) && !WHOLE_DAY.test(undated[1] || undated[2])) {
    const { date, time, repeat } = readWhen(undated[1] || undated[2], now);
    const name = capital(stripWhen(undated[1] || undated[2]));
    if (!date && !time && repeat === 'none' && name && name.split(' ').length <= 8) return { kind: 'show', text: `When is “${name}”? Say it with a day, like “${name} Friday at 4”.`, links: [{ label: 'Add the day', fill: `${name} ` }] };
  }
  // "Plan my day tomorrow" is asking for help planning: leave it to Meridian.
  if (event && !WHOLE_DAY.test(event[1]) && (parseDay(event[1], now) || /\b(?:to|on|in)\s+(?:my\s+)?calendar\b/i.test(event[1]))) {
    const raw = event[1].replace(/\b(?:to|on|in)\s+(?:my\s+)?calendar\b\s*[:\-–]?/i, ' ').replace(/\s+to\s+(?:my\s+)?(?:chores?|chore list|routine)\b/i, ' ');
    const read = parseQuickAdd(raw, now);
    let title = capital(stripWhen(raw));
    if (!read || !title) return null;
    const classes = [...new Set([...(getState().studyNotebooks || []), ...Object.keys(getState().studyExams || {})])].map(name => name.toLowerCase());
    const studyish = classes.includes(title.toLowerCase()) || /\b(study|homework|review|revision|exam prep|reading)\b/i.test(title);
    if (classes.includes(title.toLowerCase())) title = `${title} study`;
    return eventProposal({ ...read, title, date: read.repeat === 'none' ? parseDay(raw, now) || key(now) : read.date, type: studyish ? 'focus' : read.type }, { ring });
  }

  // Shortcuts to the right page.
  if (/^(?:start|begin|open)\s+(?:a\s+)?(?:focus|pomodoro)(?:\s+(?:session|timer))?$/i.test(text)) return { kind: 'show', text: 'Here’s the focus timer. Pick what you’re working on and press Start.', links: [{ label: 'Open the focus timer', href: 'focus.html#timer' }] };
  if (/^(?:log|record|start)\s+(?:a\s+|my\s+|today'?s\s+)?(?:workout|run|lift|gym session)$/i.test(text)) return { kind: 'show', text: 'Open Workouts to start today’s session or log one you did.', links: [{ label: 'Open Workouts', href: 'workouts.html#plan' }] };
  return null;
}

// Removes the "when" words, leaving what the thing is: "call grandma tomorrow at 6" → "call grandma".
function stripWhen(text, { keepLength = false } = {}) {
  const { rest, lasting } = readWhen(text);
  return tidy(`${rest.trim()}${keepLength && lasting ? ` ${lasting}` : ''}`
    .replace(/\s+/g, ' ')
    .replace(/[,\s]+(?:please|pls|thanks|thank you)\s*[.!]*\s*$/i, '')
    .replace(/\b(?:for|on|at|by|it'?s)\s*$/i, '')
    .replace(/^\s*(?:to|that|about)\s+/i, '')
    .replace(/^(?:a|an|the|my)\s+/i, '')
    .replace(/\s+(?:for|on|at|by)$/i, ''));
}

// ---------- Follow-ups: "make it 7 instead", "actually Thursday", "push it back 15 minutes", "call it chem review", "cancel it" ----------
// Words in front that say you're changing your mind ("no wait", "actually"), and polite ones that don't say anything.
const CHANGED_MIND = /^(?:(?:no|nah|nope|wait|oops|sorry|hmm+|actually|on second thoughts?|scratch that|my bad|i (?:mean|meant))\b[,.!\s]*)+/i;
const POLITE = /^(?:(?:um+|uh+|ok|okay|well|oh|and|also|hey|meridian|can (?:you|u|we)|could (?:you|we)|let'?s|please|pls|plz|just)\b[,.!\s]*)+/i;
const ENDINGS = /(?:[,\s]+(instead|actually)|[,\s]+(?:please|pls|plz|then|thanks|thx|my bad|lol|if (?:you|u) can))+[.!]*$/i;
const IT = '(?:it|that|this|that one)';
/** "Friday" for something on Thursday, January 14 is January 15: the one in its own week (the nearest one for a Sunday), and never a day that has passed. */
function weekdayNear(date, weekday, now) {
  const from = fromKey(date); let shift = weekday - from.getDay();
  if (!weekday && shift <= -3) shift += 7; else if (!from.getDay() && shift > 3) shift -= 7; else if (from.getDay() === 6 && !weekday) shift = 1;
  let day = addDays(from, shift);
  while (day <= midnight(now)) day = addDays(day, 7);
  return key(day);
}
/** 8:00 PM moved to "the morning" is 8:00 AM; 3:00 PM is 9:00 AM, because nobody goes at 3 in the morning. */
function inPart(part, time) {
  const [hour, minutes] = String(time || '').split(':').map(Number); const twelve = (hour % 12) || 12;
  const fits = { morning: twelve >= 6 && twelve <= 11, afternoon: twelve === 12 || twelve <= 5, evening: twelve >= 5 && twelve <= 11 }[part];
  if (!time || !fits) return { morning: '09:00', afternoon: '14:00', evening: '19:00' }[part];
  return `${String(part === 'morning' || twelve === 12 ? twelve : twelve + 12).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}
const shiftTime = (date, time, minutes) => { const at = new Date(`${date}T${time}`); at.setMinutes(at.getMinutes() + minutes); return { date: key(at), time: `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` }; };

/** What a follow-up changes, as { changes, ring }, { drop }, { remove }, { before }, or null when it isn't one. */
function readFollowUp(said, last, now) {
  const { parsed } = last; const age = last.age || 0;
  let text = said.replace(/[.!?]+$/, '');
  const bareNo = !age && /^(?:no|nah|nope)$/i.test(text);
  let marked = CHANGED_MIND.test(text);
  if (/^(?:cancel|delete|remove|scrap|scratch|drop|undo)\s+(?:it|that|this|that one|the (?:event|reminder))$|^(?:take|get)\s+(?:it|that)\s+(?:off|out)(?: (?:of )?(?:my |the )?calendar)?$|^get rid of (?:it|that)$/i.test(text.replace(POLITE, ''))) return { remove: true };
  if (bareNo || (!age && /^(?:never ?mind|nvm|forget (?:it|that|about it)|(?:no )?(?:don'?t|do not)(?: (?:add|set|do|save) (?:it|that))?|cancel)$/i.test(text))) return { drop: true };
  for (let before = ''; before !== text;) { before = text; text = text.replace(POLITE, '').replace(CHANGED_MIND, ''); }
  // "Call it chem review", "change the name to orthodontist"
  const name = new RegExp(`^(?:call|name|rename|title|label)\\s+${IT}\\s+(?:to\\s+|as\\s+)?["“]?(.+?)["”]?$`, 'i').exec(text) || /^change\s+(?:the|its)\s+(?:name|title)\s+to\s+["“]?(.+?)["”]?$/i.exec(text);
  if (name && !/^(?:a day|quits?|off|even)$/i.test(name[1])) return { changes: { title: capital(tidy(name[1])).slice(0, 100) } };
  if (name) return null;
  // "Remind me an hour before too"
  const before = /^(?:remind me|give me a reminder|set a reminder|with a reminder)\s+(?:(half an?|the|an?|one|two|three|four|five|\d{1,3})\s+)?(min(?:ute)?|hour|hr|day|night|evening|week)s?\s+before(?:hand)?(?:\s+(?:it|that))?(?:\s+too)?$/i.exec(text);
  if (before) return { before: [before[1], before[2]] };
  if (/^(?:remind me|set a reminder|with a reminder|give me a reminder)(?:\s+(?:too|also|about it|about that|of it|for it|when it starts))?$/i.test(text)) return last.options?.remind ? null : { changes: {}, ring: true };
  const ending = ENDINGS.exec(text);
  if (ending) { marked ||= Boolean(ending[1]); text = text.slice(0, ending.index); }
  // "Push it back 15 minutes", "make it an hour later", "30 minutes earlier", "a week later"
  const shift = new RegExp(`^(?:(push|move|bump|shift|make|slide|start)\\s+${IT}\\s*)?(back|up)?\\s*(?:by\\s+)?((?:a |an |one |two |three |half |\\d).*?)\\s*(later|earlier|sooner|back)?$`, 'i').exec(text);
  if (shift && (shift[2] || shift[4] || /^(?:push|bump|slide)$/i.test(shift[1] || ''))) {
    const sooner = /^up$/i.test(shift[2] || '') || /^(?:earlier|sooner)$/i.test(shift[4] || ''); const sign = sooner ? -1 : 1;
    const days = /^(a|an|one|two|three|\d{1,2})\s+(day|week)s?$/i.exec(shift[3]);
    if (days) return { changes: { date: key(addDays(fromKey(parsed.date), sign * (NUMBER[days[1].toLowerCase()] || Number(days[1])) * (/^w/i.test(days[2]) ? 7 : 1))) } };
    const minutes = readLength(shift[3]);
    if (minutes && parsed.time) return { changes: shiftTime(parsed.date, parsed.time, sign * minutes) };
    if (shift[1] || minutes) return null;
  }
  // "Make it…", "change it to…", "how about…", "it's at…": what comes after says what changes.
  const lead = new RegExp(`^(?:(?:make|set|do)\\s+(?:${IT}|them)|(change|switch)\\s+${IT}(?:\\s+to)?|(?:move|reschedule|put)\\s+${IT}(?:\\s+(?:to|for|on|at))?|do|how about|what about|it'?s|it is|it (?:starts|begins)|instead,?)\\s+(?=\\S)`, 'i').exec(text);
  const what = (lead ? text.slice(lead[0].length) : text).trim();
  marked ||= Boolean(lead);
  if (/^(?:just|only)?\s*(?:this|the)?\s*(?:once|one time(?: only)?)$/i.test(what.replace(/^this once$/i, 'once'))) return parsed.repeat && parsed.repeat !== 'none' ? { changes: { repeat: 'none', days: [], interval: 1, until: '' } } : null;
  const length = readLength(what);
  if (length) return lead || marked || /^for\s/i.test(what) || /\slong$/i.test(what) ? { changes: { minutes: length } } : null;
  // "Second Sunday", for something on the first Sunday of every month
  const monthly = parsed.nth && /^(?:the\s+)?(?:first|second|third|fourth|last|1st|2nd|3rd|4th)\s+(?:sun|mon|tues|wednes|thurs|fri|satur)day$/i.test(what) ? readWhen(`${what} of every month`, now) : null;
  if (monthly?.nth) return { changes: { nth: monthly.nth, days: monthly.days, date: key(monthly.date) } };
  const part = /\bmorning\b/i.test(what) ? 'morning' : /\bafternoon\b/i.test(what) ? 'afternoon' : /\b(?:evening|night)\b/i.test(what) ? 'evening' : '';
  const plainly = part ? what.replace(/\s*(?:\b(?:in|on|at)\s+)?(?:\bthe\s+)?\b(?:morning|afternoon|evening|night)\b/i, '').trim() : what;
  const when = readWhen(/^\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*(?:-|–|to|until|till)\s*\d/i.test(plainly) ? `from ${plainly.replace(/\s*[-–]\s*/, ' to ')}` : /^\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?$/i.test(plainly) ? `at ${plainly}` : plainly, now);
  // Anything besides the day and time ("make it fun", "no school Friday") means it's about something else.
  if (tidy(when.rest).replace(/^(?:it|on|at|for|the)$/i, '')) {
    return lead?.[1] && what.split(/\s+/).length <= 5 && !when.date && !when.time && when.repeat === 'none' && !/\b(?:not|my|why|how|what|sense|you|me)\b/i.test(what) ? { changes: { title: capital(tidy(what)).slice(0, 100) } } : null;
  }
  const changes = {};
  if (when.time) {
    // "Make it 7" for something at 7 in the morning keeps the morning; otherwise the usual afternoon or evening.
    const bare = /^(?:at\s+)?\d{1,2}(?::\d{2})?$/i.test(plainly.replace(/^.*\bat\s+/i, 'at ')); const hour = Number(when.time.slice(0, 2));
    const morning = parsed.time && Number(parsed.time.slice(0, 2)) < 12;
    changes.time = bare && !part && morning && hour > 12 ? `${String(hour - 12).padStart(2, '0')}:${when.time.slice(3)}` : bare && part ? inPart(part, when.time) : when.time;
    if (when.endTime) { const long = toMinutes(when.endTime) - toMinutes(when.time); if (long > 0) changes.minutes = long; }
  } else if (part) changes.time = inPart(part, parsed.time);
  if (when.repeat !== 'none') Object.assign(changes, { repeat: when.repeat, days: when.days, interval: when.interval || 1, ...(when.nth ? { nth: when.nth } : {}) });
  if (when.date && when.repeat === 'none') {
    const weekday = /^(?:on\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(plainly);
    changes.date = weekday && !DATED.test(plainly) ? weekdayNear(parsed.date, DAYS.findIndex(day => day.startsWith(weekday[1].toLowerCase())), now) : parseDay(plainly, now) || key(when.date);
  } else if (when.date) changes.date = key(when.date);
  if (!Object.keys(changes).length) return null;
  // On its own ("6:45", "Friday"), it only counts right after the card; the unmarked rest is a new message.
  return marked || (!age && (/^(?:at|on|every|weekly|daily)\b/i.test(what) || !tidy(when.rest))) ? { changes } : null;
}
const toMinutes = time => { const [hours, minutes] = time.split(':').map(Number); return hours * 60 + minutes; };

/**
 * A follow-up to the last event or reminder Meridian proposed or added. `last` is { parsed, options, eventId?, age? }:
 * with an eventId it was saved, and this changes that event; without, it's a new card to confirm instead. `age` is how
 * many messages came in between. Returns a proposal, { kind: 'drop' } to put an unconfirmed card away, or null.
 */
export function followUp(input, last, now = new Date()) {
  if (!last?.parsed || (last.age || 0) > 3) return null;
  const said = String(input || '').trim().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ');
  if (!said || said.length > 80 || isCrisis(said) || mayNeedHelp(said)) return null;
  const read = readFollowUp(said, last, now);
  if (!read) return null;
  const event = last.eventId ? getState().calendarEvents.find(item => item.id === last.eventId) : null;
  const gone = { kind: 'show', text: 'I can’t find that event anymore. Tell me the whole thing again, like “Chem study Thursday at 7”.', links: openCalendar };
  if (read.drop || read.remove) {
    if (!last.eventId) return { kind: 'drop', text: last.options?.remind ? 'OK, I won’t set it.' : 'OK, I won’t add it.' };
    return read.remove ? (event ? deleteProposal(event) : gone) : null;
  }
  if (read.before) {
    if (!last.eventId) return withEarly(eventProposal(last.parsed, last.options), { count: read.before[0], unit: read.before[1] }, now); // not added yet: on the same card
    return event ? beforeEvent(event, read.before[0], read.before[1], now) : gone;
  }
  const { changes } = read; const ring = read.ring || last.options?.ring || false;
  const parsed = { ...last.parsed, ...changes };
  delete parsed.vague; delete parsed.once;
  if (changes.date && parsed.repeat === 'weekly' && (last.parsed.days || []).length <= 1 && !changes.days) parsed.days = [dayCodes[fromKey(changes.date).getDay()]];
  if (changes.repeat === 'weekly' && !changes.days?.length) parsed.days = [dayCodes[fromKey(parsed.date).getDay()]];
  if (changes.repeat && !changes.nth) delete parsed.nth;
  // Not saved yet: a fresh card, with the change in it.
  if (!last.eventId) return withEarly(eventProposal(parsed, { remind: last.options?.remind, ring }), last.options?.early, now);
  // Saved already: change that event.
  if (!event) return gone;
  const before = JSON.parse(JSON.stringify(event));
  const next = {
    title: parsed.title, date: parsed.date, time: parsed.time || '', ...(parsed.minutes ? { minutes: parsed.minutes } : {}),
    recurrence: { frequency: parsed.repeat || 'none', interval: parsed.interval || 1, days: parsed.repeat === 'weekly' || parsed.nth ? parsed.days || [] : [], until: parsed.until || '', ...(parsed.nth && parsed.repeat === 'monthly' ? { nth: parsed.nth } : {}) },
    ...(ring ? { reminder: true } : {}), remindedFor: ''
  };
  const only = read.ring && !Object.keys(changes).length;
  const what = changes.title ? `Rename “${event.title}” to “${parsed.title}”.` : only ? `Remind you about “${event.title}” ${parsed.time ? 'when it starts' : 'at 9:00 AM that day'}.` : `Change “${event.title}” to ${whenAll(parsed).replace(/^on /, '')}.`;
  const exam = examOf(event);
  return {
    kind: 'event-change', confirm: only ? 'Remind me' : 'Change it', href: 'calendar.html', followable: { parsed, options: { ...last.options, ring }, eventId: event.id },
    summary: what,
    apply() {
      updateCalendarEvent(event.id, next);
      if (exam && next.date !== before.date) setExam(exam, next.date);
      if (read.ring) allowReminders();
      return { eventId: event.id, text: changes.title ? `Renamed to “${parsed.title}”.` : only ? 'I’ll remind you.' : `Changed: “${parsed.title}” ${whenAll(parsed)}.`, undo: () => { update(state => { const index = state.calendarEvents.findIndex(item => item.id === event.id); if (index >= 0) state.calendarEvents[index] = before; }); if (exam && next.date !== before.date) setExam(exam, before.date); } };
    }
  };
}
