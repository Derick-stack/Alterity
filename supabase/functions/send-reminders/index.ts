// Sends push notifications, so they arrive even when Alterity is closed:
// 1. Calendar reminders: each event with "Remind me" on (from the Calendar or Meridian), at its time.
// 2. The daily nudge: at most once per local day, in the first run at or after its reminder time.
// Call it every 5 minutes from a scheduler (see supabase/README.md, section 5).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import webpush from 'npm:web-push@3.6.7';

const LABELS: Record<string, string> = { faith: 'faith', fitness: 'fitness', focus: 'focus', study: 'study', habits: 'habits' };
const WINDOW_MINUTES = 45; // a late scheduler run still sends, but a reminder never arrives hours late
const EVENT_WINDOW_MINUTES = 30; // an event reminder more than 30 minutes late is skipped
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

type CalendarEvent = { date?: string; time?: string; title?: string; reminder?: boolean; skip?: string[]; recurrence?: { frequency?: string; interval?: number; days?: string[]; until?: string; nth?: number[] } };
const dayNumber = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
/** Same rule as js/calendar-utils.js occursOn: does this event happen on local day `key`? */
export function occursOn(event: CalendarEvent, key: string) {
  const start = String(event.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || key < start || (event.recurrence?.until && key > event.recurrence.until) || (Array.isArray(event.skip) && event.skip.includes(key))) return false;
  const frequency = event.recurrence?.frequency || 'none';
  if (frequency === 'none') return key === start;
  const interval = Math.max(1, Number(event.recurrence?.interval) || 1);
  const elapsed = dayNumber(key) - dayNumber(start);
  if (frequency === 'daily') return elapsed % interval === 0;
  const weekday = (n: number) => (n + 4) % 7; // day 0 (1970-01-01) was a Thursday
  const nth = Array.isArray(event.recurrence?.nth) ? event.recurrence!.nth as number[] : [];
  if (frequency === 'monthly' && nth.length) {
    // "The first Sunday of every month": 1–4, or 0 for the last one.
    const [y, m, d] = key.split('-').map(Number); const [startY, startM] = start.split('-').map(Number);
    const days = event.recurrence?.days?.length ? event.recurrence.days : [DAY_CODES[weekday(dayNumber(start))]];
    const last = d + 7 > new Date(Date.UTC(y, m, 0)).getUTCDate();
    return ((y - startY) * 12 + m - startM) % interval === 0 && days.includes(DAY_CODES[weekday(dayNumber(key))]) && nth.some(count => (count ? Math.ceil(d / 7) === count : last));
  }
  if (frequency === 'monthly' || frequency === 'yearly') {
    const [y, m, d] = key.split('-').map(Number); const [startY, startM, startD] = start.split('-').map(Number);
    return ((y - startY) * 12 + m - startM) % (frequency === 'yearly' ? 12 * interval : interval) === 0 && d === Math.min(startD, new Date(Date.UTC(y, m, 0)).getUTCDate());
  }
  const days = event.recurrence?.days?.length ? event.recurrence.days : [DAY_CODES[weekday(dayNumber(start))]];
  const weekStart = (n: number) => n - weekday(n);
  const weeks = Math.round((weekStart(dayNumber(key)) - weekStart(dayNumber(start))) / 7);
  return weeks >= 0 && weeks % interval === 0 && days.includes(DAY_CODES[weekday(dayNumber(key))]);
}
/** "HH:MM", '' for an all-day event (due at 9 in the morning), or null when what's saved isn't a time. */
const timeOf = (event: CalendarEvent) => { const time = String(event.time || ''); return !time || /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : null; };
const dayBefore = (key: string) => new Date((dayNumber(key) - 1) * 86400000).toISOString().slice(0, 10);
const twelveHour = (time: string) => { const [h, m] = time.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

function localParts(timeZone: string, now: Date) {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(now).map(part => [part.type, part.value]));
    return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
  } catch {
    return null;
  }
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const secret = Deno.env.get('REMINDER_CRON_SECRET') || '';
  const given = request.headers.get('x-cron-secret') || '';
  if (!secret || !constantTimeEqual(given, secret)) return new Response('Forbidden', { status: 403 });

  const projectUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT'); // a mailto: or https: contact, required by push services
  const siteUrl = (Deno.env.get('SITE_URL') || '').replace(/\/$/, '');
  const missing = Object.entries({ SUPABASE_URL: projectUrl, SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject })
    .filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) return Response.json({ error: `send-reminders is not configured. Missing secrets: ${missing.join(', ')}.` }, { status: 500 });
  try {
    webpush.setVapidDetails(subject!.trim(), publicKey!.trim(), privateKey!.trim());
  } catch (vapidError) {
    // Says which key is wrong, never its value.
    return Response.json({ error: `The push keys are not valid: ${String((vapidError as Error)?.message || vapidError).slice(0, 160)}` }, { status: 500 });
  }
  const admin = createClient(projectUrl!, serviceRoleKey!, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    return Response.json(await run(admin, siteUrl, new Date()));
  } catch (runError) {
    return Response.json({ error: `send-reminders failed: ${String((runError as Error)?.message || runError).slice(0, 200)}` }, { status: 500 });
  }
});

type Device = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; reminder_time?: string; timezone?: string; areas?: string; last_sent_date?: string | null };
type EventJob = { user_id: string; event_id: string; title: string; data: CalendarEvent; local_date: string };
type DailyJob = Device & { local_date: string };
const DEVICE_FIELDS = 'id, user_id, endpoint, p256dh, auth, reminder_time, timezone, areas, last_sent_date';

/** Runs fn over items, `size` at a time. */
async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let start = 0; start < items.length; start += size) await Promise.all(items.slice(start, start + size).map(fn));
}
const chunks = <T>(items: T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));

// deno-lint-ignore no-explicit-any
async function run(admin: any, siteUrl: string, now: Date) {
  // Fast path: the database works out what is due right now (supabase/schema.sql: due_event_reminders and
  // due_daily_nudges), so a run reads only the few people with something due, whatever the user count.
  // Until that SQL is installed, fall back to reading every subscription, page by page.
  const [eventsDue, dailyDue] = await Promise.all([
    admin.rpc('due_event_reminders', { p_window_minutes: EVENT_WINDOW_MINUTES }),
    admin.rpc('due_daily_nudges', { p_window_minutes: WINDOW_MINUTES })
  ]);
  let eventJobs: EventJob[];
  let dailyJobs: DailyJob[];
  let mode = 'database';
  if (!eventsDue.error && !dailyDue.error) {
    eventJobs = (eventsDue.data || []).filter((job: EventJob) => occursOn(job.data || {}, String(job.local_date)));
    dailyJobs = dailyDue.data || [];
  } else {
    mode = 'scan';
    ({ eventJobs, dailyJobs } = await scan(admin, now));
  }

  let sent = 0;
  let removed = 0;
  let events = 0;
  const dropped = new Set<string>();
  const push = async (device: Device, payload: string) => {
    if (dropped.has(device.id)) return false;
    try {
      await webpush.sendNotification({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, payload, { TTL: 3600 });
      sent += 1;
      return true;
    } catch (pushError) {
      const status = (pushError as { statusCode?: number })?.statusCode;
      // 404/410: the browser dropped this subscription (uninstalled, cleared data); stop sending to it.
      if ((status === 404 || status === 410) && !dropped.has(device.id)) { dropped.add(device.id); await admin.from('push_subscriptions').delete().eq('id', device.id); removed += 1; }
      return false;
    }
  };

  // 1. Calendar reminders, to every device of each person with one due.
  if (eventJobs.length) {
    const devices = new Map<string, Device[]>();
    for (const ids of chunks([...new Set(eventJobs.map(job => job.user_id))], 200)) {
      const { data } = await admin.from('push_subscriptions').select(DEVICE_FIELDS).in('user_id', ids);
      for (const device of (data || []) as Device[]) devices.set(device.user_id, [...(devices.get(device.user_id) || []), device]);
    }
    await inBatches(eventJobs, 25, async job => {
      // Claim it first, so two overlapping runs never send the same reminder twice.
      const { error: claimError } = await admin.from('reminder_sends').insert({ user_id: job.user_id, event_id: job.event_id, day: job.local_date });
      if (claimError) return;
      const event = job.data || {};
      const payload = JSON.stringify({ title: String(event.title || job.title || 'Reminder').slice(0, 80), body: timeOf(event) ? `Reminder · ${twelveHour(timeOf(event) as string)}` : 'Today, all day', url: siteUrl ? `${siteUrl}/calendar.html` : 'calendar.html', tag: `event-${job.event_id}-${job.local_date}` });
      await Promise.all((devices.get(job.user_id) || []).map(device => push(device, payload)));
      events += 1;
    });
  }

  // 2. The daily nudge. Smart: if the app reported today's progress, skip a finished day and name only what's left.
  const doneAreas = new Map<string, Set<string>>();
  const byDay = new Map<string, string[]>();
  for (const job of dailyJobs) byDay.set(job.local_date, [...(byDay.get(job.local_date) || []), job.user_id]);
  for (const [dayKey, ids] of byDay) for (const part of chunks([...new Set(ids)], 200)) {
    const { data } = await admin.from('daily_status').select('user_id, done_areas').eq('day', dayKey).in('user_id', part);
    for (const row of data || []) doneAreas.set(`${row.user_id}|${dayKey}`, new Set((row.done_areas as string[] | undefined) || []));
  }
  await inBatches(dailyJobs, 25, async job => {
    const done = doneAreas.get(`${job.user_id}|${job.local_date}`) || new Set<string>();
    const wanted = String(job.areas || '').split(',').filter(area => LABELS[area]);
    const left = wanted.filter(area => !done.has(area)).map(area => LABELS[area]);
    if (wanted.length && !left.length) { await admin.from('push_subscriptions').update({ last_sent_date: job.local_date }).eq('id', job.id); return; }
    const list = left.length === 1 ? left[0] : `${left.slice(0, -1).join(', ')} and ${left[left.length - 1]}`;
    const body = !wanted.length ? 'Take a moment for your routine today.'
      : done.size ? `${left.length} left today: ${list}. One small step finishes it.`
      : `Your Daily Three: ${list}. One small step each.`;
    const payload = JSON.stringify({ title: 'Alterity', body, url: siteUrl ? `${siteUrl}/index.html` : 'index.html' });
    if (await push(job, payload)) await admin.from('push_subscriptions').update({ last_sent_date: job.local_date }).eq('id', job.id);
  });
  // Old "already sent" records: only today and yesterday are ever checked, so anything older than 3 days goes.
  // Once an hour is plenty; a failure here never stops reminders.
  let cleared = false;
  if (now.getUTCMinutes() < 5) {
    const cutoff = new Date(now.getTime() - 3 * 864e5).toISOString().slice(0, 10);
    try { const { error } = await admin.from('reminder_sends').delete().lt('day', cutoff); cleared = !error; } catch { /* next hour */ }
  }
  return { mode, events, nudges: dailyJobs.length, sent, removed, cleared };
}

/** The slow path, for before the SQL functions exist: every subscription, a page at a time. */
// deno-lint-ignore no-explicit-any
async function scan(admin: any, now: Date) {
  const rows: Device[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('push_subscriptions').select(DEVICE_FIELDS).order('id').range(from, from + 999);
    if (error) throw new Error('Could not read subscriptions.');
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const eventJobs: EventJob[] = [];
  const dailyJobs: DailyJob[] = [];
  const seenUsers = new Set<string>();
  for (const row of rows) {
    const local = localParts(String(row.timezone || 'UTC'), now);
    if (!local) continue;
    if (!seenUsers.has(row.user_id)) {
      seenUsers.add(row.user_id);
      const { data: calendar } = await admin.from('calendar_events').select('event_id, title, data').eq('user_id', row.user_id).limit(1000);
      // Yesterday too: 11:58 pm is still due just after midnight.
      for (const [day, past] of [[local.date, 0], [dayBefore(local.date), 1440]] as [string, number][]) {
        const due = (calendar || []).filter((item: { data: CalendarEvent }) => {
          const event = item.data || {};
          const time = timeOf(event);
          if (!event.reminder || time === null) return false;
          const [h, m] = (time || '09:00').split(':').map(Number);
          const late = local.minutes + past - (h * 60 + m);
          return late >= 0 && late <= EVENT_WINDOW_MINUTES && occursOn(event, day);
        });
        if (!due.length) continue;
        const { data: already } = await admin.from('reminder_sends').select('event_id').eq('user_id', row.user_id).eq('day', day).in('event_id', due.map((item: { event_id: string }) => item.event_id));
        const sentIds = new Set((already || []).map((item: { event_id: string }) => item.event_id));
        due.filter((item: { event_id: string }) => !sentIds.has(item.event_id)).forEach((item: { event_id: string; title: string; data: CalendarEvent }) => eventJobs.push({ user_id: row.user_id, event_id: item.event_id, title: item.title, data: item.data, local_date: day }));
      }
    }
    // 'none': this device only wants calendar reminders, not the daily nudge.
    if (row.areas === 'none' || row.last_sent_date === local.date) continue;
    const [hours, minutes] = String(row.reminder_time || '18:00').split(':').map(Number);
    const late = local.minutes - (hours * 60 + minutes);
    if (late >= 0 && late <= WINDOW_MINUTES) dailyJobs.push({ ...row, local_date: local.date });
  }
  return { eventJobs, dailyJobs };
}
