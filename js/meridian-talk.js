// More of the plain things people ask Meridian, answered on this device: "what's on my to do list", "what's my
// streak", "show me my notes", "what should I do today", "thanks". No AI, nothing sent.
import { addDays, dateKey, occursOn } from './calendar-utils.js';
import { clock } from './commands.js';
import { AREA_INFO, isDone } from './daily-three.js';
import { isScheduled } from './habit-utils.js';
import { getDayKey } from './store.js';
import { streakInfo } from './streak.js';
import { hoursText, logSleep, readHours, sleepWeek } from './sleep.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const to = (label, href) => ({ label, href });
const listOf = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

function todoList(said, now, state) {
  if (!/^(?:what(?:'s| is|s)|show(?: me)?|see|list|read(?: me)?|check)\s+(?:on\s+|in\s+)?(?:my\s+|the\s+)?(?:to-?\s?dos?|tasks?)(?:\s+list)?(?:\s+(?:today|now))?\??$|^(?:what do i (?:still )?(?:have|need) to do|what(?:'s| is) left on my (?:to-?\s?do|list))\??$/i.test(said)) return null;
  const open = (state.focusTasks || []).filter(task => !task.done);
  const links = [to('Open to-do list', 'focus.html#timer')];
  if (!open.length) return show('Your to-do list is empty. Add something with “add milk to my to do list”.', links);
  return show(`On your to-do list (${open.length}):\n${open.slice(0, 10).map(task => `• ${task.title}`).join('\n')}${open.length > 10 ? `\n…and ${open.length - 10} more.` : ''}`, links);
}

function streak(said, now, state) {
  if (!/^(?:what(?:'s| is|s)|how (?:long|big)(?: is)?|show(?: me)?|check)\s+(?:my\s+)?(?:current\s+)?(?:daily three\s+)?streak(?: at)?\??$|^how many days in a row\b.*\??$|^am i on a streak\??$/i.test(said)) return null;
  const { streak: days, saved } = streakInfo(state, now);
  const done = state.dailyPicks.filter(area => isDone(area, state, getDayKey(now))).length;
  const today = done === 3 ? ' Today counts already.' : ` Finish your Daily Three today (${done} of 3 done) to keep it going.`;
  return show(days ? `Your streak is ${days} ${days === 1 ? 'day' : 'days'} of finishing your Daily Three.${today}${saved.length ? ` (A missed day this month was forgiven.)` : ''}` : `No streak yet. Finish all three of your Daily Three today to start one (${done} of 3 done).`, [to('Open Today', 'index.html')]);
}

function notesList(said, now, state) {
  if (!/^(?:show(?: me)?|see|list|open|what are)\s+(?:all\s+)?(?:of\s+)?my\s+(?:recent\s+|latest\s+)?notes\??$/i.test(said)) return null;
  const notes = [...(state.studyNotes || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const links = [to('Open Notes', 'focus.html#notes')];
  if (!notes.length) return show('You don’t have any notes yet. Say “add a note: …” to save one.', links);
  return show(`Your latest notes:\n${notes.slice(0, 6).map(note => `• ${note.title || 'Untitled'}${note.notebook && note.notebook !== 'General' ? ` (${note.notebook})` : ''}`).join('\n')}${notes.length > 6 ? `\nSearch them with “find my notes about …”.` : ''}`, links);
}

/** "What should I do today?": what's left of today, and what's next on the calendar. */
function whatNow(said, now, state) {
  if (!/^(?:so\s+)?what (?:should|do|can) i (?:do|work on|focus on)(?: (?:today|now|next|first|right now|tonight))?\??$|^what(?:'s| is) next\??$|^where do i start\??$/i.test(said)) return null;
  const day = getDayKey(now);
  const areas = state.dailyPicks.filter(area => !isDone(area, state, day)).map(area => AREA_INFO[area].label);
  const habits = state.habitDefinitions.filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs) && !state.habitLogs[day]?.[habit.id]).map(habit => habit.title);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const next = state.calendarEvents.filter(event => event.time && occursOn(event, now)).map(event => ({ event, at: Number(event.time.slice(0, 2)) * 60 + Number(event.time.slice(3)) })).filter(item => item.at >= minutes).sort((a, b) => a.at - b.at)[0];
  const soon = Object.entries(state.studyExams || {}).filter(([, date]) => date >= day && date <= dateKey(addDays(now, 7))).sort((a, b) => a[1].localeCompare(b[1]))[0];
  const lines = [];
  if (next) lines.push(`Next on your calendar: ${next.event.title} at ${clock(next.event.time)}.`);
  if (soon) { const away = Math.round((new Date(`${soon[1]}T12:00`) - new Date(`${day}T12:00`)) / 864e5); lines.push(`${soon[0]} is ${away === 0 ? 'today' : away === 1 ? 'tomorrow' : `in ${away} days`}: a short study session would help.`); }
  if (areas.length) lines.push(`Daily Three left: ${listOf(areas)}.`);
  if (habits.length) lines.push(`Habits left: ${listOf(habits.slice(0, 5))}${habits.length > 5 ? ` and ${habits.length - 5} more` : ''}.`);
  if (!lines.length) return show('You’re all caught up for today. Rest, or get ahead on something you care about.', [to('Open Today', 'index.html')]);
  const first = soon ? { label: `Study ${soon[0].replace(/\s+(?:test|quiz|exam|final|midterm)s?$/i, '')}`, ask: 'When can I study today?' } : areas[0] ? { label: `Do ${areas[0]}`, href: 'index.html' } : null;
  return show(`Here’s where you are:\n${lines.map(line => `• ${line}`).join('\n')}`, [...(first ? [first] : []), to('Open Today', 'index.html')]);
}

function thanks(said, now, state, { ai = false } = {}) {
  // With the AI on, it answers (it knows what you're thanking it for).
  if (ai || !/^(?:ok(?:ay)?[,\s]+)?(?:thanks?(?: you)?|thank u|thx|ty|tysm|thanks so much|thank you so much|appreciate it|perfect,? thanks?|cool,? thanks?|got it,? thanks?)(?: meridian)?[.!]*$/i.test(said)) return null;
  return show('You’re welcome! Anything else?');
}

function habitList(said, now, state) {
  if (!/^(?:what(?:'s| is| are|s)|show(?: me)?|see|list)\s+(?:all\s+)?(?:of\s+)?my\s+(?:daily\s+)?habits\??$/i.test(said)) return null;
  const day = getDayKey(now);
  const habits = state.habitDefinitions.filter(habit => !habit.archived);
  if (!habits.length) return show('No habits yet. Try “add a habit: read 10 pages”.', [to('Open habits', 'habits.html')]);
  return show(`Your habits:\n${habits.slice(0, 12).map(habit => `• ${habit.title}${state.habitLogs[day]?.[habit.id]?.status === 'yes' ? ' ✓ today' : isScheduled(habit, now, state.habitLogs) ? '' : ' (not today)'}`).join('\n')}`, [to('Open habits', 'habits.html')]);
}

function water(said, now, state) {
  if (!/^(?:how much|how many(?: glasses of)?|what(?:'s| is|s))\s+(?:my\s+)?water(?:\s+(?:have i (?:had|drunk|drank)))?(?:\s+(?:today|so far))?(?:\s+(?:today|so far))?\??$|^how (?:much|many glasses of) water (?:have i|did i) (?:had|have|drink|drunk|drank)(?: today)?\??$/i.test(said)) return null;
  const glasses = Number(state.water?.[getDayKey(now)]) || 0;
  return show(`${glasses} of 8 glasses today.${glasses >= 8 ? ' Nice, that’s all of them.' : ' Say “I drank a glass of water” to add one.'}`, [to('Open water', 'progress.html#water')]);
}

function otherCalendar(said) {
  if (!/\b(?:google|apple|icloud|outlook|iphone|phone'?s?|other)\s+calendar\b/i.test(said) || !/\b(?:sync|add|connect|link|put|show|see|get|export|send|subscribe|share|into|in|on|to)\b/i.test(said) || /\bimport|from (?:my )?(?:google|apple|outlook)/i.test(said)) return null;
  return show('You can show your Alterity calendar in Google or Apple Calendar with a private link that keeps it up to date (one way: changes there don’t come back). Tap below, then “Add to Google Calendar” or “Add to Apple Calendar”.', [to('Get my calendar link', 'calendar.html#feed')]);
}

/** In this order, at the front of js/meridian-answers.js's readers. */
// "I slept 7 hours", "got 6 and a half hours of sleep last night", "slept 8h 30m": saved for this morning.
// "How did I sleep this week": the week's nights and average.
function sleep(said, now, state) {
  if (/^(?:how (?:did|have) i (?:been )?sle(?:pt|ep)|how much (?:did i sleep|sleep (?:did i get|have i (?:had|gotten|got)))|(?:what(?:'s| is|s)|show(?: me)?)\s+my\s+sleep)(?:\s+(?:this|last|the past)\s+(?:week|7 days|few nights))?(?:\s+(?:lately|recently))?\??$/i.test(said)) {
    const { nights, average, count } = sleepWeek(state, now);
    if (!count) return show('No sleep logged this week yet. Say “I slept 7 hours” in the morning.', [to('Open sleep', 'progress.html#sleep')]);
    const lines = nights.filter(night => night.hours).map(night => `• ${new Date(`${night.day}T12:00`).toLocaleDateString([], { weekday: 'long' })}: ${hoursText(night.hours)}`);
    return show(`Average ${hoursText(average)} over ${count} ${count === 1 ? 'night' : 'nights'}:\n${lines.join('\n')}`, [to('Open sleep', 'progress.html#sleep')]);
  }
  const match = /^(?:i\s+)?(?:slept|got|had)\s+(?:about\s+|around\s+|like\s+|only\s+|maybe\s+)?(.+?)(?:\s+(?:of\s+)?sleep)?(?:\s+(?:last night|tonight|today))?[.!]?$/i.exec(said);
  if (!match || (!/\bslept\b/i.test(said) && !/\bsleep\b/i.test(said))) return null;
  const hours = readHours(match[1].replace(/\s+(?:of\s+)?sleep$/i, ''));
  if (!(hours > 0 && hours <= 24)) return null;
  const day = getDayKey(now);
  const value = Math.round(hours * 4) / 4;
  return {
    kind: 'sleep', summary: `Log ${hoursText(value)} of sleep for last night.`, confirm: 'Log it', href: 'progress.html#sleep',
    apply() { const undo = logSleep(value, day); return { text: `${hoursText(value)} of sleep saved.${value < 7 ? ' A bit short. An earlier night tonight would help.' : ''}`, undo }; }
  };
}

// "show me my day", "my day at a glance", "what does my day look like": the one-page view.
function glance(said) {
  if (!/^(?:show(?: me)?|open|see|give me)\s+(?:my\s+)?(?:whole\s+|full\s+)?day(?:\s+at a glance)?\??$|^(?:my\s+)?day at a glance\??$|^what does (?:my|today'?s?) day look like\??$|^(?:show(?: me)?|open)\s+(?:everything|it all) (?:for|on) one (?:page|screen)\??$/i.test(said)) return null;
  return show('Here’s everything for today on one screen.', [to('Open your day at a glance', 'index.html#glance')]);
}

export const TALK_READERS = [glance, otherCalendar, todoList, streak, notesList, habitList, water, sleep, whatNow, thanks];
