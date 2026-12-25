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

// Clear errors.
env.VAPID_PRIVATE_KEY = 'short';
out = await call();
ok(out.status === 500 && /push keys are not valid/.test(out.body.error) && !out.body.error.includes('short'), 'a bad private key is named, without printing it', out.body.error);
delete env.VAPID_SUBJECT;
out = await call();
ok(out.status === 500 && /Missing secrets: VAPID_SUBJECT/.test(out.body.error), 'a missing secret is named', out.body.error);
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
