// Reminders that work on every page: events you asked to be reminded of, and the daily check-in. They show as
// notifications through the service worker (the only way Android allows), or as a message in the app when
// notifications are off. Anything that came due while Alterity was closed shows when you open it again.
// For a reminder with Alterity closed, see js/phone-calendar.js and js/push.js.
import { dateKey, fromKey, occursOn } from './calendar-utils.js';
import { getDayKey, getState, update, updateCalendarEvent } from './store.js';
import { doneCount, isDone } from './streak.js';
import { toast } from './ui.js';

const CATCH_UP = 12 * 3600_000; // older than this it's no longer a reminder, just clutter
const LATE = 2 * 60_000;
const AREAS = { faith: 'faith', fitness: 'fitness', focus: 'focus', study: 'study', habits: 'habits' };
export const niceTime = time => { const [hours, minutes] = time.split(':').map(Number); return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
const listOf = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** When an event's reminder is due on a given day (all-day events: 9 in the morning), or null if it isn't on that day. */
function dueOn(event, day) {
  if (!occursOn(event, day)) return null;
  const [hours, minutes] = (event.time || '09:00').split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);
}

/** Event reminders to show now, with the day each one is for. Pure, so it can be tested without a browser. */
export function dueEvents(state = getState(), now = new Date()) {
  const today = fromKey(dateKey(now));
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  return state.calendarEvents.filter(event => event.reminder).flatMap(event => [yesterday, today].map(day => ({ event, day: dateKey(day), at: dueOn(event, day) })))
    .filter(({ event, day, at }) => at && at <= now && now - at <= CATCH_UP && (event.remindedFor || '') < day);
}

/** What the daily reminder should say, or null when it isn't time, was already sent, or your three are done. */
export function dailyReminder(state = getState(), now = new Date()) {
  const { enabled, push, time, lastSent } = state.reminders;
  const today = getDayKey(now);
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  if (!enabled || push || lastSent === today || clock < (time || '18:00')) return null; // with push on, the server sends it
  const left = state.dailyPicks.filter(area => !isDone(area, state, today)).map(area => AREAS[area]);
  return { title: 'Your Daily Three', done: !left.length, body: left.length === 3 ? `One small thing each for ${listOf(left)}.` : `Still open today: ${listOf(left)}. A small version counts.` };
}

/** Shows a reminder the best way this browser allows. Resolves false when there was nowhere to show it yet. */
export async function showReminder({ title, body, url, tag }) {
  if ('Notification' in window && Notification.permission === 'granted') {
    const options = { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url } };
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      if (registration?.active) { await registration.showNotification(title, options); return true; }
    } catch { /* try the page's own way */ }
    try {
      const note = new Notification(title, options);
      note.onclick = () => { focus(); location.href = url; };
      return true;
    } catch { /* Android: only the service worker may, so fall through to a message */ }
  }
  if (document.hidden) return false;
  toast(`${title}. ${body}`, { duration: 12000, actionLabel: 'Open', onAction: () => { location.href = url; } });
  return true;
}

let checking = false;
async function check() {
  if (checking) return;
  checking = true;
  try {
    const now = new Date();
    for (const { event, day, at } of dueEvents(getState(), now)) {
      const late = now - at > LATE;
      const when = event.time ? `${late ? 'Earlier' : 'Now'}: ${niceTime(event.time)}${day === dateKey(now) ? '' : ' yesterday'}.` : 'Today, all day.';
      if (await showReminder({ title: event.title, body: when, url: 'calendar.html', tag: `event-${event.id}-${day}` })) updateCalendarEvent(event.id, { remindedFor: day });
    }
    const daily = dailyReminder(getState(), now);
    if (daily && (daily.done || await showReminder({ ...daily, url: 'index.html', tag: 'daily-reminder' }))) update(state => { state.reminders.lastSent = getDayKey(now); });
  } finally { checking = false; }
}

export function startReminders() {
  void check();
  window.setInterval(check, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void check(); });
}

/** Asks once for permission to notify. True when reminders can show as notifications. */
export async function askToNotify() {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* asked, no answer */ } }
  return Notification.permission === 'granted';
}
