// Runs supabase/schema.sql in PGlite, then checks that due_event_reminders / due_daily_nudges return
// exactly what send-reminders should send now: right time zone, right window, repeats, nothing twice,
// and that signed-in users can't call them. Run: node tests/reminders-sql.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
const db = new PGlite({ extensions: { pgcrypto } });
let fails = 0;
const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${x}`)); if (!c) fails++; };
await db.exec(`
  create role anon; create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant execute on function auth.uid() to authenticated, anon;
  grant usage on schema public to authenticated, anon;
`);
await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
const [NY, LA, BAD] = ['a', 'b', 'c'].map(ch => `${ch.repeat(8)}-0000-4000-8000-000000000000`);
await db.exec(`insert into auth.users values ('${NY}'), ('${LA}'), ('${BAD}');`);
const sub = (user, endpoint, zone, time, areas = 'faith,fitness,focus') => `insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, timezone, reminder_time, areas) values ('${user}', '${endpoint}', 'k', 'a', '${zone}', '${time}', '${areas}');`;
await db.exec(sub(NY, 'ny-phone', 'America/New_York', '20:00') + sub(NY, 'ny-laptop', 'America/New_York', '20:00', 'none') + sub(LA, 'la-phone', 'America/Los_Angeles', '17:00') + sub(BAD, 'bad-phone', 'Not/AZone', '01:00'));
const ev = (user, id, date, time, reminder = true, frequency = 'none') => `insert into public.calendar_events (user_id, event_id, event_date, title, event_type, event_time, recurrence, data) values ('${user}', '${id}', '${date}', '${id}', 'custom', '${time || '09:00'}', '{"frequency":"${frequency}"}', '{"id":"${id}","title":"${id}","date":"${date}","time":"${time}","reminder":${reminder},"recurrence":{"frequency":"${frequency}"}}');`;
// "Now" is 2026-12-26 01:10 UTC = Dec 25, 20:10 in New York, 17:10 in Los Angeles.
const NOW = '2026-12-26T01:10:00Z';
await db.exec(
  ev(NY, 'ny-due', '2026-12-25', '20:05') +            // 5 min ago in NY: due
  ev(NY, 'ny-future', '2026-12-25', '20:30') +         // not yet
  ev(NY, 'ny-old', '2026-12-25', '19:00') +            // 70 min ago: too late
  ev(NY, 'ny-off', '2026-12-25', '20:05', false) +     // reminder off
  ev(NY, 'ny-tomorrow', '2026-12-26', '20:05') +       // UTC date, but tomorrow in NY
  ev(NY, 'ny-weekly', '2026-12-04', '20:00', true, 'weekly') + // repeating, started earlier: candidate
  ev(LA, 'la-due', '2026-12-25', '17:00') +            // 10 min ago in LA: due
  ev(BAD, 'bad-due', '2026-12-26', '01:05'));          // bad time zone falls back to UTC: 01:05 UTC is due
const due = async () => (await db.query(`select event_id, local_date::text as day from public.due_event_reminders(30, '${NOW}')`)).rows;
let rows = await due();
const ids = rows.map(r => r.event_id).sort();
ok(JSON.stringify(ids) === JSON.stringify(['bad-due', 'la-due', 'ny-due', 'ny-weekly']), 'due now: right events, each in its own time zone', ids.join(','));
ok(rows.find(r => r.event_id === 'ny-due')?.day === '2026-12-25', 'the local day (Dec 25 in New York) is used, not the UTC day', JSON.stringify(rows));
ok(rows.filter(r => r.event_id === 'ny-due').length === 1, 'one row per event even with two devices');
await db.exec(`insert into public.reminder_sends (user_id, event_id, day) values ('${NY}', 'ny-due', '2026-12-25');`);
rows = await due();
ok(!rows.some(r => r.event_id === 'ny-due'), 'an already-sent reminder is not returned again');

const nudges = (await db.query(`select endpoint, local_date::text as day from public.due_daily_nudges(45, '${NOW}')`)).rows;
const eps = nudges.map(r => r.endpoint).sort();
// bad-phone has an unknown time zone, so UTC is used: its 01:00 reminder was 10 minutes ago, so it's due.
ok(JSON.stringify(eps) === JSON.stringify(['bad-phone', 'la-phone', 'ny-phone']), 'daily nudge: devices past their reminder time (unknown zones use UTC); "events only" devices left out', eps.join(','));
await db.exec(`update public.push_subscriptions set last_sent_date = '2026-12-25' where endpoint = 'ny-phone';`);
ok(!(await db.query(`select 1 from public.due_daily_nudges(45, '${NOW}') where endpoint = 'ny-phone'`)).rows.length, 'a nudge sent today is not sent again');

// All-day events ring at 9 in the morning; an event just before midnight still rings just after it.
await db.exec(ev(NY, 'ny-allday', '2026-12-27', '') + ev(NY, 'ny-late', '2026-12-27', '23:58') + ev(NY, 'ny-late-weekly', '2026-12-06', '23:57', true, 'weekly'));
const at = async when => (await db.query(`select event_id, local_date::text as day from public.due_event_reminders(30, '${when}')`)).rows;
ok((await at('2026-12-27T14:03:00Z')).map(r => r.event_id).join() === 'ny-allday', 'an all-day event is due at 9 in the morning', JSON.stringify(await at('2026-12-27T14:03:00Z')));
rows = await at('2026-12-28T05:02:00Z');
ok(rows.find(r => r.event_id === 'ny-late')?.day === '2026-12-27' && rows.find(r => r.event_id === 'ny-late-weekly')?.day === '2026-12-27', 'one at 11:58 pm still goes out at 12:02 am, for the day it was on', JSON.stringify(rows));
ok(!(await at('2026-12-28T05:40:00Z')).some(r => r.event_id === 'ny-late'), 'but not half an hour later');

// Every month and every year: the app keeps those out of the recurrence column (an older version of the server
// would take them for weekly), so they're found by what's in the event itself.
await db.exec(`insert into public.calendar_events (user_id, event_id, event_date, title, event_type, event_time, recurrence, data) values ('${NY}', 'ny-birthday', '2025-12-29', 'Birthday', 'custom', '09:00', '{"frequency":"none","shown":"yearly"}', '{"id":"ny-birthday","title":"Birthday","reminder":true,"time":"09:00","recurrence":{"frequency":"yearly"}}');`);
ok((await at('2026-12-29T14:05:00Z')).some(r => r.event_id === 'ny-birthday'), 'a birthday a year later is looked at', JSON.stringify(await at('2026-12-29T14:05:00Z')));

// One person's broken data can't stop everyone else's reminders.
for (const [id, time, on] of [['odd-1', '29:00', 'true'], ['odd-2', 'noonish', 'true'], ['odd-3', '09:00', '"maybe"']]) await db.exec(`insert into public.calendar_events (user_id, event_id, event_date, title, event_type, event_time, recurrence, data) values ('${LA}', '${id}', '2026-12-25', 'x', 'custom', '09:00', '{}', '{"time": "${time}", "reminder": ${on}}');`);
let survived = '';
try { survived = (await due()).map(r => r.event_id).sort().join(); } catch (error) { survived = error.message; }
ok(survived === 'bad-due,la-due,ny-weekly', 'events with a broken time or setting are skipped, and everyone else’s still go out', survived);
await db.exec(`alter table public.push_subscriptions drop constraint if exists push_subscriptions_reminder_time_check; update public.push_subscriptions set reminder_time = '27:15' where endpoint = 'bad-phone';`);
try { survived = (await db.query(`select endpoint from public.due_daily_nudges(45, '${NOW}')`)).rows.map(r => r.endpoint).join(); } catch (error) { survived = error.message; }
ok(survived === 'la-phone', 'the same for a broken daily time', survived);

for (const role of ['authenticated', 'anon']) {
  let blocked = false;
  try { await db.exec(`set role ${role}; select * from public.due_event_reminders(30);`); } catch { blocked = true; }
  await db.exec('reset role;');
  ok(blocked, `${role} users cannot call due_event_reminders`);
}
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
