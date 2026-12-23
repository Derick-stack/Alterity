// Rest timers in a guided workout: 1:30 between sets, 2:00 between exercises (then on to the next one),
// both adjustable, and timed intervals keep their own short rest.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ROUTINE = {
  id: 'r-test', title: 'Back day', days: [1], active: true,
  exercises: [
    { id: 'custom-dumbbell-reverse-fly', name: 'Dumbbell reverse fly', sets: 2, reps: 12, unit: 'reps', weight: 0, rest: 45, notes: '' },
    { id: 'custom-wall-sit', name: 'Wall sit', sets: 2, reps: 30, unit: 'seconds', weight: 0, rest: 20, notes: '' },
    { id: 'custom-towel-curls', name: 'Towel curls', sets: 1, reps: 10, unit: 'reps', weight: 0, rest: 60, notes: '' }
  ]
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(routine => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutRoutines: [routine], workoutPrefs: { warmUp: false } }));
    localStorage.setItem('alterity-folds', JSON.stringify({ 'wk-builder': 'open' }));
  }, ROUTINE);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'workouts.html');
  await page.waitForFunction(() => document.querySelector('#routine-select option[value="r-test"]'));
  await page.selectOption('#routine-select', 'r-test');
  ok(await page.locator('#routine-exercises li').nth(0).locator('[data-rest-field]').isHidden(), 'rep exercises don’t show a per-exercise rest box');
  ok(await page.locator('#routine-exercises li').nth(1).locator('[data-rest-field]').isVisible(), 'timed intervals keep theirs');
  await page.evaluate(() => document.querySelector('#start-workout').click());
  const stage = page.locator('#session-stage');
  await stage.locator('.set-log-form').waitFor();
  ok(await stage.locator('[data-rest-pref="setRest"]').inputValue() === '90' && await stage.locator('[data-rest-pref="exerciseRest"]').inputValue() === '120', 'defaults: 1:30 between sets, 2:00 between exercises');
  ok(/1:30/.test(await stage.locator('[data-rest-pref="setRest"] option:checked').textContent()), 'shown as 1:30');

  await stage.locator('.set-log-form button[type=submit]').click();
  ok(/Rest between sets/.test(await stage.textContent()) && /^1:(30|29)$/.test(await stage.locator('.time').textContent()), 'after a set: 1:30 rest (not the routine’s old 45 s)', await stage.locator('.time').textContent());
  await stage.locator('[data-skip-rest]').click();
  await stage.locator('.set-log-form button[type=submit]').click();
  ok(/Rest before the next exercise/.test(await stage.textContent()) && /^(2:00|1:59)$/.test(await stage.locator('.time').textContent()), 'after the last set: 2:00 rest before the next exercise');
  ok(/Up next: Wall sit/.test(await stage.locator('[data-rest-next]').textContent()), 'it says what’s next');
  await stage.locator('[data-skip-rest]', { hasText: 'Start next exercise' }).click();
  ok(/Exercise 2 of 3/.test(await stage.textContent()) && /Wall sit/.test(await stage.locator('h3').textContent()), 'then moves straight on to the next exercise');

  await stage.locator('.set-log-form button[type=submit]').click();
  ok(/^0:(20|19)$/.test(await stage.locator('.time').textContent()), 'a timed interval keeps its own 20 s rest', await stage.locator('.time').textContent());
  await stage.locator('[data-skip-rest]').click();

  await stage.locator('[data-rest-pref="exerciseRest"]').selectOption('180');
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).workoutPrefs.exerciseRest) === 180, 'rest between exercises can be changed and is saved');
  await stage.locator('.set-log-form button[type=submit]').click();
  ok(/^(3:00|2:59)$/.test(await stage.locator('.time').textContent()), 'and the new length is used');
  await stage.locator('[data-skip-rest]').click();
  await stage.locator('.set-log-form button[type=submit]').click();
  ok(await stage.locator('.time').count() === 0 && /Finish workout/.test(await stage.textContent()), 'no rest after the very last exercise');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
