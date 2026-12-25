// Does a calendar event fall on this day? The same rules as js/calendar-utils.js, on plain date strings so no
// time zone gets in the way. tests/reminders-function.mjs checks that the two always agree.
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const dayNumber = (key: string) => { const [year, month, day] = key.split('-').map(Number); return Date.UTC(year, month - 1, day) / 86_400_000; };
const weekday = (key: string) => (dayNumber(key) + 4) % 7; // day 0 of the epoch was a Thursday

export type CalendarEvent = { title?: string; date?: string; time?: string; reminder?: boolean; recurrence?: { frequency?: string; interval?: number; days?: string[]; until?: string } };

export function occursOn(event: CalendarEvent, key: string) {
  const start = event.date || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || key < start) return false;
  const { frequency = 'none', interval = 1, days = [], until = '' } = event.recurrence || {};
  if (until && key > until) return false;
  if (frequency === 'none') return key === start;
  const step = Math.max(1, Number(interval) || 1);
  if (frequency === 'daily') return (dayNumber(key) - dayNumber(start)) % step === 0;
  const weeks = (dayNumber(key) - weekday(key) - (dayNumber(start) - weekday(start))) / 7;
  return weeks % step === 0 && (days.length ? days : [DAY_CODES[weekday(start)]]).includes(DAY_CODES[weekday(key)]);
}
export const dayBefore = (key: string) => new Date((dayNumber(key) - 1) * 86_400_000).toISOString().slice(0, 10);
