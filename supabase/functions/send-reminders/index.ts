// Sends push notifications, so they arrive even when Alterity is closed:
// 1. Calendar reminders: each event with "Remind me" on (from the Calendar or Meridian), at its time.
// 2. The daily nudge: at most once per local day, in the first run at or after its reminder time.
// Call it every 5 minutes from a scheduler (see supabase/README.md, section 5).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import webpush from 'npm:web-push@3.6.7';

const LABELS: Record<string, string> = { faith: 'faith', fitness: 'fitness', focus: 'focus', study: 'study' };
const WINDOW_MINUTES = 45; // a late scheduler run still sends, but a reminder never arrives hours late
const EVENT_WINDOW_MINUTES = 30; // an event reminder more than 30 minutes late is skipped
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

type CalendarEvent = { date?: string; time?: string; title?: string; reminder?: boolean; recurrence?: { frequency?: string; interval?: number; days?: string[]; until?: string } };
const dayNumber = (key: string) => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
/** Same rule as js/calendar-utils.js occursOn: does this event happen on local day `key`? */
export function occursOn(event: CalendarEvent, key: string) {
  const start = String(event.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || key < start || (event.recurrence?.until && key > event.recurrence.until)) return false;
  const frequency = event.recurrence?.frequency || 'none';
  if (frequency === 'none') return key === start;
  const interval = Math.max(1, Number(event.recurrence?.interval) || 1);
  const elapsed = dayNumber(key) - dayNumber(start);
  if (frequency === 'daily') return elapsed % interval === 0;
  const weekday = (n: number) => (n + 4) % 7; // day 0 (1970-01-01) was a Thursday
  const days = event.recurrence?.days?.length ? event.recurrence.days : [DAY_CODES[weekday(dayNumber(start))]];
  const weekStart = (n: number) => n - weekday(n);
  const weeks = Math.round((weekStart(dayNumber(key)) - weekStart(dayNumber(start))) / 7);
  return weeks >= 0 && weeks % interval === 0 && days.includes(DAY_CODES[weekday(dayNumber(key))]);
}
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
    // Names which secret is wrong (never its value).
    return Response.json({ error: `The push keys are not valid: ${String((vapidError as Error)?.message || vapidError).slice(0, 200)}. Check VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT.` }, { status: 500 });
  }
  try {
    return await run(admin(projectUrl!, serviceRoleKey!), siteUrl);
  } catch (runError) {
    return Response.json({ error: `send-reminders failed: ${String((runError as Error)?.message || runError).slice(0, 200)}` }, { status: 500 });
  }
});

const admin = (url: string, key: string) => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function run(admin: ReturnType<typeof createClient>, siteUrl: string) {

  const { data: rows, error } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth, reminder_time, timezone, areas, last_sent_date').limit(5000);
  if (error) return Response.json({ error: 'Could not read subscriptions.' }, { status: 500 });

  const now = new Date();
  let sent = 0;
  let removed = 0;
  let events = 0;
  const dropped = new Set<string>();
  const push = async (row: { id: string; endpoint: string; p256dh: string; auth: string }, payload: string) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, payload, { TTL: 3600 });
      return true;
    } catch (pushError) {
      const status = (pushError as { statusCode?: number })?.statusCode;
      // 404/410: the browser dropped this subscription (uninstalled, cleared data); stop sending to it.
      if ((status === 404 || status === 410) && !dropped.has(row.id)) { dropped.add(row.id); await admin.from('push_subscriptions').delete().eq('id', row.id); removed += 1; }
      return false;
    }
  };

  // 1. Calendar reminders, per person, to every device they turned push on for.
  const byUser = new Map<string, typeof rows>();
  for (const row of rows || []) byUser.set(row.user_id, [...(byUser.get(row.user_id) || []), row]);
  for (const [userId, devices] of byUser) {
    const local = localParts(devices![0].timezone, now);
    if (!local) continue;
    const { data: calendar } = await admin.from('calendar_events').select('event_id, title, event_time, data').eq('user_id', userId).limit(1000);
    const due = (calendar || []).filter(item => {
      const event = (item.data || {}) as CalendarEvent;
      const time = String(event.time || '');
      if (!event.reminder || !/^\d{2}:\d{2}$/.test(time)) return false;
      const [h, m] = time.split(':').map(Number);
      const late = local.minutes - (h * 60 + m);
      return late >= 0 && late <= EVENT_WINDOW_MINUTES && occursOn(event, local.date);
    });
    if (!due.length) continue;
    const { data: already } = await admin.from('reminder_sends').select('event_id').eq('user_id', userId).eq('day', local.date).in('event_id', due.map(item => item.event_id));
    const done = new Set((already || []).map(item => item.event_id));
    for (const item of due.filter(entry => !done.has(entry.event_id))) {
      // Claim it first, so two overlapping runs never send the same reminder twice.
      const { error: claimError } = await admin.from('reminder_sends').insert({ user_id: userId, event_id: item.event_id, day: local.date });
      if (claimError) continue;
      const event = item.data as CalendarEvent;
      const payload = JSON.stringify({ title: String(event.title || item.title || 'Reminder').slice(0, 80), body: `Reminder · ${twelveHour(String(event.time))}`, url: siteUrl ? `${siteUrl}/calendar.html` : 'calendar.html', tag: `event-${item.event_id}-${local.date}` });
      for (const device of devices!) if (await push(device, payload)) sent += 1;
      events += 1;
    }
  }

  // 2. The daily nudge.
  for (const row of rows || []) {
    // 'none': this device only wants calendar reminders, not the daily nudge.
    if (dropped.has(row.id) || row.areas === 'none') continue;
    const local = localParts(row.timezone, now);
    if (!local || row.last_sent_date === local.date) continue;
    const [hours, minutes] = String(row.reminder_time).split(':').map(Number);
    const due = hours * 60 + minutes;
    if (local.minutes < due || local.minutes - due > WINDOW_MINUTES) continue;
    // Smart: if the app reported today's progress, skip a finished day and name only what's left.
    const { data: status } = await admin.from('daily_status').select('done_areas').eq('user_id', row.user_id).eq('day', local.date).maybeSingle();
    const done = new Set((status?.done_areas as string[] | undefined) || []);
    const wanted = String(row.areas || '').split(',').filter(area => LABELS[area]);
    const left = wanted.filter(area => !done.has(area)).map(area => LABELS[area]);
    if (wanted.length && !left.length) { await admin.from('push_subscriptions').update({ last_sent_date: local.date }).eq('id', row.id); continue; }
    const list = left.length === 1 ? left[0] : `${left.slice(0, -1).join(', ')} and ${left[left.length - 1]}`;
    const body = !wanted.length ? 'Take a moment for your routine today.'
      : done.size ? `${left.length} left today: ${list}. One small step finishes it.`
      : `Your Daily Three: ${list}. One small step each.`;
    const payload = JSON.stringify({ title: 'Alterity', body, url: siteUrl ? `${siteUrl}/index.html` : 'index.html' });
    if (await push(row, payload)) {
      await admin.from('push_subscriptions').update({ last_sent_date: local.date }).eq('id', row.id);
      sent += 1;
    }
  }
  return Response.json({ checked: rows?.length || 0, events, sent, removed });
}
