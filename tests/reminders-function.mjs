// Checks the send-reminders Edge Function with the database and the push service faked: the daily reminder and
// event reminders each arrive once, at the right time where the person is, and only what's asked for is sent.
// Run: node tests/reminders-function.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = new URL('../supabase/functions/send-reminders/', import.meta.url);
const dir = mkdtempSync(join(tmpdir(), 'reminders-'));
const source = readFileSync(new URL('index.ts', folder), 'utf8')
  .replace("from 'https://esm.sh/@supabase/supabase-js@2.57.0'", "from './database-stub.mjs'")
  .replace("from 'npm:web-push@3.6.7'", "from './push-stub.mjs'");
writeFileSync(join(dir, 'index.ts'), source);
try { copyFileSync(new URL('occurs.ts', folder), join(dir, 'occurs.ts')); } catch { /* the first run, before it exists */ }
writeFileSync(join(dir, 'push-stub.mjs'), `export default { setVapidDetails() {}, async sendNotification(to, payload) { if (globalThis.gone?.has(to.endpoint)) { const error = new Error('gone'); error.statusCode = 410; throw error; } globalThis.sent.push({ to: to.endpoint, ...JSON.parse(payload) }); } };`);
// Just enough of the database client: tables are arrays, filters run in memory, primary keys are enforced.
writeFileSync(join(dir, 'database-stub.mjs'), `
const KEYS = { reminder_log: ['subscription_id', 'event_id', 'day'] };
const read = (row, path) => path.includes('->>') ? String(row[path.split('->>')[0]]?.[path.split('->>')[1]]) : row[path];
class Query {
  constructor(table) { this.table = table; this.filters = []; this.kind = 'select'; }
  select() { return this; } limit() { return this; }
  eq(column, value) { this.filters.push(row => read(row, column) === value); return this; }
  in(column, values) { this.filters.push(row => values.includes(read(row, column))); return this; }
  lt(column, value) { this.filters.push(row => read(row, column) < value); return this; }
  update(changes) { this.kind = 'update'; this.changes = changes; return this; }
  delete() { this.kind = 'delete'; return this; }
  insert(row) { this.kind = 'insert'; this.row = row; return this; }
  async maybeSingle() { return { data: this.run().data[0] || null }; }
  then(resolve) { resolve(this.run()); }
  run() {
    const rows = globalThis.tables[this.table] ??= []; const match = row => this.filters.every(filter => filter(row));
    if (this.kind === 'insert') { const key = KEYS[this.table]; if (key && rows.some(row => key.every(name => row[name] === this.row[name]))) return { error: { code: '23505' } }; rows.push(this.row); return { data: null, error: null }; }
    if (this.kind === 'update') { rows.filter(match).forEach(row => Object.assign(row, this.changes)); return { error: null }; }
    if (this.kind === 'delete') { globalThis.tables[this.table] = rows.filter(row => !match(row)); return { error: null }; }
    return { data: rows.filter(match), error: null };
  }
}
export const createClient = () => ({ from: table => new Query(table) });
`);
await build({ entryPoints: [join(dir, 'index.ts')], outfile: join(dir, 'index.mjs'), format: 'esm', bundle: true, logLevel: 'warning' });

let handler;
const env = {};
globalThis.Deno = { env: { get: key => env[key] }, serve: fn => { handler = fn; } };
await import(join(dir, 'index.mjs'));
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const RealDate = Date;
const at = iso => { const fixed = new RealDate(iso).getTime(); globalThis.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } }; };
const run = async (secret = 'cron') => { globalThis.sent = []; const response = await handler(new Request('https://x/', { method: 'POST', headers: { 'x-cron-secret': secret } })); return { status: response.status, body: await response.json().catch(() => null), sent: globalThis.sent }; };
const device = (id, user, over = {}) => ({ id, user_id: user, endpoint: `https://push/${id}`, p256dh: 'k', auth: 'a', reminder_time: '18:00', timezone: 'America/New_York', areas: 'faith,focus,habits', last_sent_date: null, ...over });
const event = (id, user, data) => ({ user_id: user, event_id: id, title: data.title, data: { id, reminder: true, recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, ...data } });

globalThis.tables = {};
ok((await run()).status === 403, 'refuses callers when no secret is set');
Object.assign(env, { REMINDER_CRON_SECRET: 'cron', SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'service', VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'https://site', SITE_URL: 'https://site/app/' });
ok((await run('wrong')).status === 403, 'refuses a wrong secret');

// The daily reminder.
globalThis.tables = { push_subscriptions: [device('ann', 'A'), device('ben', 'B', { timezone: 'America/Los_Angeles' })], daily_status: [{ user_id: 'A', day: '2027-01-05', done_areas: ['faith'] }], calendar_events: [], reminder_log: [] };
at('2027-01-05T22:59:00Z');
ok(!(await run()).sent.length, 'nothing before the time');
at('2027-01-05T23:05:00Z'); // 6:05 pm in New York, 3:05 pm in Los Angeles
let result = await run();
ok(result.sent.length === 1 && result.sent[0].to.endsWith('ann') && /2 left today: focus and habits/.test(result.sent[0].body), 'the daily reminder goes out at the person’s own time, naming what’s left', JSON.stringify(result.sent));
ok(!(await run()).sent.length, 'once a day');
at('2027-01-06T02:10:00Z');
ok((await run()).sent.map(item => item.to).join() === 'https://push/ben', 'and three hours later on the west coast');

// Event reminders.
globalThis.tables = {
  push_subscriptions: [device('ann', 'A', { last_sent_date: '2027-01-05' }), device('ann-laptop', 'A', { last_sent_date: '2027-01-05' }), device('ben', 'B', { last_sent_date: '2027-01-05' })], daily_status: [], reminder_log: [],
  calendar_events: [event('chem', 'A', { title: 'Chem study', date: '2027-01-05', time: '16:00' }), event('quiet', 'A', { title: 'No reminder', date: '2027-01-05', time: '16:00', reminder: false }), event('gym', 'A', { title: 'Gym', date: '2026-12-29', time: '16:00', recurrence: { frequency: 'weekly', interval: 1, days: ['TU'], until: '' } }), event('trip', 'A', { title: 'Trip', date: '2027-01-05', time: '' }), event('late', 'A', { title: 'Late call', date: '2027-01-05', time: '23:58' }), event('ben1', 'B', { title: 'Ben only', date: '2027-01-05', time: '16:00' })]
};
at('2027-01-05T20:55:00Z'); // 3:55 pm
ok(!(await run()).sent.length, 'no event reminder early');
at('2027-01-05T21:04:00Z'); // 4:04 pm
result = await run();
const annSaw = result.sent.filter(item => item.to.endsWith('ann')).map(item => item.title).sort().join();
ok(annSaw === 'Chem study,Gym', 'one-time and weekly events ring at their time; events without a reminder don’t', annSaw);
ok(result.sent.filter(item => item.title === 'Chem study').length === 2 && result.sent.filter(item => item.to.endsWith('ben')).map(item => item.title).join() === 'Ben only', 'on each of your devices, and only your own', JSON.stringify(result.sent.map(item => [item.to, item.title])));
const chem = result.sent.find(item => item.title === 'Chem study');
ok(/4:00\s?PM/.test(chem.body) && chem.tag === 'event-chem-2027-01-05' && chem.url === 'https://site/app/calendar.html', 'with the time, a link, and the same tag the app uses so it never shows twice', JSON.stringify(chem));
at('2027-01-05T21:09:00Z');
ok(!(await run()).sent.length, 'each one once');
at('2027-01-05T14:02:00Z'); globalThis.tables.reminder_log = [];
ok((await run()).sent.filter(item => item.to.endsWith('ann')).map(item => item.title).join() === 'Trip', 'an all-day event rings at 9 in the morning');
at('2027-01-06T05:02:00Z'); globalThis.tables.reminder_log = [];
ok((await run()).sent.filter(item => item.to.endsWith('ann')).map(item => item.title).join() === 'Late call', 'an event just before midnight still rings');
globalThis.gone = new Set(['https://push/ann-laptop']); globalThis.tables.reminder_log = []; at('2027-01-05T21:04:00Z');
await run();
ok(!globalThis.tables.push_subscriptions.some(row => row.id === 'ann-laptop'), 'a device that’s gone is forgotten');
globalThis.Date = RealDate;

// The function has its own copy of "does this event fall on this day": it has to agree with the app's.
await build({ entryPoints: [join(dir, 'occurs.ts')], outfile: join(dir, 'occurs.mjs'), format: 'esm', logLevel: 'warning' });
const [{ occursOn: server }, app] = [await import(join(dir, 'occurs.mjs')), await import(new URL('../js/calendar-utils.js', import.meta.url))];
let checked = 0; const differ = [];
for (const recurrence of [{ frequency: 'none' }, { frequency: 'daily', interval: 1 }, { frequency: 'daily', interval: 3 }, { frequency: 'weekly', interval: 1, days: [] }, { frequency: 'weekly', interval: 1, days: ['MO', 'WE', 'SU'] }, { frequency: 'weekly', interval: 2, days: ['TU', 'SA'] }, { frequency: 'weekly', interval: 1, days: ['FR'], until: '2027-04-02' }]) for (const start of ['2027-01-03', '2027-02-26', '2027-03-10']) for (let day = 0; day < 120; day += 1) {
  const date = new Date(2027, 0, 1 + day); const key = app.dateKey(date); const item = { date: start, recurrence }; checked += 1;
  if (server(item, key) !== app.occursOn(item, date)) differ.push(`${JSON.stringify(recurrence)} from ${start} on ${key}`);
}
ok(!differ.length, `the server and the app agree on ${checked} dates, also across daylight saving`, differ.slice(0, 3).join(' | '));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
