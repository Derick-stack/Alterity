// Momentum over streaks on Habits: a charge bar that cools instead of resetting, floor reps,
// the stalled-habit check-in, the all-habits trend, and a habit linked to a Future goal.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = offset => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const habitLogs = {};
  // "Run": ten days of yes, then yesterday missed. "Read": done long ago, nothing for 9 days.
  for (let offset = 11; offset >= 2; offset -= 1) habitLogs[key(offset)] = { run: { status: 'yes', note: '', updatedAt: 1 } };
  for (let offset = 20; offset >= 10; offset -= 1) (habitLogs[key(offset)] ??= {}).read = { status: 'yes', note: '', updatedAt: 1 };
  const seed = {
    onboarding: { completed: true, skipped: true, startedAt: 1 },
    habitDefinitions: [
      { id: 'run', title: 'Run', schedule: { type: 'daily', days: [], target: 3, floor: 'Walk 10 minutes', goal: 'goals-5k' }, archived: false, order: 0 },
      { id: 'read', title: 'Read', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 1 }
    ],
    habitLogs,
    goals: [{ id: 'goals-5k', title: 'Run a 5K', done: false, date: key(30), dueDate: '' }]
  };
  await ctx.addInitScript(seed => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(seed)); }, seed);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'habits.html', { waitUntil: 'networkidle' });

  const run = page.locator('#habit-list li').filter({ has: page.getByRole('heading', { name: 'Run' }) });
  const meter = run.getByRole('meter');
  const before = Number(await meter.getAttribute('aria-valuenow'));
  ok(before > 50 && before < 100, 'a missed day cooled Run but kept most of its momentum', String(before));
  ok(/Moves: Run a 5K/.test(await run.innerText()), 'Run shows its linked goal');
  ok(/Floor rep: Walk 10 minutes/.test(await run.innerText()), 'Run shows its floor rep');

  await run.getByRole('button', { name: 'Floor rep' }).click();
  ok(await run.getByRole('button', { name: 'Floor rep' }).getAttribute('aria-pressed') === 'true', 'Floor rep is marked as today’s log');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const today = key(0);
  ok(state.habitLogs[today]?.run?.status === 'yes' && state.floorLogs[today]?.run === true, 'floor rep saves as done plus a floor mark', JSON.stringify(state.floorLogs));
  const after = Number(await run.getByRole('meter').getAttribute('aria-valuenow'));
  ok(after > before, 'a floor rep adds a little momentum', `${before} → ${after}`);
  await run.getByRole('button', { name: 'Yes', exact: true }).click();
  const full = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  ok(!full.floorLogs[today]?.run, 'a full Yes replaces the floor mark');

  // The stalled habit gets one question.
  const audit = page.locator('#habit-audit');
  ok(/“Read” has stalled/.test(await audit.innerText()), 'stalled habit gets a check-in', await audit.innerText());
  await audit.getByRole('button', { name: 'It\'s too big' }).click();
  ok(await page.locator('#habit-title').inputValue() === 'Read', 'Too big opens the habit for editing');
  ok(await page.evaluate(() => document.activeElement.id) === 'habit-floor', 'and focuses the floor rep field');
  await page.locator('#habit-floor').fill('Read 1 page');
  await page.locator('#habit-goal').selectOption({ label: 'Run a 5K' });
  await page.locator('#habit-save').click();
  const edited = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).habitDefinitions.find(h => h.id === 'read'));
  ok(edited.schedule.floor === 'Read 1 page' && edited.schedule.goal === 'goals-5k', 'floor rep and goal save on the habit', JSON.stringify(edited.schedule));
  ok((await audit.innerText()).trim() === '', 'check-in is snoozed after answering');

  // Trend across all habits.
  ok(await page.locator('#momentum-grid [role="img"]').count() >= 70, 'twelve-week grid is drawn');
  ok(await page.locator('#momentum-chart svg[role="img"]').count() === 1, '14-day average line is drawn');
  ok(/14-day average: \d+%/.test(await page.locator('#momentum-summary').innerText()), 'trend summary has a number', await page.locator('#momentum-summary').innerText());

  // Future page shows which habits move the goal.
  await page.goto(BASE + 'future.html', { waitUntil: 'networkidle' });
  const goalRow = page.locator('#goalList li').first();
  ok(/Moved by Run \(momentum \d+\), Read \(momentum \d+\)/.test(await goalRow.innerText()), 'goal lists the habits that move it', await goalRow.innerText());

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
