// Meridian speaking first: when you open the chat and a test is close with no study time on today's calendar,
// it asks ("Chem test in 3 days. Study today?"). At most once a day per test, on this device. No AI, nothing sent.
import { dateKey, occursOn } from './calendar-utils.js';

const SEEN_KEY = 'alterity-meridian-first';
const TEST = { test: title => (/\b(?:tests?|quiz(?:zes)?|exams?|finals?|midterms?)\b/i.test(title) || /\b(?:P?SAT|ACT)\b/.test(title) || /^(?:p?sat|act)(?: prep)?$/i.test(title)) && !ELSE.test(title) };
// A blood test, the volleyball finals, a final rehearsal and "Act 2" aren't for studying.
const ELSE = /\b(?:blood|covid|drug|driving|driver'?s|eye|dental|physical|hearing|allergy|pregnancy|strep|flu|screen|sound|mic|smoke|fire|speed|taste|fitness|beep|pacer|road|smog|vision|skin|stress|urine|lab work)\s+(?:tests?|exams?)\b|\btest\s+(?:drive|run|kitchen|flight|ride|call)\b|\b(?:volleyball|basketball|soccer|football|baseball|softball|tennis|track|swim\w*|wrestling|cheer\w*|hockey|lacrosse|golf|dance|state|district|regionals?|conference|league|tournament|game|match|practice|rehearsal|performance|concert|show|party|brunch|trivia)\b|\bquiz night\b|\bact\s+(?:\d|one|two|three)\b/i;
const STUDY = /\b(?:study|studying|review|homework|practice test|flashcards?)\b/i;
const daysBetween = (from, to) => Math.round((new Date(`${to}T12:00`) - new Date(`${from}T12:00`)) / 864e5);
const nameOf = name => name.replace(/\s+(?:tests?|quiz(?:zes)?|exams?|finals?|midterms?)$/i, '').trim();

/** The nudge for today, or null: { id, text, links }. */
export function firstWord(state, now = new Date()) {
  if ((state.hiddenSections || []).includes('study')) return null;
  const today = dateKey(now);
  if (now.getHours() >= 21) return null; // too late to start tonight
  const coming = [];
  for (const [name, date] of Object.entries(state.studyExams || {})) if (date > today && daysBetween(today, date) <= 5) coming.push({ name: /\b(?:test|quiz|exam|final|midterm)\b/i.test(name) ? name : `${name} test`, date, subject: name });
  for (const event of state.calendarEvents || []) {
    if (event.date > today && daysBetween(today, event.date) <= 5 && (event.recurrence?.frequency || 'none') === 'none' && TEST.test(event.title) && !coming.some(item => item.date === event.date && nameOf(item.name).toLowerCase() === nameOf(event.title).toLowerCase())) coming.push({ name: event.title, date: event.date, subject: nameOf(event.title) });
  }
  if (!coming.length) return null;
  coming.sort((a, b) => a.date.localeCompare(b.date));
  const next = coming[0];
  // Already planned: a study block on today's calendar, or study done today.
  const planned = (state.calendarEvents || []).some(event => occursOn(event, now) && (event.type === 'study' || STUDY.test(event.title)) && !TEST.test(event.title));
  if (planned || Number(state.studyDays?.[today]) > 0) return null;
  const id = `${today}:${next.name}`;
  try { if (localStorage.getItem(SEEN_KEY) === id) return null; } catch { /* show it */ }
  const away = daysBetween(today, next.date);
  const subject = nameOf(next.subject) || 'it';
  return {
    id,
    text: `${next.name.replace(/^./, letter => letter.toUpperCase())} ${away === 1 ? 'is tomorrow' : `in ${away} days`}. Study today?`,
    links: [{ label: 'Find me a time', ask: `When can I study for ${subject} today?` }, { label: 'Quiz me now', ask: `Quiz me on ${subject}` }]
  };
}
export const markSaid = id => { try { localStorage.setItem(SEEN_KEY, id); } catch { /* once more is fine */ } };
