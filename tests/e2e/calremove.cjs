// Calendar: a workout logged by mistake can be deleted (with Undo), and a planned workout can be
// skipped for one day or taken off that weekday, without deleting the routine.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const today = new Date();
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 },
    workoutLogs: [{ id: 'log-1', title: 'LEGS A + ABS', minutes: 40, date: key(today) }],
    workoutSessions: [{ id: 'log-1', title: 'LEGS A + ABS', date: key(today), startedAt: 1, finishedAt: 2, durationSeconds: 2400, volume: 0, prs: [], exercises: [] }],
    workoutRoutines: [{ id: 'r1', title: 'Shoulders', days: [today.getDay()], active: true, exercises: [{ id: 'push-up', sets: 3, reps: 10, unit: 'reps', rest: 60 }] }] };
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, seed);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(BASE + 'calendar.html', { waitUntil: 'networkidle' });
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const row = text => page.locator('.agenda-item', { hasText: text });
  ok(await row('Completed workout').locator('[data-remove-workout=log]').count() === 1, 'a completed workout has a delete button');
  ok(await row('Planned workout').locator('[data-remove-workout=planned]').count() === 1, 'a planned workout has a remove button');

  await row('Completed workout').locator('[data-remove-workout=log]').click();
  await page.click('dialog button[value=confirm]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).workoutLogs.length === 0);
  let s = await state();
  ok(s.workoutLogs.length === 0 && s.workoutSessions.length === 0 && await row('Completed workout').count() === 0, 'deleting removes it from history and the calendar');
  await page.click('.toast button:has-text("Undo")');
  s = await state();
  ok(s.workoutLogs.length === 1 && s.workoutSessions.length === 1 && await row('Completed workout').count() === 1, 'Undo brings it back');

  await row('Planned workout').locator('[data-remove-workout=planned]').click();
  await page.click('dialog button[value=once]');
  s = await state();
  ok(s.workoutRoutines[0].skip?.includes(key(today)) && s.workoutRoutines[0].days.includes(today.getDay()) && await row('Planned workout').count() === 0, 'Skip this day only: gone today, still in the weekly plan');
  const next = new Date(today); next.setDate(next.getDate() + 7);
  await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(!/Shoulders/.test(await page.locator('body').innerText()), 'a skipped workout doesn’t show on Today');

  await page.evaluate(k => { const st = JSON.parse(localStorage.getItem('lassitude')); st.workoutRoutines[0].skip = []; localStorage.setItem('lassitude', JSON.stringify(st)); }, key(today));
  await page.goto(BASE + 'calendar.html', { waitUntil: 'networkidle' });
  await row('Planned workout').locator('[data-remove-workout=planned]').click();
  await page.click('dialog button[value=always]');
  s = await state();
  ok(s.workoutRoutines.length === 1 && !s.workoutRoutines[0].days.includes(today.getDay()), 'Remove from every weekday: off that day, routine kept');
  await page.click('.toast button:has-text("Undo")');
  s = await state();
  ok(s.workoutRoutines[0].days.includes(today.getDay()) && s.workoutRoutines[0].active !== false, 'Undo puts it back on the plan');
  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
