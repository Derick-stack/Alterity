// Study-first calendar: test dates become a plan of spaced study blocks, worked backward from the test.
// - A quiz gets 2 short sessions, a test 5, a final 8, an AP or IB exam 16 over 8 weeks; the last one is always a practice test.
// - Blocks go in free slots, never on top of an event and never in the 90 minutes after practice or a workout.
// - A packed day pushes the block to an earlier free day. Only study blocks move; your events never do.
// - At most two study blocks a day, so there's always room to breathe.
import { addDays, dateKey, fromKey, occursOn } from './calendar-utils.js';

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

/** A blood test, the volleyball finals, a final rehearsal and "Act 2" aren't for studying. */
export const NOT_SCHOOL = /\b(?:blood|covid|drug|driving|swim(?:ming)?|mile|driver'?s|eye|dental|physical|hearing|allergy|pregnancy|strep|flu|screen|sound|mic|smoke|fire|speed|taste|fitness|beep|pacer|road|smog|vision|skin|stress|urine|lab work)\s+(?:tests?|exams?)\b|\btest\s+(?:drive|run|kitchen|flight|ride|call)\b|\b(?:volleyball|basketball|soccer|football|baseball|softball|tennis|track|swim\w*|wrestling|cheer\w*|hockey|lacrosse|golf|dance|state|district|regionals?|conference|league|tournament|game|match|practice|rehearsal|performance|concert|show|party|brunch|trivia)\b(?!.*\b(?:tests?|quiz|exam)\b)|\bquiz night\b|\bact\s+(?:\d|one|two|three)\b/i;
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

/** The sessions planned around someone's tests and their own events: what the Calendar, Study and Meridian all show. */
export function sessionsFor(state, now = new Date()) {
  const busyOn = key => state.calendarEvents.filter(event => occursOn(event, fromKey(key))).map(event => ({ time: event.time, type: event.type, minutes: event.minutes }));
  return planStudy({ exams: state.studyExams || {}, weights: state.studyWeights || {}, busyOn, preferred: state.studyPrefs?.time || '16:00', today: now });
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
/** The day a season starts (the equinox or solstice, in this place's time), good for this century. */
const season = (start, perThousand, bend) => year => { const at = (year - 2000) / 1000; const moment = new Date((start + perThousand * at + bend * at * at - 2440587.5) * 864e5); return new Date(moment.getFullYear(), moment.getMonth(), moment.getDate()); };
const HOLIDAYS = [
  [/summer/, 'The first day of summer', season(2451716.56767, 365241.62603, 0.00325)], [/spring/, 'The first day of spring', season(2451623.80984, 365242.37404, 0.05169)], [/fall|autumn/, 'The first day of fall', season(2451810.21715, 365242.01767, -0.11575)], [/winter/, 'The first day of winter', season(2451900.05952, 365242.74049, -0.06223)],
  [/christmas eve/, 'Christmas Eve', on(11, 24)], [/christmas|xmas/, 'Christmas', on(11, 25)], [/new year.* eve/, 'New Year’s Eve', on(11, 31)], [/new year/, 'New Year’s Day', on(0, 1)],
  [/halloween/, 'Halloween', on(9, 31)], [/valentine/, 'Valentine’s Day', on(1, 14)], [/st\.? patrick|saint patrick/, 'St. Patrick’s Day', on(2, 17)], [/(?:4th|fourth) of july|independence day/, 'the Fourth of July', on(6, 4)],
  [/ash wednesday/, 'Ash Wednesday', around(-46)], [/palm sunday/, 'Palm Sunday', around(-7)], [/good friday/, 'Good Friday', around(-2)], [/easter/, 'Easter', around(0)],
  [/thanksgiving/, 'Thanksgiving (US)', nth(10, 4, 4)], [/mother.?s day/, 'Mother’s Day (US)', nth(4, 0, 2)], [/father.?s day/, 'Father’s Day (US)', nth(5, 0, 3)], [/labor day/, 'Labor Day (US)', nth(8, 1, 1)]
];
const holidayWords = '(?:first day of )?(?:summer|spring|fall|autumn|winter)|christmas eve|christmas|xmas|new year(?:[\'’]?s)? eve|new year(?:[\'’]?s)?(?: day)?|halloween|valentine(?:[\'’]?s)?(?: day)?|st\\.? patrick(?:[\'’]?s)?(?: day)?|(?:the )?(?:4th|fourth) of july|ash wednesday|palm sunday|good friday|easter(?: sunday)?|thanksgiving|mother(?:[\'’]?s)? day|father(?:[\'’]?s)? day|labor day';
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
const hourRange = new RegExp(`\\b(${dayName}s?|today|tomorrow|tonight|work|shift|practice|class|school|camp|rehearsal|open|party|game)\\s+(?:is\\s+(?:from\\s+)?)?(\\d{1,2})(?::(\\d{2}))?\\s*(?:-|–|to|until|till)\\s*(\\d{1,2})(?::(\\d{2}))?(?=\\s*(?:$|[,.!]|on\\b|today\\b|tomorrow\\b|tonight\\b|every\\b|until\\b|till?\\b|through\\b|starting\\b|with\\b|for\\b|this\\b|next\\b|${dayName}\\b))`, 'i');
// The colons left out ("Friday 530 to 7", "Sat 1230-230"), and "at 5:30-7".
const bareRange = new RegExp(`\\b(${dayName}s?|today|tomorrow|tonight|work|shift|practice|class|school|camp|rehearsal|open|party|game|at|from)\\s+(1[0-2]|[1-9])(?::?([0-5]\\d))?\\s*(?:-|–|to|until|till)\\s*(1[0-2]|[1-9])(?::?([0-5]\\d))?(?![\\d:/%])(?!\\s*(?:pages?|pgs?|chapters?|problems?|questions?|verses?|words?|points?|people|reps?|sets?|lbs?|pounds?|days?|weeks?|minutes?|mins?|hours?|hrs?)\\b)`, 'i');
/** On a clock face, does the second time come after the first? ("4 to 6" yes, "7:30 to 2:30" no) */
const clockAfter = (hour, minute, thanHour, thanMinute) => (Number(hour) % 12) * 60 + Number(minute || 0) > (Number(thanHour) % 12) * 60 + Number(thanMinute || 0);
/** A number after these is a weight or a score, not a time: "squat at 225". */
const WEIGHED = /\b(?:bench(?:ed)?|squat(?:s|ted)?|dead\s?lift(?:s|ed)?|press(?:ed)?(?!\s+conference)|curl(?:s|ed)?|rows?|lift(?:s|ed)?|snatch|power clean|heart rate|bpm|weigh(?:s|ed|t)?|calories|score|grade)\b/i;
const bareTime = new RegExp(`\\b(${dayName}s?|today|tomorrow|tonight|at)\\s+(1[0-2]|[1-9])([0-5]\\d)\\s*(am|pm)?(?=\\s*(?:$|[,.!]|(?:with|for|in|at|and|until|every|on|today|tomorrow|tonight|${dayName})\\b))`, 'i');
const monthName = monthPattern.replace(/\((?!\?)/g, '(?:');
const daySaid = `(?:${monthName}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\/\\d{1,2}|${dayName})`;
// "June 14 to June 18", "March 13-21", "Friday through Sunday": something that lasts several days.
const dayRange = new RegExp(`\\b(${daySaid})\\s*(?:to|through|thru|until|till|-|–)\\s*(${daySaid}|\\d{1,2}(?:st|nd|rd|th)?)(?=\\s*(?:$|[,.!]|at\\b|from\\b))`, 'i');
// "The first Friday of April", "last Saturday of next month", "every second and fourth Sunday of the month".
const COUNTS = ['last', 'first', 'second', 'third', 'fourth'];
const countWord = '(?:first|second|third|fourth|last|1st|2nd|3rd|4th)';
const countedDay = new RegExp(`\\b(?:on\\s+)?(?:(every|each)\\s+)?(?:the\\s+)?(${countWord}(?:\\s*(?:,|and|&)\\s*(?:the\\s+)?${countWord})*)\\s+(day|weekend|${dayName}s?)\\b(?:\\s+(?:of|in)\\s+(?:(?:(this|next|the|every|each|a)\\s+)?(month)\\b|${monthPattern}\\b(?:\\s+(\\d{4})\\b)?))?`, 'i');
const countOf = word => (/^\d/.test(word) ? Number(word[0]) : COUNTS.indexOf(word.toLowerCase()));
/** The first (1) to fourth (4), or last (0), Friday, weekend (its Saturday) or day of a month. */
function dayInMonth(year, month, count, named) {
  const end = new Date(year, month + 1, 0).getDate();
  if (/^day$/i.test(named)) return new Date(year, month, count || end);
  const first = 1 + ((/^weekend$/i.test(named) ? 6 : dayIndex(named)) - new Date(year, month, 1).getDay() + 7) % 7;
  return new Date(year, month, first + 7 * (count ? count - 1 : Math.floor((end - first) / 7)));
}
const lastDay = new RegExp(`\\b(?:until|till|through|thru)\\s+(${daySaid}|(?:the\\s+)?end\\s+of\\s+(?:(?:the|this|next)\\s+)?(?:week|month|year)|(?:the\\s+)?(?:end\\s+of\\s+)?${monthName})(?=\\s*(?:$|[,.!]|at\\b))`, 'i');
// "Mondays and Thursdays", "mon wed fri", "Tue/Thu": every week, without saying "every".
const pluralDays = /\b(?:on\s+)?((?:sun|mon|tues|wednes|thurs|fri|satur)days(?:\s*(?:,|and|&|\/|,\s*and)\s*(?:sun|mon|tues|wednes|thurs|fri|satur)days)*)\b/i;
const dayList = new RegExp(`\\b(?:on\\s+)?(${dayName}(?:\\s*[,/&]\\s*|\\s+and\\s+|\\s+)${dayName}(?:(?:\\s*[,/&]\\s*(?:and\\s+)?|\\s+and\\s+|\\s+)${dayName})*)\\b`, 'i');
const hourLast = new RegExp(`\\b(${dayName}|today|tomorrow|tonight)\\s+(\\d{1,2})\\s*$`, 'i');
const dayIndex = word => WEEKDAYS.findIndex(day => day.startsWith(word.toLowerCase().slice(0, 3)));
const pad = number => String(number).padStart(2, '0');

// ---------- The many ways people write the same thing ----------
const HOURS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const MANY = { ...Object.fromEntries(HOURS.map((word, index) => [word, index + 1])), a: 1, an: 1, couple: 2, few: 3, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, ninety: 90 };
const hourWord = `(\\d{1,2}|${HOURS.join('|')})`;
const howMany = `(an?\\s+(?:couple|few)(?:\\s+of)?|couple(?:\\s+of)?|few|forty[\\s-]five|${Object.keys(MANY).filter(word => word.length > 2 && !/\s|couple|few/.test(word)).join('|')}|an?|\\d{1,3})`;
const amount = said => { const word = said.toLowerCase().replace('-', ' ').replace(/^an?\s+(?=couple|few)/, '').replace(/\s+of$/, ''); return Number(word) || MANY[word] || 1; };
// What can come right after a time. "Party at 530 Main Street" is an address.
const endsThere = `(?=\\s*(?:$|[,.!?;&-]|[ap]\\.?m\\b|(?:on|at|today|tonight|tomorrow|this|next|every|each|for|until|till?|to|and|then|in\\s+the|with|before|after)\\b|${dayName}\\b|${monthName}\\b))`;
const oneOf = (pattern, flags = 'gi') => new RegExp(pattern, flags);
const SAME = [
  // "@5", "5 o'clock", "5ish", "a quarter to 6", "at five thirty", "around 5", "530pm", "at 530", "at 5 30"
  [/@\s*(?=\d|noon|midnight)/g, ' at '],
  [oneOf(`\\b(?:at\\s+)?${hourWord}\\s*o\\s?['’]?\\s?clock\\b`), (all, word) => `at ${MANY[word.toLowerCase()] || word}`],
  [/\b(?:(?:at|around|about)\s+)*(\d{1,2}(?::\d{2})?)\s*-?ish\b/gi, 'at $1'],
  [oneOf(`\\b(?:at\\s+)?(?:a\\s+)?(quarter|half)\\s+(past|after|to|till|til)\\s+${hourWord}\\b`), (all, part, side, word) => {
    const [hour, past, half] = [MANY[word.toLowerCase()] || Number(word), /^(?:past|after)$/i.test(side), /^half$/i.test(part)];
    return !hour || hour > 12 || (half && !past) ? all : `at ${past ? `${hour}:${half ? 30 : 15}` : `${hour === 1 ? 12 : hour - 1}:45`}`;
  }],
  [oneOf(`\\b(?:at\\s+)?(?:at|around|by)\\s+(${HOURS.join('|')})(?:[\\s-]+(fifteen|thirty|forty[\\s-]five))?${endsThere}`), (all, word, minutes) => `at ${MANY[word.toLowerCase()]}${minutes ? `:${amount(minutes)}` : ''}`],
  [oneOf(`\\b(?:at\\s+)?(?:around|about|by)\\s+((?:1[0-2]|[1-9])(?::\\d{2})?)${endsThere}`), 'at $1'],
  [/\b(1[0-2]|0?[1-9])([0-5]\d)\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)/gi, '$1:$2 $3'],
  [oneOf(`\\bat\\s+(1\\d|2[0-3]|0?[1-9])([0-5]\\d)${endsThere}`), 'at $1:$2'],
  [oneOf(`\\bat\\s+(\\d{1,2})\\s+([0-5]\\d)${endsThere}`), 'at $1:$2'],
  // "each Monday", "T/Th", "MWF", "this coming Friday", "later today"
  [oneOf(`\\beach\\s+(?=(?:other\\s+)?(?:(?:(?:school|week)\\s*)?day|week|weekend|month|year|morning|afternoon|evening|night|${dayName})\\b)`), 'every '],
  [/\b(?:every\s+|on\s+)?(?:(mwf|m\/w\/f)|tth|tu?\/th)\b/gi, (all, three) => (three ? 'every monday, wednesday and friday' : 'every tuesday and thursday')],
  [oneOf(`\\b(?:this\\s+|the\\s+)?coming(?:\\s+up)?(?:\\s+(?:on|this))?\\s+(?=${dayName}\\b|weekend\\b)`), 'this '],
  [/\blater\s+(?=today\b|tonight\b)/gi, ''],
  // "9 til 5", "4-close"
  [/(^|\s)['’]?til\b/gi, '$1till'],
  [/\b(\d{1,2}(?::\d{2})?)\s*(?:-|–|to|till)\s*clos(?:e|ing)\b/gi, 'at $1']
];
// "3rd period", "10th grade" and "80th birthday" aren't dates, and the SAT isn't a Saturday.
const NOT_A_DATE = '(?!\\s+(?:grade|graders?|birthday|bday|anniversary|period|hour|street|st|avenue|ave|place|century|amendment)\\b)';
const hidden = text => text.replace(/\b(the\s+)(sat|sun)\b/gi, (all, the, word) => `${the}${word[0]}\u0002${word.slice(1)}`).replace(/\bSAT(?=s?\b)/g, word => (/[a-z]/.test(text) ? `${word[0]}\u0002${word.slice(1)}` : word)).replace(/\bsat(?=\s+(?:prep|test|score|class|tutoring|practice|registration)\b)/gi, word => `${word[0]}\u0002${word.slice(1)}`);
const LIFTING = /\b(?:lbs?|kgs?|reps?|sets?|bench|squats?|deadlifts?|press|curls?)\b/i; // "bench at 135" is a weight
const plainly = text => SAME.reduce((said, [pattern, same], index) => (index === 7 && LIFTING.test(said) ? said : said.replace(pattern, same)), text);
// "John 3:16" is a verse, not a quarter past three. Some books are names too: those need a word like "read" ("lunch with John 12:30").
const BOOK = '(?:genesis|exodus|leviticus|deuteronomy|joshua|judges|[12]\\s*(?:samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|cor|thess|tim|pet)|ezra|nehemiah|esther|psalms?|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|hosea|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|acts|romans|galatians|ephesians|philippians|colossians|titus|philemon|hebrews|[123]\\s*john|revelation|gen|deut|ps|prov|eccl|isa|jer|matt|rom|gal|eph|phil|col|heb|rev)';
const verse = book => new RegExp(`(\\b${book}\\.?\\s+\\d{1,3}):(\\d{1,3}(?:\\s*[-–]\\s*\\d{1,3})?\\b)`, 'gi');
const [VERSE, NAMED_VERSE] = [verse(BOOK), verse('(?:numbers|ruth|job|daniel|joel|amos|mark|luke|john|james|jude)')];
const READING = /\b(?:read|reading|study|memori[sz]e|verses?|devotional|devo|bible|passage|sermon|chapters?|scripture)\b/i;

const later = (date, count, unit) => (/^m/i.test(unit) ? new Date(date.getFullYear(), date.getMonth() + count, Math.min(date.getDate(), new Date(date.getFullYear(), date.getMonth() + count + 1, 0).getDate())) : /^y/i.test(unit) ? new Date(date.getFullYear() + count, date.getMonth(), date.getDate()) : addDays(date, count * (/^w/i.test(unit) ? 7 : 1)));

function to24(hour, minute, meridiem, fallbackPm) {
  let value = Number(hour);
  const pm = meridiem ? /p/i.test(meridiem) : fallbackPm;
  if (value === 12) value = pm ? 12 : meridiem ? 0 : 12;
  else if (pm) value += 12;
  return `${pad(value)}:${pad(Number(minute || 0))}`;
}

// "2 hours", "90 minutes", "half an hour", "an hour and a half", "a couple of hours"
const LENGTH = `(?:((?:a\\s+)?half(?:\\s+an?)?\\s+hour)|(an?\\s+hour\\s+and\\s+a\\s+half)|(\\d{1,2}\\.\\d|${howMany})\\s*(min(?:ute)?s?|hours?|hrs?|h)(\\s+and\\s+a\\s+half)?)\\b`;
const lengthOf = ([, half, more, many, , unit, extra]) => (half ? 30 : more ? 90 : Math.round((Number(many) || amount(many)) * (/^h/i.test(unit) ? 60 : 1)) + (extra ? 30 : 0));

/** The first length in a sentence ("find me 1.5 hours to study"), in minutes, or 0. */
export const lengthIn = text => { const match = new RegExp(`\\b${LENGTH}`, 'i').exec(String(text || '')); return match ? lengthOf(match) : 0; };
/** "An hour and a half", "2 hours long", "for 45 min": the minutes, when that's all it says; otherwise 0. */
export function readLength(text) {
  const match = new RegExp(`^(?:(?:for|about|around|like)\\s+)?${LENGTH}(?:\\s+long)?$`, 'i').exec(String(text || '').trim());
  return match ? lengthOf(match) : 0;
}

/**
 * The one date-and-time reader, used by the Calendar's quick add and by Meridian: "tonight at 8",
 * "January 12", "Fri 3pm", "the 12th", "in 3 days", "every Tue and Thu 4-6pm".
 * Returns { date: Date|null (null when no day was named), time, endTime, repeat, days, until, interval, rest }, and `once`
 * ("first Sunday") when it was asked to repeat in a way the calendar can't: `date` is then the next one.
 */
export function readWhen(text, now = new Date()) {
  let rest = hidden(` ${plainly(String(text || '').trim())} `).replace(VERSE, '$1\u0001$2');
  if (READING.test(rest)) rest = rest.replace(NAMED_VERSE, '$1\u0001$2');
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const whole = rest;
  const take = pattern => { const match = rest.match(pattern); if (match) rest = rest.replace(match[0], ' '); return match; };
  let date = null;
  let namedToday = false; // a weekday name that is today ("Saturday", said on a Saturday)
  let time = '';
  let endTime = '';
  let repeat = 'none';
  let days = [];
  let bare = false;
  let hourOnly = false;
  let until = '';
  let interval = 1;
  // Something new happens once anyway: "dance at 6 on Tuesday, this week only".
  take(/(?:,\s*)?\b(?:(?:just|only)\s+(?:for\s+)?this\s+(?:week|once|time)|(?:for\s+)?this\s+(?:week|time)\s+only|just\s+once)\b:?/i);
  // "Sometime next week", "towards the end of the month": the filler words go.
  rest = rest.replace(/\b(?:sometime|some\s+time)\b(?=\s+(?:next|this|in|on|early|late|around|before|after|during|the|today|tomorrow|tonight|mon|tue|wed|thu|fri|sat|sun))|\b(?:sometime|some\s+time)\s*$|\btowards?\s+(?=the\s+end\b)/gi, ' ');
  let once = '';
  let nth = null;
  let vague = '';
  const counted = rest.match(countedDay);
  if (counted) {
    const [said, each, counts, named, which, month, monthNamed, year] = counted;
    const everyMonth = /\b(?:(?:every|each)\s+month|monthly)\b/i;
    const [oneMonth, ofMonth] = [monthNamed || /^(?:this|next)$/i.test(which || ''), month || everyMonth.test(rest.replace(said, ' '))];
    // "Every second Tuesday" is every other week, and "every third day" every three days: no month in those.
    const repeats = !oneMonth && (ofMonth || (each && !/^day$/i.test(named) && !/^(?:second|2nd)$/i.test(counts)));
    if (oneMonth || repeats) {
      rest = rest.replace(said, ' ');
      if (repeats) take(everyMonth);
      const list = [...counts.matchAll(new RegExp(countWord, 'gi'))].map(item => countOf(item[0]));
      const next = (inYear, inMonth) => list.map(count => dayInMonth(inYear, inMonth, count, named)).filter(day => day >= today).sort((a, b) => a - b)[0];
      const [thisYear, start] = [today.getFullYear(), monthNamed ? MONTHS.indexOf(monthNamed.toLowerCase().slice(0, 3)) : today.getMonth() + (/^next$/i.test(which || '') ? 1 : 0)];
      date = year ? dayInMonth(Number(year), start, list[0], named) : next(thisYear, start) || (monthNamed ? next(thisYear + 1, start) : next(thisYear, start + 1));
      // The calendar repeats on a date ("the 1st"), not on "the first Sunday": that's just the next one, and it says so.
      if (repeats && /^day$/i.test(named) && list.length === 1 && list[0]) repeat = 'monthly';
      // "The first Sunday of every month", "the 2nd and 4th Tuesday", "the last Friday of the month".
      else if (repeats && !/^(?:day|weekend)$/i.test(named)) { repeat = 'monthly'; nth = [...new Set(list)].sort(); days = [CODES[dayIndex(named)]]; }
      else if (repeats) once = `${list.map(count => COUNTS[count]).join(' and ')} ${/^(?:day|weekend)$/i.test(named) ? named.toLowerCase() : `${WEEKDAYS[dayIndex(named)][0].toUpperCase()}${WEEKDAYS[dayIndex(named)].slice(1)}`}`;
    }
  }
  // "Every other Tuesday", "every 3 weeks", "every third day"
  const gap = rest.match(/\bevery\s+(?:(other|second|2nd)|(two|three|four|\d{1,2})(?=\s+(?:days|weeks|months|years)\b)|(third|3rd|fourth|4th)(?=\s+(?:day|week|month|year)\b))/i);
  if (gap) { interval = gap[1] ? 2 : gap[3] ? countOf(gap[3]) : { two: 2, three: 3, four: 4 }[gap[2].toLowerCase()] || Number(gap[2]) || 1; rest = rest.replace(gap[0], 'every').replace(/\bevery\s+(day|week|month|year)s\b/i, 'every $1'); }

  // "Every day except Sunday"
  const except = take(new RegExp(`\\bevery\\s*((?:week|school)\\s*)?day\\s+(?:except|but)\\s+(?:for\\s+)?(?:on\\s+)?(weekends|${dayName}s?(?:(?:\\s*[,/&]\\s*|\\s+(?:and|or)\\s+)${dayName}s?)*)\\b`, 'i'));
  if (except) {
    const off = /^weekends$/i.test(except[2]) ? ['SA', 'SU'] : [...except[2].matchAll(new RegExp(dayPattern, 'gi'))].map(item => CODES[dayIndex(item[0])]);
    repeat = 'weekly'; days = ['MO', 'TU', 'WE', 'TH', 'FR', ...(except[1] ? [] : ['SA', 'SU'])].filter(code => !off.includes(code));
  }
  // "3/19/27", "July 4 2028"; a year that's over ("June 9 1980") means the day comes round again.
  let year = 0;
  const onDate = (said, month, day) => { year = Number(said) ? Number(said) % 100 + (Number(said) < 100 || Number(said) >= 2000 ? 2000 : 1900) : 0; const then = new Date(year || today.getFullYear(), month, Number(day)); if (then >= today) return then; year = 0; return new Date(today.getFullYear(), month, Number(day)); };
  let match = except ? null : take(new RegExp(`\\bevery\\s+(${dayPattern}(?:(?:\\s*(?:,|and|&|\\/)\\s*|\\s+)${dayPattern})*)(?:\\s+(?:morning|afternoon|evening|night)s?)?\\b`, 'i')) || take(pluralDays);
  const nightly = match && /\b(?:evening|night)s?\s*$/i.test(match[0]);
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
  else if (take(/\b(?:of\s+)?(?:(?:every|each)\s+month|monthly)\b/i)) repeat = 'monthly';
  else if (take(/\b(?:(?:every|each)\s+year|yearly|annually)\b/i)) repeat = 'yearly';

  const colonless = WEIGHED.test(rest) ? null : rest.match(bareRange);
  if (colonless && (colonless[3] || colonless[5] || /^at$/i.test(colonless[1]))) rest = rest.replace(colonless[0], `${/^(?:at|from)$/i.test(colonless[1]) ? 'from' : colonless[1]} ${colonless[2]}${colonless[3] ? `:${colonless[3]}` : ''} to ${colonless[4]}${colonless[5] ? `:${colonless[5]}` : ''}`);
  match = take(/\b(?:from\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)?\s*(?:-|–|to|until|till)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)/i);
  if (match) {
    const pm = /p/i.test(match[6]);
    endTime = to24(match[4], match[5], match[6]);
    time = to24(match[1], match[2], match[3] || '', match[3] ? false : pm && Number(match[1]) <= Number(match[4]));
  } else if ((match = take(/\bfrom\s+(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(?:-|–|to|until|till)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\b(?!\s*(?:am|pm|a\.m|p\.m|pages?|chapters?|reps|sets))/i))) {
    // "From 2 to 4" is the afternoon, "from 9 to 11" the morning, "from 11 to 1" and "from 7 to 3" cross noon.
    const afternoon = Number(match[1]) < 8 && clockAfter(match[3], match[4], match[1], match[2]);
    time = to24(match[1], match[2], '', afternoon);
    endTime = to24(match[3], match[4], '', afternoon || Number(match[3]) < Number(match[1]));
  } else if ((match = rest.match(hourRange)) && Number(match[2]) <= 12 && Number(match[4]) <= 12) {
    // "Work Saturday 9 to 5", "practice 4 to 6": hours, because of the day or the kind of thing right before them.
    rest = rest.replace(match[0], ` ${match[1]} `);
    const afternoon = Number(match[2]) < 8 && clockAfter(match[4], match[5], match[2], match[3]);
    time = to24(match[2], match[3], '', afternoon);
    endTime = to24(match[4], match[5], '', afternoon || Number(match[4]) <= Number(match[2]));
  } else if (!WEIGHED.test(rest) && (match = rest.match(bareTime))) {
    // "Job interview Thurs 330", "practice at 530": the colon left out.
    rest = rest.replace(match[0], ` ${/^at$/i.test(match[1]) ? '' : match[1]} `);
    time = to24(match[2], match[3], match[4] || '', !match[4] && Number(match[2]) < 8); bare = !match[4];
  } else if ((match = take(/\b(?:at\s+)?(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)/i))) time = to24(match[1], match[2], match[3]);
  else if ((match = take(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/))) {
    // "2:30" is the afternoon, like "at 2"; "02:30" and "14:30" are read as written.
    time = `${pad(/^[1-7]$/.test(match[1]) || `${match[1]}${match[2]}` === '1159' ? Number(match[1]) + 12 : match[1])}:${match[2]}`; bare = Number(match[1]) < 12 && !time.startsWith('23');
  } else if (take(/\bat\s+lunch(?:\s*time)?\b/i)) time = '12:00';
  else if (take(/\b(?:at\s+)?noon\b/i)) time = '12:00';
  else if (take(/\b(?:at\s+)?midnight\b/i)) time = '23:59'; // "due Friday at midnight" is the end of Friday
  else if ((match = take(/\bat\s+(2[0-3]|1\d|0?\d)\b/i))) { time = to24(match[1], 0, '', Number(match[1]) < 8); bare = Number(match[1]) < 12; hourOnly = true; }
  else if ((match = rest.match(hourLast)) && Number(match[2]) >= 1 && Number(match[2]) <= 12) {
    // "Movie night Friday 7"
    rest = rest.replace(match[0], ` ${match[1]} `);
    time = to24(match[2], 0, '', Number(match[2]) < 8); bare = Number(match[2]) < 12; hourOnly = true;
  }

  if (nightly) time ||= '19:00'; // "every Tuesday night", like "Tuesday night"
  // "Practice Tuesday til 5": when it ends, with no start given.
  if (!endTime && (match = take(/\b(?:until|till|til)\s+(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(am|pm)?\b(?!\s*(?:st|nd|rd|th|days?|weeks?|pages?|\/))/i))) endTime = to24(match[1], match[2], match[3] || '', Number(match[1]) < 8 || Number(time.slice(0, 2)) >= 12);
  // "At 5 for 2 hours", "for an hour and a half": when it ends.
  let lasting = '';
  if (time && !endTime && (match = take(new RegExp(`\\bfor\\s+(?:about\\s+)?${LENGTH}`, 'i')))) {
    const end = toMinutes(time) + lengthOf(match);
    [lasting, endTime] = [match[0].trim(), `${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}`];
  }
  // "In 10 minutes", "in two hours", "in half an hour": a time counted from now.
  if (!time && (match = take(new RegExp(`\\bin\\s+(?:about\\s+)?${LENGTH}`, 'i')) || take(new RegExp(`\\b${LENGTH}\\s+from\\s+now\\b`, 'i')))) {
    const at = new Date(now.getTime() + lengthOf(match) * 60000);
    // Rounded up to the next whole minute, so "in 1 minute" is never in the past.
    if (at.getSeconds() || at.getMilliseconds()) at.setMinutes(at.getMinutes() + 1, 0, 0);
    time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
    date = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  }
  // "Tonight", "this evening", "at night": a bare hour like "at 8" is in the evening, not 8 am.
  // The same for dinner; and a movie or a party at 8 or 9. Breakfast and waking up are in the morning.
  const evening = /\b(tonight|night|evening|dinner|supper|prom|concert|bedtime|bonfire|fireworks)s?\b/i.test(whole) || (/^0[89]/.test(time) && /\b(?:movies?|party|dance|date|play|recital)\b/i.test(whole));
  const morning = /\b(?:mornings?|wake|breakfast|sunrise)\b/i.test(whole); // "tomorrow morning at 7" is never 7 pm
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
  // "Every Tuesday for 6 weeks", "every day this week", "every Monday starting April 1"
  const lasts = repeat !== 'none' && !until ? take(new RegExp(`\\bfor\\s+(?:the\\s+next\\s+)?${howMany}\\s+(week|month)s?\\b`, 'i')) : null;
  const starting = take(new RegExp(`\\b(?:starting|beginning)(?:\\s+(?:on|from))?(?=\\s+(?:the\\s+)?(?:next|this|today|tomorrow|\\d|${dayName}\\b|${monthName}\\b))`, 'i'));
  const within = repeat !== 'none' && !until && !starting ? take(/\b(?:all\s+)?(this|next)\s+week\b/i) : null;
  if (within) { const sunday = addDays(today, (/^next/i.test(within[1]) ? 7 : 0) - today.getDay()); date = sunday < today ? today : sunday; until = dateKey(addDays(sunday, 6)); }
  // "Sat Jan 9": the weekday beside a date is that same day, not part of the name.
  if (!date) { const beside = rest.match(new RegExp(`\\b(?:on\\s+)?${dayName},?\\s+(?=(?:the\\s+)?(?:${monthName}\\.?\\s+\\d|\\d{1,2}(?:\\/\\d|(?:st|nd|rd|th)\\b${NOT_A_DATE})))`, 'i')); if (beside) rest = rest.replace(beside[0], ' '); }
  if (date) { /* the first of several days */ }
  // Vague on purpose: "first week of June", "early next week", "later this week". One day is picked and said.
  else if ((match = take(new RegExp(`\\b(?:(?:in|during|by|for|around|sometime\\s+in)\\s+)?(?:the\\s+)?(first|second|third|fourth|last|1st|2nd|3rd|4th)\\s+week\\s+(?:of|in)\\s+${monthPattern}\\b`, 'i')))) {
    const month = MONTHS.indexOf(match[2].toLowerCase().slice(0, 3));
    const inYear = year => {
      const first = new Date(year, month, 1);
      // A week starting on a weekend starts on its Monday.
      const start = first.getDay() === 6 ? addDays(first, 2) : first.getDay() === 0 ? addDays(first, 1) : first;
      const count = /^last$/i.test(match[1]) ? 0 : countOf(match[1]);
      if (!count) { const end = new Date(year, month + 1, 0); return addDays(end, -((end.getDay() + 6) % 7)); }
      return count === 1 ? start : addDays(start, 7 * (count - 1) - ((start.getDay() + 6) % 7));
    };
    date = inYear(today.getFullYear());
    if (date < today && month < today.getMonth()) date = inYear(today.getFullYear() + 1);
    vague = match[0].trim();
  } else if ((match = take(/\b(?:sometime\s+)?(early|late|later)\s+(this|next)\s+week\b|\blater\s+this\s+week\b/i))) {
    const next = /^next$/i.test(match[2] || '');
    const monday = addDays(today, (8 - today.getDay()) % 7 || 7);
    if (!match[1]) date = addDays(today, Math.min(6 - today.getDay(), Math.max(2, 4 - today.getDay()))); // later this week: Thursday, or 2 days on
    else if (/^early$/i.test(match[1])) date = next ? monday : today;
    else date = next ? addDays(monday, 4) : addDays(today, Math.max(0, 5 - today.getDay()));
    vague = match[0].trim();
  }
  else if (take(/\b(?:on\s+)?(?:the\s+)?day\s+after\s+tomorrow\b/i)) date = addDays(today, 2);
  else if (take(/\b(?:the\s+)?week\s+after\s+next\b/i)) date = addDays(today, 14);
  // "A week from Friday", "two weeks from today", "3 days after June 4"
  else if ((match = take(new RegExp(`\\b${howMany}\\s+(day|week|month|year)s?\\s+(?:from|after)\\s+(now|today|tonight|tomorrow|(?:(?:this|next)\\s+)?${dayName}|${monthName}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?)\\b`, 'i')))) date = later(/^(?:now|today|tonight)$/i.test(match[3]) ? today : readWhen(match[3], now).date, amount(match[1]), match[2]);
  // "By the end of the week" (its Friday), "end of next month"
  else if ((match = take(/\b(?:(?:at|by|before|on|until)\s+)?(?:the\s+)?end\s+of\s+(?:(the|this|next)\s+)?(day|week|month|year)\b/i))) {
    const [next, unit] = [/^next$/i.test(match[1] || '') ? 1 : 0, match[2].toLowerCase()];
    date = { day: addDays(today, next), week: addDays(today, 5 - today.getDay() + 7 * next), month: new Date(today.getFullYear(), today.getMonth() + 1 + next, 0), year: new Date(today.getFullYear() + next, 11, 31) }[unit];
    if (date < today) date = addDays(date, 7); // said on a Saturday
  }
  else if (take(/\btonight\b/i)) { date = today; time ||= '19:00'; }
  else if (take(/\btoday\b/i)) date = today;
  else if ((match = take(/\b(tomorrow|tmrw|tmr)(\s+(night|evening|morning|afternoon))?\b/i))) { date = addDays(today, 1); if (/^(?:night|evening)$/i.test(match[3] || '')) time ||= '19:00'; }
  else if ((match = take(new RegExp(`\\bin\\s+(?:about\\s+)?${howMany}\\s+(day|week|month|year)s?\\b`, 'i')))) date = later(today, amount(match[1]), match[2]);
  else if ((match = take(/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\s+of\s+(this|next|the)\s+month\b/i))) {
    // "The 5th of the month": this month's, or next month's once it's past.
    const inMonth = ahead => new Date(today.getFullYear(), today.getMonth() + ahead, Number(match[1]));
    date = /^next$/i.test(match[2]) || inMonth(0) < today ? inMonth(1) : inMonth(0);
  } else if (take(/\bnext\s+month\b/i)) date = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  else if ((match = take(/\b(?:(?:on\s+)?(this|next)|(?:on|over)\s+the)\s+weekend\b/i))) date = addDays(today, (6 - today.getDay() + 7) % 7 + (/^next/i.test(match[1] || '') ? 7 : 0));
  else if ((match = take(new RegExp(`\\b(?:on\\s+)?${dayPattern}\\s+(?:of\\s+)?next\\s+week\\b|\\bnext\\s+week\\s+(?:on\\s+)?${dayPattern}\\b`, 'i')))) date = addDays(today, 7 - today.getDay() + dayIndex(match[1] || match[2])); // "Tuesday next week"
  else if ((match = take(/\bnext\s+week\b/i))) date = addDays(today, 7 - (days.length ? today.getDay() : 0)); // "every Monday starting next week"
  else if ((match = take(/\b(\d{4})-(\d{2})-(\d{2})\b/))) date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  else if ((match = take(/\b(?:on\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+((?:19|20)\d{2})\b)?/i))) date = onDate(match[3], MONTHS.indexOf(match[1].toLowerCase().slice(0, 3)), match[2]);
  // "Mid April", "the beginning of June", "late May"
  else if ((match = take(new RegExp(`\\b(?:(?:by|before|until|in|at|around|about)\\s+)?(?:the\\s+)?(early|mid|late|(?:middle|beginning|start|end)\\s+of)[\\s-]+${monthPattern}\\b(?!\\s+\\d)`, 'i')))) {
    const month = MONTHS.indexOf(match[2].toLowerCase().slice(0, 3));
    date = new Date(today.getFullYear(), month, { e: 5, m: 15, l: 25, b: 1, s: 1 }[match[1][0].toLowerCase()]);
    if (/^end/i.test(match[1])) date = new Date(today.getFullYear(), month + 1, 0);
    if (date < today && month < today.getMonth()) date = new Date(date.getFullYear() + 1, /^end/i.test(match[1]) ? month + 1 : month, /^end/i.test(match[1]) ? 0 : date.getDate());
  }
  else if ((match = take(/\b(?:on\s+)?(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b(?:,?\s+((?:19|20)\d{2})\b)?/i))) date = onDate(match[3], MONTHS.indexOf(match[2].toLowerCase().slice(0, 3)), match[1]);
  else if ((match = take(new RegExp(`\\b(?:by|before|until)\\s+(?:the\\s+)?(end\\s+of\\s+)?${monthPattern}\\b`, 'i')))) {
    const month = MONTHS.indexOf(match[2].toLowerCase().slice(0, 3));
    date = match[1] ? new Date(today.getFullYear(), month + 1, 0) : new Date(today.getFullYear(), month, 1);
  } else if ((match = take(new RegExp(`\\b(?:on|by|before)\\s+(${holidayWords})\\b`, 'i')))) date = holiday(match[1], now).date;
  else if ((match = take(/\b(?:on\s+)?(1[0-2]|0?[1-9])\/(3[01]|[12]\d|0?[1-9])(?:\/((?:19|20)?\d{2}))?\b(?!\/)/))) date = onDate(match[3], Number(match[1]) - 1, match[2]);
  // "3-19 at 5pm", but "pages 3-19"
  else if (!/\b(?:pages?|pp?|chapters?|ch|verses?|problems?|questions?|sections?|lessons?|units?|#)\.?\s*\d{1,2}-/i.test(rest) && !new RegExp(`\\b(?:today|tonight|tomorrow|${dayName})\\b`, 'i').test(rest) && (match = take(/\b(?:on\s+)?(1[0-2]|0?[1-9])-(3[01]|2\d|1[3-9])\b(?!-)/))) date = onDate('', Number(match[1]) - 1, match[2]);
  else if ((match = take(new RegExp(`\\b(?:on\\s+)?(next|this)?\\s*${dayPattern}(?:\\s+(morning|afternoon|evening|night))?\\b`, 'i')))) {
    if (/^(?:evening|night)$/i.test(match[3] || '')) time ||= '19:00';
    const target = dayIndex(match[2]);
    let ahead = (target - today.getDay() + 7) % 7;
    // Said on a Wednesday, "next Friday" isn't the day after tomorrow but the one after; "next Monday" is the coming one.
    const thisWeek = today.getDay() > 0 && (target === 0 || target > today.getDay());
    if (match[1]?.toLowerCase() === 'next' && (thisWeek || ahead < 2)) ahead += 7;
    date = addDays(today, ahead);
    namedToday = !ahead && !match[1];
    take(/\b(?:of\s+)?this\s+week\b/i); // "this week on Friday"
  } else if ((match = take(new RegExp(`\\b(?:on\\s+)?the\\s+(3[01]|[12]?\\d)(?:st|nd|rd|th)\\b${NOT_A_DATE}|\\b(?:on\\s+)?(3[01]|[12]?\\d)(?:st|nd|rd|th)\\b${NOT_A_DATE}`, 'i')))) {
    date = new Date(today.getFullYear(), today.getMonth(), Number(match[1] || match[2]));
    if (date < today) date = new Date(today.getFullYear(), today.getMonth() + 1, Number(match[1] || match[2]));
  }
  take(/\b(this evening|in the evening|at night|in the morning|this morning|in the afternoon|this afternoon)\b/i);
  if (bare && morning && Number(time.slice(0, 2)) > 12) time = `${pad(Number(time.slice(0, 2)) - 12)}:${time.slice(3)}`;
  if (bare && evening && !morning && Number(time.slice(0, 2)) < 12) time = `${pad(Number(time.slice(0, 2)) + 12)}:${time.slice(3)}`;
  // "Remind me at 8" at 10 am today means 8 tonight, not a time that has already passed.
  // A weekly thing starts on one of its own days: "every Monday starting April 1" is April 5.
  if (repeat === 'weekly' && days.length && date) while (!days.includes(CODES[date.getDay()])) date = addDays(date, 1);
  // Only for something today: "every Sunday at 10" is 10 in the morning, whatever time it is now.
  // "Saturday at 11" said on a Saturday is about a Saturday (often next week's), so it stays 11 in the morning.
  const isToday = date ? date.getTime() === today.getTime() && !namedToday : !days.length && repeat === 'none';
  if (hourOnly && bare && !evening && !morning && isToday && Number(time.slice(0, 2)) < 12) {
    const [hour, minute] = time.split(':').map(Number);
    if (hour * 60 + minute <= now.getHours() * 60 + now.getMinutes()) time = `${pad(hour + 12)}:${pad(minute)}`;
  }
  if (date && date < today && !/\d{4}-/.test(text) && !year && !counted?.[7]) date = new Date(date.getFullYear() + 1, date.getMonth(), date.getDate());
  if (!date && days.length) {
    const ahead = Math.min(...days.map(code => (CODES.indexOf(code) - today.getDay() + 7) % 7));
    date = addDays(today, ahead);
  }
  if (lasts && date) until = dateKey(addDays(later(date, amount(lasts[1]), lasts[2]), -1));
  rest = rest.replace(/\u0001/g, ':').replace(/\u0002/g, '').replace(/\s+(?=[,;])/g, '').replace(/([,;])(?:\s*[,;])+/g, '$1').replace(/^[\s,;]+|[\s,;]+$/g, ' ');
  // "Nap 30 min at 3", "study Spanish an hour tonight": the length without "for", when it's the last thing left. One that
  // comes first or has more words after it is part of the name ("2 hour delay", "24 hour fitness").
  const tail = time && !endTime ? new RegExp(`(\\S)\\s+(?:about\\s+)?${LENGTH}\\s*$`, 'i').exec(rest) : null;
  if (tail && lengthOf(tail.slice(1)) <= 600) {
    const end = toMinutes(time) + lengthOf(tail.slice(1));
    endTime = `${pad(Math.floor(end / 60) % 24)}:${pad(end % 60)}`;
    lasting = tail[0].slice(1).trim();
    rest = rest.slice(0, tail.index + 1);
  }
  return { date, time, endTime, repeat, days, until, interval, rest, ...(lasting ? { lasting } : {}), ...(once ? { once } : {}), ...(nth ? { nth } : {}), ...(vague ? { vague } : {}) };
}

export function parseQuickAdd(text, now = new Date()) {
  if (!String(text || '').trim()) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const when = readWhen(String(text).replace(/\s+instead\s+of\s+(?:at\s+)?\d{1,2}(?::\d{2})?(?:\s*(?:am|pm))?\b/i, ''), now);
  const { time, endTime, repeat, until, interval, rest, once, nth, vague } = when;
  let { date, days } = when;
  if (repeat === 'weekly' && !days.length) days = [CODES[(date || today).getDay()]];
  date ||= today;

  // "Every other Friday I have youth group": the thing you have, not you. "At 5 instead of 4": the new time only.
  const title = rest.replace(/^\s*(?:i|we)\s+(?:(?:need|have|got)\s+to|gotta|must|should)\s+(?=\w)/i, ' ').replace(/\s+to\s+(?:my\s+)?(?:chores?|chore list|to-?\s?do list|routine)\b/i, ' ').replace(/^\s*(?:i|we)(?:'ve| have)?(?:\s+(?:have|got))?\s+(?:an?\s+|my\s+)?(?=\w)/i, had => (/(?:have|got|'ve)/i.test(had) ? ' ' : had)).replace(/\s+(?:it'?s|on|at|from|by|for)\s*$/i, ' ').replace(/^\s*(on|at)\s+/i, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!title) return null;
  const lower = text.toLowerCase();
  const exam = /\b(test|exam|quiz|final|midterm|mid-term)s?\b/.test(lower) && !NOT_SCHOOL.test(lower);
  const type = exam || /\b(due|deadline)\b/.test(lower) ? 'deadline'
    : /\b(practice|game|gym|workout|run|lift|training|match|meet)\b/.test(lower) ? 'workout'
    : /\b(church|pray|prayer|bible|worship|youth group|service|small group)\b/.test(lower) ? 'faith'
    : /\b(study|homework|revise|review|read)\b/.test(lower) ? 'focus' : 'custom';
  const span = endTime && time ? (toMinutes(endTime) - toMinutes(time) + 1440) % 1440 : 0; // a shift can end after midnight
  const minutes = span && span <= 14 * 60 ? Math.max(15, span) : 0;
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date: dateKey(date), time, minutes, type, repeat, days, until, ...(interval > 1 ? { interval } : {}), ...(once ? { once } : {}), ...(nth ? { nth } : {}), ...(vague ? { vague } : {}), exam, weight: exam ? guessWeight(lower) : '' };
}
