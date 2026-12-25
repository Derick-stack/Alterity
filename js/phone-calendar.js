// A reminder that rings with Alterity closed, with no account and no server: hand it to the phone's own calendar.
// The file is made here and nothing is sent anywhere; Google Calendar opens with the event filled in.
import { googleCalendarUrl, serializeICS } from './calendar-utils.js';
import { getDayKey } from './store.js';
import { h, toast } from './ui.js';

function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function addToPhoneCalendar(event) {
  const alarmed = { ...event, reminder: true };
  const file = h('button', { type: 'button' }, 'Apple or phone calendar file');
  const google = h('a', { class: 'btn ghost-btn', href: googleCalendarUrl(alarmed, event.minutes || 60), target: '_blank', rel: 'noopener noreferrer' }, 'Google Calendar');
  const close = h('button', { type: 'button', class: 'ghost' }, 'Not now');
  const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'phone-calendar-title' },
    h('h2', { id: 'phone-calendar-title' }, 'Remind me with Alterity closed'),
    h('p', {}, `Your phone’s own calendar can ring for “${event.title}”, even when Alterity is closed. Pick the one you use, then save it there.`),
    h('div', { class: 'card-actions' }, file, google),
    h('p', { class: 'field-note' }, 'Google uses the alert time you’ve set in Google Calendar. If you change this later, change it in both places.'),
    h('div', { class: 'dialog-actions' }, close));
  file.addEventListener('click', () => {
    download(`${(event.title || 'reminder').replace(/[^\w-]+/g, '-').slice(0, 40)}.ics`, serializeICS([alarmed]));
    dialog.close();
    toast('Open the file to add it to your calendar.', { duration: 6000 });
  });
  google.addEventListener('click', () => dialog.close());
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

/** The daily check-in as a five-minute event every day. */
export const dailyEvent = time => ({ id: 'daily-three', title: 'Alterity: your Daily Three', date: getDayKey(), time, type: 'custom', minutes: 5, recurrence: { frequency: 'daily', interval: 1, days: [], until: '' }, reminder: true });
