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
const dayPattern = '(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday|rsday)?';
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
 * Returns { date: Date|null (null when no day was named), time, endTime, repeat, days, rest }.
 */
export function readWhen(text, now = new Date()) {
  let rest = ` ${String(text || '').trim()} `;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const take = pattern => { const match = rest.match(pattern); if (match) rest = rest.replace(match[0], ' '); return match; };
  let date = null;
  let time = '';
  let endTime = '';
  let repeat = 'none';
  let days = [];
  let bare = false;
  let hourOnly = false;

  let match = take(new RegExp(`\\bevery\\s+(${dayPattern}(?:\\s*(?:,|and|&)\\s*${dayPattern})*)\\b`, 'i'));
  if (match) {
    days = [...match[1].matchAll(new RegExp(dayPattern, 'gi'))].map(item => CODES[dayIndex(item[0])]);
    repeat = 'weekly';
  } else if (take(/\b(every\s*day|daily)\b/i)) repeat = 'daily';
  else if (take(/\b(every\s*week|weekly)\b/i)) repeat = 'weekly';

  match = take(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/i);
  if (match) {
    const pm = /p/i.test(match[6]);
    endTime = to24(match[4], match[5], match[6]);
    time = to24(match[1], match[2], match[3] || '', match[3] ? false : pm && Number(match[1]) <= Number(match[4]));
  } else if ((match = take(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)/i))) time = to24(match[1], match[2], match[3]);
  else if ((match = take(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) { time = `${pad(match[1])}:${match[2]}`; bare = Number(match[1]) < 12; }
  else if (take(/\b(?:at\s+)?noon\b/i)) time = '12:00';
  else if (take(/\b(?:at\s+)?midnight\b/i)) time = '00:00';
  else if ((match = take(/\bat\s+(\d{1,2})\b/i))) { time = to24(match[1], 0, '', Number(match[1]) < 8); bare = Number(match[1]) < 12; hourOnly = true; }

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
  const evening = /\b(tonight|this evening|in the evening|at night|tomorrow night|tomorrow evening)\b/i.test(rest);
  if (take(/\btonight\b/i)) { date = today; time ||= '19:00'; }
  else if (take(/\btoday\b/i)) date = today;
  else if (take(/\b(tomorrow|tmrw|tmr)(\s+(night|evening|morning|afternoon))?\b/i)) date = addDays(today, 1);
  else if ((match = take(/\bin\s+(\d{1,3})\s+days?\b/i))) date = addDays(today, Number(match[1]));
  else if ((match = take(/\bnext\s+week\b/i))) date = addDays(today, 7);
  else if ((match = take(/\b(\d{4})-(\d{2})-(\d{2})\b/))) date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  else if ((match = take(/\b(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i))) date = new Date(today.getFullYear(), MONTHS.indexOf(match[1].toLowerCase().slice(0, 3)), Number(match[2]));
  else if ((match = take(/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b/i))) date = new Date(today.getFullYear(), MONTHS.indexOf(match[2].toLowerCase().slice(0, 3)), Number(match[1]));
  else if ((match = take(/\b(?:on\s+)?(\d{1,2})\/(\d{1,2})\b/))) date = new Date(today.getFullYear(), Number(match[1]) - 1, Number(match[2]));
  else if ((match = take(new RegExp(`\\b(?:on\\s+)?(next|this)?\\s*${dayPattern}\\b`, 'i')))) {
    const target = dayIndex(match[2]);
    let ahead = (target - today.getDay() + 7) % 7;
    if (match[1]?.toLowerCase() === 'next' && ahead === 0) ahead = 7;
    date = addDays(today, ahead);
  } else if ((match = take(/\b(?:on\s+)?the\s+(\d{1,2})(?:st|nd|rd|th)\b|\b(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)\b/i))) {
    date = new Date(today.getFullYear(), today.getMonth(), Number(match[1] || match[2]));
    if (date < today) date = new Date(today.getFullYear(), today.getMonth() + 1, Number(match[1] || match[2]));
  }
  take(/\b(this evening|in the evening|at night|in the morning|this morning|in the afternoon|this afternoon)\b/i);
  if (bare && evening && Number(time.slice(0, 2)) < 12) time = `${pad(Number(time.slice(0, 2)) + 12)}:${time.slice(3)}`;
  // "Remind me at 8" at 10 am today means 8 tonight, not a time that has already passed.
  const isToday = !date || date.getTime() === today.getTime();
  if (hourOnly && bare && !evening && isToday && Number(time.slice(0, 2)) < 12) {
    const [hour, minute] = time.split(':').map(Number);
    if (hour * 60 + minute <= now.getHours() * 60 + now.getMinutes()) time = `${pad(hour + 12)}:${pad(minute)}`;
  }
  if (date && date < today && !/\d{4}-/.test(text)) date = new Date(date.getFullYear() + 1, date.getMonth(), date.getDate());
  if (!date && days.length) {
    const ahead = Math.min(...days.map(code => (CODES.indexOf(code) - today.getDay() + 7) % 7));
    date = addDays(today, ahead);
  }
  return { date, time, endTime, repeat, days, rest };
}

export function parseQuickAdd(text, now = new Date()) {
  if (!String(text || '').trim()) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const when = readWhen(text, now);
  const { time, endTime, repeat, rest } = when;
  let { date, days } = when;
  if (repeat === 'weekly' && !days.length) days = [CODES[(date || today).getDay()]];
  date ||= today;

  const title = rest.replace(/\s+(on|at|from|by)\s*$/i, ' ').replace(/^\s*(on|at)\s+/i, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  const lower = text.toLowerCase();
  const exam = /\b(test|exam|quiz|final|midterm|mid-term)s?\b/.test(lower);
  const type = exam || /\b(due|deadline)\b/.test(lower) ? 'deadline'
    : /\b(practice|game|gym|workout|run|lift|training|match|meet)\b/.test(lower) ? 'workout'
    : /\b(church|pray|prayer|bible|worship|youth group|service|small group)\b/.test(lower) ? 'faith'
    : /\b(study|homework|revise|review|read)\b/.test(lower) ? 'focus' : 'custom';
  const minutes = endTime ? Math.max(15, toMinutes(endTime) - toMinutes(time)) : 0;
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date: dateKey(date), time, minutes, type, repeat, days, exam, weight: exam ? guessWeight(lower) : '' };
}
