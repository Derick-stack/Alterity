// One score: the Daily Three streak. Today, Progress and Meridian all give the same number, habits say how
// the week went in plain words, and XP, levels and skill trees wait in one closed section on Progress.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 260))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const NOW = new Date(2027, 0, 5, 16, 0, 0); // a Tuesday, 4 pm
const key = back => { const d = new Date(2027, 0, 5 - back, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Full days made the way people make them: a devotional, a workout and a focus session, no habits touched.
const activity = offsets => ({
  devotionalRead: Object.fromEntries(offsets.map(back => [key(back), true])),
  workoutLogs: offsets.map(back => ({ id: `w${back}`, title: 'Run', minutes: 20, date: key(back) })),
  focusSessions: offsets.map(back => ({ id: `f${back}`, type: 'focus', date: key(back), focusMinutes: 25, durationSeconds: 1500, startedAt: 1, finishedAt: 2 })),
  dailyDone: Object.fromEntries(offsets.map(back => [key(back), true]))
});
const base = { name: 'Sam', xp: 260, onboarding: { completed: true, skipped: true, startedAt: 1 } };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async state => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify({ ...base, ...state }));
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.clock.setFixedTime(NOW);
    return { ctx, page };
  };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForTimeout(800); };
  const main = page => page.locator('main').innerText();

  { // Four full days in a row.
    const { ctx, page } = await open(activity([0, 1, 2, 3]));
    await go(page, 'index.html');
    const today = await main(page);
    ok(/4 full days in a row/.test(today), 'Today shows the streak', await page.locator('[data-today-foot]').innerText());
    ok(!/Streak\s*0|\bXP\b|\bLevel\b|Days active/i.test(today), 'and nothing that disagrees with it', (today.match(/.{0,30}(Streak\s*0|\bXP\b|\bLevel\b|Days active).{0,30}/i) || [])[0]);
    ok(!(await page.locator('#comeback').isVisible()), 'no “nothing yesterday” line after a full day');
    await go(page, 'progress.html');
    const hero = await page.locator('main .hero').innerText();
    ok(/4\s*full days in a row/i.test(hero) && /4\s*active days/i.test(hero), 'Progress says the same, and counts every active day', hero);
    ok(/Earned\s*3 full days in a row/.test(await page.locator('#badges').innerText()), 'so does the badge', await page.locator('#badges').innerText());
    const more = page.locator('#levels');
    ok(await more.count() === 1 && !(await more.evaluate(box => box.open)), 'levels and skill trees are closed until you want them', await more.count());
    ok(!/\bXP\b|Skill tree/i.test(await main(page).then(text => text.replace(/Levels and skill trees/i, ''))), 'and don’t show anywhere else on Progress');
    await more.locator('summary').click(); await page.waitForTimeout(400);
    const levels = await more.innerText();
    ok(/XP\s*260/.test(levels) && /Level\s*3/.test(levels) && await more.locator('.skill-map').count() === 1, 'opening it shows XP, your level and a tree', levels);
    await more.getByRole('tab', { name: /^Focus/ }).click(); await page.waitForTimeout(200);
    ok(await more.locator('[data-skill-tree=Focus]').count() === 1 && await more.getByRole('tab', { name: /^Focus/ }).getAttribute('aria-selected') === 'true', 'with a tab for each tree');
    await ctx.close();
  }
  { // The same answer from Meridian.
    const { ctx, page } = await open(activity([0, 1, 2, 3]));
    await go(page, 'index.html#nadir');
    await page.fill('#chatInput', 'how am I doing'); await page.click('[data-nadir-form] button[type=submit]'); await page.waitForTimeout(1500);
    const reply = await page.locator('[data-nadir-log]').innerText();
    ok(/4 full days in a row/.test(reply) && !/Best streak/.test(reply), 'Meridian gives the same streak', reply);
    await ctx.close();
  }
  { // Not finished yet today, and yesterday was full.
    const { ctx, page } = await open(activity([1, 2, 3]));
    await go(page, 'index.html');
    ok(/Full-day streak: 3/.test(await main(page)) && !(await page.locator('#comeback').isVisible()), 'an unfinished today keeps the streak, with no guilt', await page.locator('[data-today-foot]').innerText());
    await ctx.close();
  }
  { // One of the three done yesterday is still something.
    const { ctx, page } = await open({ workoutLogs: [{ id: 'w1', title: 'Run', minutes: 20, date: key(1) }, { id: 'w4', title: 'Run', minutes: 20, date: key(4) }] });
    await go(page, 'index.html');
    ok(!(await page.locator('#comeback').isVisible()), 'a day with one thing done isn’t called a miss');
    await ctx.close();
  }
  { // A day with nothing at all.
    const { ctx, page } = await open(activity([2, 3]));
    await go(page, 'index.html');
    ok(await page.locator('#comeback').isVisible() && !/momentum/i.test(await page.locator('#comeback').innerText()), 'a day with nothing gets one kind line', await page.locator('#comeback').innerText().catch(() => 'missing'));
    await page.locator('.today-item[data-area=faith] .today-check').click(); await page.waitForTimeout(300);
    ok(!(await page.locator('#comeback').isVisible()), 'which goes once anything is done');
    await ctx.close();
  }
  { // Habits: plain words, no scoreboard.
    const logs = {};
    [0, 1, 2, 4, 5, 6, 7, 8].forEach(back => { logs[key(back)] = { run: { status: 'yes', note: '', updatedAt: 1 } }; });
    logs[key(3)] = { run: { status: 'no', note: '', updatedAt: 1 } };
    const { ctx, page } = await open({ habitLogs: logs, habitDefinitions: [{ id: 'run', title: 'Run', schedule: { type: 'daily', days: [], target: 3, floor: 'Walk 10 minutes', goal: 'g1' }, archived: false, order: 0 }], goals: [{ id: 'g1', title: 'Run a 5K', done: false, date: key(30), dueDate: '' }] });
    await go(page, 'habits.html');
    const row = page.locator('#habit-list li').first();
    ok(/6 of the last 7 days/.test(await row.innerText()) && /8 done/.test(await row.innerText()), 'a habit says how the week went', await row.innerText());
    ok(await row.locator('.habit-week [data-day]').count() === 7 && await row.locator('.habit-week [data-status=yes]').count() === 6, 'with a dot for each day', `${await row.locator('.habit-week [data-status=yes]').count()} filled`);
    ok(!/chain|momentum|freeze|\bXP\b/i.test(await main(page)), 'no chains, momentum or freezes to keep track of', ((await main(page)).match(/.{0,40}(chain|momentum|freeze|\bXP\b).{0,30}/i) || [])[0]);
    await row.getByRole('button', { name: 'Skip', exact: true }).click(); await page.waitForTimeout(300);
    ok(/5 of the last 6 days/.test(await row.innerText()), 'a skipped day doesn’t count against you', await row.innerText());
    await go(page, 'future.html');
    ok(/Moved by Run \(5 of the last 6 days\)/.test(await page.locator('#goalList').innerText()), 'Goals says it the same way', await page.locator('#goalList').innerText());
    await ctx.close();
  }
  { // The trees live in one place now.
    const { ctx, page } = await open(activity([0, 1, 2, 3]));
    for (const path of ['workouts.html', 'focus.html', 'focus.html#study']) {
      await go(page, path);
      ok(!(await page.locator('.skill-map').count()) && !/skill tree/i.test(await main(page)), `${path} has no skill tree of its own`);
    }
    await go(page, 'progress.html#levels'); await page.waitForTimeout(400);
    ok(await page.locator('#levels').evaluate(box => box.open), 'a link to the levels opens them');
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
