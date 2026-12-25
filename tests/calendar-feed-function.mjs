// Checks the calendar-feed Edge Function with the database faked: a good code gets a calendar file with
// repeats, all-day days and skipped days; a wrong, turned-off or malformed code gets nothing. Run: node tests/calendar-feed-function.mjs
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'feed-'));
writeFileSync(join(dir, 'fn.ts'), readFileSync(new URL('../supabase/functions/calendar-feed/index.ts', import.meta.url), 'utf8'));
await build({ entryPoints: [join(dir, 'fn.ts')], outfile: join(dir, 'fn.mjs'), format: 'esm', logLevel: 'warning' });
const env = { SUPABASE_URL: 'https://db', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
let served;
globalThis.Deno = { env: { get: k => env[k] }, serve: fn => { served = fn; } };
const { toICS } = await import(join(dir, 'fn.mjs'));
let fails = 0;
const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${x}`)); if (!c) fails++; };
const GOOD = 'a'.repeat(48), OFF = 'b'.repeat(48), EMPTY = 'c'.repeat(48);
const rows = [
  { event_id: 'e1', title: 'Chem test', event_type: 'study', data: { id: 'e1', date: '2027-03-15', time: '08:00', minutes: 50, title: 'Chem test, unit 4; review', type: 'study', recurrence: { frequency: 'none' } } },
  { event_id: 'e2', title: 'Practice', event_type: 'workout', data: { id: 'e2', date: '2027-03-09', time: '17:00', title: 'Practice', type: 'workout', skip: ['2027-03-11'], recurrence: { frequency: 'weekly', interval: 1, days: ['TU', 'TH'], until: '2027-05-30' } } },
  { event_id: 'e3', title: 'Communion', event_type: 'faith', data: { id: 'e3', date: '2027-03-07', time: '', title: 'Communion', type: 'faith', recurrence: { frequency: 'monthly', interval: 1, days: ['SU'], nth: [1] } } },
  { event_id: 'e4', title: 'x'.repeat(120), event_type: 'custom', data: { id: 'e4', date: '2027-04-01', title: 'é'.repeat(120) } }];
let calls = [];
globalThis.fetch = async (url, options = {}) => {
  calls.push({ url: String(url), options });
  if (String(url).endsWith('/rpc/calendar_feed_events')) { const { p_token } = JSON.parse(options.body); return new Response(JSON.stringify(p_token === GOOD ? rows : []), { status: 200 }); }
  if (String(url).includes('/calendar_feeds?')) return new Response(JSON.stringify(String(url).includes(EMPTY) ? [{ user_id: 'u' }] : []), { status: 200 });
  return new Response('no', { status: 500 });
};
const get = async (path, method = 'GET') => { calls = []; const res = await served(new Request(`https://fn/functions/v1/calendar-feed${path}`, { method })); return { status: res.status, type: res.headers.get('content-type'), body: await res.text(), res }; };

const good = await get(`?t=${GOOD}`);
ok(good.status === 200 && /^text\/calendar/.test(good.type), 'a good code gets a calendar', `${good.status} ${good.type}`);
ok(calls[0].options.headers.Authorization === 'Bearer service-key', 'reads with the server key');
ok(good.body.startsWith('BEGIN:VCALENDAR\r\n') && good.body.trimEnd().endsWith('END:VCALENDAR'), 'a whole calendar file');
ok(good.body.includes('SUMMARY:Chem test\\, unit 4\\; review') && good.body.includes('DTSTART:20270315T080000') && good.body.includes('DURATION:PT50M'), 'a timed event, with commas escaped');
ok(good.body.includes('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270530T235959') && good.body.includes('EXDATE:20270311T170000'), 'a weekly repeat with a skipped day');
ok(good.body.includes('DTSTART;VALUE=DATE:20270307') && good.body.includes('RRULE:FREQ=MONTHLY;BYDAY=1SU'), 'the first Sunday of every month, all day');
ok(good.body.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75), 'long lines are folded');
ok(good.res.headers.get('cache-control') === 'private, max-age=900', 'calendar apps may keep it 15 minutes');
ok((await get(`/${GOOD}.ics`)).status === 200, 'the code also works as a file name');
ok((await get(`?t=${GOOD}`, 'HEAD')).status === 200, 'HEAD works');
const off = await get(`?t=${OFF}`);
ok(off.status === 404 && /turned off or replaced/.test(off.body), 'a turned-off code gets nothing', off.body);
const empty = await get(`?t=${EMPTY}`);
ok(empty.status === 200 && !empty.body.includes('VEVENT'), 'a live link with no events is an empty calendar');
calls = [];
const bad = await get(`?t=../../etc&x=1`);
ok(bad.status === 404 && calls.length === 0, 'a malformed code never reaches the database');
ok((await served(new Request(`https://fn/calendar-feed?t=${GOOD}`, { method: 'POST' }))).status === 405, 'only GET');
delete env.SUPABASE_SERVICE_ROLE_KEY;
ok((await get(`?t=${GOOD}`)).status === 500, 'says when it is not set up');
ok(!toICS([{ event_id: 'z', title: 'Bad', event_type: 'x', data: { date: 'nope' } }]).includes('VEVENT'), 'skips an event without a real date');
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
