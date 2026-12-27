// What Meridian works out on this device, beyond the commands in js/commands.js: "Chem test Friday at 8" with no
// verb, questions about your own calendar, goals, habits, grades and lifts, everyday math, and where things are in
// the app. No AI, nothing sent, and like every command nothing changes until you tap to confirm.
import { addDays, dateKey, dayText, fromKey, occursOn, routinesForDate, startOfWeek } from './calendar-utils.js';
import { describeDistance } from './cardio.js';
import { clock, deleteProposal, eventProposal, findEvent, howOften, manySessions, mayNeedHelp, moveProposal, nextDay, nice, parseCommand, parseDay, severalEvents, withEarlyReminder } from './commands.js';
import { safetyReply } from './safety.js';
import { evaluate } from './calc.js';
import { AREA_INFO, isDone } from './daily-three.js';
import { searchMatches } from './dock.js';
import { formatSet } from './fitness.js';
import { paceOf, percentOf, progressOf } from './goals.js';
import { isScheduled } from './habit-utils.js';
import { clearFocusRun, focusUnderway, readFocusRun, saveFocusRun } from './in-progress.js';
import { LOG_READERS, reading } from './meridian-logs.js';
import { PLACES } from './places.js';
import { freeTime } from './meridian-plan.js';
import { EVERYDAY_READERS } from './meridian-everyday.js';
import { MATH_READERS } from './meridian-math.js';
import { TALK_READERS } from './meridian-talk.js';
export { aboutCard } from './meridian-talk.js'; // what you say about a card
import { setsProposal } from './meridian-lifts.js';
import { CHANGE_READERS } from './meridian-change.js';
import { clearHabitLog, getDayKey, getState, logHabit, update, updateCalendarEvent } from './store.js';
import { dueCount } from './study.js';
import { holiday, parseQuickAdd, readWhen, sessionsFor } from './study-plan.js';
import { letter, neededOnNextTest, weightedGrade } from './study-tools.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const to = (label, href) => ({ label, href });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const listOf = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const startOf = date => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// "drank" is "drink", "reading" is "read", "books" is "book": enough to match what you say to what you named it.
const PAST = { drank: 'drink', ate: 'eat', ran: 'run', wrote: 'write', slept: 'sleep', went: 'go', did: '', done: '', swam: 'swim', took: 'take', made: 'make', cleaned: 'clean', prayed: 'pray', studied: 'study', biked: 'bike' };
const stem = word => { const known = PAST[word]; if (known !== undefined) return known; let base = word; if (base.length > 5 && base.endsWith('ing')) base = base.slice(0, -3); else if (base.length > 4 && base.endsWith('ed')) base = base.slice(0, -2); else if (base.length > 3 && base.endsWith('s') && !base.endsWith('ss')) base = base.slice(0, -1); return base.replace(/([b-df-hj-np-tv-z])\1$/, '$1'); };
const SMALL = new Set('a an the my me i to of in on at for and is it do up off with some this that today done all'.split(' '));
const stems = text => text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(word => word && !SMALL.has(word)).map(stem).filter(Boolean);
/** The item whose title shares the most words with what was said, or null. */
function closest(items, said, title = item => item.title) {
  const wanted = new Set(stems(said));
  const ranked = items.map(item => ({ item, hits: stems(title(item)).filter(word => wanted.has(word) && !/^\d+$/.test(word)).length })).filter(entry => entry.hits).sort((a, b) => b.hits - a.hits);
  return ranked[0]?.item || null;
}

// ---------- Your calendar ----------
/** What's on one day: events (repeating ones too), a test with no event of its own, and the workout planned for it. */
function dayPlan(state, date, now = new Date(), part = null) {
  const key = dateKey(date);
  const events = state.calendarEvents.filter(event => occursOn(event, date));
  // Study sessions are planned around your tests, and the Calendar shows them too.
  const sessions = (sessionsFor(state, now).byDate[key] || []).map(block => ({ time: block.time, title: `${block.kind}: ${block.name}` }));
  // Asked about the evening, only what's on in the evening counts (and anything all day).
  const inPart = event => !part || !event.time || (event.time >= part[0] && event.time < part[1]);
  const lines = [...events, ...sessions].filter(inPart).sort((a, b) => (a.time || '').localeCompare(b.time || '')).map(event => `${event.time ? `${clock(event.time)} ` : ''}${event.title}${event.time ? '' : ' (all day)'}`);
  Object.entries(state.studyExams).filter(([name, day]) => day === key && !events.some(event => event.title.toLowerCase().includes(name.toLowerCase()))).forEach(([name]) => lines.push(/\b(test|quiz|exam|final|midterm)\b/i.test(name) ? name : `${name} test`));
  const workouts = routinesForDate(state.workoutRoutines, date).map(routine => `Workout: ${routine.title}`);
  return { events: lines, workouts };
}
const CALENDAR = [to('Open calendar', 'calendar.html')];
function agenda(said, now, state) {
  const asks = /^(?:so )?(?:what|whats|what's|when am i|how busy|show|see|check|list|tell me|do i|have i|am i|is there|are there|any|anything|my)\b/i.test(said);
  const about = /\b(?:calendar|schedule|agenda|planned|plans?|coming up|events?|how busy|going on|(?:\w*day|tomorrow|tonight|week|weekend) looks?(?:ing)?)\b/i.test(said) || /^is there\b/i.test(said) || /\b(?:do i have|have i got|am i (?:free|busy|available|doing)|is there anything|anything)\b/i.test(said) || /^what(?:'s| is|s) (?:on|happening|going on|next)\b/i.test(said);
  if (!asks || !about || /\b(?:add|put|make|create|help|should|homework|workout|goals?|habits?|left|due|read|reading|bible|eat|tests|quizzes|exams|reminders?)\b/i.test(said) || said.split(' ').length > 12) return null;
  const today = startOf(now);
  const asked = readWhen(said, now).date;
  const free = /\b(?:free|busy|available)\b/i.test(said) && !/^how busy\b/i.test(said);
  const name = date => { const away = Math.round((date - today) / 864e5); const day = date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }); return away === 0 ? `today (${day})` : away === 1 ? `tomorrow (${day})` : day; };
  const week = /\bweek(?:end)?\b/i.test(said);
  if ((asked && !week) || /\btoday|tonight\b/i.test(said)) {
    const date = asked || today;
    const part = /\b(?:tonight|night|evening)\b/i.test(said) ? ['17:00', '24:00', 'in the evening'] : /\bmorning\b/i.test(said) ? ['00:00', '12:00', 'in the morning'] : /\bafternoon\b/i.test(said) ? ['12:00', '18:00', 'in the afternoon'] : null;
    const { events, workouts: planned } = dayPlan(state, date, now, part);
    const workouts = part ? [] : planned;
    const on = `${name(date)}${part ? ` ${part[2]}` : ''}`;
    if (!events.length) return show(`${free ? `You’re free ${on}` : `Nothing on your calendar ${on}`}${workouts.length ? `, apart from your workout (${workouts.map(line => line.replace('Workout: ', '')).join(', ')})` : ''}.`, CALENDAR);
    return show(`${free && !/^(?:so )?when\b/i.test(said) ? 'Not completely. ' : ''}${on.charAt(0).toUpperCase()}${on.slice(1)}:\n${[...events, ...workouts].map(line => `• ${line}`).join('\n')}${free ? '\nThe rest of the day is free.' : ''}`, CALENDAR);
  }
  if (free && !week) return null; // free when?
  if (!week && !/\b(?:calendar|schedule|agenda|coming up|next|planned|events?|how busy|going on)\b/i.test(said)) return null;
  const nextWeek = /\bnext week\b/i.test(said); const weekAfter = /\bweek after next\b/i.test(said);
  // This weekend is what's left of it on a Sunday; next weekend is the one after.
  const weekend = /weekend/i.test(said); const nextWeekend = /\bnext weekend\b/i.test(said); const sunday = today.getDay() === 0;
  const from = weekAfter ? addDays(startOfWeek(today), 14) : nextWeek ? addDays(startOfWeek(today), 7) : weekend ? addDays(today, sunday ? (nextWeekend ? 6 : 0) : 6 - today.getDay() + (nextWeekend ? 7 : 0)) : today;
  const span = weekend ? (sunday && !nextWeekend ? 1 : 2) : 7;
  const days = Array.from({ length: span }, (_, ahead) => addDays(from, ahead)).map(date => ({ date, lines: dayPlan(state, date, now).events })).filter(day => day.lines.length);
  if (days.length) return show(`${weekAfter ? 'The week after next:\n' : nextWeek ? 'Next week:\n' : week ? '' : 'Coming up:\n'}${days.flatMap(({ date, lines }) => lines.map(line => `• ${date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${line}`)).join('\n')}`, CALENDAR);
  const later = state.calendarEvents.map(event => ({ ...event, date: nextDay(event, now) })).filter(event => event.date > dateKey(addDays(from, span - 1))).sort((a, b) => a.date.localeCompare(b.date))[0];
  return show(`Nothing on your calendar ${weekend ? `${nextWeekend ? 'next' : 'this'} weekend` : `${weekAfter ? 'the week after next' : nextWeek ? 'next week' : 'in the next 7 days'}`}.${later ? ` Next up: ${later.title}, ${nice(later.date, later.time)}.` : ' Try “Chem test Friday at 8”.'}`, CALENDAR);
}
// What's due: tests, homework and other deadlines on the calendar, and goals with a date.
const DUE = /\b(?:due|homework|hw|assignments?|tests?|quiz(?:zes)?|exams?|finals?|midterms?|essay|paper|project|report|presentation|deadlines?)\b/i;
function whatsDue(said, now, state) {
  if (!/^(?:so )?(?:what(?:'s|s| is| are)?|which|any|anything|is there|are there|do i have|have i got|show(?: me)?|list|when are)\b/i.test(said) || !DUE.test(said) || !/\b(?:due|my|any|anything|upcoming|next|this|coming up|do i|have i|got)\b/i.test(said) || /\b(?:cards?|need|grades?|score|get|got|should|study|mean|about|on my|help|did|was|last)\b/i.test(said) || said.split(' ').length > 10) return null;
  const today = startOf(now);
  const named = /\bweek(?:end)?\b/i.test(said) ? null : readWhen(said, now).date;
  const nextWeek = /\bnext week\b/i.test(said);
  const from = named || (nextWeek ? addDays(startOfWeek(today), 7) : today);
  const days = named ? 1 : /\bweek\b/i.test(said) ? 7 : /\bmonth\b/i.test(said) ? 31 : 14;
  const only = /\b(?:tests?|quiz(?:zes)?|exams?|finals?|midterms?)\b/i.test(said) ? /\b(?:test|quiz|exam|final|midterm)\b/i : null;
  const lines = Array.from({ length: days }, (_, ahead) => addDays(from, ahead)).flatMap(date => {
    const day = dateKey(date);
    const events = state.calendarEvents.filter(event => occursOn(event, date) && (event.type === 'deadline' || DUE.test(event.title)));
    const tests = Object.entries(state.studyExams).filter(([name, when]) => when === day && !events.some(event => event.title.toLowerCase().includes(name.toLowerCase()))).map(([name]) => (/\b(test|quiz|exam|final|midterm)\b/i.test(name) ? name : `${name} test`));
    const goalsDue = only ? [] : state.goals.filter(goal => !goal.done && goal.dueDate === day).map(goal => `Goal: ${goal.title}`);
    return [...events.map(event => `${event.time ? `${clock(event.time)} ` : ''}${event.title}`), ...tests, ...goalsDue].filter(line => !only || only.test(line)).map(line => `• ${date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}: ${line}`);
  });
  const over = named ? `on ${nice(dateKey(named))}` : nextWeek ? 'next week' : `in the next ${days} days`;
  if (lines.length) return show(`${only ? 'Tests' : 'Due'} ${over}:\n${lines.join('\n')}`, CALENDAR);
  return show(`Nothing ${only ? 'to be tested on' : 'due'} ${over} that I can see. Tell me what’s coming, like “Math homework due Friday”.`, CALENDAR);
}
const away = (day, now) => { const days = Math.round((fromKey(day) - startOf(now)) / 864e5); return days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 ? `in ${days} days` : `${-days} days ago`; };
function daysUntil(said, now, state, { ai }) {
  const match = /^(?:how (?:many (?:more )?(?:days|weeks) (?:is it |are there |are |left )?(?:until|till|til|to|before)|(?:long|much longer) (?:is it |do i have )?(?:until|till|til)|much time (?:do i have |is there |is )?(?:left )?(?:until|till|til|before))|(?:days|weeks) (?:until|till|til)|countdown to)\s+(?:my |the |our )?(?:next )?(.+?)[?.!]*$/i.exec(said);
  if (!match) return null;
  const wanted = match[1];
  const inWeeks = day => { const days = Math.round((fromKey(day) - startOf(now)) / 864e5); return /\bweeks\b/i.test(said) && days >= 7 ? `in ${plural(Math.floor(days / 7), 'week')}${days % 7 ? ` and ${plural(days % 7, 'day')}` : ''}` : away(day, now); };
  const event = findEvent(wanted, state, now);
  if (event) { const day = nextDay(event, now); return show(`“${event.title}” is ${inWeeks(day)}: ${nice(day, event.time)}.`, CALENDAR); }
  const exam = Object.entries(state.studyExams).filter(([, day]) => day >= dateKey(now)).find(([name]) => wanted.toLowerCase().includes(name.toLowerCase()));
  if (exam) return show(`Your ${exam[0]} test is ${inWeeks(exam[1])}: ${nice(exam[1])}.`, CALENDAR);
  const special = holiday(wanted, now);
  if (special) return show(`${special.name.replace(/^the /, 'The ')} is ${inWeeks(dateKey(special.date))}: ${nice(dateKey(special.date))}.${/^summer$/i.test(wanted.trim()) ? ' Counting to the last day of school? Add it, like “Last day of school June 4”, and ask me again.' : ''}`);
  // "March": the first of the month.
  const when = readWhen(/^(?:january|february|march|april|may|june|july|august|september|october|november|december)$/i.test(wanted.trim()) ? `${wanted.trim()} 1` : /^\w+$/.test(wanted) ? wanted : `on ${wanted}`, now);
  if (when.date && !/[a-z]{3}/i.test(when.rest.replace(/\bon\b/i, ''))) return show(`${nice(dateKey(when.date))} is ${inWeeks(dateKey(when.date))}.`);
  if (ai || wanted.split(' ').length > 5) return null;
  return show(`I don’t see “${wanted}” on your calendar. Add it with its date, like “${wanted.charAt(0).toUpperCase()}${wanted.slice(1)} June 4”, and I can count the days.`, CALENDAR);
}
/** "Is my chemistry test on Monday?" */
function isItOn(said, now, state) {
  const match = /^(?:is|isn't|are)\s+(?:my |the |our )?(.+?)\s*\??$/i.exec(said);
  if (!match) return null;
  const asked = readWhen(match[1], now);
  const event = asked.date ? findEvent(asked.rest.replace(/\b(?:on|at|still)\b/gi, ' ').replace(/\s+/g, ' ').trim(), state, now) : null;
  if (!event) return null;
  if (occursOn(event, asked.date)) return show(`Yes: “${event.title}” is ${nice(dateKey(asked.date), event.time)}.`, CALENDAR);
  return show(`No, “${event.title}” is ${nice(nextDay(event, now), event.time)}.`, CALENDAR);
}
function clockNow(said, now) {
  if (!/^(?:what(?:'s|s| is)? (?:the |today'?s )?(?:day|date|time)(?: is it| is today| today| now)*|what day of the week is it|what'?s today)\??$/i.test(said)) return null;
  return show(/\btime\b/i.test(said) ? `It’s ${now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.` : `It’s ${now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`);
}
/** Clearing the calendar in one go isn't something to do from a sentence: it shows what's there instead. */
function clearAll(said, now, state) {
  if (!/^(?:please\s+)?(?:delete|clear|remove|cancel|erase|wipe)\s+(?:(?:everything|all)\b|(?:my\s+)?(?:whole\s+|entire\s+)?(?:calendar|schedule)\b|my\s+(?:day|week)\b)/i.test(said) || /\b(?:data|account|chat|history|notes|habits|goals|workouts)\b/i.test(said)) return null;
  const date = readWhen(said, now).date;
  const lines = date ? dayPlan(state, date).events : [];
  return show(`I only delete one at a time, so nothing goes by accident.${date ? (lines.length ? ` On ${nice(dateKey(date))}:\n${lines.map(line => `• ${line}`).join('\n')}\nTell me which one, like “delete ${lines[0].replace(/^[\d:]+\s?[AP]M\s|\s\(all day\)$/gi, '').toLowerCase()}”.` : ` There’s nothing on ${nice(dateKey(date))} anyway.`) : ' Tell me which one, like “delete chem test”.'}`, CALENDAR);
}
/** Honest about what a web app can't do, with the nearest thing it can. */
function cantDo(said, now, state) {
  if (/\bremind me\b.*\bwhen (?:i|we|my)\b|\bremind me when (?:i|we|my)\b/i.test(said)) {
    const what = /\bto\s+(.+?)[.!]?$/i.exec(said.replace(/\bwhen (?:i|we|my)\b(?:(?!\bto\b).)*/i, ' '))?.[1]?.trim();
    return show(`I can’t tell when that happens, so give me a time, like “Remind me at 5pm${what ? ` to ${what}` : ''}”.`, [{ label: 'Pick a time', fill: `Remind me at 5pm${what ? ` to ${what}` : ' to '}` }]);
  }
  if (/^(?:please\s+)?(?:i weigh|my weight is|(?:log|track|record|add) my (?:body ?)?weight)\b/i.test(said)) return show('Alterity doesn’t keep body weight. It follows what you can do instead: your lifts, your runs and your habits.', [to('Open Progress', 'progress.html')]);
  if (/^(?:please\s+)?(?:log|track|record) my sleep\b(?!.*\d)/i.test(said)) return show('Tell me the hours, like “I slept 7 and a half hours”, or log it on Progress.', [to('Open sleep', 'progress.html#sleep')]);
  // With a time these are reminders (js/commands.js); without one, there's nothing here that can do it.
  const contact = /^(?:please\s+)?(?:text|call|message|email|facetime|dm|snap)\s+(?!me\b|of\b|it\b|about\b|for\b|to\b|is\b|was\b|and\b|or\b|out\b)((?:my\s+)?[a-z]+)\b/i.exec(said);
  if (contact && !/\?$/.test(said) && said.split(' ').length <= 12) return show('I can’t send texts or make calls, but I can remind you to.', [{ label: 'Remind me', fill: `Remind me to ${said.split(' ')[0].toLowerCase()} ${contact[1].replace(/^my\s+/i, '')} at ` }]);
  if (/^(?:so )?(?:what(?:'?s| is)|how(?:'?s| is)|is it|will it|when(?:'?s| is| will))\b.*\b(?:weather|forecast|rain(?:ing)?|snow(?:ing)?)\b/i.test(said)) return show('I can’t see the weather. Your phone’s weather app can, and I can keep what you plan around it.');
  if (!/\bwake me(?: up)?\b|\b(?:set|make|turn on|need|add)\b.*\balarm\b|^alarm\b/i.test(said)) return null;
  const read = readWhen(said, now).time;
  const time = read && !/\bpm\b|p\.m|tonight|evening/i.test(said) && Number(read.slice(0, 2)) >= 12 ? `${String(Number(read.slice(0, 2)) - 12).padStart(2, '0')}:${read.slice(3)}` : read;
  const passed = time && time <= `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return show('I can’t ring like an alarm, so use your phone’s Clock app for waking up. What I can do is send a notification.', time ? [{ label: `Notify me at ${clock(time)}`, ask: `Remind me ${passed ? 'tomorrow' : 'today'} at ${clock(time).replace(/\s/g, ' ')} to wake up` }] : []);
}
function reminders(said, now, state) {
  const link = [to('Reminder settings', 'settings.html#notifications')];
  const off = /^(?:please\s+)?(?:(?:cancel|delete|remove|turn off|stop)\s+(?:my\s+|the\s+)?reminders?\s+(?:to|for|about|on)|(?:stop|don'?t)\s+remind(?:ing)?\s+me\s+(?:to|about))\s+(?:my\s+|the\s+)?(.+?)[.!]?$/i.exec(said);
  if (off) {
    const event = findEvent(off[1], state, now);
    if (!event) return show(`I don’t see a reminder about “${off[1]}”. The daily one is in Settings.`, link);
    // One that Meridian made only to remind you goes; anything else stays on the calendar, just without its reminder.
    if (event.source === 'meridian' && event.type === 'custom' && event.reminder) return deleteProposal(event);
    if (!event.reminder) return show(`“${event.title}” has no reminder set.`, CALENDAR);
    return { kind: 'event-remind', confirm: 'Turn it off', href: 'calendar.html', summary: `Turn off the reminder for “${event.title}”. It stays on your calendar.`, apply() { updateCalendarEvent(event.id, { reminder: false }); return { text: `No reminder for “${event.title}”.`, undo: () => updateCalendarEvent(event.id, { reminder: true }) }; } };
  }
  if (!/^(?:what|which|show|list|see|do i have|any|my)\b.*\breminders?\b/i.test(said) || /\b(?:turn|set|change|how|settings?|time)\b/i.test(said) || said.split(' ').length > 8) return null;
  const today = dateKey(now);
  const list = state.calendarEvents.filter(event => event.reminder).map(event => ({ event, day: nextDay(event, now) })).filter(({ day }) => day >= today).sort((a, b) => `${a.day}${a.event.time}`.localeCompare(`${b.day}${b.event.time}`)).slice(0, 8)
    .map(({ event, day }) => `• ${howOften(event.recurrence?.frequency, event.recurrence?.days, event.date, event.recurrence?.interval, event.recurrence?.nth) || dayText(day, now)}, ${clock(event.time || '09:00')}: ${event.title}`);
  if (state.reminders?.enabled) list.push(`• every day, ${clock(state.reminders.time || '18:00')}: your Daily Three`);
  return show(list.length ? `Your reminders:\n${list.join('\n')}` : 'No reminders set. Try “Remind me to call mom tonight at 8”.', link);
}
function whenIs(said, now, state) {
  const match = /^when do i\s+(?:have\s+(?:my |the |our )?)?(.+?)(?:\s+(?:next|again))?\??$/i.exec(said) || /^(?:when(?:'s| is| are|s)|what (?:time|day|date) (?:is|are))\s+(?:my |the |our )?(?:next )?(.+?)(?:\s+(?:again|this week|at|on))?\??$/i.exec(said)
    || /^(?:when|what (?:time|day)) (?:does|do|will)\s+(?:my |the |our )?(.+?)\s+(?:start|begin|happen|open)s?\??$/i.exec(said);
  if (!match) return null;
  // "What time is practice Friday?": that day's.
  const asked = readWhen(match[1], now);
  const named = asked.date && asked.rest.trim() ? asked.rest.trim().replace(/\s+(?:on|this|next)$/i, '') : '';
  const wanted = named || match[1];
  const event = (named && findEvent(wanted, state, now, dateKey(asked.date))) || findEvent(match[1], state, now);
  if (event && named && !occursOn(event, asked.date)) return show(`“${event.title}” isn’t on ${nice(dateKey(asked.date))}. It’s ${nice(nextDay(event, now), event.time)}.`, CALENDAR);
  if (event && named) return show(`“${event.title}” is ${nice(dateKey(asked.date), event.time)}${event.time ? '' : ' (all day)'}, ${away(dateKey(asked.date), now)}.`, CALENDAR);
  if (event) {
    const day = nextDay(event, now);
    const often = howOften(event.recurrence.frequency, event.recurrence.days, event.date, event.recurrence.interval, event.recurrence.nth);
    return show(`“${event.title}” is ${nice(day, event.time)}, ${away(day, now)}.${often ? ` It’s ${often}.` : ''}`, CALENDAR);
  }
  const exam = Object.entries(state.studyExams).filter(([, day]) => day >= dateKey(now)).find(([name]) => wanted.toLowerCase().includes(name.toLowerCase()));
  if (exam) return show(`Your ${exam[0]} test is ${nice(exam[1])}, ${away(exam[1], now)}.`, CALENDAR);
  const special = holiday(wanted, now);
  if (special) return show(`${special.name.replace(/^the /, 'The ')} is ${nice(dateKey(special.date))}, ${away(dateKey(special.date), now)}.`);
  // "When is the first Monday of May?", "what day is April 20?"
  const when = readWhen(wanted, now);
  if (when.date && when.repeat === 'none' && !when.time && !when.once && !/[a-z0-9]/i.test(when.rest)) return show(`That’s ${nice(dateKey(when.date))}, ${away(dateKey(when.date), now)}.`);
  return null;
}
/** "What time is practice?" when it isn't on the calendar (the AI may know more). */
function notThere(said, now, state, { ai }) {
  const wanted = ai ? '' : /^(?:when|what time|what day)(?:'s| is| are|s| do i have)\s+(?:my |the |our )?(?:next )?([a-z][a-z' ]{2,30}?)\??$/i.exec(said)?.[1] || '';
  return HAPPENS.test(wanted) && wanted.split(' ').length <= 4 ? show(`I don’t see “${wanted}” on your calendar. Tell me when it is, like “${wanted.charAt(0).toUpperCase()}${wanted.slice(1)} ${/\b(?:birthday|bday|anniversary|wedding|graduation|trip|due|deadline|rent|bill|project|essay|report|paper|homework)\b/i.test(wanted) ? 'March 3' : 'Tuesday at 4'}”, and I’ll keep it there.`, CALENDAR) : null;
}

// ---------- Said plainly: "Chem test Friday at 8" ----------
const HAPPENS = /\b(?:funeral|memorial|visitation|graduation|reunion|test|quiz|exam|final|midterm|practice|rehearsal|game|match|meet|meeting|tournament|appointment|appt|dentist|doctor|orthodontist|class|lesson|church|youth group|service|party|birthday|bday|wedding|recital|concert|show|trip|flight|interview|shift|work|due|deadline|project|essay|homework|presentation|lab|date|dinner|lunch|breakfast|sleepover|camp|haircut|checkup|tryouts?|competition|conference|club|study|gym|rent|bill|movie|sleep ?over|hangout|bible study|small group|mass|prom|dance|field trip|graduation|break|vacation|holiday|half day|day off|no school|early release|early dismissal|finals|tournament|festival|retreat|scrimmage|tutoring|therapy|physical|audition|trash|recycling|laundry|plants|allowance|payday|picture day|spirit (?:day|week)|senior night|opening (?:day|night)|moving day|open house|potluck|fundraiser|report cards?|(?:first|last) day)\b/i;
// With just a time ("soccer at 4"), these are plans too.
const ACTIVITY = /\b(?:soccer|basketball|football|volleyball|baseball|softball|tennis|golf|swim(?:ming)?|track|cross country|wrestling|hockey|lacrosse|rugby|cheer(?:leading)?|gymnastics|karate|taekwondo|jiu ?jitsu|martial arts|boxing|yoga|pilates|crossfit|band|choir|orchestra|piano|guitar|violin|cello|drums|theat(?:er|re)|drama|robotics|debate|babysit(?:ting)?|coffee|brunch|volunteer(?:ing)?|math|maths|chem(?:istry)?|bio(?:logy)?|physics|algebra|geometry|calc(?:ulus)?|english|history|spanish|driving|driver'?s ed|carpool|vet|worship team)\b/i;
const TO_DO = /^(?:turn in|hand in|pay(?! attention)|sign up|submit|return|bring|buy|finish|print|pack|pick up|drop off|memorize|read|clean|wash|fill out|apply|register|order|mail|renew|feed|mow|vacuum|take out)\b/i;
// Words of someone talking, not scheduling.
const TALKING = /\b(?:yesterday|last (?:week|weekend|night|month|year|time|summer|winter|spring|fall|semester|quarter|(?:sun|mon|tues|wednes|thurs|fri|satur)day)(?! (?:of|in)\b)|was|were|went|did|didn'?t|don'?t|can'?t|won'?t|not|feel|feeling|felt|sad|mad|angry|stress\w*|worr\w*|nervous|scared|afraid|anxious|excited|hate|love|like|hope|wish|think|because|but|if|should|would|could|help|hurt|tired|bad|awful|failed?|sick|died|miss(?:ed)?|friend|about|i'?m|freak\w*|panick\w*|cry\w*|dread\w*|surgery|funeral|hospital|moving out)\b/i;
const REMIND_TOO = /[,\s]+(?:and|&|then|also)\s+(?:also\s+)?remind me(?:\s+(?:about it|of it|too|then|when it starts))?[.!]?$/i;
function plainEvent(said, now) {
  const words = said.split(/\s+/).length;
  if (/\?$/.test(said) || said.length > 160 || words > 30 || TALKING.test(said.replace(/\bfuneral\b(?=.*(?:\bat\s+\d|\d\s*(?:am|pm)\b|\bnoon\b))/i, '')) || /^(?:who|whos|wheres|whens|hows|whys)\b/i.test(said)) return null;
  const ring = REMIND_TOO.test(said);
  const have = /^(?:(?:i|we)(?:'ve| have)?(?: got)?|i've got|there(?:'s| is)|got(?=\s+(?:an?|my)\s))\s+/i;
  let text = said.replace(REMIND_TOO, '').replace(/^i\s+(?=work\b)/i, '');
  const talk = /\b(?:is|are|am|said|says|have|has|so|because|need|busy|that|we|he|she|they|i)\b/i; // "math is hard", "so i am busy"
  const happens = title => HAPPENS.test(title) || (ACTIVITY.test(title) && !talk.test(title));
  // A long sentence only counts as a list of plans, each with its own day or time and a short name.
  if (words > 14 || said.length > 120) {
    const many = severalEvents(text.replace(have, '').replace(/^(?:a|an|my|our|the)\s+/i, ''), now, { ring, happens });
    return many && [...many.summary.matchAll(/“([^”]+)”/g)].every(([, title]) => title.split(' ').length <= 5 && !talk.test(title)) ? many : null;
  }
  // "I need to turn in my permission slip by Thursday": on the calendar, with a reminder, so it gets done.
  const must = /^i(?:'ve)?\s+(?:(?:need|have|got)\s+to|gotta(?:\s+to)?|hafta)\s+(?!talk\b|know\b|go\b|be\b|stop\b|get better\b)(.+)$/i.exec(text);
  if (must) {
    const read = parseQuickAdd(must[1], now); const { date, time } = readWhen(must[1], now);
    return read && date && read.title.split(' ').length <= 9 ? eventProposal({ ...read, date: parseDay(must[1], now) || read.date }, { ring: true }) : read && time && read.title.split(' ').length <= 9 ? eventProposal(read, { remind: true }) : null;
  }
  // "Turn in my permission slip tomorrow", "pay Jake back by Friday": something to do that day, so it reminds you.
  if (TO_DO.test(text)) {
    const read = parseQuickAdd(text, now); const { date, repeat } = readWhen(text, now);
    if (read && (date || repeat !== 'none') && read.title.split(' ').length <= 9) return eventProposal({ ...read, date: repeat === 'none' ? parseDay(text, now) || read.date : read.date }, { ring: true });
    // "Pick up my sister at 3": today, as a reminder.
    if (read?.time && read.title.split(' ').length <= 6 && !/\s(?:and|or)\s/i.test(text)) return eventProposal(read, { remind: true });
  }
  // "I have a math quiz tomorrow", "I got a dentist appointment Tuesday": the thing you have, not you.
  const mine = have.exec(text)?.[0];
  if (mine && /\b(?:have|got|'ve|there)\b/i.test(mine)) text = text.slice(mine.length);
  text = text.replace(/^let'?s\s+/i, '').replace(/^(?:a|an|my|our|the)\s+/i, '');
  const both = /^(?:anything|any|something|nothing|what|when|where|who|why|how|which|is|are|do|does|can|tell|show|explain|write|teach|make|give|read|help)\b/i.test(text) ? null : severalEvents(text, now, { ring, happens });
  if (both) return both;
  if (!/^no (?:school|class|practice|work)\b/i.test(text) && /^(?:anything|any|something|nothing|what|when|where|who|why|how|which|is|are|am|do|does|can|will|may|tell|show me|give|explain|write|make|teach|quiz me|talk|pray|play|start|open|go|remind|move|push|shift(?!\s+(?:is|starts?|on|at|from|to(?:day|night|morrow)|this|next|\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day))|bump|reschedule|postpone|change|switch|hide|delete|cancel|remove|i|you|he|she|they|it|we|please|thanks?|yes|no|to|sign|log|stop|skip|call(?! of\b)|note|search|find|solve)\b/i.test(text)) return null;
  const when = readWhen(text, now);
  if (!when.date && when.repeat === 'none' && !when.time) return null;
  const read = parseQuickAdd(text, now);
  if (!read || !/[a-z]{2}/i.test(read.title) || read.title.split(' ').length > 8) return null;
  // "Dad's birthday is June 9" → "Dad's birthday"; "Friday is my recital" → "Recital"
  const title = read.title.replace(/\s+(?:is|are|will be|starts?|happens)$/i, '').replace(/^(?:is|are|will be)\s+(?:(?:my|our|the|an?)\s+)?(.)/i, (all, letter) => letter.toUpperCase());
  const thing = happens(title) || read.minutes > 0 || /\bnap\b/i.test(title); // a length says it's planned: "nap 30 min at 3"
  // With no day named ("gym at 6") or after "I have…", it has to be the kind of thing people schedule.
  if ((!when.date && when.repeat === 'none') || mine ? !thing || title.split(' ').length > 5 : !read.time && !thing) return null;
  // "Friday", said on a Friday, is next week's (the Calendar's box keeps today, where you can see it).
  const card = eventProposal({ ...read, title, ...(read.repeat === 'none' ? { date: parseDay(text, now) || read.date } : {}) }, { ring });
  if (card && /\b(?:funeral|memorial|visitation)\b/i.test(title)) card.summary = `I’m so sorry. ${card.summary}`;
  return card;
}

// ---------- Changing what's there ----------
const COUNT = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4 };
/** "push the science fair back a week", "move practice an hour later" */
function shift(said, now, state) {
  // "Push practice back 30 minutes today": one day of something that repeats.
  const which = /\s+(?:(?:just|only)\s+)?(today|tonight|tomorrow|this week|next week)(?:\s+only)?[.!]?$/i.exec(said)?.[1].toLowerCase();
  const name = which && /^(?:please\s+|can you\s+)?(?:push|move|shift|bump)\s+(?:my\s+|the\s+)?(.+?)\s+(?:back|forward|up|out|down|by|an?|\d)/i.exec(said)?.[1];
  const amount = which && /(an?|half an?|\d{1,3})\s*(min(?:ute)?s?|hours?|hrs?)\b/i.exec(said);
  const weekly = name && amount ? findEvent(name, state, now) : null;
  if (weekly?.time && weekly.recurrence?.frequency && weekly.recurrence.frequency !== 'none') {
    const minutes = (/^half/i.test(amount[1]) ? 0.5 : Number(amount[1]) || 1) * (/^h/i.test(amount[2]) ? 60 : 1) * (/\b(?:forward|up|earlier|sooner)\b/i.test(said) ? -1 : 1);
    const at = new Date(`2000-01-01T${weekly.time}`); at.setMinutes(at.getMinutes() + minutes);
    const time = `at ${at.getHours() % 12 || 12}:${String(at.getMinutes()).padStart(2, '0')}${at.getHours() < 12 ? 'am' : 'pm'}`;
    return moveProposal(weekly, time, now, { one: { week: /^(this|next)/.exec(which)?.[1] || '', day: /week/.test(which) ? '' : which.replace('tonight', 'today'), date: '' } });
  }
  const match = /^(?:please\s+|can you\s+)?(?:push|move|shift|bump)\s+(?:my\s+|the\s+)?(.+?)\s+(?:(back|forward|up|out|down)\s+)?(?:by\s+)?(an?|one|two|three|four|\d{1,3})\s+(minute|min|hour|day|week|month)s?(?:\s+(later|earlier|back|forward|sooner))?[.?!]?$/i.exec(said);
  if (!match || !(match[2] || match[5])) return null;
  const event = findEvent(match[1], state, now);
  if (!event) return null;
  const count = (COUNT[match[3].toLowerCase()] || Number(match[3])) * (/^(?:forward|up|earlier|sooner)$/i.test(match[5] || match[2]) ? -1 : 1);
  const unit = match[4].toLowerCase();
  if (/^(?:min|hour)/.test(unit) && !event.time) return null;
  const at = new Date(`${event.date}T${event.time || '12:00'}`);
  if (unit.startsWith('min')) at.setMinutes(at.getMinutes() + count); else if (unit === 'hour') at.setHours(at.getHours() + count); else if (unit === 'month') at.setMonth(at.getMonth() + count); else at.setDate(at.getDate() + count * (unit === 'week' ? 7 : 1));
  const time = event.time ? ` at ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
  return moveProposal(event, `${dateKey(at)}${time}`, now, { exact: true });
}
/** "move robotics to 5", with no robotics on the calendar. (The AI can work out what was meant, so with it this waits.) */
function nothingToMove(said, now, state, { ai }) {
  const by = ai ? null : /^(?:move|push|shift|bump)\s+(?:my\s+|the\s+)?(.+?)\s+(?:back|forward|up|out|down)\b.*\b(?:min(?:ute)?s?|hours?|hrs?|days?|weeks?)\b/i.exec(said);
  if (by && !findEvent(by[1], state, now)) return show(`I don’t see “${by[1].toLowerCase()}” on your calendar, so I can’t move it.`, [to('Open calendar', 'calendar.html')]);
  const match = ai ? null : /^(?:move|reschedule|push|shift|bump)\s+(?:my\s+|the\s+)?(.+?)\s+(?:to|until|till)\s+(.+?)[.?!]?$/i.exec(said);
  const when = match && readWhen(/^\d{1,2}(?::\d{2})?\b/.test(match[2]) ? `at ${match[2]}` : match[2], now);
  return when && (when.date || when.time) ? show(`I don’t see “${match[1].toLowerCase()}” on your calendar, so I can’t move it. To add it, say its name with a day, like “${match[1].toLowerCase()} Friday at 4”.`, [to('Open calendar', 'calendar.html')]) : null;
}
/** "rename chemistry test to chem final": an event, or else a goal or a habit */
function rename(said, now, state) {
  const match = /^(?:please\s+|can you\s+)?rename\s+(?:my\s+|the\s+)?(?:(?:goal|habit|event)\s+)?(.+?)\s+to\s+(.+?)[.?!]?$/i.exec(said);
  if (!match) return null;
  const name = match[2].replace(/^["']|["']$/g, ''); const title = `${name.charAt(0).toUpperCase()}${name.slice(1)}`.slice(0, 120);
  const [list, item] = [['calendarEvents', findEvent(match[1], state, now)], ['goals', closest(state.goals, match[1])], ['habitDefinitions', closest(state.habitDefinitions.filter(habit => !habit.archived), match[1])]].find(([, found]) => found) || [];
  if (!item) return null;
  const set = value => update(draft => { const target = draft[list].find(one => one.id === item.id); if (target) target.title = value; });
  return { kind: 'rename', confirm: 'Rename it', href: { calendarEvents: 'calendar.html', goals: 'future.html', habitDefinitions: 'habits.html' }[list], summary: `Rename “${item.title}” to “${title}”.`, apply() { set(title); return { text: `It’s “${title}” now.`, undo: () => set(item.title) }; } };
}
/** "delete my goal learn 50 verbs", "remove the water habit" */
function remove(said, now, state) {
  const match = /^(?:please\s+|can you\s+)?(?:delete|remove|stop tracking)\s+(?:my\s+|the\s+)?(?:(goal|habit)\s+(?:to\s+|of\s+|called\s+)?(.+?)|(.+?)\s+(goal|habit))[.?!]?$/i.exec(said);
  if (!match) return null;
  const kind = (match[1] || match[4]).toLowerCase(); const wanted = match[2] || match[3];
  const item = closest(kind === 'goal' ? state.goals : state.habitDefinitions.filter(habit => !habit.archived), wanted);
  if (!item) return show(`I don’t see a ${kind} called “${wanted}”.`, kind === 'goal' ? GOALS : HABITS);
  if (kind === 'habit') {
    const archive = on => update(draft => { const habit = draft.habitDefinitions.find(one => one.id === item.id); if (habit) habit.archived = on; });
    return { kind: 'habit-delete', confirm: 'Remove it', href: 'habits.html', summary: `Remove the habit “${item.title}”. The days you did it stay in your history.`, apply() { archive(true); return { text: `“${item.title}” is off your list.`, undo: () => archive(false) }; } };
  }
  return { kind: 'goal-delete', confirm: 'Delete it', href: 'future.html', summary: `Delete the goal “${item.title}”${item.log?.length || item.steps?.length ? ' and its progress' : ''}.`, apply() { const at = getState().goals.findIndex(goal => goal.id === item.id); update(draft => { draft.goals = draft.goals.filter(goal => goal.id !== item.id); }); return { text: `Deleted “${item.title}”.`, undo: () => update(draft => { draft.goals.splice(Math.max(0, at), 0, item); }) }; } };
}

// ---------- Goals ----------
const GOALS = [to('Open goals', 'future.html')];
const goalLine = goal => { const total = goal.target ? `${progressOf(goal)} of ${goal.target}${goal.unit ? ` ${goal.unit}` : ''} (${percentOf(goal)}%)` : goal.steps?.length ? `${goal.steps.filter(step => step.done).length} of ${plural(goal.steps.length, 'step')}` : ''; return `${goal.title}${total ? `: ${total}` : ''}${goal.dueDate ? ` · due ${dayText(goal.dueDate)}` : ''}`; };
function goals(said, now, state) {
  const open = state.goals.filter(goal => !goal.done);
  if (/^(?:(?:show|list|see|tell)(?: me)?|what(?:'s| is| are|s))?(?: all)?(?: of)? ?my (?:current |open )?goals?(?: list)?\??$|^(?:what|which) goals do i (?:have|still have|have left)\??$|^do i have any goals\??$/i.test(said)) {
    return open.length ? show(`Your goals:\n${open.slice(0, 10).map(goal => `• ${goalLine(goal)}`).join('\n')}`, GOALS) : show('No open goals yet. Try “Add learning guitar to my goals”.', GOALS);
  }
  if (/^(?:how (?:close|far)\b|how am i doing (?:on|with)\b|how(?:'s| is|s) my\b.*\bgoal\b|how many\b.*\bhave i\b|am i on track\b)/i.test(said)) {
    const goal = closest(open, said);
    if (!goal && /^am i on track\b/i.test(said) && open.length) return show(`Your goals:\n${open.slice(0, 6).map(item => { const { label } = paceOf(item, getDayKey(now)); return `• ${goalLine(item)}${label ? `. ${label}` : ''}`; }).join('\n')}`, GOALS);
    // "How am I doing on my goals?": all of them.
    if (!goal && /\bgoals\b/i.test(said) && open.length) return show(`Your goals:\n${open.slice(0, 6).map(item => { const { label } = paceOf(item, getDayKey(now)); return `• ${goalLine(item)}${label ? `. ${label}` : ''}`; }).join('\n')}`, GOALS);
    if (!goal) return null;
    const pace = paceOf(goal, getDayKey(now));
    return show(`${goalLine(goal)}.${pace.label ? ` ${pace.label}.` : ''}`, GOALS);
  }
  const target = /^(?:please\s+)?(?:change|update|set|make|raise|lower)\s+(?:my\s+|the\s+)?(.+?)\s+goal\s+to\s+(\d+(?:\.\d+)?)\b/i.exec(said);
  if (target) {
    const goal = closest(open.filter(item => item.target), target[1]); const next = Number(target[2]);
    if (!goal || !(next > 0)) return null;
    const [title, was] = [goal.title, goal.target];
    const set = (value, name) => update(draft => { const item = draft.goals.find(one => one.id === goal.id); if (item) { item.target = value; item.title = name; } });
    return { kind: 'goal-target', confirm: 'Change it', href: 'future.html', summary: `Change the target of “${title}” from ${was} to ${next}${goal.unit ? ` ${goal.unit}` : ''}.`, apply() { set(next, title.replace(new RegExp(`\\b${was}\\b`), String(next))); return { text: `The target is ${next}${goal.unit ? ` ${goal.unit}` : ''} now.`, undo: () => set(was, title) }; } };
  }
  // "Save $200 by June", "memorize Romans 8 by Easter": weeks away, so a goal and not something on one day.
  if (/^(?:save|earn|lose|gain|bench|squat|deadlift|run|read|learn|memorize|master)\s.+\sby\s/i.test(said) && !/\?$/.test(said)) {
    const by = readWhen(said, now);
    if (by.date && !by.time && by.date - startOf(now) > 13 * 864e5) return parseCommand(`Goal: ${said}`, now);
  }
  // "I finished the book" is one more toward "Read 12 books"
  const oneMore = /^(?:i(?:'ve| have)?\s+)?(?:just\s+)?(?:finished|completed|read)\s+(?:an?|the|my|another|one)\s+([a-z]+)[.!]?$/i.exec(said);
  if (oneMore && open.some(item => item.target > 1 && item.unit && stem(item.unit.toLowerCase()) === stem(oneMore[1].toLowerCase()))) return goals(`i read 1 ${oneMore[1]}`, now, state);
  // "I read 1 book", "log 2 miles", "add 10 pages to my reading goal"
  const log = /^(?:i(?:'ve| have)?\s+(?:just\s+)?|just\s+)?(log|logged|add|added|read|ran|did|finished|completed|saved|wrote|practiced|learned|walked|biked|swam)\s+(\d+(?:\.\d+)?)\s+(?:more\s+)?([a-z]+)\b/i.exec(said);
  if (!log || /\?$/.test(said)) return null;
  const goal = open.find(item => item.target && item.unit && stem(item.unit.toLowerCase()) === stem(log[3].toLowerCase()));
  if (!goal) return null;
  const amount = Number(log[2]);
  const after = Math.round((progressOf(goal) + amount) * 100) / 100;
  const unit = amount === 1 && goal.unit.endsWith('s') ? goal.unit.slice(0, -1) : goal.unit;
  return {
    kind: 'goal-log', confirm: `Add ${amount} ${unit}`, href: 'future.html',
    summary: `Add ${amount} ${unit} to “${goal.title}”: ${after} of ${goal.target}${after >= goal.target ? '. That finishes it!' : ''}.`.replace('!.', '!'),
    apply() {
      const entry = { date: getDayKey(now), amount };
      const change = edit => update(draft => { const item = draft.goals.find(one => one.id === goal.id); if (item) edit(item); });
      change(item => { item.log.push(entry); });
      return { text: `Logged. “${goal.title}” is at ${after} of ${goal.target}.`, undo: () => change(item => { item.log.splice(item.log.findLastIndex(one => one.date === entry.date && one.amount === amount), 1); }) };
    }
  };
}

// ---------- Today and habits ----------
const HABITS = [to('Open habits', 'habits.html')];
function today(said, now, state) {
  if (!/^(?:what|which|whats|show me what|anything)\b.*\b(?:left|remaining|still (?:open|to do)|to do)\b/i.test(said) || !/\b(?:habits?|today|three|to do|left)\b/i.test(said) || /\b(?:minutes?|hours?|weeks?|months?|goals?|homework|money)\b/i.test(said)) return null;
  const key = getDayKey(now);
  const areas = state.dailyPicks.filter(area => !isDone(area, state, key)).map(area => AREA_INFO[area].label);
  const habits = state.habitDefinitions.filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs) && !state.habitLogs[key]?.[habit.id]).map(habit => habit.title);
  if (!areas.length && !habits.length) return show('Nothing left. Your Daily Three and your habits are done for today. 🎉', HABITS);
  return show([areas.length ? `Daily Three left: ${listOf(areas)}.` : 'Your Daily Three is done.', habits.length ? `Habits left:\n${habits.map(title => `• ${title}`).join('\n')}` : 'No habits left today.'].join('\n'), HABITS);
}
function habitDone(said, now, state) {
  const day = getDayKey(now);
  if (/^(?:i\s+)?(?:just\s+)?(?:did|finished|completed)\s+(?:all\s+)?(?:of\s+)?(?:my\s+|the\s+)?(?:other\s+)?habits\b(?:\s+(?:today|for today))?[.!]?$|^(?:please\s+)?(?:check off|mark|complete)\s+(?:all|every)\b.*\bhabits?\b/i.test(said)) {
    const left = state.habitDefinitions.filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs) && state.habitLogs[day]?.[habit.id]?.status !== 'yes');
    if (!left.length) return show('Your habits are already checked off for today. Nice.', HABITS);
    return { kind: 'habits-done', confirm: 'Check them off', href: 'habits.html', summary: `Check off ${left.length === 1 ? '' : `${left.length} habits for today: `}${listOf(left.map(habit => `“${habit.title}”`))}${left.length === 1 ? ' for today' : ''}.`, apply() { left.forEach(habit => logHabit(habit.id, 'yes')); return { text: `${plural(left.length, 'habit')} checked off.`, undo: () => left.forEach(habit => clearHabitLog(habit.id)) }; } };
  }
  if (/^(?:did i|have i)\s+(?:do|done|finish(?:ed)?|complete[d]?|check(?:ed)?(?: off)?)\s+(?:all\s+)?(?:of\s+)?(?:my\s+|the\s+)?habits?\b/i.test(said)) {
    const due = state.habitDefinitions.filter(habit => !habit.archived && (isScheduled(habit, now, state.habitLogs) || state.habitLogs[day]?.[habit.id]));
    const [done, open] = [due.filter(habit => state.habitLogs[day]?.[habit.id]?.status === 'yes'), due.filter(habit => state.habitLogs[day]?.[habit.id]?.status !== 'yes')].map(list => list.map(habit => habit.title));
    return show(!due.length ? 'No habits are set for today.' : [done.length ? `Done today: ${listOf(done)}.` : 'None checked off yet today.', open.length ? `Still open: ${listOf(open)}.` : 'That’s all of them. Nice.'].join('\n'), HABITS);
  }
  const back = /^(?:please\s+)?(?:uncheck|unmark|untick)\s+(?:my\s+|the\s+)?(.+?)[.!]?$/i.exec(said);
  if (back) {
    const habit = closest(state.habitDefinitions.filter(item => !item.archived && state.habitLogs[day]?.[item.id]?.status === 'yes'), back[1]);
    return habit ? { kind: 'habit-undo', confirm: 'Uncheck it', href: 'habits.html', summary: `Take back today’s check for “${habit.title}”.`, apply() { clearHabitLog(habit.id); return { text: `“${habit.title}” is open again.`, undo: () => logHabit(habit.id, 'yes') }; } } : show('Nothing by that name is checked off today.', HABITS);
  }
  if (/\?$/.test(said) || said.split(/\s+/).length > 8 || /\b(?:not|didn'?t|never|haven'?t|because|and)\b/i.test(said)) return null;
  const match = /^(?:i\s+)?(?:check|tick|cross|mark|checked|ticked|crossed|marked) off\s+(?:my\s+)?(.+?)$/i.exec(said) || /^(?:check|tick|mark)\s+(?:my\s+)?(.+?)\s+(?:off|as done|done)$/i.exec(said) || /^(?:i(?:'ve| have)?\s+|(?=just\s))(?:just\s+|already\s+)?((?:drank|did|read|prayed|stretched|walked|ran|meditated|journaled|exercised|worked out|studied|slept|wrote|practiced|finished|completed|took|cleaned|made|ate|went)\b.*)$/i.exec(said);
  if (!match) return null;
  const habits = state.habitDefinitions.filter(habit => !habit.archived);
  const habit = closest(habits, match[1].replace(/worked out/i, 'workout'));
  if (!habit) return null;
  if (state.habitLogs[getDayKey(now)]?.[habit.id]?.status === 'yes') return show(`“${habit.title}” is already checked off today. Nice.`, HABITS);
  return { kind: 'habit-done', summary: `Check off your habit “${habit.title}” for today.`, confirm: 'Check it off', href: 'habits.html', apply() { logHabit(habit.id, 'yes'); return `“${habit.title}” is checked off for today.`; } };
}

// ---------- Workouts ----------
const CARDIO = { run: 'Run', ran: 'Run', jog: 'Run', jogged: 'Run', walk: 'Walk', walked: 'Walk', bike: 'Bike', biked: 'Bike', cycle: 'Bike', cycled: 'Bike', swim: 'Swim', swam: 'Swim', row: 'Row', rowed: 'Row', hike: 'Hike', hiked: 'Hike' };
function cardio(said, now, state) {
  const verb = /^(?=(?:ran|jogged|walked|biked|cycled|swam|rowed|hiked)\b)(ran|jogged|walked|biked|cycled|swam|rowed|hiked)\b/i.exec(said) || /^(?:please\s+)?(?:log|record|add|i(?:'ve| have)?(?: just)?|just|went for|did)\b.*?\b(run|ran|jog|jogged|walk|walked|bike|biked|cycle|cycled|swim|swam|row|rowed|hike|hiked)\b/i.exec(said);
  if (!verb || /\?$|\b(?:want|goal|habit|every|tomorrow|calendar|will|going to)\b/i.test(said) || said.split(/\s+/).length > 14) return null;
  const type = CARDIO[verb[1].toLowerCase()];
  const stop = /\b(?:in|time(?: of)?|at)\s+(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\b(?!\s*(?:am|pm))/i.exec(said); // a finishing time: 7:30, 24:48, 1:52:10
  const time = stop ? null : /(\d+(?:\.\d+)?)[- ]?(hours?|hrs?|h|minutes?|mins?|min|m)\b/i.exec(said.replace(/\d+(?:\.\d+)?\s*(?:meters|metres|km|k|miles?|mi)\b/gi, ''));
  const far = /(\d+(?:\.\d+)?)[- ]?(miles?|mi|kilometers?|kilometres?|km|k|meters|metres)\b/i.exec(said.replace(/\b(?:a\s+)?half[- ]marathon\b/i, '13.1 miles').replace(/\b(?:a\s+)?marathon\b/i, '26.2 miles').replace(/\b(half an?|an?|one|two|three)\s+(?=(?:miles?|mi|k|km|kilomet(?:er|re)s?)\b)/i, word => `${/^half/i.test(word) ? 0.5 : COUNT[word.trim().toLowerCase()]} `));
  if (!time && !far && /\blaps?\b/i.test(said)) return show('Nice! How long did it take? Type “I swam for 30 minutes” and I’ll log it.', [to('Open the cardio log', 'workouts.html#cardio')]);
  if (!time && !far) return null;
  if (stop && !far) return null;
  const metric = far && /^k/i.test(far[2]); const meters = far && /^met/i.test(far[2]);
  if (!time && !stop) return show(`Nice! How long did it take? Type “I ${{ Run: 'ran', Walk: 'walked', Bike: 'biked', Swim: 'swam', Row: 'rowed', Hike: 'hiked' }[type]} ${far[1]} ${far[2]} in 30 minutes” and I’ll log it.`, [to('Open the cardio log', 'workouts.html#cardio')]);
  const minutes = stop ? Math.round((Number(stop[1] || 0) * 60 + Number(stop[2]) + Number(stop[3]) / 60) * 100) / 100 : Math.round(Number(time[1]) * (/^h/i.test(time[2]) ? 60 : 1));
  const lasted = stop ? stop[0].replace(/^\D+/, '') : `${minutes} minutes`;
  if (!(minutes > 0) || minutes > 1440) return null;
  const distanceKm = far ? Math.round(Number(far[1]) * (meters ? 0.001 : metric ? 1 : 1.609344) * 1000) / 1000 : 0;
  const entry = { type, distanceKm, minutes, date: getDayKey(now) };
  const distance = far ? `${far[1]} ${meters ? 'm' : metric ? 'km' : 'mi'}` : '';
  const pace = distanceKm ? describeDistance(entry, state.workoutPrefs.unit === 'lb' ? 'mi' : 'km').pace : '';
  return {
    kind: 'cardio', confirm: 'Log it', href: 'workouts.html#cardio',
    summary: `Log today’s ${type.toLowerCase()}: ${[distance, lasted, pace].filter(Boolean).join(', ')}. It counts as your workout.`,
    apply() {
      const id = `cardio-${crypto.randomUUID()}`; const log = `workout-${Date.now()}`;
      update(draft => { draft.cardioLogs = [{ id, ...entry }, ...draft.cardioLogs].slice(0, 500); draft.workoutLogs.unshift({ id: log, title: `${type}${distance ? ` ${distance}` : ''}`, minutes: Math.max(1, Math.round(minutes)), date: entry.date }); draft.firstWeek.workoutLogged = true; });
      return { text: `${type} logged: ${stop ? lasted : plural(minutes, 'minute')}.`, undo: () => update(draft => { draft.cardioLogs = draft.cardioLogs.filter(item => item.id !== id); draft.workoutLogs = draft.workoutLogs.filter(item => item.id !== log); }) };
    }
  };
}
function lastLift(said, now, state) {
  if (/^(?:what(?:'s|s| is| was)?|how much is|show(?: me)?)\s+my\b.*\b(?:best|max|heaviest|record|pr|pb)\b/i.test(said) && !/\b(?:goals?|streak|friend|subject|class|time)\b/i.test(said)) {
    const wanted = stems(said).filter(word => !['best', 'max', 'heaviest', 'record', 'pr', 'pb', 'set', 'show', 'what', 'how', 'much', 'lift', 'personal'].includes(word));
    let top = null;
    state.workoutSessions.forEach(session => session.exercises.filter(item => stems(item.name).some(word => wanted.includes(word))).forEach(item => item.sets.forEach(set => { const size = (Number(set.weight) || 0) * 1000 + Number(set.reps); if (!top || size > top.size) top = { size, set, name: item.name, date: session.date }; })));
    if (!top && /\b(?:bench|squat|deadlift|press|curl|row|lift|pull.?ups?|push.?ups?)\b/i.test(said)) return show('I don’t have a record for that yet. Do it in a workout with its weight and reps, and I’ll keep your best.', [to('Open Workouts', 'workouts.html#plan')]);
    if (top) return show(`${top.name}: your best set is ${formatSet(top.set)}, on ${dayText(top.date)}.`, [to('Personal records', 'workouts.html#history')]);
  }
  if (!/^(?:how (?:much|many|heavy)|what)\b.*\b(?:did i|have i|i)\b/i.test(said) || !/\b(?:last (?:time|week|workout)|lift(?:ed)?|squat|bench|deadlift|press|curl|row|reps?)\b/i.test(said) || /\b(?:should|can|need)\b/i.test(said)) return null;
  const wanted = stems(said);
  for (const session of [...state.workoutSessions].sort((a, b) => b.finishedAt - a.finishedAt)) {
    const exercise = session.exercises.find(item => item.sets.length && stems(item.name).some(word => wanted.includes(word)));
    if (exercise) return show(`${exercise.name}, ${dayText(session.date)}: ${exercise.sets.map(formatSet).join(', ')}.`, [to('Training history', 'workouts.html#history')]);
  }
  return /\b(?:bench|squat|deadlift|press|curl|row|lift)\w*\b.*\blast\b/i.test(said) ? show('I don’t see that one in your workouts yet. Tell me your sets, like “I did 3 sets of 8 on bench at 135”, and I’ll remember.', [to('Open Workouts', 'workouts.html#plan')]) : null;
}
function focusTimer(said, now) {
  if (/^(?:please\s+)?(?:stop|end|cancel|turn off|quit)\s+(?:my |the )?(?:focus |study )?(?:timer|pomodoro|session|focus)[.!]?$/i.test(said)) {
    const run = readFocusRun();
    if (!focusUnderway(run)) return show('No timer is running right now.', [to('Open the focus timer', 'focus.html#timer')]);
    return { kind: 'timer-stop', confirm: 'Stop it', href: 'focus.html#timer', summary: 'Stop the focus timer. This round won’t count.', apply() { clearFocusRun(); return { text: 'Timer stopped.', undo: () => saveFocusRun(run) }; } };
  }
  const match = /^(?:please\s+)?(?:start|set|run)\s+(?:a |the )?timer\s+(?:for\s+)?()(\d{1,3})\s*(?:m|min(?:ute)?s?)?[.!]?$/i.exec(said)
    || /^(?:please\s+)?(?:start|begin|set|run)\s+(?:a |an |my |the )?(?:(\d{1,3})[- ]?(?:min(?:ute)?s?)?\s+)?(?:focus|pomodoro|study|homework|timer)\b(?:\s+(?:timer|session|for\s+(\d{1,3})\s*min(?:ute)?s?))?[.!]?$/i.exec(said)
    || /^(?:pomodoro|focus (?:time|mode|session)|let'?s focus|time to (?:focus|study)|(?:start|begin) (?:studying|working|focusing)|study time)[.!]?$/i.exec(said)
    || /^(\d{1,3})[- ]?min(?:ute)?s?\s+(?:of\s+)?(?:focus|timer|pomodoro|study)(?:\s+(?:timer|session))?[.!]?$|^timer(?: for)? (\d{1,3})[- ]?(?:m|min(?:ute)?s?)?[.!]?$/i.exec(said);
  if (!match) return null;
  const minutes = Math.max(5, Math.min(120, Number(match[1] || match[2]) || getState().focusPrefs.focusMinutes));
  const running = readFocusRun();
  if (focusUnderway(running)) return show('A focus timer is already going. Its time shows at the bottom of the screen.', [to('Open the focus timer', 'focus.html#timer')]);
  return {
    kind: 'timer', confirm: 'Start', href: 'focus.html#timer', summary: `Start ${minutes} minutes of focus now.`,
    apply() {
      const at = Date.now();
      saveFocusRun({ phase: 'focus', cycles: running?.cycles || 0, total: minutes * 60, remaining: minutes * 60, running: true, endsAt: at + minutes * 60_000, startedAt: at, withered: false, taskId: '', leftAt: 0, savedAt: at });
      return { text: `Started: ${minutes} minutes. Phone away, one task.`, undo: () => clearFocusRun() };
    }
  };
}

// ---------- Study ----------
function study(said, now, state, { ai }) {
  if (manySessions(said)) return ai ? null : show('I add study sessions one at a time: say one with a day, like “chemistry study session Monday at 4”. For a test, say “chemistry test Friday”, and I’ll plan the sessions before it.', [to('Open calendar', 'calendar.html')]);
  if (/\bcards?\b.*\bdue\b|\bdue\b.*\bcards?\b/i.test(said) && said.split(' ').length <= 9) {
    const due = dueCount(state);
    return show(due ? `${plural(due, 'flashcard')} due. A few minutes a day keeps them in your head.` : 'No flashcards due right now. You’re caught up.', [to(due ? 'Study now' : 'Open Study', 'focus.html#study')]);
  }
  const graded = Object.entries(state.studyGrades).filter(([, entry]) => weightedGrade(entry) !== null);
  const calculator = [to('Open the grade calculator', 'focus.html#study-tools')];
  const line = ([name, entry]) => { const grade = weightedGrade(entry); return `${name}: ${Math.round(grade * 10) / 10}% (${letter(grade)})`; };
  const forClass = () => graded.find(([name]) => stems(said).includes(stem(name.toLowerCase()))) || (graded.length === 1 ? graded[0] : null);
  if (/^(?:what(?:'s| is| are|s)|show(?: me)?|how(?:'s| is| are)) my\b.*\b(?:grades?|average|percentage)\b/i.test(said) && !/\bgpa\b/i.test(said)) {
    const one = /\b(?:grades?|average|percentage)\s+in\b|\bmy\s+\S+\s+(?:grade|average|percentage)\b/i.test(said) ? forClass() : null;
    if (!graded.length) return show('No scores entered yet. Add your test, quiz and homework scores and I can tell you your grade and what you need next.', calculator);
    return show(one ? `${line(one)}, from the scores you’ve entered.` : `From the scores you’ve entered:\n${graded.map(item => `• ${line(item)}`).join('\n')}`, calculator);
  }
  if (/^what (?:do|would|score do|grade do) i need\b/i.test(said) && /\b(?:test|final|exam|grade|get an?|a [abc]\b|class)\b/i.test(said)) {
    const one = forClass();
    if (!one) return show(graded.length ? `Which class? I have scores for ${listOf(graded.map(([name]) => name))}.` : 'Add your scores in the grade calculator first, then I can work it out.', calculator);
    const goal = /\ban? (a|b|c)([+-])?(?=\W|$)/i.exec(said.replace(/^what (?:do|would) i need/i, ''));
    const target = Number(/\b(\d{2,3})\s*%?/.exec(said)?.[1]) || { a: 93, b: 83, c: 73 }[goal?.[1]?.toLowerCase()] + ({ '+': 4, '-': -3 }[goal?.[2]] || 0) || one[1].target;
    const need = neededOnNextTest(one[1], target);
    if (need === null) return null;
    return show(`${line(one)}. To reach ${target}% overall you need ${need > 100 ? `more than 100 on the next test (about ${Math.ceil(need)}), so quizzes and homework matter too` : need <= 0 ? 'almost nothing: you’re already there' : `about ${Math.ceil(need)} on the next test`}.`, calculator);
  }
  if (/\bgpa\b/i.test(said) && /^(?:what(?:'s|s)?|show|how|calculate|my|check)\b/i.test(said) && !/\b(?:raise|improve|need|good|college|bring)\b/i.test(said)) {
    if (!graded.length) return show('No scores entered yet. Add them in the grade calculator and I can work out your GPA.', calculator);
    const points = { A: 4, 'A−': 3.7, 'B+': 3.3, B: 3, 'B−': 2.7, 'C+': 2.3, C: 2, 'C−': 1.7, 'D+': 1.3, D: 1, 'D−': 0.7 };
    const gpa = graded.reduce((sum, [, entry]) => sum + (points[letter(weightedGrade(entry))] || 0), 0) / graded.length;
    return show(`About ${gpa.toFixed(1)}, from the scores you’ve entered for ${listOf(graded.map(([name]) => name))}. That’s the usual 4.0 scale without extra points for honors, and schools count it differently.`, calculator);
  }
  if (/^(?:when should i study|when(?:'s| is) my next study|(?:what|which)\b.*\bshould i (?:study|work on|review)|what should i be studying)\b/i.test(said) || (!ai && /^(?:please\s+)?(?:make|create|build|give|plan)\b.*\bstudy (?:plan|schedule)\b/i.test(said))) {
    const { blocks } = sessionsFor(state, now);
    const words = stems(said);
    const named = blocks.filter(block => stems(block.name).some(word => words.some(one => word.startsWith(one) || one.startsWith(word))));
    // A test that isn't on the calendar yet: put it there, and its sessions come with it.
    const other = named.length ? '' : /\bstudy (?:plan|schedule)\s+for\s+(?:my\s+|the\s+|an?\s+)?(.+?)[.?!]?$/i.exec(said)?.[1] || '';
    if (/\b(?:test|quiz|exam|final|midterm)\b/i.test(other)) {
      const read = parseQuickAdd(other, now);
      if (read && readWhen(other, now).date) return eventProposal({ ...read, date: parseDay(other, now) || read.date });
      return show(`When is it? Say it with a day, like “${other} Friday”, and I’ll plan the sessions before it.`, [{ label: 'Add the day', fill: `${other} ` }]);
    }
    const next = (named.length ? named : blocks).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 4);
    if (!next.length) return show('Tell me when the test is, like “Chem test Friday at 8”, and I’ll plan the sessions before it.', CALENDAR);
    return show(`Before ${next[0].name}${/test|quiz|exam|final/i.test(next[0].name) ? '' : ' test'} (${dayText(next[0].examDate)}):\n${next.map(block => `• ${nice(block.date, block.time)}: ${block.kind.toLowerCase()}, ${block.minutes} min`).join('\n')}`, CALENDAR);
  }
  if (!ai && /^(?:please\s+)?(?:make|give|create|take|start|i want)\b.*\b(?:practice|mock) (?:test|quiz|exam)\b/i.test(said)) return show('Practice tests are in Study: they’re made from your flashcards, with an answer and a reason for each question.', [to('Open Study', 'focus.html#study')]);
  if (!ai && /^(?:please\s+)?(?:quiz|test) me\b/i.test(said)) return show('Quizzes are in Study: pick a class and tap Quiz me, or take a practice test from all your cards. Sign in and I can write you new questions here.', [to('Open Study', 'focus.html#study')]);
  if (!ai && /^(?:please\s+)?(?:make|create|write)\s+(?:me\s+)?(?:some\s+)?flash ?cards\b/i.test(said)) return show('Write or paste your notes and the flashcards make themselves: “Mole: 6.022 × 10²³ particles” becomes a card.', [to('Open Notes', 'focus.html#notes')]);
  if (!ai && /^(?:please\s+)?(?:teach me|explain)\b/i.test(said)) return show('The tutor teaches step by step: a cheat sheet, how it works, practice, then a quiz. It needs you to be signed in.', [to('Open the tutor', 'focus.html#tutor')]);
  return null;
}

// ---------- Everyday math ----------
// Each unit: [what it measures, its size, how it's written]. Two units convert when they measure the same thing.
const UNITS = {
  mm: ['length', 0.001], cm: ['length', 0.01], m: ['length', 1], km: ['length', 1000], in: ['length', 0.0254], ft: ['length', 0.3048], yd: ['length', 0.9144], mi: ['length', 1609.344],
  mg: ['weight', 0.001], g: ['weight', 1], kg: ['weight', 1000], oz: ['weight', 28.349523125], lb: ['weight', 453.59237],
  tsp: ['volume', 4.92892159], tbsp: ['volume', 14.7867648], cups: ['volume', 236.5882365], pints: ['volume', 473.176473], quarts: ['volume', 946.352946], gallons: ['volume', 3785.411784], ml: ['volume', 1], liters: ['volume', 1000],
  mph: ['speed', 1.609344], 'km/h': ['speed', 1],
  sec: ['time', 1], min: ['time', 60], hours: ['time', 3600], days: ['time', 86400], weeks: ['time', 604800]
};
const UNIT_NAMES = [[/^(?:miles?|mi)$/i, 'mi'], [/^(?:kilomet(?:er|re)s?|kms?|k)$/i, 'km'], [/^(?:millimet(?:er|re)s?|mm)$/i, 'mm'], [/^(?:yards?|yds?)$/i, 'yd'], [/^(?:pounds?|lbs?)$/i, 'lb'], [/^(?:kilos?|kilograms?|kgs?)$/i, 'kg'], [/^(?:milligrams?|mg)$/i, 'mg'], [/^(?:inch(?:es)?|in)$/i, 'in'], [/^(?:centimet(?:er|re)s?|cms?)$/i, 'cm'], [/^(?:feet|foot|ft)$/i, 'ft'], [/^(?:met(?:er|re)s?|m)$/i, 'm'], [/^(?:ounces?|oz)$/i, 'oz'], [/^(?:grams?|g)$/i, 'g'],
  [/^(?:teaspoons?|tsp)$/i, 'tsp'], [/^(?:tablespoons?|tbsp)$/i, 'tbsp'], [/^cups?$/i, 'cups'], [/^(?:pints?|pt)$/i, 'pints'], [/^(?:quarts?|qt)$/i, 'quarts'], [/^(?:gallons?|gal)$/i, 'gallons'], [/^(?:millilit(?:er|re)s?|ml)$/i, 'ml'], [/^(?:lit(?:er|re)s?|l)$/i, 'liters'],
  [/^mph$/i, 'mph'], [/^(?:kmh|kph|km\/h)$/i, 'km/h'],
  [/^(?:seconds?|secs?)$/i, 'sec'], [/^(?:minutes?|mins?)$/i, 'min'], [/^(?:hours?|hrs?)$/i, 'hours'], [/^days?$/i, 'days'], [/^weeks?$/i, 'weeks']];
const unitOf = word => UNIT_NAMES.find(([pattern]) => pattern.test(word || ''))?.[1];
const written = (amount, unit) => `${amount} ${Number(amount) === 1 && unit.length > 3 && unit.endsWith('s') ? unit.slice(0, -1) : unit}`;
const round = value => String(Math.round(value * 100) / 100);
/** One side of an equation as [how many x, the rest]: "3(x + 2)" is [3, 6]. Null when it isn't that kind of sum. */
function straight(side, letter) {
  const written = side.replace(/\s+/g, '').replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/');
  const marks = written.match(/\d+(?:\.\d+)?|\.\d+|[a-z]|[-+*/()]/gi) || [];
  if (!marks.length || marks.join('') !== written) return null;
  let at = 0;
  const one = () => {
    const mark = marks[at++];
    if (mark === '-' || mark === '+') { const [x, n] = one(); return mark === '-' ? [-x, -n] : [x, n]; }
    if (mark === '(') { const inside = sum(); if (marks[at++] !== ')') throw new Error('brackets'); return inside; }
    if (mark?.toLowerCase() === letter) return [1, 0];
    if (!/\d/.test(mark || '')) throw new Error('not a number');
    return [0, Number(mark)];
  };
  const product = () => {
    let [x, n] = one();
    while (marks[at] && !/^[-+)]$/.test(marks[at])) {
      const divide = marks[at] === '/';
      if (divide || marks[at] === '*') at += 1;
      const [a, b] = one();
      if ((x && a) || (divide && (a || !b))) throw new Error('not a straight line');
      [x, n] = divide ? [x / b, n / b] : [x * b + a * n, n * b];
    }
    return [x, n];
  };
  function sum() {
    let [x, n] = product();
    while (marks[at] === '+' || marks[at] === '-') { const sign = marks[at++] === '+' ? 1 : -1; const [a, b] = product(); x += sign * a; n += sign * b; }
    return [x, n];
  }
  try { const all = sum(); return at === marks.length ? all : null; } catch { return null; }
}
/** "Solve 3(x + 2) = 21", "2x + 3 = x + 7": brackets, and x on both sides, worked out step by step. */
function equation(said) {
  const match = /^(?:(?:can you |please )?(?:solve|find|work out|what(?:'s| is|s)?)\s+)?(?:for\s+[a-z]\s*[:,]?\s*(?:in|if|when)?\s*|[a-z]\s+(?:in|if|when)\s+)?([^=]+)=([^=]+?)[?.!\s]*$/i.exec(said);
  if (!match || /[a-z]{2}|\d\s*x\s*\d/i.test(`${match[1]} = ${match[2]}`)) return null;
  const letters = [...new Set(`${match[1]}${match[2]}`.toLowerCase().match(/[a-z]/g) || [])];
  const [left, right] = letters.length === 1 ? [straight(match[1], letters[0]), straight(match[2], letters[0])] : [];
  if (!left || !right) return null;
  const tidyUp = value => Math.round(value * 1e6) / 1e6;
  const side = ([x, n]) => { const many = tidyUp(x); const rest = tidyUp(n); return !many ? `${rest}` : `${many === 1 ? '' : many === -1 ? '-' : many}${letters[0]}${rest ? ` ${rest < 0 ? '-' : '+'} ${Math.abs(rest)}` : ''}`; };
  const [exact, over] = [left[0] - right[0], right[1] - left[1]];
  const [many, rest] = [tidyUp(exact), tidyUp(over)];
  const neat = (...values) => values.every(value => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6); // no "0.333333x" steps
  const asSaid = `${match[1].trim().replace(/\s+/g, ' ')} = ${match[2].trim().replace(/\s+/g, ' ')}`;
  const steps = [asSaid, neat(...left, ...right) ? `${side(left)} = ${side(right)}` : asSaid];
  if (!many) return show([...new Set(steps), rest ? `The ${letters[0]}s cancel out, so no number makes this true.` : `Both sides are the same, so every number works.`].join('\n'));
  let answer = `${tidyUp(over / exact)}`;
  if (Number.isInteger(many) && Number.isInteger(rest) && rest % many) { const shared = (a, b) => (b ? shared(b, a % b) : Math.abs(a)); const by = shared(rest, many) * Math.sign(many); answer = `${rest / by}/${many / by} (${Math.round(rest / many * 1000) / 1000})`; }
  return show([...new Set([...steps, neat(exact, over) ? `${side([many, 0])} = ${rest}` : asSaid, `${letters[0]} = ${answer}`])].join('\n'));
}

function math(said) {
  const text = said.replace(/^(?:what(?:'s| is|s)|calculate|how much is|convert)\s+/i, '').replace(/[?=\s]+$/, '');
  let match = /^(\d+(?:\.\d+)?)\s*(?:%|percent) (?:of|off) \$?(\d+(?:\.\d+)?)$/i.exec(text);
  if (match) { const part = Number(match[1]) * Number(match[2]) / 100; return /\boff\b/i.test(text) ? show(`${match[1]}% off ${match[2]} = ${round(Number(match[2]) - part)} (you save ${round(part)})`) : show(`${match[1]}% of ${match[2]} = ${round(part)}`); }
  const spoken = text.replace(/\s+squared\b/gi, ' ^ 2').replace(/\s+cubed\b/gi, ' ^ 3').replace(/\s+(?:times|multiplied by)\s+/gi, ' * ').replace(/\s+plus\s+/gi, ' + ').replace(/\s+minus\s+/gi, ' - ').replace(/\s+divided by\s+/gi, ' / ').replace(/\s+(?:to the power of|to the)\s+(\d+)(?:st|nd|rd|th)?(?:\s+power)?/gi, ' ^ $1');
  if (spoken !== text && /^[\d\s.+*/^()-]+$/.test(spoken)) { const value = evaluate(spoken); if (Number.isFinite(value)) return show(`${spoken.replace(/\*/g, '×').replace(/\//g, '÷')} = ${Number(value.toPrecision(10))}`); }
  match = /^(half|a third|one third|a quarter|a fourth|double|triple|twice) (?:of )?\$?(\d+(?:\.\d+)?)$/i.exec(text);
  if (match) { const by = { half: 1 / 2, 'a third': 1 / 3, 'one third': 1 / 3, 'a quarter': 1 / 4, 'a fourth': 1 / 4, double: 2, triple: 3, twice: 2 }[match[1].toLowerCase()]; return show(`${match[1].charAt(0).toUpperCase()}${match[1].slice(1).toLowerCase()}${by < 1 ? ' of' : ''} ${match[2]} = ${round(Number(match[2]) * by)}`); }
  match = /^(?:the )?(?:average|mean) of ([\d\s.,and&]+)$/i.exec(text);
  if (match) { const list = (match[1].match(/\d+(?:\.\d+)?/g) || []).map(Number); if (list.length > 1) return show(`The average of ${listOf(list.map(String))} = ${round(list.reduce((sum, value) => sum + value, 0) / list.length)}`); }
  match = /^(\d)\s*(?:'|ft|feet|foot)\s*(\d{1,2})\s*(?:"|in(?:ches)?)?\s+(?:in|to|into)\s+(cm|centimet(?:er|re)s|m|met(?:er|re)s)$/i.exec(text);
  if (match) { const cm = (Number(match[1]) * 12 + Number(match[2])) * 2.54; return show(`${match[1]} ft ${match[2]} in = ${/^c/i.test(match[3]) ? `${Math.round(cm * 10) / 10} cm` : `${round(cm / 100)} m`}`); }
  match = /^(-?\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s+(?:as|to|in|into)\s+(?:a\s+)?(?:percent(?:age)?|%)$/i.exec(text);
  if (match && Number(match[2])) return show(`${match[1]}/${match[2]} = ${round(Number(match[1]) / Number(match[2]) * 100)}%`);
  match = /^(?:the )?(square|cube) root of (\d+(?:\.\d+)?)$/i.exec(text.replace(/^sqrt\s*(?:of\s+)?\(?\s*(\d+(?:\.\d+)?)\s*\)?$/i, 'square root of $1'));
  if (match) return show(`${/^s/i.test(match[1]) ? '√' : '∛'}${match[2]} = ${round(/^s/i.test(match[1]) ? Math.sqrt(Number(match[2])) : Math.cbrt(Number(match[2])))}`);
  match = /^(-?\d+(?:\.\d+)?) (squared|cubed)$/i.exec(text);
  if (match) return show(`${match[1]}${/^s/i.test(match[2]) ? '²' : '³'} = ${round(Number(match[1]) ** (/^s/i.test(match[2]) ? 2 : 3))}`);
  match = /^(?:a )?(\d+(?:\.\d+)?)\s*(?:%|percent) tip (?:on|for) \$?(\d+(?:\.\d+)?)$/i.exec(text);
  if (match) { const money = value => `$${Number.isInteger(value) ? value : value.toFixed(2)}`; const tip = Math.round(Number(match[1]) * Number(match[2])) / 100; return show(`A ${match[1]}% tip on ${money(Number(match[2]))} is ${money(tip)}, so ${money(Math.round((Number(match[2]) + tip) * 100) / 100)} in all.`); }
  // One unknown: "solve 2x + 3 = 11", worked out step by step.
  match = /^(?:solve\s+)?(?:for x:?\s*)?(-?\d*(?:\.\d+)?)\s*\*?\s*x\s*(?:([+\-−])\s*(\d+(?:\.\d+)?))?\s*=\s*(-?\d+(?:\.\d+)?)$/i.exec(said.replace(/^(?:what(?:'s| is|s)|calculate)\s+/i, '').replace(/[?.\s]+$/, ''));
  if (match) {
    const [a, b, c] = [match[1] === '' ? 1 : match[1] === '-' ? -1 : Number(match[1]), match[3] ? Number(match[3]) * (match[2] === '+' ? 1 : -1) : 0, Number(match[4])];
    if (!a) return null;
    const steps = [`${match[1]}x${match[3] ? ` ${match[2]} ${match[3]}` : ''} = ${c}`, b ? `${match[1]}x = ${round(c - b)}` : '', a !== 1 ? `x = ${round(c - b)} ÷ ${a}` : '', `x = ${round((c - b) / a)}`].filter(Boolean);
    return show([...new Set(steps)].join('\n'));
  }
  const solved = equation(said);
  if (solved) return solved;
  match = /^how (?:many|much|far) (\w+) (?:is|are|in|are in|are there in) (-?\d+(?:\.\d+)?|an?|one) ?(\w+)$/i.exec(said.replace(/\?$/, ''));
  const [amount, from, into] = match ? [/^(?:an?|one)$/i.test(match[2]) ? 1 : Number(match[2]), match[3], match[1]] : (match = /^(-?\d+(?:\.\d+)?) ?°?(\w+) (?:to|in|into|as) °?(\w+)$/i.exec(text)) ? [Number(match[1]), match[2], match[3]] : [];
  if (!match) return null;
  if (/^(?:f|fahrenheit)$/i.test(from) && /^(?:c|celsius)$/i.test(into)) return show(`${amount}°F = ${Math.round((amount - 32) * 50 / 9) / 10}°C`);
  if (/^(?:c|celsius)$/i.test(from) && /^(?:f|fahrenheit)$/i.test(into)) return show(`${amount}°C = ${Math.round((amount * 9 / 5 + 32) * 10) / 10}°F`);
  const [a, b] = [unitOf(from), unitOf(into)];
  if (!a || !b || a === b || UNITS[a][0] !== UNITS[b][0]) return null;
  const value = amount * UNITS[a][1] / UNITS[b][1];
  return show(`${written(amount, a)} = ${written(b === 'lb' || b === 'kg' ? Math.round(value * 10) / 10 : value < 0.1 ? Number(value.toPrecision(3)) : round(value), b)}`);
}

function identity(said, now, state) {
  if (/^(?:please\s+)?(?:hide|remove|turn off|get rid of)\s+(?:the\s+|all\s+(?:the\s+)?)?(?:faith|bible|workouts?|fitness|study|school|calendar|goals?|journal|focus|habits?)\s+(?:stuff|sections?|parts?|things?)[.!]?$/i.test(said)) return show('You choose what shows. What you’ve saved stays, and you can bring a page back any time.', [to('Choose what shows', 'settings.html#section-options')]);
  if (/^(?:do you (?:remember|know)|what(?:'s| is|s)) my name\??$/i.test(said)) return state.name ? show(`You’re ${state.name}.`) : show('You haven’t told me yet. What should I call you?', [{ label: 'My name is…', fill: 'My name is ' }]);
  const pray = /^(?:please\s+|can you\s+|will you\s+)?pray (?:for|about)\s+(me\b)?/i.exec(said);
  if (pray) return show(pray[1] ? 'I’m software, so I can’t pray for you, but someone who loves you can. Is there one person you could ask today? You can write it down as a prayer too. I can’t see what you write there.' : 'I’m software, so I can’t pray, but you can. Write it down as a prayer and come back to it. I can’t see what you write there.', [to('Write a prayer', 'journal.html#prayer'), { label: 'Verse for today', ask: 'Verse for today' }]);
  if (/^(?:what do you (?:know|remember) about me|do you (?:remember|know) me|what have you (?:remembered|saved) about me)\??$/i.test(said)) {
    const facts = (state.studyMemory || []).slice(-6).map(fact => `• ${fact.text}`);
    return show(`${facts.length ? `You asked me to remember:\n${facts.join('\n')}\nI` : 'You haven’t asked me to remember anything yet. I'} also use what’s in the app, like your calendar, goals and habits. You choose what I can see.`, [to('What Meridian can see', 'settings.html#meridian-mentor')]);
  }
  if (!/^(?:who|what) are you\??$|^are you (?:a |an )?(?:real|human|person|robot|bot|ai|alive|chat ?gpt|gpt|claude|siri|gemini|alexa)\b|^what(?:'s| is) your name\??$|^who (?:made|built|created|runs) (?:you|this|alterity|this app)\??$/i.test(said)) return null;
  return show('I’m Meridian, the coach built into Alterity. I’m software, not a person. When you’re signed in, an AI model helps me write answers. I can add events, reminders, goals and habits, tell you what’s on your calendar, and help with school, workouts and faith.', []);
}

// ---------- Where things are ----------
const APP_VERBS = 'turn (?:on|off)|switch (?:on|off|to)|enable|disable|change|set(?: up)?|export|import|back ?up|delete|erase|hide|find|see|add|share|connect|sync|sign (?:in|out|up)|log (?:in|out)|install|use|open|reset|lock|mute|edit|invite|download|restore|pick|choose|get to|view|make|update';
function findPlace(said) {
  const words = said.replace(/[?.!]+$/, '');
  const match = /^(?:please\s+)?(?:open|go to|take me to|bring up|pull up)\s+(?:the |my |up )?(.+?)(?:\s+(?:page|screen|tab))?$/i.exec(words)
    || /^where(?:'s| is| are|s| do i find| can i find)\s+(?:the |my )?(.+)$/i.exec(words)
    || new RegExp(`^(?:how (?:do|can|would) (?:i|you)|can i|is there a way to|where (?:do|can) i)\\s+((?:${APP_VERBS})\\b.*)$`, 'i').exec(words)
    || /^((?:turn|switch) (?:on|off|to) .+)$/i.exec(words)
    || /^(?:please\s+)?((?:sign|log) ?(?:me )?(?:out|in|up))$/i.exec(words)
    // "Change the color", "make the text bigger": only for the things Settings has.
    || /^(?:please\s+)?((?:change|delete|make|set|export|back ?up|install|hide|lock|mute|edit|restore|reset|update|show|erase)\b.*\b(?:account|theme|colou?rs?|accent|mode|text|font|sounds?|volume|pin|passcode|app|notifications?|motion|animations?|units?|translation|data|backup|password|email|profile|layout|name|pages?|sections?|tabs?)\b.*)$/i.exec(words);
  if (/^(?:please\s+)?(?:sign|log) ?(?:me )?(?:out|in|up)$/i.test(words)) return show('Here it is: Account, in Settings.', [to('Account', 'settings.html#account')]);
  if (/^(?:please\s+)?(?:make|change|turn|set)\b.*\b(?:blue|green|purple|violet|red|pink|gold|orange|emerald|rose)\b$/i.test(words) && /\b(?:app|it|theme|colou?rs?|everything|site|website)\b/i.test(words)) return show('Here it is: Accent color, in Settings.', [to('Accent color', 'settings.html#theme-options')]);
  if (!match || match[1].split(' ').length > 8) return null;
  if (/^(?:please\s+)?(?:hide|show|remove|turn off)\b.*\b(?:pages?|sections?|tabs?)\b/i.test(words)) return show('Here it is: Hide pages you don’t use, in Settings.', [to('Hide pages you don’t use', 'settings.html#section-options')]);
  const query = match[1].replace(/^(?:turn on|turn off|switch on|switch off|switch to|enable|disable|get to|view|use|make|update|pick|choose)\s+/i, '').replace(/\b(?:page|screen|app|alterity|section|please|(?:my )?(?:stuff|things|everything))\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (query.length < 2) return null;
  // "How do I make friends" isn't about the app, even though Partners knows the word "friend".
  if (/^(?:how|can|is)\b.*\bmake\b/i.test(words) && !PLACES.some(place => query.split(' ').some(word => word.length > 3 && place.label.toLowerCase().includes(word.toLowerCase())))) return null;
  // "add a habit" is a place of its own; "add a friend" is Partners, found by "friend".
  const [first, second] = [query, query.replace(new RegExp(`^(?:${APP_VERBS})\\s+(?:an? |the |my )?`, 'i'), '')].map(words => searchMatches(PLACES, words, 3)).find(found => found.length) || [];
  if (!first) return null;
  const where = first.kind && first.kind !== 'Page' ? `${first.label}, in ${first.kind}` : first.label;
  return show(`Here it is: ${where}.`, [to(`Open ${first.label.split(':')[0]}`, first.url), ...(second && second.kind === first.kind ? [to(second.label.split(':')[0], second.url)] : [])]);
}

const READERS = [clearAll, cantDo, clockNow, ...MATH_READERS, freeTime, ...EVERYDAY_READERS, ...TALK_READERS, ...CHANGE_READERS, setsProposal, reminders, whatsDue, agenda, daysUntil, whenIs, isItOn, shift, nothingToMove, rename, remove, reading, goals, today, ...LOG_READERS, cardio, habitDone, lastLift, focusTimer, study, math, identity, notThere, findPlace];
// How people start a sentence before getting to it.
const LEAD_IN = /^(?:(?:yo|hey|hi|hello|ok|okay|so|um+|uh+|well|also|alright|bro|dude|please|pls|plz|meridian|(?:can|could|would|will) (?:you|u|ya)(?: please| pls| plz)?|go ahead and|i need you to)\b[,!.\s]*)+/i;
/**
 * Reads a message this device can answer by itself. Returns what parseCommand does: { kind: 'show', text, links }, or a
 * change to confirm, or null for everything else. `ai`: the AI will answer if this doesn't, so leave teaching to it.
 */
/** A few ways of saying things, put the way the readers below know them. */
function sayAnotherWay(said, state, now) {
  // "Whos playing", "whens my mom's birthday"
  let text = said.replace(/^(who|when|where|how|why)s\b/i, "$1's");
  // "No gym today", "change my dentist to 4"
  text = text.replace(/^no (?:gym|work ?out|lifting|training)(?: for me)? today[.!]?$/i, 'skip my workout today');
  text = text.replace(/^(?:can you |could you |please )?change (?:my |the )?(?!name\b|goal|habit|theme|text|password|email|daily|grade|weight)(.+?) to (?=\d{1,2}(?::\d{2})?\s*(?:am|pm)?\s*[?.!]?$|(?:next |this )?(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|tomorrow\b)/i, 'move $1 to ').replace(/^(move .+)\?$/i, '$1');
  // "SAT is March 13" (not Saturday)
  text = text.replace(/^(?:my |the )?(p?sat|act)\s+(?:test\s+|exam\s+)?(?:is|on)\s+(?:on\s+)?(?=(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d|\d{1,2}\/\d)/i, (all, name) => `${name.toUpperCase()} test `);
  // "Finish slides before Thursday": done by Wednesday.
  text = text.replace(/\bbefore\s+(sun|mon|tues|wednes|thurs|fri|satur)day(?=\s*[.!]?$)/i, (all, day) => { const names = ['sun', 'mon', 'tues', 'wednes', 'thurs', 'fri', 'satur']; return `by ${names[(names.indexOf(day.toLowerCase()) + 6) % 7]}day`; });
  // "Practice got cancelled tomorrow": take it off, don't add "Practice cancelled".
  const off = /^(?:my |our |the |today'?s )?([\w' ]+?)\s+(?:(?:is|was|gets?|got|has been|just got|been)\s+)?cancell?ed(?:\s+(?:for\s+)?(.+?))?[.!]?$/i.exec(text);
  if (off && !/^(?:i|we|they|he|she|you)\b|\b(?:not|isn't|wasn't)\b/i.test(off[1])) return `cancel ${off[1]}${off[2] ? ` ${off[2]}` : ''}`;
  // "I did 20 minutes of yoga"
  text = text.replace(/^(?:i\s+)?(?:just\s+)?(?:did|had|got in)\s+(?:about\s+)?(\d{1,3}|an?|half an?)[- ]?(min(?:ute)?s?|hours?|hrs?)\s+(?:of\s+)?(yoga|pilates|stretching|dance|basketball|soccer|football|volleyball|tennis|baseball|softball|hockey|lacrosse|pickleball)[.!]?$/i, 'log $1 $2 of $3');
  // "My game is at 3, not 2": a new time for something that's already there, or else just the time.
  const time = '\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?';
  text = text.replace(new RegExp(`\\b(at\\s+${time})\\s*,?\\s+not\\s+(?:at\\s+)?${time}\\b`, 'i'), '$1 instead');
  const changed = new RegExp(`^(?:my |our |the )?(.+?)\\s+(?:is|starts)\\s+(?:now\\s+)?(?:at\\s+)(${time})\\s+(?:now|instead)(?:\\s+of\\s+(?:at\\s+)?${time})?(?:\\s+(today|tonight|tomorrow|on \\w+day|\\w+day))?[.!]?$`, 'i').exec(text);
  if (changed) return findEvent(changed[1], state, now) ? `move ${changed[1]} to ${changed[2].trim()}` : `${changed[1]} at ${changed[2].trim()}${changed[3] ? ` ${changed[3]}` : ''}`;
  return text;
}
export function understand(input, now = new Date(), { ai = false, talking = false, state = getState() } = {}) {
  const paired = withEarlyReminder(String(input).trim(), now, first => parseCommand(first, now) || understand(first, now, { ai, talking, state }));
  if (paired) return paired;
  const said = String(input).trim().replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, ' ');
  if (said.length < 3 || said.length > 160 || mayNeedHelp(said) || safetyReply(said)) return null;
  const read = text => { for (const reader of READERS) { const answer = reader(text, now, state, { ai, talking }); if (answer) return answer; } return null; };
  const plain = sayAnotherWay(said.replace(LEAD_IN, ''), state, now);
  const fixed = fixTypos(plain);
  if (plain.length < 3) return null;
  for (const words of new Set([said, plain, fixed])) { const answer = (words === said ? null : parseCommand(words, now)) || read(words); if (answer) return answer; }
  return plainEvent(fixed, now);
}

// ---------- Typos ----------
// Only days and words that start a request, and never "delete" or "cancel": those aren't for guessing.
const KNOWN = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'tomorrow', 'tonight', 'remind', 'schedule', 'calendar', 'workout', 'january', 'february', 'august', 'september', 'october', 'november', 'december'];
const ALIKE = new Set(['mondays', 'tuesdays', 'wednesdays', 'thursdays', 'fridays', 'saturdays', 'sundays', 'reminds', 'remand', 'rewind', 'scheduled', 'schedules', 'calendars', 'workouts', 'sundae', 'sundaes']);
/** The same sentence with misspelled days and request words put right: "remnd me tomoro" → "remind me tomorrow". */
export function fixTypos(text) {
  return String(text).replace(/[A-Za-z]{4,}/g, word => {
    const lower = word.toLowerCase();
    if (KNOWN.includes(lower) || ALIKE.has(lower)) return word;
    const near = KNOWN.map(known => [known, distance(lower, known)]).filter(([known, off]) => known[0] === lower[0] && off <= (known.length > 6 ? 2 : 1)).sort((a, b) => a[1] - b[1])[0];
    return near ? near[0] : word;
  });
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
