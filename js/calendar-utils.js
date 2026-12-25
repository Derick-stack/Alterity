export const dayCodes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export const dateKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export const fromKey = key => { const [year, month, day] = key.split('-').map(Number); return new Date(year, month - 1, day); };
export const addDays = (date, amount) => { const result = new Date(date); result.setDate(result.getDate() + amount); return result; };
export const startOfWeek = date => addDays(date, -date.getDay());
/** "2027-01-19" as people write it: "Tue, Jan 19", with the year only when it's half a year away or more. */
export function dayText(key, today = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key || '')) return key || '';
  const date = fromKey(key);
  const far = date.getFullYear() !== today.getFullYear() && Math.abs(date - today) > 183 * 86400000;
  return date.toLocaleDateString(undefined, far ? { month: 'short', day: 'numeric', year: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
}

export function routinesForDate(routines, date) {
  // A routine can skip single dates ("Skip this day" on the calendar) without leaving the weekly plan.
  return routines.filter(routine => routine.active !== false && Array.isArray(routine.days) && routine.days.includes(date.getDay()) && !(routine.skip || []).includes(dateKey(date)));
}

export function occursOn(event, date) {
  const key = dateKey(date);
  if (key < event.date || (event.recurrence?.until && key > event.recurrence.until) || event.skip?.includes(key)) return false; // skip: single days taken out of a repeating event
  const frequency = event.recurrence?.frequency || 'none';
  if (frequency === 'none') return key === event.date;
  const start = fromKey(event.date);
  const interval = Math.max(1, event.recurrence?.interval || 1);
  // Round, not floor: across a daylight-saving change two local midnights are 23 or 25 hours apart.
  if (frequency === 'daily') return Math.round((fromKey(key) - start) / 86400000) % interval === 0;
  // The 31st (or February 29) falls on the last day of a shorter month.
  // "The first Sunday of every month": nth is [1–4], or 0 for the last one.
  if (frequency === 'monthly' && event.recurrence?.nth?.length) {
    const months = (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
    const days = event.recurrence.days?.length ? event.recurrence.days : [dayCodes[start.getDay()]];
    const last = date.getDate() + 7 > new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    return months % interval === 0 && days.includes(dayCodes[date.getDay()]) && event.recurrence.nth.some(count => (count ? Math.ceil(date.getDate() / 7) === count : last));
  }
  if (frequency === 'monthly' || frequency === 'yearly') {
    const months = (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth();
    return months % (frequency === 'yearly' ? 12 * interval : interval) === 0 && date.getDate() === Math.min(start.getDate(), new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate());
  }
  const days = event.recurrence?.days?.length ? event.recurrence.days : [dayCodes[start.getDay()]];
  const elapsedWeeks = Math.round((startOfWeek(fromKey(key)) - startOfWeek(start)) / 604800000);
  return elapsedWeeks >= 0 && elapsedWeeks % interval === 0 && days.includes(dayCodes[date.getDay()]);
}

function escapeICS(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function unescapeICS(value) {
  return value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

function parseICSDate(value) {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!match) return null;
  if (match[4] && match[7]) {
    // A trailing Z means UTC: show it in this browser's local time.
    const local = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5])));
    return { date: dateKey(local), time: `${String(local.getHours()).padStart(2, '0')}:${String(local.getMinutes()).padStart(2, '0')}` };
  }
  return { date: `${match[1]}-${match[2]}-${match[3]}`, time: match[4] ? `${match[4]}:${match[5]}` : '' };
}

export function serializeICS(events) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alterity//Calendar//EN', 'CALSCALE:GREGORIAN'];
  events.forEach(event => {
    const day = event.date.replaceAll('-', '');
    // An event without a time is an all-day event in every calendar.
    lines.push('BEGIN:VEVENT', `UID:${escapeICS(event.id)}@lassitude`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, event.time ? `DTSTART:${day}T${event.time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${day}`);
    if (event.time && Number(event.minutes) > 0) lines.push(`DURATION:PT${Math.round(Number(event.minutes))}M`);
    lines.push(`SUMMARY:${escapeICS(event.title)}`, `CATEGORIES:${escapeICS(event.type || 'custom')}`);
    const frequency = event.recurrence?.frequency || 'none';
    if (frequency !== 'none') {
      const rule = [`FREQ=${frequency.toUpperCase()}`];
      if ((event.recurrence.interval || 1) > 1) rule.push(`INTERVAL=${event.recurrence.interval}`);
      if (frequency === 'monthly' && event.recurrence.nth?.length) rule.push(`BYDAY=${event.recurrence.nth.flatMap(count => (event.recurrence.days?.length ? event.recurrence.days : [dayCodes[fromKey(event.date).getDay()]]).map(code => `${count || -1}${code}`)).join(',')}`);
      else if (event.recurrence.days?.length) rule.push(`BYDAY=${event.recurrence.days.join(',')}`);
      if (event.recurrence.until) rule.push(`UNTIL=${event.recurrence.until.replaceAll('-', '')}`);
      lines.push(`RRULE:${rule.join(';')}`);
      (event.skip || []).forEach(key => lines.push(event.time ? `EXDATE:${key.replaceAll('-', '')}T${event.time.replace(':', '')}00` : `EXDATE;VALUE=DATE:${key.replaceAll('-', '')}`));
    }
    // Rings at the time (all-day: 9 in the morning).
    if (event.reminder) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeICS(event.title)}`, event.time ? 'TRIGGER:PT0M' : 'TRIGGER:PT9H', 'END:VALARM');
    lines.push('END:VEVENT');
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function parseICS(text) {
  const unfolded = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').slice(0, 1024 * 1024);
  const events = [];
  let current = null;
  for (const line of unfolded.split(/\r?\n/)) {
    if (line.toUpperCase() === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line.toUpperCase() === 'END:VEVENT' && current) {
      const start = current.start && parseICSDate(current.start);
      if (start && current.summary) {
        const rule = Object.fromEntries((current.rrule || '').split(';').filter(Boolean).map(part => {
          const at = part.indexOf('=');
          return at > -1 ? [part.slice(0, at).toUpperCase(), part.slice(at + 1)] : ['', ''];
        }).filter(([key]) => key));
        // "The second Tuesday" and lists of dates aren't something the app can repeat: those come in as one event.
        const plain = !rule.BYDAY && !rule.BYSETPOS && !/,/.test(`${rule.BYMONTHDAY || ''}${rule.BYMONTH || ''}`);
        const frequency = ['DAILY', 'WEEKLY'].includes(rule.FREQ) || (['MONTHLY', 'YEARLY'].includes(rule.FREQ) && plain) ? rule.FREQ.toLowerCase() : 'none';
        const until = rule.UNTIL ? parseICSDate(rule.UNTIL)?.date || '' : '';
        const categories = (current.categories || '').toLowerCase();
        const type = categories.includes('workout') ? 'workout' : categories.includes('faith') || categories.includes('prayer') ? 'faith' : categories.includes('focus') ? 'focus' : categories.includes('deadline') ? 'deadline' : 'custom';
        events.push({
          id: `ics-${Date.now()}-${events.length}-${Math.random().toString(36).slice(2, 6)}`,
          title: unescapeICS(current.summary), date: start.date, time: start.time, type, reminder: false, remindedFor: '',
          recurrence: { frequency, interval: Math.max(1, Number.parseInt(rule.INTERVAL, 10) || 1), days: (rule.BYDAY || '').split(',').filter(day => dayCodes.includes(day)), until }
        });
      }
      current = null;
      continue;
    }
    if (!current) continue;
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = line.slice(0, colon).split(';')[0].toUpperCase();
    const value = line.slice(colon + 1);
    if (key === 'DTSTART') current.start = value;
    else if (key === 'SUMMARY') current.summary = value;
    else if (key === 'CATEGORIES') current.categories = value;
    else if (key === 'RRULE') current.rrule = value;
  }
  return events;
}

/** A link that opens Google Calendar with this event filled in, ready to save. */
export function googleCalendarUrl(event, minutes = 60) {
  const day = String(event.date || '').replace(/-/g, '');
  let dates;
  if (event.time) {
    const [hours, mins] = event.time.split(':').map(Number);
    const start = new Date(`${event.date}T00:00`); start.setHours(hours, mins);
    const end = new Date(start.getTime() + minutes * 60000);
    const stamp = date => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}T${String(date.getHours()).padStart(2, '0')}${String(date.getMinutes()).padStart(2, '0')}00`;
    dates = `${stamp(start)}/${stamp(end)}`;
  } else {
    const next = new Date(`${event.date}T12:00`); next.setDate(next.getDate() + 1);
    dates = `${day}/${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  }
  const params = new URLSearchParams({ action: 'TEMPLATE', text: event.title || 'Alterity event', dates, details: 'Added from Alterity' });
  const { frequency, interval, days, until, nth } = event.recurrence || {};
  if (frequency && frequency !== 'none') params.set('recur', `RRULE:${[`FREQ=${frequency.toUpperCase()}`, interval > 1 && `INTERVAL=${interval}`, days?.length && `BYDAY=${frequency === 'monthly' && nth?.length ? nth.flatMap(count => days.map(code => `${count || -1}${code}`)).join(',') : days.join(',')}`, until && `UNTIL=${until.replaceAll('-', '')}`].filter(Boolean).join(';')}`);
  try { params.set('ctz', Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { /* local time */ }
  return `https://calendar.google.com/calendar/render?${params}`;
}
