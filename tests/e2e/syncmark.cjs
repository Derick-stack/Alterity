// Sync at scale: a signed-in person opening pages, coming back to the app and leaving it on screen used to download
// their whole account every time. Now one tiny change number is read first, and the account only when it moved.
const { chromium } = require('playwright');
const { day } = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const cloud = require('../fake-database.cjs')(); const { db, rest } = cloud;
const waitFor = async (check, ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await (async () => check())().catch(error => { if (/context was destroyed|navigation/i.test(error.message)) return false; throw error; })) return true; await new Promise(r => setTimeout(r, 150)); } return false; };
// The page may load itself again at any moment to show what arrived: a question asked right then is asked once more.
const steady = async ask => { for (let tries = 0; ; tries += 1) { try { return await ask(); } catch (error) { if (tries >= 6 || !/context was destroyed|navigation/i.test(error.message)) throw error; await new Promise(done => setTimeout(done, 300)); } } };
// A new device loads its page once more to show what arrived: wait until its first sync is over and it has stopped doing that.
const settled = page => page.waitForFunction(() => { const at = JSON.parse(localStorage.getItem('lassitude')).accountSync?.lastSyncedAt; return at && Date.now() - new Date(at) > 1500 && performance.now() > 1500; }, null, { timeout: 30000, polling: 200 });
async function device(browser, seed) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(([me, seed]) => {
    if (!location.host) return;
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: { migratedUserId: me.id, ...(seed ? { snapshotHash: '{}' } : {}) }, ...seed }));
    localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
  }, [ME, seed]);
  await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', rest);
  await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); });
  await page.goto(BASE + 'index.html');
  await settled(page);
  return { ctx, page, errors, saved: pick => steady(() => page.evaluate(pick => { const state = JSON.parse(localStorage.getItem('lassitude')); return new Function('state', `return ${pick}`)(state); }, pick)) };
}
(async () => {
  const browser = await chromium.launch();
  const reads = table => cloud.log.filter(entry => entry.method === 'GET' && entry.table === table).length;
  const phone = await device(browser, { habitDefinitions: [{ id: 'water', title: 'Water', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 0 }], habitLogs: { [day(-1)]: { water: { status: 'yes', note: '', updatedAt: Date.now() - 864e5 } } }, goals: [{ id: 'goals-a', title: 'Read more', done: false, date: day(-1), dueDate: '', target: 0, unit: '', log: [], steps: [] }] });
  ok(await waitFor(() => (db.goals || []).length === 1), 'the phone sends its goal');
  ok((db.sync_marks || []).length === 1, 'the account has a change number', JSON.stringify(db.sync_marks));
  const laptop = await device(browser);
  ok(await laptop.saved('state.goals.length') === 1, 'a new laptop downloads the account once');
  await laptop.page.waitForTimeout(800);
  const before = { goals: reads('goals'), marks: reads('sync_marks') };
  // Open five pages and come back to the tab: nothing changed anywhere, so nothing big is downloaded.
  for (const name of ['habits', 'calendar', 'journal', 'progress', 'index']) { const at = cloud.log.length; await laptop.page.goto(BASE + name + '.html'); await laptop.page.waitForTimeout(900); if (process.env.DEBUG) console.log(name, cloud.log.slice(at).filter(e => e.table === 'goals' || e.method !== 'GET').map(e => `${e.method} ${e.table}${e.rows ? ' ' + e.rows : ''}`).join(', ')); }
  await laptop.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await laptop.page.waitForTimeout(5200);
  await laptop.page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await laptop.page.waitForTimeout(1500);
  ok(reads('sync_marks') > before.marks, 'each page and the return to the tab check the change number', `${before.marks} → ${reads('sync_marks')}`);
  ok(reads('goals') === before.goals, 'but nothing changed, so the account isn’t downloaded again', `${before.goals} → ${reads('goals')}`);
  // A change on the phone moves the number: the laptop's next look takes it.
  await phone.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.goals.unshift({ id: 'goals-b', title: 'Sleep by 10', done: false, date: '2027-01-01', dueDate: '', target: 0, unit: '', log: [], steps: [] }); }); });
  ok(await waitFor(() => (db.goals || []).length === 2), 'the phone sends a new goal');
  await laptop.page.goto(BASE + 'future.html');
  ok(await waitFor(async () => (await laptop.saved('state.goals.length')) === 2), 'the laptop gets it on its next page', String(await laptop.saved('state.goals.length')));
  // A change on the laptop itself still goes up and comes back right.
  await laptop.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.goals[0].title = 'Sleep by 10:30'; }); });
  ok(await waitFor(() => db.goals.some(row => row.data?.title === 'Sleep by 10:30' || row.title === 'Sleep by 10:30')), 'the laptop’s own change is sent');
  await phone.page.goto(BASE + 'future.html');
  ok(await waitFor(async () => /10:30/.test(await phone.saved('JSON.stringify(state.goals)'))), 'and the phone gets it');
  // A database without the change number (schema not run yet): everything still syncs, the old way.
  cloud.marks = false; db.sync_marks = [];
  await phone.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.goals.unshift({ id: 'goals-c', title: 'Walk daily', done: false, date: '2027-01-02', dueDate: '', target: 0, unit: '', log: [], steps: [] }); }); });
  ok(await waitFor(() => (db.goals || []).length === 3), 'without it, changes are still sent');
  await laptop.page.goto(BASE + 'future.html');
  ok(await waitFor(async () => (await laptop.saved('state.goals.length')) === 3), 'and still arrive');
  ok(!phone.errors.length && !laptop.errors.length, 'no page errors', [...phone.errors, ...laptop.errors].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
