// Study-first calendar: test dates become a plan of spaced study blocks, worked backward from the test.
// - A quiz gets 2 short sessions, a test 5, a final 8, an AP or IB exam 16 over 8 weeks; the last one is always a practice test.
// - Blocks go in free slots, never on top of an event and never in the 90 minutes after practice or a workout.
// - A packed day pushes the block to an earlier free day. Only study blocks move; your events never do.
// - At most two study blocks a day, so there's always room to breathe.
import { addDays, dateKey, fromKey } from './calendar-utils.js';

export const WEIGHTS = {
  quiz: { label: 'Quiz', offsets: [3, 1], minutes: 25 },
  test: { label: 'Test', offsets: [7, 5, 3, 2, 1], minutes: 40 },
  final: { label: 'Final or midterm', offsets: [14, 11, 8, 6, 4, 3, 2, 1], minutes: 50 },
  // AP and IB exams cover a whole year: about 8 weeks of spaced sessions, closer together near the day.
  ap: { label: 'AP or IB exam', offsets: [56, 49, 42, 35, 28, 24, 21, 17, 14, 11, 9, 7, 5, 3, 2, 1], minutes: 45 }
};
export const STUDY_TIMES = [['07:00', 'Morning'], ['16:00', 'After school'], ['19:00', 'Evening']];
const SLOTS = ['07:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'];
const MAX_PER_DAY = 2;
const EVENT_MINUTES = 60;
const RECOVERY = 90;

export const guessWeight = name => (/\b(?:AP|IB)\b|\bAP[A-Z]{2,5}\b/.test(name) ? 'ap' : /\b(final|midterm|mid-term|exam)s?\b/i.test(name) ? 'final' : /\bquiz(zes)?\b/i.test(name) ? 'quiz' : 'test');
const toMinutes = time => { const [hours, minutes] = String(time).split(':').map(Number); return hours * 60 + (minutes || 0); };

/** Is `slot` (for `minutes`) clear of the day's events and their recovery window? */
export function slotFree(slot, minutes, busy) {
  const start = toMinutes(slot);
  const end = start + minutes;
  return busy.every(event => {
    if (!event.time) return true;
    const from = toMinutes(event.time);
    const until = from + (event.minutes || EVENT_MINUTES);
    if (start < until && from < end) return false;
    // Energy: no heavy thinking straight after practice or a workout.
    return !(event.type === 'workout' && start >= until && start < until + RECOVERY);
  });
}

/**
 * exams: { name: 'YYYY-MM-DD' }; weights: { name: 'quiz'|'test'|'final' };
 * busyOn(key) → [{ time, type, minutes? }]. Returns { blocks, byDate, summary }.
 */
export function planStudy({ exams = {}, weights = {}, busyOn = () => [], today = new Date(), preferred = '16:00' }) {
  const todayKey = dateKey(today);
  // Nearest to your best time first; later beats earlier on a tie.
  const order = [...SLOTS].sort((a, b) => Math.abs(toMinutes(a) - toMinutes(preferred)) - Math.abs(toMinutes(b) - toMinutes(preferred)) || toMinutes(b) - toMinutes(a));
  const byDate = {};
  const blocks = [];
  const summary = [];
  const upcoming = Object.entries(exams).filter(([, date]) => date > todayKey).sort((a, b) => a[1].localeCompare(b[1]));
  for (const [name, date] of upcoming) {
    const weight = WEIGHTS[weights[name]] ? weights[name] : guessWeight(name);
    const { offsets, minutes } = WEIGHTS[weight];
    const exam = fromKey(date);
    let placed = 0;
    let late = 0;
    let moved = 0;
    let lost = 0;
    const mine = new Set();
    // Closest sessions first: they matter most, and earlier ones can give way.
    [...offsets.entries()].reverse().forEach(([index, offset]) => {
      const target = addDays(exam, -offset);
      if (dateKey(target) < todayKey) { late += 1; return; }
      const kind = offset === 1 ? 'Practice test' : index === 0 ? 'Learn' : 'Review';
      for (let day = target; dateKey(day) >= todayKey; day = addDays(day, -1)) {
        const key = dateKey(day);
        if (mine.has(key) || (byDate[key]?.length || 0) >= MAX_PER_DAY) continue;
        const busy = [...busyOn(key), ...(byDate[key] || []).map(block => ({ time: block.time, minutes: block.minutes, type: 'focus' }))];
        const slot = order.find(time => slotFree(time, minutes, busy) && !(key === todayKey && toMinutes(time) <= today.getHours() * 60 + today.getMinutes()));
        if (!slot) continue;
        const block = { id: `study-${name}-${offset}`, name, examDate: date, weight, kind, date: key, time: slot, minutes, moved: key !== dateKey(target) };
        (byDate[key] ??= []).push(block);
        blocks.push(block);
        mine.add(key);
        placed += 1;
        if (block.moved) moved += 1;
        return;
      }
      lost += 1;
    });
    summary.push({ name, date, weight, planned: placed, wanted: offsets.length, late, moved, lost, next: blocks.filter(block => block.name === name).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0] || null });
  }
  return { blocks, byDate, summary };
}

// ---------- Quick add: "Bio test Friday 3pm", "Practice Tue and Thu 4-6pm every week" ----------
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monthPattern = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
// Days with a name. Easter is worked out (the "anonymous Gregorian" rule); the others are a date or "the 4th Thursday".
const easter = year => { const a = year % 19; const b = Math.floor(year / 100); const c = year % 100; const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30; const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7; const f = d + e - 7 * Math.floor((a + 11 * d + 22 * e) / 451) + 114; return new Date(year, Math.floor(f / 31) - 1, (f % 31) + 1); };
const around = days => year => { const day = easter(year); return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days); };
const nth = (month, weekday, count) => year => { const first = new Date(year, month, 1); return new Date(year, month, 1 + ((weekday - first.getDay() + 7) % 7) + 7 * (count - 1)); };
const on = (month, day) => year => new Date(year, month, day);
const HOLIDAYS = [
  [/christmas eve/, 'Christmas Eve', on(11, 24)], [/christmas|xmas/, 'Christmas', on(11, 25)], [/new year.* eve/, 'New Year’s Eve', on(11, 31)], [/new year/, 'New Year’s Day', on(0, 1)],
  [/halloween/, 'Halloween', on(9, 31)], [/valentine/, 'Valentine’s Day', on(1, 14)], [/st\.? patrick|saint patrick/, 'St. Patrick’s Day', on(2, 17)], [/(?:4th|fourth) of july|independence day/, 'the Fourth of July', on(6, 4)],
  [/ash wednesday/, 'Ash Wednesday', around(-46)], [/palm sunday/, 'Palm Sunday', around(-7)], [/good friday/, 'Good Friday', around(-2)], [/easter/, 'Easter', around(0)],
  [/thanksgiving/, 'Thanksgiving (US)', nth(10, 4, 4)], [/mother.?s day/, 'Mother’s Day (US)', nth(4, 0, 2)], [/father.?s day/, 'Father’s Day (US)', nth(5, 0, 3)], [/labor day/, 'Labor Day (US)', nth(8, 1, 1)]
];
const holidayWords = 'christmas eve|christmas|xmas|new year(?:[\'’]?s)? eve|new year(?:[\'’]?s)?(?: day)?|halloween|valentine(?:[\'’]?s)?(?: day)?|st\\.? patrick(?:[\'’]?s)?(?: day)?|(?:the )?(?:4th|fourth) of july|ash wednesday|palm sunday|good friday|easter(?: sunday)?|thanksgiving|mother(?:[\'’]?s)? day|father(?:[\'’]?s)? day|labor day';
/** { name, date } of the next Christmas, Easter, Thanksgiving…, when that's what `text` is, or null. */
export function holiday(text, now = new Date()) {
  const said = String(text || '').toLowerCase().trim();
  if (!new RegExp(`^(?:the )?(?:${holidayWords})$`).test(said)) return null;
  const [, name, dateIn] = HOLIDAYS.find(([pattern]) => pattern.test(said));
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const date = dateIn(today.getFullYear());
  return { name, date: date < today ? dateIn(today.getFullYear() + 1) : date };
}
const dayPattern = '(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?';
const dayName = dayPattern.replace('(sun', '(?:sun'); // the same, without keeping what matched
const hourRange = new RegExp(`\\b(${dayName}|today|tomorrow|tonight|work|shift|practice|class|school|camp|rehearsal|open|party|game)\\s+(?:is\\s+(?:from\\s+)?)?(\\d{1,2})(?::(\\d{2}))?\\s*(?:-|–|to|until|till)\\s*(\\d{1,2})(?::(\\d{2}))?(?=\\s*(?:$|[,.!]|on\\b|today\\b|tomorrow\\b|tonight\\b|every\\b|${dayName}\\b))`, 'i');
const monthName = monthPattern.replace(/\((?!\?)/g, '(?:');
const daySaid = `(?:${monthName}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\/\\d{1,2}|${dayName})`;
// "June 14 to June 18", "March 13-21", "Friday through Sunday": something that lasts several days.
const dayRange = new RegExp(`\\b(${daySaid})\\s*(?:to|through|thru|until|till|-|–)\\s*(${daySaid}|\\d{1,2}(?:st|nd|rd|th)?)(?=\\s*(?:$|[,.!]|at\\b|from\\b))`, 'i');
const lastDay = new RegExp(`\\b(?:until|till|through|thru)\\s+(${daySaid}|(?:the\\s+)?(?:end\\s+of\\s+)?${monthName})(?=\\s*(?:$|[,.!]|at\\b))`, 'i');
// "Mondays and Thursdays", "mon wed fri", "Tue/Thu": every week, without saying "every".
const pluralDays = /\b(?:on\s+)?((?:sun|mon|tues|wednes|thurs|fri|satur)days(?:\s*(?:,|and|&|\/|,\s*and)\s*(?:sun|mon|tues|wednes|thurs|fri|satur)days)*)\b/i;
const dayList = new RegExp(`\\b(?:on\\s+)?(${dayName}(?:\\s*[,/&]\\s*|\\s+and\\s+|\\s+)${dayName}(?:(?:\\s*[,/&]\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${dayName})*)\\b`, 'i');
const hourLast = new RegExp(`\\b(${dayName}|today|tomorrow|tonight)\\s+(\\d{1,2})\\s*$`, 'i');
const dayIndex = word => WEEKDAYS.findIndex(day => day.startsWith(word.toLowerCase().slice(0, 3)));
const pad = number => String(number).padStart(2, '0');

function to24(hour, minute, meridiem, fallbackPm) {
  let value = Number(hour);
  const pm = meridiem ? /p/i.test(meridiem) : fallbackPm;
  if (value === 12) value = pm ? 12 : meridiem ? 0 : 12;
  else if (pm) value += 12;
  return `${pad(value)}:${pad(Number(minute || 0))}`;
}

/**
 * The one date-and-time reader, used by the Calendar's quick add and by Meridian: "tonight at 8",
 * "January 12", "Fri 3pm", "the 12th", "in 3 days", "every Tue and Thu 4-6pm".
 * Returns { date: Date|null (null when no day was named), time, endTime, repeat, days, until, rest }.
 */
export function readWhen(text, now = new Date()) {
  let rest = ` ${String(text || '').trim()} `;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const whole = rest;
  const take = pattern => { const match = rest.match(pattern); if (match) rest = rest.replace(match[0], ' '); return match; };
  let date = null;
  let time = '';
  let endTime = '';
  let repeat = 'none';
  let days = [];
  let bare = false;
  let hourOnly = false;
  let until = '';
  let interval = 1;
  // "Every other Tuesday", "every 3 weeks"
  const gap = rest.match(/\bevery\s+(?:(other|second)|(two|three|four|\d{1,2})(?=\s+(?:days|weeks|months|years)\b))/i);
  if (gap) { interval = gap[1] ? 2 : { two: 2, three: 3, four: 4 }[gap[2].toLowerCase()] || Number(gap[2]) || 1; rest = rest.replace(gap[0], 'every').replace(/\bevery\s+(day|week|month|year)s\b/i, 'every $1'); }

  let match = take(new RegExp(`\\bevery\\s+(${dayPattern}(?:\\s*(?:,|and|&)\\s*${dayPattern})*)(?:\\s+(?:morning|afternoon|evening|night)s?)?\\b`, 'i')) || take(pluralDays);
  // "School Monday to Friday" is every weekday, not one week.
  if (!match && take(/\b(?:on\s+)?mon(?:day)?s?\s*(?:-|–|to|through|thru)\s*fri(?:day)?s?\b/i)) { repeat = 'weekly'; days = ['MO', 'TU', 'WE', 'TH', 'FR']; }
  else if (!match && (match = rest.match(dayList))) {
    const named = [...match[1].matchAll(new RegExp(dayPattern, 'gi'))].map(item => dayIndex(item[0]));
    // A trip or tournament on Friday and Saturday lasts two days; practice on those days is every week.
    if (named.length === 2 && (named[1] - named[0] + 7) % 7 === 1 && /\b(?:trip|tournament|retreat|conference|convention|festival|camp|visit|vacation|meet)\b/i.test(rest)) { rest = rest.replace(match[0], ` ${match[1].replace(/\s*[,/&]\s*|\s+and\s+|\s+/i, ' to ')} `); match = null; }
    else rest = rest.replace(match[0], ' ');
  }
  if (match) {
    days = [...match[1].matchAll(new RegExp(dayPattern, 'gi'))].map(item => CODES[dayIndex(item[0])]);
    repeat = 'weekly';
  } else if (repeat === 'none' && take(/\b(?:every\s+(?:week|school)\s*days?|(?:on\s+)?(?:week|school)\s*days)\b/i)) { repeat = 'weekly'; days = ['MO', 'TU', 'WE', 'TH', 'FR']; }
  else if (take(/\bevery\s+weekend\b/i)) { repeat = 'weekly'; days = ['SA', 'SU']; }
  else if (take(/\b(every\s*day|daily)\b/i) || /\bevery\s+(?:morning|afternoon|evening|night)\b/i.test(rest)) repeat = 'daily';
  else if (take(/\b(every\s*week|weekly)\b/i)) {
    repeat = 'weekly';
    const which = interval > 1 ? take(new RegExp(`\\b(?:on\\s+)?${dayPattern}s?\\b`, 'i')) : null; // "every 3 weeks on Friday"
    if (which) days = [CODES[dayIndex(which[1])]];
  }
  else if (take(/\b(?:(?:every|each)\s+month|monthly)\b/i)) repeat = 'monthly';
  else if (take(/\b(?:(?:every|each)\s+year|yearly|annually)\b/i)) repeat = 'yearly';

  match = take(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i);
  if (match) {
    const pm = /p/i.test(match[6]);
    endTime = to24(match[4], match[5], match[6]);
    time = to24(match[1], match[2], match[3] || '', match[3] ? false : pm && Number(match[1]) <= Number(match[4]));
  } else if ((match = take(/\bfrom\s+(\d{1,2})(?::(\d{2}))?\s*(?:-|–|to|until|till)\s*(\d{1,2})(?::(\d{2}))?\b(?!\s*(?:am|pm|a\.m|p\.m|pages?|chapters?|reps|sets))/i))) {
    // "From 2 to 4" is the afternoon, "from 9 to 11" the morning, "from 11 to 1" crosses noon.
    const afternoon = Number(match[1]) < 8;
    time = to24(match[1], match[2], '', afternoon);
    endTime = to24(match[3], match[4], '', afternoon || Number(match[3]) < Number(match[1]));
  } else if ((match = rest.match(hourRange)) && Number(match[2]) <= 12 && Number(match[4]) <= 12) {
    // "Work Saturday 9 to 5", "practice 4 to 6": hours, because of the day or the kind of thing right before them.
    rest = rest.replace(match[0], ` ${match[1]} `);
    const afternoon = Number(match[2]) < 8;
    time = to24(match[2], match[3], '', afternoon);
    endTime = to24(match[4], match[5], '', afternoon || Number(match[4]) <= Number(match[2]));
  } else if ((match = take(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)/i))) time = to24(match[1], match[2], match[3]);
  else if ((match = take(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) {
    // "2:30" is the afternoon, like "at 2"; "02:30" and "14:30" are read as written.
    time = `${pad(/^[1-7]$/.test(match[1]) ? Number(match[1]) + 12 : match[1])}:${match[2]}`; bare = Number(match[1]) < 12;
  } else if (take(/\bat\s+lunch(?:\s*time)?\b/i)) time = '12:00';
  else if (take(/\b(?:at\s+)?noon\b/i)) time = '12:00';
  else if (take(/\b(?:at\s+)?midnight\b/i)) time = '00:00';
  else if ((match = take(/\bat\s+(\d{1,2})\b/i))) { time = to24(match[1], 0, '', Number(match[1]) < 8); bare = Number(match[1]) < 12; hourOnly = true; }
  else if ((match = rest.match(hourLast)) && Number(match[2]) >= 1 && Number(match[2]) <= 12) {
    // "Movie night Friday 7"
    rest = rest.replace(match[0], ` ${match[1]} `);
    time = to24(match[2], 0, '', Number(match[2]) < 8); bare = Number(match[2]) < 12; hourOnly = true;
  }

  // "Practice Tuesday til 5": when it ends, with no start given.
  if (!endTime && (match = take(/\b(?:until|till|til)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b(?!\s*(?:st|nd|rd|th|days?|weeks?|pages?|\/))/i))) endTime = to24(match[1], match[2], match[3] || '', Number(match[1]) < 8 || Number(time.slice(0, 2)) >= 12);
  // "In 10 minutes", "in 2 hours", "in half an hour": a time counted from now.
  if (!time && (match = take(/\bin\s+(an?|half an?|\d{1,3}(?:\.\d)?)\s*(min(?:ute)?s?|hours?|hrs?|h)\b/i))) {
    const amount = /^half/i.test(match[1]) ? 0.5 : /^an?$/i.test(match[1]) ? 1 : Number(match[1]);
    const at = new Date(now.getTime() + amount * (/^h/i.test(match[2]) ? 60 : 1) * 60000);
    // Rounded up to the next whole minute, so "in 1 minute" is never in the past.
    if (at.getSeconds() || at.getMilliseconds()) at.setMinutes(at.getMinutes() + 1, 0, 0);
    time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    date = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  }
  // "Tonight", "this evening", "at night": a bare hour like "at 8" is in the evening, not 8 am.
  const evening = /\b(tonight|night|evening)s?\b/i.test(whole);
  const morning = /\bmornings?\b/i.test(whole); // "tomorrow morning at 7" is never 7 pm
  take(/\bevery\s+(?:morning|afternoon|evening|night)\b/i);
  // Several days in a row, or the last day of something that repeats.
  const days2 = repeat === 'none' ? rest.match(dayRange) : null;
  if (days2) {
    const first = readWhen(days2[1], now).date;
    const second = /^\d{1,2}(?:st|nd|rd|th)?$/i.test(days2[2]) ? new Date(first.getFullYear(), first.getMonth(), Number.parseInt(days2[2], 10)) : readWhen(days2[2], now).date;
    const long = Math.round((second - first) / 864e5);
    const end = long > 0 ? second : addDays(second, 7);
    if (long !== 0 && end > first && (end - first) / 864e5 < 100) { rest = rest.replace(days2[0], ' '); date = first; until = dateKey(end); repeat = 'daily'; }
  } else if (repeat !== 'none' && (match = take(lastDay))) until = dateKey(readWhen(`by ${match[1]}`, now).date || readWhen(match[1], now).date || today);
  // "Sat Jan 9": the weekday beside a date is that same day, not part of the name.
  if (!date) { const beside = rest.match(new RegExp(`\\b(?:on\\s+)?${dayName},?\\s+(?=(?:the\\s+)?(?:${monthName}\\.?\\s+\\d|\\d{1,2}(?:\\/\\d|(?:st|nd|rd|th)\\b)))`, 'i')); if (beside) rest = rest.replace(beside[0], ' '); }
  if (date) { /* the first of several days */ }
  else if (take(/\btonight\b/i)) { date = today; time ||= '19:00'; }
  else if (take(/\btoday\b/i)) date = today;
  else if (take(/\b(tomorrow|tmrw|tmr)(\s+(night|evening|morning|afternoon))?\b/i)) date = addDays(today, 1);
  else if ((match = take(/\bin\s+(an?|one|two|three|four|\d{1,3})\s+(day|week|month)s?\b/i))) {
    const count = Number(match[1]) || { one: 1, two: 2, three: 3, four: 4 }[match[1].toLowerCase()] || 1;
    date = /^m/i.test(match[2]) ? new Date(today.getFullYear(), today.getMonth() + count, today.getDate()) : addDays(today, count * (/^w/i.test(match[2]) ? 7 : 1));
  } else if (take(/\bnext\s+month\b/i)) date = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  else if ((match = take(/\b(?:on\s+)?(this|next)\s+weekend\b/i))) date = addDays(today, (6 - today.getDay() + 7) % 7 + (/^next/i.test(match[1]) ? 7 : 0));
  else if ((match = take(/\bnext\s+week\b/i))) date = addDays(today, 7);
  else if ((match = take(/\b(\d{4})-(\d{2})-(\d{2})\b/))) date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  else if ((match = take(/\b(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i))) date = new Date(today.getFullYear(), MONTHS.indexOf(match[1].toLowerCase().slice(0, 3)), Number(match[2]));
  else if ((match = take(/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i))) date = new Date(today.getFullYear(), MONTHS.indexOf(match[2].toLowerCase().slice(0, 3)), Number(match[1]));
  else if ((match = take(new RegExp(`\\b(?:by|before|until)\\s+(?:the\\s+)?(end\\s+of\\s+)?${monthPattern}\\b`, 'i')))) {
    const month = MONTHS.indexOf(match[2].toLowerCase().slice(0, 3));
    date = match[1] ? new Date(today.getFullYear(), month + 1, 0) : new Date(today.getFullYear(), month, 1);
  } else if ((match = take(new RegExp(`\\b(?:on|by|before)\\s+(${holidayWords})\\b`, 'i')))) date = holiday(match[1], now).date;
  else if ((match = take(/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})\b/))) date = new Date(today.getFullYear(), Number(match[1]) - 1, Number(match[2]));
  else if ((match = take(new RegExp(`\\b(?:on\\s+)?(next|this)?\\s*${dayPattern}(?:\\s+(morning|afternoon|evening|night))?\\b`, 'i')))) {
    if (/^(?:evening|night)$/i.test(match[3] || '')) time ||= '19:00';
    const target = dayIndex(match[2]);
    let ahead = (target - today.getDay() + 7) % 7;
    if (match[1]?.toLowerCase() === 'next' && ahead === 0) ahead = 7;
    date = addDays(today, ahead);
  } else if ((match = take(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b|\b(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i))) {
    date = new Date(today.getFullYear(), today.getMonth(), Number(match[1] || match[2]));
    if (date < today) date = new Date(today.getFullYear(), today.getMonth() + 1, Number(match[1] || match[2]));
  }
  take(/\b(this evening|in the evening|at night|in the morning|this morning|in the afternoon|this afternoon)\b/i);
  if (bare && morning && Number(time.slice(0, 2)) > 12) time = `${pad(Number(time.slice(0, 2)) - 12)}:${time.slice(3)}`;
  if (bare && evening && !morning && Number(time.slice(0, 2)) < 12) time = `${pad(Number(time.slice(0, 2)) + 12)}:${time.slice(3)}`;
  // "Remind me at 8" at 10 am today means 8 tonight, not a time that has already passed.
  const isToday = !date || date.getTime() === today.getTime();
  if (hourOnly && bare && !evening && !morning && isToday && Number(time.slice(0, 2)) < 12) {
    const [hour, minute] = time.split(':').map(Number);
    if (hour * 60 + minute <= now.getHours() * 60 + now.getMinutes()) time = `${pad(hour + 12)}:${pad(minute)}`;
  }
  if (date && date < today && !/\d{4}-/.test(text)) date = new Date(date.getFullYear() + 1, date.getMonth(), date.getDate());
  if (!date && days.length) {
    const ahead = Math.min(...days.map(code => (CODES.indexOf(code) - today.getDay() + 7) % 7));
    date = addDays(today, ahead);
  }
  return { date, time, endTime, repeat, days, until, interval, rest };
}

export function parseQuickAdd(text, now = new Date()) {
  if (!String(text || '').trim()) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const when = readWhen(text, now);
  const { time, endTime, repeat, until, interval, rest } = when;
  let { date, days } = when;
  if (repeat === 'weekly' && !days.length) days = [CODES[(date || today).getDay()]];
  date ||= today;

  const title = rest.replace(/\s+(?:it'?s|on|at|from|by|for)\s*$/i, ' ').replace(/^\s*(on|at)\s+/i, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  const lower = text.toLowerCase();
  const exam = /\b(test|exam|quiz|final|midterm|mid-term)s?\b/.test(lower);
  const type = exam || /\b(due|deadline)\b/.test(lower) ? 'deadline'
    : /\b(practice|game|gym|workout|run|lift|training|match|meet)\b/.test(lower) ? 'workout'
    : /\b(church|pray|prayer|bible|worship|youth group|service|small group)\b/.test(lower) ? 'faith'
    : /\b(study|homework|revise|review|read)\b/.test(lower) ? 'focus' : 'custom';
  const minutes = endTime && time ? Math.max(15, toMinutes(endTime) - toMinutes(time)) : 0;
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date: dateKey(date), time, minutes, type, repeat, days, until, ...(interval > 1 ? { interval } : {}), exam, weight: exam ? guessWeight(lower) : '' };
}
