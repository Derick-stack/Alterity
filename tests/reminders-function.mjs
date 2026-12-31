// Checks the send-reminders Edge Function with the database and push service faked: the fast path (the
// database says what's due) and the fallback scan both send each reminder once, to every device, and
// clear errors name a missing or invalid secret. Run: node tests/reminders-function.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const here = new URL('.', import.meta.url).pathname;
const source = readFileSync(new URL('../supabase/functions/send-reminders/index.ts', import.meta.url), 'utf8')
  .replace("from 'https://esm.sh/@supabase/supabase-js@2.57.0'", `from '${here}reminders/supabase-stub.mjs'`)
  .replace("from 'npm:web-push@3.6.7'", `from '${here}reminders/webpush-stub.mjs'`);
const dir = mkdtempSync(join(tmpdir(), 'reminders-'));
writeFileSync(join(dir, 'fn.ts'), source);
await build({ entryPoints: [join(dir, 'fn.ts')], outfile: join(dir, 'fn.mjs'), format: 'esm', logLevel: 'warning' });
const { makeDb } = await import(join(here, 'reminders/supabase-stub.mjs'));
let handler; const env = { SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'k', VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 'x'.repeat(43), VAPID_SUBJECT: 'https://site/', SITE_URL: 'https://site', REMINDER_CRON_SECRET: 's3cret' };
globalThis.Deno = { env: { get: k => env[k] }, serve: fn => { handler = fn; } };
await import(join(dir, 'fn.mjs'));
let fails = 0;
const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${x}`)); if (!c) fails++; };
const call = async (secret = 's3cret') => { const res = await handler(new Request('https://fn', { method: 'POST', headers: { 'x-cron-secret': secret } })); return { status: res.status, body: await res.json().catch(() => ({})) }; };

const U = 'user-1', V = 'user-2';
const devices = () => [
  { id: 'd1', user_id: U, endpoint: 'phone-1', p256dh: 'k', auth: 'a', reminder_time: '20:00', timezone: 'UTC', areas: 'faith,fitness', last_sent_date: null },
  { id: 'd2', user_id: U, endpoint: 'laptop-1', p256dh: 'k', auth: 'a', reminder_time: '20:00', timezone: 'UTC', areas: 'none', last_sent_date: null },
  { id: 'd3', user_id: V, endpoint: 'gone-2', p256dh: 'k', auth: 'a', reminder_time: '20:00', timezone: 'UTC', areas: 'faith', last_sent_date: null }];

ok((await call('wrong')).status === 403, 'a wrong cron secret is refused');

// Fast path: the database returns what's due.
globalThis.pushes = [];
let tables = { push_subscriptions: devices(), reminder_sends: [], daily_status: [{ user_id: U, day: '2026-12-25', done_areas: ['faith'] }] };
const today = '2026-12-25';
globalThis.fakeDb = makeDb(tables, {
  due_event_reminders: () => ({ data: [{ user_id: U, event_id: 'chem', title: 'Chem test', data: { title: 'Chem test', date: today, time: '16:00', reminder: true, recurrence: { frequency: 'none' } }, local_date: today },
    { user_id: U, event_id: 'weekly-wrong-day', title: 'Weekly', data: { title: 'Weekly', date: '2026-12-01', time: '16:00', reminder: true, recurrence: { frequency: 'weekly', interval: 1, days: ['MO'] } }, local_date: today }], error: null }),
  due_daily_nudges: () => ({ data: devices().filter(d => d.areas !== 'none').map(d => ({ ...d, local_date: today })), error: null })
});
let out = await call();
ok(out.status === 200 && out.body.mode === 'database', 'uses the database fast path when its functions exist', JSON.stringify(out.body));
const chem = pushes.filter(p => p.title === 'Chem test').map(p => p.endpoint).sort();
ok(JSON.stringify(chem) === JSON.stringify(['laptop-1', 'phone-1']), 'an event reminder goes to every device of that person', chem.join(','));
ok(pushes[0].body === 'Reminder · 4:00 PM' && pushes.find(p => p.title === 'Chem test').tag === `event-chem-${today}`, 'with the time and a tag', JSON.stringify(pushes[0]));
ok(!pushes.some(p => p.title === 'Weekly'), 'a weekly event is not sent on a day it does not repeat (Friday, not Monday)');
const daily = pushes.find(p => p.endpoint === 'phone-1' && p.title === 'Alterity');
ok(daily && /1 left today: fitness/.test(daily.body), 'the daily nudge names only what is left', daily?.body);
ok(!pushes.some(p => p.endpoint === 'laptop-1' && p.title === 'Alterity'), '"events only" devices get no daily nudge');
ok(!tables.push_subscriptions.some(d => d.endpoint === 'gone-2') && out.body.removed === 1, 'a device the browser dropped (410) is removed', JSON.stringify(out.body));
ok(tables.push_subscriptions.find(d => d.id === 'd1').last_sent_date === today, 'the nudge is marked sent for today');
ok(!globalThis.fakeDb.calls.some(c => c === 'select calendar_events'), 'the fast path never reads anyone’s whole calendar', globalThis.fakeDb.calls.join(' | '));
pushes.length = 0; await call();
ok(!pushes.some(p => p.title === 'Chem test'), 'a second run does not send the same reminder again');

// Fallback scan: no SQL functions yet. 1,200 devices (more than one page of 1,000).
globalThis.pushes = [];
const many = Array.from({ length: 1200 }, (_, i) => ({ id: `m${i}`, user_id: `u${i}`, endpoint: `p${i}`, p256dh: 'k', auth: 'a', reminder_time: '00:00', timezone: 'UTC', areas: 'faith', last_sent_date: null }));
const nowUtc = new Date(); const hh = String(nowUtc.getUTCHours()).padStart(2, '0'); const mm = String(nowUtc.getUTCMinutes()).padStart(2, '0');
const dayUtc = nowUtc.toISOString().slice(0, 10);
tables = { push_subscriptions: many, reminder_sends: [], daily_status: [], calendar_events: [{ user_id: 'u1100', event_id: 'late', title: 'Late page', data: { title: 'Late page', date: dayUtc, time: `${hh}:${mm}`, reminder: true, recurrence: { frequency: 'none' } } }] };
globalThis.fakeDb = makeDb(tables, {});
out = await call();
ok(out.status === 200 && out.body.mode === 'scan', 'without the SQL functions it falls back to scanning', JSON.stringify(out.body));
ok(pushes.some(p => p.title === 'Late page' && p.endpoint === 'p1100'), 'and reaches people past the old 5,000 / first-page limit (device 1,101 of 1,200)');

// All-day events (no time): 9 in the morning, and it says so.
globalThis.pushes = [];
tables = { push_subscriptions: devices().slice(0, 1), reminder_sends: [], daily_status: [] };
globalThis.fakeDb = makeDb(tables, { due_event_reminders: () => ({ data: [{ user_id: U, event_id: 'trip', title: 'Trip', data: { title: 'Trip', date: today, time: '', reminder: true, recurrence: { frequency: 'none' } }, local_date: today }], error: null }), due_daily_nudges: () => ({ data: [], error: null }) });
await call();
ok(pushes[0]?.body === 'Today, all day', 'an all-day event says so, instead of a made-up time', pushes[0]?.body);
globalThis.pushes = [];
const RealDate = Date; const fixed = new RealDate('2026-12-27T14:03:00Z').getTime(); // 9:03 in New York
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
tables = { push_subscriptions: [{ ...devices()[0], timezone: 'America/New_York' }], reminder_sends: [], daily_status: [], calendar_events: [['trip', '2026-12-27', ''], ['odd', '2026-12-27', '29:00'], ['later', '2026-12-27', '11:00']].map(([id, date, time]) => ({ user_id: U, event_id: id, title: id, data: { title: id, date, time, reminder: true, recurrence: { frequency: 'none' } } })) };
globalThis.fakeDb = makeDb(tables, {});
await call();
ok(pushes.map(p => p.title).join() === 'trip', 'also without the SQL functions', JSON.stringify(pushes));
globalThis.pushes = [];
globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [new RealDate('2026-12-28T05:02:00Z').getTime()])); } static now() { return new RealDate('2026-12-28T05:02:00Z').getTime(); } };
tables.calendar_events = [{ user_id: U, event_id: 'late', title: 'Late call', data: { title: 'Late call', date: '2026-12-27', time: '23:58', reminder: true, recurrence: { frequency: 'none' } } }];
globalThis.fakeDb = makeDb(tables, {});
await call(); await call();
ok(pushes.length === 1 && pushes[0].tag === 'event-late-2026-12-27', 'and one just before midnight goes out once, just after it', JSON.stringify(pushes));
globalThis.Date = RealDate;

// Old "already sent" records are cleared once an hour, so the table doesn't grow forever with 50,000 people.
const at = iso => class extends RealDate { constructor(...args) { super(...(args.length ? args : [new RealDate(iso).getTime()])); } static now() { return new RealDate(iso).getTime(); } };
const sends = () => [{ user_id: U, event_id: 'a', day: '2026-12-20' }, { user_id: U, event_id: 'b', day: '2026-12-26' }, { user_id: U, event_id: 'c', day: '2026-12-28' }];
tables = { push_subscriptions: [], reminder_sends: sends(), daily_status: [] };
globalThis.fakeDb = makeDb(tables, { due_event_reminders: () => ({ data: [], error: null }), due_daily_nudges: () => ({ data: [], error: null }) });
globalThis.Date = at('2026-12-28T05:30:00Z');
await call();
ok(tables.reminder_sends.length === 3, 'not every run clears them', tables.reminder_sends.length);
globalThis.Date = at('2026-12-28T06:02:00Z');
out = await call();
ok(tables.reminder_sends.map(r => r.event_id).join() === 'b,c' && out.body.cleared === true, 'the first run of an hour clears ones older than 3 days, and keeps the rest', JSON.stringify(tables.reminder_sends));
globalThis.Date = RealDate;

// The function has its own copy of "does this event fall on this day": it has to agree with the app's.
const { occursOn: server } = await import(join(dir, 'fn.mjs')); const app = await import(new URL('../js/calendar-utils.js', import.meta.url));
let checked = 0; const differ = [];
for (const recurrence of [{ frequency: 'monthly', interval: 1 }, { frequency: 'monthly', interval: 2 }, { frequency: 'yearly', interval: 1 }, { frequency: 'none' }, { frequency: 'daily', interval: 1 }, { frequency: 'daily', interval: 3 }, { frequency: 'weekly', interval: 1, days: [] }, { frequency: 'weekly', interval: 1, days: ['MO', 'WE', 'SU'] }, { frequency: 'weekly', interval: 2, days: ['TU', 'SA'] }, { frequency: 'weekly', interval: 1, days: ['FR'], until: '2027-04-02' }]) for (const start of ['2027-01-03', '2027-02-26', '2027-03-10']) for (let day = 0; day < 120; day += 1) {
  const date = new Date(2027, 0, 1 + day); const key = app.dateKey(date); const item = { date: start, recurrence, skip: ['2027-01-18', '2027-03-12', '2027-03-14'] }; checked += 1; // days taken out of a repeating event
  if (server(item, key) !== app.occursOn(item, date)) differ.push(`${JSON.stringify(recurrence)} from ${start} on ${key}`);
}
ok(!differ.length, `the server and the app agree on ${checked} dates, also across daylight saving`, differ.slice(0, 3).join(' | '));

// Every area the app offers has a name here.
globalThis.pushes = [];
tables = { push_subscriptions: [{ ...devices()[0], areas: 'faith,focus,habits' }], reminder_sends: [], daily_status: [{ user_id: U, day: today, done_areas: ['faith'] }] };
globalThis.fakeDb = makeDb(tables, { due_event_reminders: () => ({ data: [], error: null }), due_daily_nudges: () => ({ data: tables.push_subscriptions.map(d => ({ ...d, local_date: today })), error: null }) });
await call();
ok(/2 left today: focus and habits/.test(pushes[0]?.body), 'Habits, when it’s one of your three, is named too', pushes[0]?.body);

// Clear errors.
env.VAPID_PRIVATE_KEY = 'short';
out = await call();
ok(out.status === 500 && /push keys are not valid/.test(out.body.error) && !out.body.error.includes('short'), 'a bad private key is named, without printing it', out.body.error);
delete env.VAPID_SUBJECT;
out = await call();
ok(out.status === 500 && /Missing secrets: VAPID_SUBJECT/.test(out.body.error), 'a missing secret is named', out.body.error);
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
