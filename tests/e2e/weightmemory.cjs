// The weight box remembers: set 2 starts at the weight used for set 1, the next workout starts at the
// weight used last time, and changing it once sticks (also on the saved routine).
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ROUTINE = { id: 'r-w', title: 'Back day', days: [1], active: true, exercises: [{ id: 'custom-dumbbell-bent-over-rows', name: 'Dumbbell bent-over rows', sets: 3, reps: 12, unit: 'reps', weight: 0, rest: 90, notes: '' }] };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(routine => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutRoutines: [routine], workoutPrefs: { warmUp: false, setRest: 0, exerciseRest: 0, unit: 'kg', unitSet: true } }));
    localStorage.setItem('alterity-folds', JSON.stringify({ 'wk-builder': 'open' }));
  }, ROUTINE);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  const stage = page.locator('#session-stage');
  const box = stage.locator('[data-set-weight]');
  const start = async () => {
    await page.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#routine-select option[value="r-w"]'));
    await page.selectOption('#routine-select', 'r-w');
    await page.evaluate(() => document.querySelector('#start-workout').click());
    await box.waitFor();
  };
  const logSet = async () => { await stage.locator('.set-log-form button[type=submit]').click(); };

  await start();
  ok(await box.inputValue() === '0', 'first time ever: starts at the routine weight (0)');
  await box.fill('20');
  await logSet();
  await box.waitFor();
  ok(await box.inputValue() === '20', 'set 2 keeps the 20 you just used', await box.inputValue());
  await logSet();
  await box.waitFor();
  ok(await box.inputValue() === '20', 'set 3 too');
  await logSet();
  await stage.getByRole('button', { name: 'Finish workout' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).workoutSessions?.length === 1);
  const routine = (await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')))).workoutRoutines.find(item => item.id === 'r-w');
  ok(routine.exercises[0].weight === 20, 'the routine now remembers 20', JSON.stringify(routine.exercises[0]));

  await start();
  ok(await box.inputValue() === '20', 'next workout starts at 20 without retyping', await box.inputValue());
  await box.fill('22.5');
  await logSet();
  await box.waitFor();
  ok(await box.inputValue() === '22.5', 'going heavier sticks for the next set (not last time’s 20)', await box.inputValue());
  await box.fill('17.5');
  await logSet();
  await box.waitFor();
  ok(await box.inputValue() === '17.5', 'and going lighter sticks too');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
