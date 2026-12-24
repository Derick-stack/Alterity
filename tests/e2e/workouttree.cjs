// The fitness skill tree on Workouts: counts come from saved workouts, sessions and cardio, it
// updates when you log something, and it fits a phone screen.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const day = offset => { const d = new Date(); d.setDate(d.getDate() - offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  await page.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
  const tree = page.locator('#workout-tree [data-skill-tree=Fitness]');
  ok(await tree.count() === 1, 'Workouts shows a fitness skill tree');
  ok(await page.locator('#workout-tree .empty-action').count() === 1, 'new users get a way to start');
  ok((await tree.locator('.skill-count').textContent()).startsWith('0 of'), 'nothing unlocked yet');
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 },
    workoutLogs: Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, title: 'Lift', minutes: 45, date: day(i * 2) })),
    workoutSessions: [3, 2, 1].map((n, i) => ({ id: `s${i}`, title: 'Lift', date: day(n * 3), finishedAt: Date.now() - n * 1e8, durationSeconds: 2700, exercises: [{ id: 'squat', name: 'Squat', unit: 'reps', sets: [{ weight: 60 + i * 5, reps: 5, done: true }] }] })),
    cardioLogs: [{ id: 'c1', type: 'Run', minutes: 25, distanceKm: 4, date: day(1) }] };
  await page.evaluate(s => localStorage.setItem('lassitude', JSON.stringify(s)), seed);
  await page.reload({ waitUntil: 'networkidle' });
  const count = await tree.locator('.skill-count').textContent();
  ok(/^[1-9]\d* of \d+/.test(count), 'counts come from saved training', count);
  ok(await tree.locator('.skill-node[data-branch="Strength"].is-done').count() >= 2, 'weights and a new record light up Strength');
  ok(await tree.locator('.skill-node[data-branch="Steady weeks"][data-step="0"]:not(.is-locked)').count() === 1, 'steady weeks open after 5 workouts');
  await tree.locator('.skill-node[data-branch="Cardio"][data-step="1"]').dispatchEvent('click');
  ok(/Cardio/.test(await tree.locator('.skill-detail').textContent()), 'tapping a step explains it', await tree.locator('.skill-detail').textContent());
  const before = await tree.locator('.skill-node.is-done').count();
  await page.evaluate(() => import('./js/store.js').then(store => store.recordWorkout('Walk', 600)));
  await page.waitForFunction(n => document.querySelectorAll('#workout-tree .skill-node.is-done').length > n, before);
  ok(true, 'logging a workout updates the tree right away');
  const box = await page.locator('#workout-tree svg').boundingBox();
  ok(box && box.width <= 390 && box.width > 250, 'fits a phone screen', JSON.stringify(box));
  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
