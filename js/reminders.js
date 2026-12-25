// Calendar reminders while Alterity is open, on every page (not only the Calendar). With push
// reminders turned on, the server sends the notification even when the app is closed, so here we
// only show a gentle in-app note to avoid a second notification.
import { occursOn } from './calendar-utils.js';
import { getDayKey, getState, updateCalendarEvent } from './store.js';

let started = false;
export function startReminders(notify) {
  if (started) return;
  started = true;
  const check = () => {
    const now = new Date();
    const key = getDayKey(now);
    const minutes = now.getHours() * 60 + now.getMinutes();
    const pushOn = Boolean(localStorage.getItem('alterity-push'));
    (getState().calendarEvents || []).filter(item => {
      if (!item.reminder || !/^\d{2}:\d{2}$/.test(item.time || '') || item.remindedFor === key) return false;
      const [hour, minute] = item.time.split(':').map(Number);
      const late = minutes - (hour * 60 + minute);
      // Due now, or in the last 10 minutes (a phone that slept through the exact minute still gets it).
      return late >= 0 && late <= 10 && occursOn(item, now);
    }).forEach(item => {
      updateCalendarEvent(item.id, { remindedFor: key });
      if (!pushOn && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification(item.title, { body: `Reminder · ${item.time}`, icon: 'icons/icon-192.png', tag: `event-${item.id}-${key}` }); } catch { /* some phones only allow it from the service worker */ }
      }
      notify?.(`⏰ ${item.title}`);
    });
  };
  check();
  window.setInterval(check, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
