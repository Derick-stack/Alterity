// Sync for someone who's used the app a long time: a history longer than one database page comes back whole,
// lists keep their order on every device, and nothing "changed" when nothing did.
const { chromium } = require('playwright');
const { day } = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const { db, rest } = require('../fake-database.cjs')();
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
  const habits = ['water', 'scripture', 'workout', 'focus', 'pages'];
  const habitLogs = Object.fromEntries(Array.from({ length: 260 }, (_, back) => [day(-back), Object.fromEntries(habits.map(id => [id, { status: 'yes', note: '', updatedAt: Date.now() - back * 864e5 }]))]));
  const lift = back => ({ id: `s-${String.fromCharCode(97 + (back * 5) % 26)}${back}`, title: `Lift ${back}`, date: day(-back), startedAt: Date.now() - back * 864e5 - 9e5, finishedAt: Date.now() - back * 864e5, durationSeconds: 900, volume: 100, prs: [], exercises: [] });
  const goals = ['Read more', 'Ace chemistry', 'Learn verbs', 'Bench 135'].map((title, index) => ({ id: `goals-${'zmca'[index]}`, title, done: false, date: day(-1), dueDate: '', target: 0, unit: '', log: [], steps: [] }));
  const phone = await device(browser, { habitDefinitions: habits.map((id, order) => ({ id, title: id, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order })), habitLogs, workoutSessions: [1, 2, 3, 4, 5, 6].map(lift), goals });
  ok(await waitFor(() => (db.habit_logs || []).length === 1300 && (db.goals || []).length === 4), 'the phone sends 260 days of habits', String((db.habit_logs || []).length));

  const laptop = await device(browser);
  const checks = 'Object.values(state.habitLogs).flatMap(day => Object.keys(day)).length';
  ok(await laptop.saved(checks) === 1300, 'a new laptop gets all 1,300 check-offs, not just the first 1,000', String(await laptop.saved(checks)));
  ok(await phone.saved(checks) === 1300, 'and the phone still has them', String(await phone.saved(checks)));
  const order = await laptop.saved('state.workoutSessions.map(item => item.title).join()');
  ok(order === [1, 2, 3, 4, 5, 6].map(back => `Lift ${back}`).join(), 'workouts arrive newest first, so “last time” is really the last time', order);
  const listed = await laptop.saved('state.goals.map(item => item.title).join()');
  ok(listed === goals.map(goal => goal.title).join(), 'goals keep the order you added them in', listed);
  ok(!(await laptop.saved('JSON.stringify([state.goals, state.workoutSessions]).includes("place")')), 'without leaving anything extra on them');

  // An older reminder server takes anything that repeats for weekly: it's told a yearly event doesn't, so it can only
  // ring on the day itself. The event keeps its own repeat, and arrives with it.
  await laptop.page.evaluate(async () => { const { update } = await import('./js/store.js'); const event = (id, title, frequency) => ({ id, title, date: '2027-05-03', time: '', type: 'custom', recurrence: { frequency, interval: 1, days: [], until: '' }, reminder: true, remindedFor: '' }); update(state => { state.calendarEvents.push(event('ev-year', 'Mom’s birthday', 'yearly'), event('ev-week', 'Choir', 'weekly')); }); });
  ok(await waitFor(() => (db.calendar_events || []).length === 2), 'two repeating events are sent');
  const [yearly, weekly] = ['ev-year', 'ev-week'].map(id => db.calendar_events.find(row => row.event_id === id));
  ok(yearly?.recurrence.frequency === 'none' && yearly.data.recurrence.frequency === 'yearly' && weekly?.recurrence.frequency === 'weekly', 'an older reminder server can’t mistake every year for every week', JSON.stringify([yearly?.recurrence, yearly?.data?.recurrence, weekly?.recurrence]));
  const tablet = await device(browser);
  ok(await tablet.saved("state.calendarEvents.find(event => event.id === 'ev-year')?.recurrence.frequency") === 'yearly', 'and another device still gets a yearly event');
  await tablet.ctx.close();

  // One change on the laptop, then coming back to the tab: nothing else changed, so nothing should happen.
  await laptop.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.goals.unshift({ id: 'goals-new', title: 'Sleep by 10', done: false, date: '2027-01-01', dueDate: '', target: 0, unit: '', log: [], steps: [] }); state.studyNotes.push({ id: 'n1', title: 'Moles', body: 'Mole = a lot', notebook: 'General', updatedAt: Date.now(), createdAt: Date.now() }); }); });
  ok(await waitFor(() => (db.goals || []).length === 5), 'a new goal is sent');
  await laptop.page.waitForTimeout(5300);
  let reloaded = false; laptop.page.on('load', () => { reloaded = true; });
  await laptop.page.evaluate(() => { const box = document.createElement('input'); document.body.append(box); box.focus(); document.dispatchEvent(new Event('visibilitychange')); });
  await laptop.page.waitForTimeout(2500);
  const toasts = (await laptop.page.locator('.toast').allTextContents()).join(' ');
  ok(!reloaded && !/other device/.test(toasts), 'coming back to the tab after your own change says nothing about another device', toasts);
  ok((await laptop.saved('state.goals.map(item => item.title).join()')).startsWith('Sleep by 10,Read more'), 'and your order stays put', await laptop.saved('state.goals.map(item => item.title).join()'));

  // Undoing a check-off on an old day reaches the cloud even past the first page.
  await laptop.page.evaluate(async key => { const { update } = await import('./js/store.js'); update(state => { delete state.habitLogs[key].pages; }); }, day(-250));
  ok(await waitFor(() => (db.habit_logs || []).length === 1299), 'removing an old check-off removes it from the cloud too', String((db.habit_logs || []).length));
  // The phone has been open all along and hasn't heard about the laptop's changes. Its next save sends its own
  // change only: it mustn't put back what the laptop deleted, or undo what the laptop edited.
  await laptop.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.workoutSessions = state.workoutSessions.filter(item => item.title !== 'Lift 6'); state.goals.find(goal => goal.title === 'Ace chemistry').dueDate = '2027-05-01'; state.name = 'Derick'; }); });
  ok(await waitFor(() => db.workout_sessions.length === 5 && db.goals.some(row => row.data.dueDate === '2027-05-01')), 'the laptop deletes a workout and dates a goal');
  const phoneRequests = []; phone.page.on('request', req => { if (/rest\/v1/.test(req.url()) && req.method() === 'POST') phoneRequests.push(new URL(req.url()).pathname.split('/').pop()); });
  await phone.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.goals.push({ id: 'goals-phone', title: 'From the phone', done: false, date: '2027-01-02', dueDate: '', target: 0, unit: '', log: [], steps: [] }); }); });
  ok(await waitFor(() => db.goals.some(row => row.entry_id === 'goals-phone')), 'the phone, still showing the old list, adds a goal');
  await phone.page.waitForTimeout(1500);
  ok(db.workout_sessions.length === 5, 'what the laptop deleted stays deleted', String(db.workout_sessions.length));
  ok(db.goals.find(row => row.title === 'Ace chemistry')?.data.dueDate === '2027-05-01' && db.profiles[0].display_name === 'Derick', 'and what it edited stays edited', JSON.stringify([db.goals.find(row => row.title === 'Ace chemistry')?.data.dueDate, db.profiles[0].display_name]));
  ok(!phoneRequests.includes('habit_logs') && phoneRequests.includes('goals'), 'only what changed is sent', phoneRequests.join());
  ok(!phone.errors.length && !laptop.errors.length, 'no page errors', [...phone.errors, ...laptop.errors].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
