// Sync sends only what changed: one habit tap uploads one habit_logs row, not the whole account, and a
// deleted event is removed by key without reading every row back. Rows another device added stay.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const db = {};
let log = [];
const day = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function filters(url) {
  return [...url.searchParams].filter(([key]) => !['select', 'on_conflict', 'order', 'limit', 'columns'].includes(key)).map(([key, value]) => {
    if (value.startsWith('in.(')) return [key, value.slice(4, -1).split(',').map(item => item.replace(/^"|"$/g, ''))];
    return [key, [value.replace(/^eq\./, '')]];
  });
}
async function fakeRest(route) {
  const req = route.request();
  const url = new URL(req.url());
  const table = url.pathname.replace(/.*\/rest\/v1\//, '');
  const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  if (table.startsWith('rpc/')) return json([]);
  db[table] ??= [];
  const match = row => filters(url).every(([key, values]) => values.includes(String(row[key])));
  if (req.method() === 'GET') { log.push({ method: 'GET', table, filters: filters(url).map(f => f[0]).join(',') }); return json(db[table].filter(match)); }
  if (req.method() === 'POST') {
    const rows = [].concat(JSON.parse(req.postData() || '[]'));
    const keys = (url.searchParams.get('on_conflict') || 'user_id').split(',');
    for (const row of rows) {
      const index = db[table].findIndex(existing => keys.every(key => String(existing[key]) === String(row[key])));
      if (index >= 0) db[table][index] = { ...db[table][index], ...row }; else db[table].push(row);
    }
    log.push({ method: 'POST', table, rows: rows.length });
    return route.fulfill({ status: 201, contentType: 'application/json', body: '' });
  }
  if (req.method() === 'DELETE') { const before = db[table].length; db[table] = db[table].filter(row => !match(row)); log.push({ method: 'DELETE', table, removed: before - db[table].length }); return route.fulfill({ status: 204, body: '' }); }
  return json([]);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const today = new Date();
  const habits = Array.from({ length: 10 }, (_, i) => ({ id: `h${i}`, title: `Habit ${i}`, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: i }));
  const logs = {};
  for (let d = 1; d <= 365; d++) logs[day(new Date(today.getTime() - d * 864e5))] = Object.fromEntries(habits.map(h => [h.id, { status: 'yes', note: '', updatedAt: 1 }]));
  const events = [{ id: 'ev-keep', title: 'Keep me', date: day(today), time: '16:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '' },
    { id: 'ev-gone', title: 'Delete me', date: day(today), time: '17:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '' }];
  await ctx.addInitScript(([me, seed]) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ ...seed, onboarding: { completed: true, skipped: true, startedAt: 1 } }));
    localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
  }, [ME, { habitDefinitions: habits, habitLogs: logs, calendarEvents: events }]);
  await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', fakeRest);
  await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/Transition was aborted/.test(e.message)) errors.push(e.message); });
  page.on('dialog', d => d.accept());
  await page.goto(BASE + 'habits.html');
  // First sign-in on this device: a guest with data is asked to combine; accept it.
  for (let i = 0; i < 20; i++) { const btn = page.locator('dialog[open] button[value=confirm]'); if (await btn.count()) { await btn.first().click(); break; } await page.waitForTimeout(250); }
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).accountSync?.lastSyncedAt, null, { timeout: 20000 });
  const first = log.filter(e => e.method === 'POST' && e.table === 'habit_logs').reduce((s, e) => s + e.rows, 0);
  ok(first >= 3650, 'first sync uploads the whole history once', String(first));
  ok((db.habit_logs || []).length >= 3650, 'the cloud has it all');

  // Another device adds an event the cloud has but this device never saw: it must survive our deletes.
  db.calendar_events.push({ user_id: ME.id, event_id: 'ev-other-device', event_date: day(today), title: 'From my laptop', event_type: 'custom', event_time: '09:00', recurrence: {}, data: { id: 'ev-other-device' } });

  // One habit tap.
  await page.waitForTimeout(1500);
  log = [];
  await page.locator('.habit-status', { hasText: 'Yes' }).first().click();
  const settled = async () => { await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('lassitude')); return s.accountSync?.snapshotHash === undefined || true; }); await page.waitForTimeout(3500); };
  await settled();
  const tapRows = log.filter(e => e.method === 'POST' && e.table === 'habit_logs').reduce((s, e) => s + e.rows, 0);
  const allRows = log.filter(e => e.method === 'POST').reduce((s, e) => s + e.rows, 0);
  ok(tapRows === 1, 'one habit tap uploads exactly 1 habit log row (was the whole year)', `${tapRows} rows`);
  ok(allRows <= 5, 'and only a handful of rows in total', `${allRows} rows: ${JSON.stringify(log.filter(e => e.method === 'POST' && e.rows))}`);
  ok(!log.some(e => e.method === 'GET' && e.table === 'habit_logs'), 'no reading back every habit log to find deletions', JSON.stringify(log.filter(e => e.method === 'GET')));
  const cloudToday = (db.habit_logs || []).find(r => r.habit_id === 'h0' && r.log_date === day(today));
  ok(cloudToday?.status === 'yes', 'the tap reached the cloud', JSON.stringify(cloudToday));

  // Delete an event on this device.
  log = [];
  await page.evaluate(async () => { const { update } = await import('./js/store.js'); update(s => { s.calendarEvents = s.calendarEvents.filter(e => e.id !== 'ev-gone'); }); });
  await settled();
  const ids = (db.calendar_events || []).map(r => r.event_id);
  ok(!ids.includes('ev-gone'), 'the deleted event is gone from the cloud', ids.join(','));
  ok(ids.includes('ev-keep') && ids.includes('ev-other-device'), 'other events, including one from another device, are kept', ids.join(','));
  ok(log.filter(e => e.method === 'DELETE').length <= 2, 'deleted with one request, not one per row', JSON.stringify(log.filter(e => e.method === 'DELETE')));

  // A whole day's logs removed (e.g. "undo"): batched by habit.
  log = [];
  const yesterday = day(new Date(today.getTime() - 864e5));
  await page.evaluate(async key => { const { update } = await import('./js/store.js'); update(s => { delete s.habitLogs[key]; }); }, yesterday);
  await settled();
  ok(!(db.habit_logs || []).some(r => r.log_date === yesterday), 'removing a day of logs removes them in the cloud');
  ok((db.habit_logs || []).some(r => r.log_date === day(new Date(today.getTime() - 2 * 864e5))), 'other days are untouched');

  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
