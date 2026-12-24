// Workout time is the real time from Start to Finish (warm-up, sets and rests all count), never an
// estimate from sets and rest, and it is shown only when the workout ends.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutPrefs: { equipment: 'bodyweight', unit: 'lb' } })); });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/Transition was aborted/.test(error.message)) errors.push(error.message); });
  await page.clock.install();
  await page.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
  const before = await page.locator('main').innerText();
  ok(!/about \d+ min|~\d+ min|\d+ minutes per session/i.test(before), 'no estimated workout times on the page', (before.match(/.{0,30}(about \d+ min|~\d+ min).{0,20}/i) || [''])[0]);
  await page.click('text=Start today’s workout');
  ok(await page.isVisible('text=Warm up for 2 minutes'), 'warm-up starts the clock');
  await page.clock.runFor(3 * 60_000); // 3 minutes warming up
  await page.click('text=Skip warm-up');
  const during = await page.locator('#active-workout').innerText();
  ok(!/\d+ min(?!ute)|elapsed/i.test(during.replace(/Warm up for 2 minutes|\d+-minute/g, '')), 'no running total while you train', during.slice(0, 200));
  for (let guard = 0; guard < 60; guard += 1) {
    if (await page.isVisible('[data-skip-rest]')) { await page.clock.runFor(90_000); if (await page.isVisible('[data-skip-rest]')) await page.click('[data-skip-rest]'); continue; }
    if (await page.isVisible('.set-log-form button')) { await page.clock.runFor(40_000); await page.click('.set-log-form button'); continue; }
    if (await page.isVisible('text=Finish workout')) { await page.click('text=Finish workout'); break; }
    if (await page.isVisible('text=Next exercise')) { await page.click('text=Next exercise'); continue; }
  }
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const session = state.workoutSessions[0];
  const real = Math.round((session.finishedAt - session.startedAt) / 1000);
  ok(session && session.durationSeconds === real && real > 5 * 60, 'saved time is the real Start-to-Finish time, warm-up and rests included', `${session?.durationSeconds} vs ${real}`);
  const shown = await page.locator('[data-workout-time]').innerText();
  const m = Math.floor(real / 60); const sec = real % 60;
  ok(shown.startsWith(sec ? `${m} min ${sec} s` : `${m} min`), 'the end screen shows the exact time', shown);
  ok(state.workoutLogs[0].minutes === Math.max(1, Math.round(real / 60)), 'history logs the real minutes');
  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
