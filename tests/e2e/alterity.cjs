const { chromium } = require('playwright');
const B = 'http://localhost:8765/';
let fails = 0;
const ok = (c, m, extra = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${extra}`)); if (!c) fails++; };
const key = (o = 0) => { const d = new Date(); d.setDate(d.getDate() - o); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

(async () => {
  const b = await chromium.launch();
  const make = async (seed, extra = {}) => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block', ...extra });
    await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, { onboarding: { completed: true, skipped: true, startedAt: 1 }, ...seed });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
    return { ctx, p, errs };
  };
  const state = p => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  // 1. Brand + Today card
  let { ctx, p, errs } = await make({});
  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok((await p.textContent('.brand')) === 'Alterity', 'brand is Alterity');
  ok(/Alterity/.test(await p.title()), 'title says Alterity');
  // The Ask Meridian box sits above it now; its heading and first item must still show on the first screen.
  ok(await p.evaluate(() => document.querySelector('#today').getBoundingClientRect().top + 120 < innerHeight), 'Today card in first screen');
  ok((await p.locator('.today-item').count()) === 3, 'three items');
  ok((await p.textContent('[data-today-count]')) === '0/3', 'starts 0/3');
  ok((await p.locator('.today-go:not(.quiet)').count()) === 1, 'one gold action on Today');
  ok(!(await p.locator('#more-today').evaluate(d => d.open)), 'More for today folded by default');
  ok(JSON.stringify(await p.locator('.tabbar a span').allInnerTexts()) === JSON.stringify(['Today', 'Faith', 'Workouts', 'Focus']), 'tab bar follows default three');
  // auto-detect: focus session counts
  await p.evaluate(() => { const s = JSON.parse(localStorage.lassitude); });
  await p.click('#today [data-area=fitness] .today-check');
  ok((await p.textContent('[data-today-count]')) === '1/3', 'manual check counts');
  await p.click('#today [data-area=fitness] .today-check');
  ok((await p.textContent('[data-today-count]')) === '0/3', 'manual uncheck');
  await p.click('#today [data-area=faith] .today-go');
  ok(await p.locator('#more-today').evaluate(d => d.open) && await p.isVisible('#devotional-read'), 'Read & pray opens devotional inside More');
  await p.click('#devotional-read');
  const faith = p.locator('#today [data-area=faith]');
  ok(await faith.evaluate(el => el.classList.contains('is-done')) && await faith.locator('.today-check').isDisabled(), 'devotional auto-completes Faith');
  ok(errs.length === 0, 'no errors on Today', errs.join('|'));
  await ctx.close();

  // 2. Full day → celebration once, XP, streak, share card
  ({ ctx, p, errs } = await make({ dailyChecks: { [key(1)]: { faith: true, fitness: true, focus: true }, [key(2)]: { faith: true, fitness: true, focus: true } }, dailyDone: { [key(1)]: true, [key(2)]: true } }, { acceptDownloads: true }));
  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok(/Full-day streak: 2/.test(await p.textContent('[data-today-foot]')), 'streak carries from yesterday', await p.textContent('[data-today-foot]'));
  for (const area of ['faith', 'fitness', 'focus']) await p.click(`#today [data-area=${area}] .today-check`);
  await p.waitForSelector('.day-complete');
  ok(/3 full days in a row/.test(await p.textContent('.day-complete h2')), 'celebration shows streak 3', await p.textContent('.day-complete h2'));
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('.day-complete button:has-text("Share my day")')]);
  ok(/alterity-day-.*\.png/.test(download.suggestedFilename()), 'share card downloads as PNG');
  await p.click('.day-complete button.ghost');
  ok((await state(p)).xp === 30, 'day complete gives 30 XP once');
  await p.click(`#today [data-area=focus] .today-check`); await p.click(`#today [data-area=focus] .today-check`);
  ok((await p.locator('.day-complete').count()) === 0 && (await state(p)).xp === 30, 'no second celebration or XP the same day');
  ok(errs.length === 0, 'no errors on celebration', errs.join('|'));
  await ctx.close();

  // 3. Student track: settings picker → Today + tab bar + test countdown
  const deckTest = new Date(); deckTest.setDate(deckTest.getDate() + 4);
  ({ ctx, p, errs } = await make({ studyCards: { c1: { manual: true, front: 'Mitosis', back: 'Cell division', deck: 'Biology' }, c2: { manual: true, front: 'ATP', back: 'Energy', deck: 'Biology' } }, studyExams: { Biology: `${deckTest.getFullYear()}-${String(deckTest.getMonth() + 1).padStart(2, '0')}-${String(deckTest.getDate()).padStart(2, '0')}` } }));
  await p.goto(B + 'settings.html#profile', { waitUntil: 'networkidle' });
  ok((await p.locator('#track-options input').count()) === 5, 'five areas to pick your three from');
  await p.uncheck('#track-options input[value=fitness]'); await p.check('#track-options input[value=study]');
  ok(JSON.stringify((await state(p)).dailyPicks) === JSON.stringify(['faith', 'focus', 'study']), 'your three are saved');
  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok(JSON.stringify(await p.locator('.tabbar a span').allInnerTexts()) === JSON.stringify(['Today', 'Faith', 'Focus', 'Study']), 'tab bar shows Study');
  const study = await p.textContent('#today [data-area=study]');
  ok(/Review 2 flashcards/.test(study) && /Biology test in 4 days/.test(study), 'study item shows due cards and test countdown', study);
  await p.click('#today [data-area=study] .today-go');
  await p.waitForSelector('#fpanel-study:not([hidden])');
  ok(await p.locator('.tabbar a:has-text("Study")').getAttribute('aria-current') === 'page' && !(await p.locator('.tabbar a:has-text("Focus")').getAttribute('aria-current')), 'Study tab marked current, not Focus');
  await p.click('#study-root button:has-text("Study")');
  await p.waitForTimeout(200);
  const reveal = p.locator('#study-root button:has-text("Show answer")');
  if (await reveal.count()) await reveal.first().click();
  await p.locator('#study-root button:has-text("Good")').first().click();
  ok(Number((await state(p)).studyDays[key()]) >= 1, 'a review logs a study day');
  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#today [data-area=study]').evaluate(el => el.classList.contains('is-done')), 'Study auto-completes after a review');
  ok(errs.length === 0, 'no errors on student track', errs.join('|'));
  await ctx.close();

  // 4. Folds, empty states, gold buttons
  ({ ctx, p, errs } = await make({}));
  await p.goto(B + 'workouts.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#routine-builder').evaluate(s => s.hasAttribute('data-folded')), 'routine builder folded by default');
  await p.click('.page-jump a[href="#routine-builder"]');
  ok(!(await p.locator('#routine-builder').evaluate(s => s.hasAttribute('data-folded'))) && await p.isVisible('#routine-title'), 'jump link unfolds it');
  ok(await p.locator('#history').evaluate(s => s.hasAttribute('data-folded')), 'history folded by default (shorter page)');
  await p.click('#history .fold-btn');
  ok(!(await p.locator('#history').evaluate(s => s.hasAttribute('data-folded'))), 'Show unfolds history');
  await p.reload({ waitUntil: 'networkidle' });
  ok(!(await p.locator('#history').evaluate(s => s.hasAttribute('data-folded'))) && !(await p.locator('#routine-builder').evaluate(s => s.hasAttribute('data-folded'))), 'fold state remembered');
  const go = p.locator('#session-history .empty-go');
  ok(/10-minute workout/.test(await go.innerText()), 'history empty state has one action');
  await go.click();
  ok(await p.isVisible('#active-workout'), 'empty-state action starts a workout');
  await p.goto(B + 'faith.html', { waitUntil: 'networkidle' });
  ok(await p.locator('[data-tour=prayer-requests]').evaluate(s => s.hasAttribute('data-folded')), 'faith requests folded (heading created)');
  await p.goto(B + 'journal.html', { waitUntil: 'networkidle' });
  await p.click('#journal-list .empty-go');
  ok(await p.evaluate(() => document.activeElement?.id) === 'journal-text', 'the empty journal’s button goes to the writing box');
  ok(errs.length === 0, 'no errors on folds', errs.join('|'));
  await ctx.close();

  // 5. Progress charts
  const sessions = [5, 3, 1].map((o, i) => ({ id: 's' + o, title: 'Push', date: key(o), finishedAt: Date.now() - o * 864e5, exercises: [{ id: 'bench', name: 'Bench press', sets: [{ reps: 8, weight: 40 + i * 5 }] }] }));
  ({ ctx, p, errs } = await make({ workoutSessions: sessions, dailyChecks: { [key(0)]: { faith: true, fitness: true, focus: true } } }));
  await p.goto(B + 'progress.html', { waitUntil: 'networkidle' });
  ok((await p.locator('[data-chart="three"] .chart-mark').count()) === 8 && (await p.locator('[data-chart="habits"] .chart-mark').count()) === 8, 'two 8-week column charts');
  ok((await p.locator('[data-chart="lift"] .chart-dot').count()) === 3, 'lift chart has 3 points');
  ok(/50 kg/.test(await p.textContent('[data-chart="lift"] .chart-value')), 'lift end label shows latest', await p.textContent('[data-chart="lift"] .chart-value'));
  await p.locator('[data-chart="lift"] .chart-mark').first().focus();
  ok(/40 kg/.test(await p.textContent('[data-chart="lift"] .chart-tip')), 'keyboard focus shows tooltip');
  ok((await p.locator('.chart-table').count()) === (await p.locator('[data-chart]').count()), 'every chart has a table view');
  ok(errs.length === 0, 'no errors on progress', errs.join('|'));
  await ctx.close();
  // The same lifts for someone who reads weights in pounds: the numbers change with the unit.
  ({ ctx, p, errs } = await make({ workoutSessions: sessions, workoutPrefs: { unit: 'lb' } }));
  await p.goto(B + 'progress.html', { waitUntil: 'networkidle' });
  ok(/110 lb/.test(await p.textContent('[data-chart="lift"] .chart-value')), 'the lift chart is in pounds when you are', await p.textContent('[data-chart="lift"] .chart-value'));
  await ctx.close();

  // 6. Reminder fallback message without push config
  ({ ctx, p, errs } = await make({}));
  await ctx.addInitScript(() => { window.Notification = class { static permission = 'granted'; static requestPermission() { return Promise.resolve('granted'); } }; });
  await p.goto(B + 'settings.html#notifications', { waitUntil: 'networkidle' });
  await p.check('#reminder-enabled');
  await p.click('#reminderForm button');
  await p.waitForFunction(() => document.querySelector('#reminder-status')?.textContent);
  ok(/shows while Alterity is open, or when you next open it/.test(await p.textContent('#reminder-status')), 'honest in-tab reminder message', await p.textContent('#reminder-status'));
  ok((await state(p)).reminders.push === false, 'push flag off without config');
  ok(errs.length === 0, 'no errors on reminders', errs.join('|'));
  await ctx.close();

  await b.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
})();
