// Nothing you've started gets lost: Start takes you to the workout, and a running focus timer or a
// half-finished workout is still there after you open another page, reload, or close the app.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).slice(0, 260))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const NOW = new Date(2027, 0, 5, 16, 0, 0); // a Tuesday, 4 pm
const at = minutes => new Date(NOW.getTime() + minutes * 60000);
const plan = { id: 'r1', title: 'Push day', days: [0, 1, 2, 3, 4, 5, 6], active: true, exercises: [{ id: 'push-up', name: 'Push-up', sets: 3, reps: 10, unit: 'reps', rest: 60, notes: '' }, { id: 'plank', name: 'Plank', sets: 2, reps: 30, unit: 'seconds', rest: 30, notes: '' }] };
const seed = (extra = {}) => ({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: NOW.getTime() - 30 * 864e5 }, workoutRoutines: [plan], ...extra });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (state = seed(), options = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', ...options });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.clock.setFixedTime(NOW);
    return { ctx, page };
  };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForTimeout(900); };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const workout = page => page.evaluate(() => { const box = document.querySelector('#active-workout'); const b = box.getBoundingClientRect(); return { open: !box.hidden, onScreen: !box.hidden && b.top > 0 && b.top < innerHeight * 0.6, top: Math.round(b.top), text: box.hidden ? '' : box.innerText.replace(/\s+/g, ' ') }; });
  const press = (page, name) => page.locator('#active-workout button', { hasText: name }).first().click();
  const timer = page => page.evaluate(() => ({ time: document.querySelector('#time').textContent, button: document.querySelector('#start').textContent }));

  // ---- Starting a workout takes you to it (with normal motion, which is what most phones use) ----
  {
    const { ctx, page } = await open(seed({ workoutRoutines: [] }));
    await go(page, 'workouts.html');
    await page.getByRole('button', { name: 'Start today’s workout' }).first().click();
    await page.waitForTimeout(1200);
    const quick = await workout(page);
    ok(quick.onScreen, '“Start today’s workout” brings the workout onto the screen', JSON.stringify(quick));
    await ctx.close();
  }
  {
    const { ctx, page } = await open();
    await go(page, 'workouts.html');
    await page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click();
    await page.waitForTimeout(1200);
    const planned = await workout(page);
    ok(planned.onScreen && /Push day/.test(planned.text), 'Start in the week table does too', JSON.stringify(planned));

    // ---- Leave halfway and come back ----
    await press(page, 'Skip warm-up'); await page.waitForTimeout(200);
    for (let set = 0; set < 2; set += 1) { await press(page, 'Log set'); await page.waitForTimeout(200); if (set === 0) { await press(page, 'Skip rest'); await page.waitForTimeout(200); } }
    await go(page, 'index.html');
    const pill = page.locator('.run-pill');
    ok(await pill.isVisible() && /Workout/.test(await pill.innerText()) && /workouts\.html/.test(await pill.getAttribute('href')), 'other pages show the workout in progress, with a way back', await pill.count() ? await pill.innerText() : 'nothing');
    await page.clock.setFixedTime(at(3)); // the rest ran out while on Today
    await pill.click().catch(() => {}); await page.waitForTimeout(1200);
    const back = await workout(page);
    ok(back.onScreen && /Set 3 of 3/.test(back.text), 'the workout is still there, on the next set', JSON.stringify(back));
    await page.reload(); await page.waitForTimeout(900);
    ok(/Set 3 of 3/.test((await workout(page)).text), 'and after a reload', (await workout(page)).text);

    // ---- Finishing saves every set, once ----
    await press(page, 'Log set'); await page.waitForTimeout(200);
    await press(page, 'Start next exercise'); await page.waitForTimeout(200);
    for (let set = 0; set < 2; set += 1) { await press(page, 'Log set'); await page.waitForTimeout(200); if (set === 0) { await press(page, 'Skip rest'); await page.waitForTimeout(200); } }
    await page.clock.setFixedTime(at(20));
    await press(page, 'Finish workout'); await page.waitForTimeout(500);
    const saved = await data(page);
    const sets = saved.workoutSessions[0]?.exercises.map(item => item.sets.length).join();
    ok(saved.workoutSessions.length === 1 && saved.workoutLogs.length === 1 && sets === '3,2', 'finishing saves every set from before and after, once', `${saved.workoutSessions.length} sessions, sets ${sets}`);
    ok(saved.workoutSessions[0].durationSeconds === 20 * 60, 'and the real time', saved.workoutSessions[0].durationSeconds);
    await page.reload(); await page.waitForTimeout(900);
    ok(!(await workout(page)).open && (await data(page)).workoutSessions.length === 1, 'a finished workout doesn’t come back');
    await ctx.close();
  }
  {
    const { ctx, page } = await open();
    await go(page, 'workouts.html');
    await page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click(); await page.waitForTimeout(1000);
    const end = await page.locator('#cancel-workout').boundingBox(); // press and hold
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(300);
    ok(!(await workout(page)).open, 'holding End session ends it');
    await go(page, 'index.html');
    ok(!(await page.locator('.run-pill').count()), 'ending a workout clears it everywhere');
    await ctx.close();
  }
  const hold = async (page, selector) => { await page.locator(selector).scrollIntoViewIfNeeded(); const box = await page.locator(selector).boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); await page.waitForTimeout(400); };
  const begin = async page => { await page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click(); await page.waitForTimeout(1000); };
  const logOne = async page => { await press(page, 'Skip warm-up'); await page.waitForTimeout(200); await press(page, 'Log set'); await page.waitForTimeout(200); };
  { // Stopping early keeps what you did, and you can still say no.
    const { ctx, page } = await open();
    await go(page, 'workouts.html'); await begin(page); await logOne(page);
    await hold(page, '#cancel-workout');
    let saved = await data(page);
    ok(saved.workoutSessions.length === 1 && saved.workoutSessions[0].exercises[0].sets.length === 1 && !(await workout(page)).open, 'ending early saves the sets you logged', `${saved.workoutSessions.length} sessions`);
    const summary = page.locator('#session-summary');
    ok(await summary.isVisible() && /1 of 5 sets/.test(await summary.innerText()), 'and says how much of it you did', await summary.isVisible() ? await summary.innerText() : 'hidden');
    await summary.getByRole('button', { name: 'Delete this workout' }).click().catch(() => {}); await page.waitForTimeout(300);
    saved = await data(page);
    ok(!saved.workoutSessions.length && !saved.workoutLogs.length && !(await summary.isVisible()), 'which you can delete right there', `${saved.workoutSessions.length} sessions, ${saved.workoutLogs.length} logs`);
    await page.locator('#toast-region button', { hasText: 'Undo' }).last().click().catch(() => {}); await page.waitForTimeout(200);
    ok((await data(page)).workoutSessions.length === 1 && (await data(page)).workoutLogs.length === 1, 'and undo');
    await ctx.close();
  }
  { // A new workout never overwrites one that's still waiting to be saved.
    const { ctx, page } = await open();
    await go(page, 'workouts.html'); await begin(page); await logOne(page);
    await page.clock.setFixedTime(at(5)); await go(page, 'index.html');
    await page.clock.setFixedTime(at(26 * 60)); await go(page, 'workouts.html');
    await begin(page);
    const ask = page.locator('dialog[open]');
    ok(await ask.isVisible() && /Push day/.test(await ask.innerText()), 'starting over an unfinished workout asks first', await ask.count() ? await ask.innerText() : 'no question');
    await ask.getByRole('button', { name: 'Save it and start' }).click().catch(() => {}); await page.waitForTimeout(1000);
    const saved = await data(page);
    ok(saved.workoutSessions.length === 1 && saved.workoutSessions[0].date === '2027-01-05' && saved.workoutSessions[0].durationSeconds === 5 * 60, 'and saves it with its own day and time', JSON.stringify(saved.workoutSessions.map(item => [item.date, item.durationSeconds])));
    ok((await workout(page)).onScreen, 'then the new one starts, on screen', JSON.stringify(await workout(page)));
    await ctx.close();
  }
  { // Someone else's profile, or a wiped device, starts clean.
    const { ctx, page } = await open();
    await go(page, 'workouts.html'); await begin(page); await logOne(page);
    await go(page, 'focus.html'); await page.click('#start'); await page.waitForTimeout(300);
    const runs = () => page.evaluate(() => ['alterity-focus-run', 'alterity-workout-run'].map(key => Boolean(localStorage.getItem(key))).join());
    ok(await runs() === 'true,true', 'a timer and a workout can both be going', await runs());
    await page.evaluate(async () => { const extras = await import('/js/extras.js'); extras.switchProfile(extras.addProfile('Sis')); }); await page.waitForTimeout(1500);
    await go(page, 'index.html');
    ok(!(await page.locator('.run-pill').count()), 'another profile doesn’t see them', `${await page.locator('.run-pill').count()} pills`);
    await page.evaluate(async () => { const extras = await import('/js/extras.js'); extras.switchProfile('main'); }); await page.waitForTimeout(1500);
    await go(page, 'index.html');
    ok(await page.locator('.run-pill').count() === 2, 'and they’re back with yours', `${await page.locator('.run-pill').count()} pills`);
    await page.evaluate(async () => { const store = await import('/js/store.js'); store.clearData(); });
    ok(await runs() === 'false,false', 'deleting everything deletes these too', await runs());
    await ctx.close();
  }
  { // Time away isn't training time.
    const { ctx, page } = await open();
    await go(page, 'workouts.html');
    await page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click(); await page.waitForTimeout(1000);
    await press(page, 'Skip warm-up'); await page.waitForTimeout(200);
    await press(page, 'Log set'); await page.waitForTimeout(200);
    await page.clock.setFixedTime(at(5)); await go(page, 'index.html');
    await page.clock.setFixedTime(at(95)); await go(page, 'workouts.html');
    for (let i = 0; i < 12 && !(await page.locator('#active-workout button', { hasText: 'Finish workout' }).count()); i += 1) {
      const next = page.locator('#active-workout button', { hasText: /Log set|Skip rest|Start next exercise|Next exercise/ }).first(); await next.click(); await page.waitForTimeout(150);
    }
    await page.clock.setFixedTime(at(100)); await press(page, 'Finish workout'); await page.waitForTimeout(400);
    const seconds = (await data(page)).workoutSessions[0].durationSeconds;
    ok(seconds >= 9 * 60 && seconds <= 11 * 60, 'an hour and a half away isn’t counted as training', `${Math.round(seconds / 60)} min`);
    await ctx.close();
  }
  { // Found the next day: you choose what happens to it.
    const old = await open();
    await go(old.page, 'workouts.html');
    await old.page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click(); await old.page.waitForTimeout(1000);
    await press(old.page, 'Skip warm-up'); await old.page.waitForTimeout(200); await press(old.page, 'Log set'); await old.page.waitForTimeout(200);
    await old.page.clock.setFixedTime(at(12)); await go(old.page, 'index.html');
    await old.page.clock.setFixedTime(at(26 * 60)); await go(old.page, 'workouts.html');
    const box = old.page.locator('#unfinished-workout');
    ok(await box.isVisible() && /Push day/.test(await box.innerText()) && !(await workout(old.page)).open, 'yesterday’s unfinished workout asks what to do', await box.count() ? await box.innerText() : 'nothing shown');
    await box.getByRole('button', { name: 'Save what I did' }).click(); await old.page.waitForTimeout(400);
    const saved = (await data(old.page)).workoutSessions[0];
    ok(saved?.date === '2027-01-05' && saved.exercises[0].sets.length === 1 && saved.durationSeconds === 12 * 60, 'saving it keeps the day and time it really happened', JSON.stringify({ date: saved?.date, seconds: saved?.durationSeconds }));
    ok(!(await box.isVisible()), 'and the question goes away');
    await old.ctx.close();
  }

  // ---- The focus timer keeps going when you leave ----
  {
    const { ctx, page } = await open(seed({ focusTasks: [{ id: 't1', title: 'Chem homework', done: false, createdAt: 1 }] }));
    await go(page, 'focus.html');
    await page.selectOption('#focus-task-select', 't1');
    await page.click('#start'); await page.waitForTimeout(300);
    await page.clock.setFixedTime(at(20)); await go(page, 'index.html');
    const pill = page.locator('.run-pill');
    ok(await pill.isVisible() && /05:00/.test(await pill.innerText()) && /focus\.html/.test(await pill.getAttribute('href')), 'Today shows the running timer, 20 minutes in', await pill.count() ? await pill.innerText() : 'nothing');
    await go(page, 'focus.html');
    ok((await timer(page)).time === '05:00' && (await timer(page)).button === 'Pause', 'back on Focus it’s still counting', JSON.stringify(await timer(page)));
    ok(await page.inputValue('#focus-task-select') === 't1', 'on the same task');
    await go(page, 'habits.html');
    await page.clock.setFixedTime(at(25)); await page.waitForTimeout(1500);
    const done = await data(page);
    const session = done.focusSessions.filter(item => item.type === 'focus');
    ok(session.length === 1 && session[0].focusMinutes === 25 && session[0].taskId === 't1', 'finishing on another page saves the session', JSON.stringify(session));
    ok(/25 minutes/.test(await page.locator('#toast-region').innerText()), 'and says so', await page.locator('#toast-region').innerText());
    await go(page, 'focus.html');
    ok((await data(page)).focusSessions.length === 1 && (await timer(page)).button === 'Start break', 'it’s counted once, and the break is next', JSON.stringify(await timer(page)));
    await ctx.close();
  }
  { // Closed the app: the time still counted, and it's saved at the time it really ended.
    const { ctx, page: first } = await open();
    await go(first, 'focus.html'); await first.click('#start'); await first.waitForTimeout(300);
    await first.close();
    const page = await ctx.newPage(); page.on('pageerror', error => errors.push(error.message)); await page.clock.setFixedTime(at(60));
    await go(page, 'index.html');
    const session = (await data(page)).focusSessions[0];
    ok(session?.focusMinutes === 25 && session.finishedAt === at(25).getTime(), 'a session that ended while the app was closed is saved', JSON.stringify(session));
    ok(await page.locator('.today-item[data-area=focus]').evaluate(item => item.classList.contains('is-done')), 'and checks off Focus on Today');
    await ctx.close();
  }
  { // Paused, restarted, damaged.
    const { ctx, page } = await open();
    await go(page, 'focus.html'); await page.click('#start'); await page.waitForTimeout(300);
    await page.clock.setFixedTime(at(10)); await page.waitForTimeout(400); await page.click('#start'); await page.waitForTimeout(200);
    await page.clock.setFixedTime(at(50)); await go(page, 'index.html'); await go(page, 'focus.html');
    ok((await timer(page)).time === '15:00' && (await timer(page)).button === 'Resume', 'a paused timer waits where you left it', JSON.stringify(await timer(page)));
    await page.click('#reset'); await page.waitForTimeout(200); await go(page, 'index.html');
    ok(!(await page.locator('.run-pill').count()), 'restarting the interval clears the pill');
    await go(page, 'focus.html');
    ok((await timer(page)).time === '25:00' && (await timer(page)).button === 'Start focus', 'and the timer is fresh', JSON.stringify(await timer(page)));
    await page.evaluate(() => { localStorage.setItem('alterity-focus-run', '{"running":true,"endsAt":"soon"'); localStorage.setItem('alterity-workout-run', '[1,2'); });
    await go(page, 'workouts.html'); await go(page, 'focus.html');
    ok((await timer(page)).time === '25:00', 'damaged leftovers are ignored');
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
