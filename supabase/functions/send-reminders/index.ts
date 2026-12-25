// Sends reminders as web push notifications, so they arrive even when Alterity is closed: the daily reminder,
// and calendar events with "Remind me" on. Call it every 5 minutes from a scheduler (see supabase/README.md,
// section 5). Each device gets each reminder once, in the first run at or after its time where the person is.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.0';
import webpush from 'npm:web-push@3.6.7';
import { dayBefore, occursOn, type CalendarEvent } from './occurs.ts';

const LABELS: Record<string, string> = { faith: 'faith', fitness: 'fitness', focus: 'focus', study: 'study', habits: 'habits' };
const WINDOW_MINUTES = 45; // a late scheduler run still sends, but a reminder never arrives hours late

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
  const siteUrl = (Deno.env.get('SITE_URL') || '.').replace(/\/$/, '');
  if (!projectUrl || !serviceRoleKey || !publicKey || !privateKey || !subject) {
    return Response.json({ error: 'send-reminders is not configured.' }, { status: 500 });
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  const admin = createClient(projectUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: rows, error } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth, reminder_time, timezone, areas, last_sent_date').limit(5000);
  if (error) return Response.json({ error: 'Could not read subscriptions.' }, { status: 500 });

  const now = new Date();
  let sent = 0;
  let removed = 0;
  const push = async (row: { id: string; endpoint: string; p256dh: string; auth: string }, message: Record<string, string>) => {
    try {
      await webpush.sendNotification({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, JSON.stringify(message), { TTL: 3600 });
      sent += 1;
      return true;
    } catch (pushError) {
      const status = (pushError as { statusCode?: number })?.statusCode;
      // 404/410: the browser dropped this subscription (uninstalled, cleared data); stop sending to it.
      if (status === 404 || status === 410) { await admin.from('push_subscriptions').delete().eq('id', row.id); removed += 1; }
      return false;
    }
  };
  for (const row of rows || []) {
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
    if (await push(row, { title: 'Alterity', body, url: `${siteUrl}/index.html` })) await admin.from('push_subscriptions').update({ last_sent_date: local.date }).eq('id', row.id);
  }

  // Calendar events with a reminder, for the people who turned reminders on.
  const people = [...new Set((rows || []).map(row => row.user_id))];
  const { data: events } = people.length ? await admin.from('calendar_events').select('user_id, event_id, title, data').in('user_id', people).eq('data->>reminder', 'true').limit(20000) : { data: [] };
  for (const row of rows || []) {
    const local = localParts(row.timezone, now);
    if (!local) continue;
    for (const item of (events || []).filter(entry => entry.user_id === row.user_id)) {
      const event = item.data as CalendarEvent;
      const time = /^\d{2}:\d{2}$/.test(event.time || '') ? event.time as string : '';
      const [hours, minutes] = (time || '09:00').split(':').map(Number); // all-day events: 9 in the morning
      // Yesterday too: an event at 11:58 pm is due in a run after midnight.
      for (const [day, past] of [[local.date, 0], [dayBefore(local.date), 1440]] as [string, number][]) {
        const late = local.minutes + past - (hours * 60 + minutes);
        if (late < 0 || late > WINDOW_MINUTES || !occursOn(event, day)) continue;
        // Written down before it's sent, so two runs at once can't both send it.
        const { error: already } = await admin.from('reminder_log').insert({ subscription_id: row.id, event_id: item.event_id, day });
        if (already) continue;
        const clock = `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
        await push(row, { title: String(item.title || 'Calendar reminder').slice(0, 100), body: time ? `Now: ${clock}.` : 'Today, all day.', url: `${siteUrl}/calendar.html`, tag: `event-${item.event_id}-${day}` });
      }
    }
  }
  // The log only has to remember the last day or two.
  await admin.from('reminder_log').delete().lt('day', new Date(now.getTime() - 7 * 86_400_000).toISOString().slice(0, 10));
  return Response.json({ checked: rows?.length || 0, sent, removed });
});
