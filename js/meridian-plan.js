// Planning around your free time, on this device: "I'm free after 3, when can I study?", "find me an hour to
// study tomorrow", "when am I free tonight?". It reads that day's calendar, finds the gaps, and offers the first
// one that fits as an event to confirm. No AI, nothing sent.
import { addDays, dateKey, occursOn } from './calendar-utils.js';
import { clock, eventProposal, longFor } from './commands.js';
import { lengthIn, readWhen, sessionsFor } from './study-plan.js';

const DAY_START = 8 * 60;
const DAY_END = 22 * 60;
const toMinutes = time => { const [h, m] = String(time).split(':').map(Number); return h * 60 + (m || 0); };
const toTime = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const span = (from, to) => `${clock(toTime(from))}–${clock(toTime(to))}`;
const capital = text => text.charAt(0).toUpperCase() + text.slice(1);

/** "after 3" → 15:00 (1–7 is the afternoon), "until 9" → 21:00, "before 11am" → 11:00. In minutes, or null. */
function hourSaid(hour, minute, half, later) {
  let h = Number(hour);
  if (h > 23 || Number(minute || 0) > 59) return null;
  if (/^p/i.test(half || '') && h < 12) h += 12;
  else if (/^a/i.test(half || '') && h === 12) h = 0;
  else if (!half && h < 12 && (h <= 7 || later)) h += 12;
  return h * 60 + Number(minute || 0);
}

/** Free stretches of a day, given its events: [[from, to], …] in minutes. */
export function freeWindows(state, date, { from = DAY_START, to = DAY_END } = {}) {
  const busy = state.calendarEvents.filter(event => event.time && occursOn(event, date))
    .map(event => [toMinutes(event.time), toMinutes(event.time) + (Number(event.minutes) > 0 ? Number(event.minutes) : 60)])
    .sort((a, b) => a[0] - b[0]);
  const windows = [];
  let at = from;
  for (const [start, end] of busy) {
    if (start > at) windows.push([at, Math.min(start, to)]);
    at = Math.max(at, end);
    if (at >= to) break;
  }
  if (at < to) windows.push([at, to]);
  return windows.filter(([start, end]) => end - start >= 15);
}

/** What to call the time: "Chem study", "Homework", "Workout". */
function titleFor(doing, state, date) {
  const what = String(doing || 'study').toLowerCase();
  if (/home ?work/.test(what)) return 'Homework';
  if (/work ?out|exercise|gym|lift|train/.test(what)) return 'Workout';
  if (/\brun\b/.test(what)) return 'Run';
  if (/\bread\b/.test(what)) return 'Reading';
  if (/practice/.test(what)) return 'Practice';
  const subject = /(?:study|review|work on|prep(?:are)?)\s+(?:for\s+)?(?:my\s+|the\s+)?(.+)$/.exec(what)?.[1]?.replace(/\b(?:test|quiz|exam|final|midterm)s?\b/g, '').trim();
  if (/^work on\b/.test(what) && subject) return capital(subject);
  if (subject && !/^(?:it|that|this|today|tomorrow|tonight|a while|some)$/.test(subject)) return `${capital(subject)} study`;
  // Studying, with a test coming up: that class.
  const soon = Object.entries(state.studyExams || {}).filter(([, day]) => day >= dateKey(date) && day <= dateKey(addDays(date, 14))).sort((a, b) => a[1].localeCompare(b[1]))[0];
  return soon && /study|review/.test(what) ? `${soon[0].replace(/\s+(?:test|quiz|exam|final|midterm)s?$/i, '')} study` : 'Study';
}

export function freeTime(said, now, state) {
  const lower = said.toLowerCase();
  const doingMatch = /\bwhen\s+(?:can|could|should|do|would)\s+i\s+(?:fit in\s+|squeeze in\s+|get\s+|go\s+)?(?:a\s+|an\s+|some\s+|my\s+)?((?:study|studying|do (?:my |some )?homework|homework|work ?out|exercise|go (?:for a )?run|run|read|practice|review|prep(?:are)?|work on)[\w ]*?)(?:\s+(?:today|tonight|tomorrow|this|next|on|at|for (?:an?|\d|half|one|two)|after|before|between)\b.*)?\??$/i.exec(said)
    || /\bfind\s+(?:me\s+)?(?:some\s+)?(?:time|an?\s+(?:hour|half hour|slot|window|time|spot|gap)|\d{1,3}\s*(?:min(?:ute)?s?|hours?))\s+(?:to|for)\s+((?:study|studying|homework|do (?:my )?homework|work ?out|exercise|run|read|practice|review|work on)[\w ]*?)(?:\s+(?:today|tonight|tomorrow|this|next|on|at|after|before|between)\b.*)?[.?!]?$/i.exec(said);
  // "Study chem 2h tomorrow", "I need to work on my essay for an hour today": a length and a day, but no time. It finds a spot.
  const block = /^(?:please\s+|can you\s+)?(?:block(?:\s+(?:off|out))?|set aside|reserve|save|schedule)\s+(?:me\s+)?((?:\d{1,3}(?:\.\d)?\s*(?:h|hrs?|hours?|min(?:ute)?s?)|an?\s+hour(?:\s+and\s+a\s+half)?|half\s+an?\s+hour|(?:one|two|three)\s+hours?))\s+(?:for|to|of)\s+(.+?)\s+(today|tonight|tomorrow|(?:on\s+)?(?:mon|tues|wednes|thurs|fri|satur|sun)day)[.!]?$/i.exec(said);
  // "Block 2 hours for studying tomorrow" → "study 2 hours tomorrow"
  if (block) return freeTime(`${block[2].replace(/^studying\b/i, 'study').replace(/^my\s+/i, 'work on my ')} ${block[1]} ${block[3]}`, now, state);
  const planned = doingMatch || /\d(?::\d{2})?\s*(?:am|pm)\b|\bat\s+(?:\d|noon|midnight)|\b(?:every|each)\b/i.test(said) ? null
    : /^(?:please\s+)?(?:i\s+(?:need|want|have|gotta|wanna)\s+(?:to\s+)?|let'?s\s+)?((?:study|review|work on|practice|read|work ?out|exercise|prep(?:are)? for|do (?:my |some )?homework)\b[\w' ]*?)\s+(?:for\s+)?(?:about\s+)?(\d{1,3}(?:\.\d)?\s*(?:h|hrs?|hours?|min(?:ute)?s?)|an?\s+hour(?:\s+and\s+a\s+half)?|half\s+an?\s+hour|(?:one|two|three)\s+hours?)\s+(?:on\s+|this\s+|for\s+)?(?:today|tonight|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)(?:\s+(?:morning|afternoon|evening|night))?[.!]?$/i.exec(said);
  const listOnly = !doingMatch && !planned && /\b(?:when am i free|when(?:'m| am) i (?:not busy|available)|what times? (?:am i|are) (?:free|open)|where do i have (?:free )?time|do i have (?:any )?(?:free time|time free|gaps?))\b/i.test(said);
  if (!doingMatch && !planned && !listOnly) return null;
  const doing = (doingMatch || planned)?.[1];
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let date = readWhen(said.replace(/\b(?:after|from|since|until|till|before|between)\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*(?:and|to|-)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)?)?/gi, ' '), now).date || today;
  // The hours you said you're free, or else the day from 8 am (or now) to 10 pm.
  const after = /\b(?:after|from|since|starting(?: at)?|free at|between)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(said);
  const until = /\b(?:until|till|til|before|to|and|-)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(said.slice(after ? after.index + after[0].length : 0));
  let from = after ? hourSaid(after[1], after[2], after[3]) : /\btonight|evening\b/i.test(said) ? 18 * 60 : /\bafternoon\b/i.test(said) ? 12 * 60 : /\bmorning\b/i.test(said) ? DAY_START : DAY_START;
  let to = until ? hourSaid(until[1], until[2], until[3], true) : /\bmorning\b/i.test(said) ? 12 * 60 : DAY_END;
  if (from === null || to === null) return null;
  // Nothing said about when: on a school day, from your usual study time (4 pm unless you changed it); weekends from 9.
  if (doing && !after && !/\b(?:morning|afternoon|tonight|evening)\b/i.test(said)) from = Math.max(from, [0, 6].includes(date.getDay()) ? 9 * 60 : toMinutes(state.studyPrefs?.time || '16:00') - (/^07/.test(state.studyPrefs?.time || '') ? 0 : 60));
  if (to <= from) to = Math.min(24 * 60 - 15, from + 4 * 60);
  const isToday = dateKey(date) === dateKey(today);
  const soonest = Math.ceil((now.getHours() * 60 + now.getMinutes() + 10) / 15) * 15;
  // Late in the day with nothing said about when: tomorrow.
  if (isToday && soonest >= to - 30 && !/\btoday|tonight\b/i.test(said)) { date = addDays(today, 1); }
  else if (isToday) from = Math.max(from, soonest);
  const minutes = Math.max(15, Math.min(240, lengthIn(said) || 60));
  const windows = freeWindows(state, date, { from, to });
  // Study sessions planned around a test move out of the way by themselves, so they don't count as busy; they're just mentioned.
  const sessions = sessionsFor(state, now).byDate[dateKey(date)] || [];
  const open = sessions.length ? 'apart from the study planned for your test' : 'nothing on your calendar';
  const dayName = dateKey(date) === dateKey(today) ? 'today' : dateKey(date) === dateKey(addDays(today, 1)) ? 'tomorrow' : date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const listed = windows.length === 1 && windows[0][0] === from && windows[0][1] === to && to === DAY_END ? [from <= DAY_START ? `all day (${open})` : `from ${clock(toTime(from))} on (${open})`] : windows.slice(0, 4).map(([start, end]) => (end >= to && to === DAY_END ? `after ${clock(toTime(start))}` : span(start, end)));
  const links = [{ label: 'Open calendar', href: 'calendar.html' }];
  if (!windows.length) return { kind: 'show', text: `You don’t have a free stretch ${dayName}${after ? ` after ${clock(toTime(from))}` : ''}. Want to look at ${dayName === 'tomorrow' ? 'the day after' : 'tomorrow'}?`, links: [{ label: 'Check tomorrow', ask: `When am I free ${dayName === 'tomorrow' ? 'the day after tomorrow' : 'tomorrow'}?` }, ...links] };
  const fits = windows.find(([start, end]) => end - start >= minutes);
  const taken = state.calendarEvents.filter(event => event.time && occursOn(event, date)).sort((a, b) => a.time.localeCompare(b.time)).map(event => `${clock(event.time)} ${event.title}`);
  if (listOnly) return { kind: 'show', text: `You’re free ${dayName}: ${listed.join(', ')}.${taken.length ? `\nBusy: ${taken.join(', ')}.` : ''}${sessions.length ? `\nPlanned study, which moves if you’re busy: ${sessions.map(block => `${clock(block.time)} ${block.name}`).join(', ')}.` : ''}`, links: [...(fits ? [{ label: `Study at ${clock(toTime(fits[0]))}`, ask: `Study ${dayName === 'today' || dayName === 'tomorrow' ? dayName : `on ${dayName}`} at ${clock(toTime(fits[0])).replace(/\s/g, '').toLowerCase()} for ${minutes} minutes` }] : []), ...links] };
  if (!fits) return { kind: 'show', text: `You’re free ${dayName}: ${listed.join(', ')}. None of those is ${minutes} minutes long. Say a shorter time, like “find me 30 minutes to study”.`, links };
  const title = titleFor(doing, state, date);
  const type = /^(?:Workout|Run|Practice)$/.test(title) ? 'workout' : 'focus';
  const proposal = eventProposal({ title, date: dateKey(date), time: toTime(fits[0]), minutes, type, repeat: 'none', days: [], until: '', exam: false, weight: '' });
  proposal.summary = `You’re free ${dayName}: ${listed.join(', ')}. Add “${title}” at ${clock(toTime(fits[0]))}${longFor({ minutes, time: '09:00' })}? (Say “make it 5” for another time.)`;
  return proposal;
}
