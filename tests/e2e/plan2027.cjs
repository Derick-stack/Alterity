// Measurable goals on Future (progress bar, pace, logging, steps), the quarter-by-quarter year plan,
// the year in review on Progress, and deleting study classes, cards and weak topics.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = data => ({ onboarding: { completed: true, skipped: true, startedAt: 1 }, ...data });
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (data, url, extra = '') => {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(([state, more]) => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(state)); if (more) localStorage.setItem('alterity-folds', more); }, [data, extra]);
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.goto(BASE + url, { waitUntil: 'networkidle' });
    return { page, ctx };
  };

  // ---------- Goals ----------
  {
    const { page, ctx } = await open(seed({ goals: [{ id: 'goals-old', title: 'Run a 5k', done: false, dueDate: '' }] }), 'future.html');
    ok(await page.locator('[data-goal="goals-old"]').count() === 1, 'an old goal still shows');
    ok(await page.locator('[data-goal="goals-old"] [role=progressbar]').count() === 0, 'and has no bar until it has a target or steps');
    await page.fill('#g', 'Read 24 books'); await page.click('.goal-more > summary');
    await page.fill('#goalTarget', '24');
    await page.fill('#goalUnit', 'books');
    await page.click('#goalForm button');
    const goal = page.locator('.goal', { hasText: 'Read 24 books' });
    await goal.waitFor();
    const bar = goal.locator('[role=progressbar]');
    ok(await bar.getAttribute('aria-valuenow') === '0' && /0 of 24 books/.test(await bar.getAttribute('aria-valuetext')), 'new measured goal: bar at 0 of 24 books');
    await goal.locator('.goal-amount').fill('6');
    await goal.locator('.goal-log button').click();
    await page.waitForFunction(() => document.querySelector('.goal [role=progressbar][aria-valuenow="25"]'));
    ok(/6 of 24 books · 25%/.test(await page.locator('.goal', { hasText: 'Read 24 books' }).locator('.goal-progress').textContent()), 'logging 6 moves it to 25%');
    const stored = (await saved(page)).goals.find(item => item.title === 'Read 24 books');
    ok(stored.target === 24 && stored.unit === 'books' && stored.log.length === 1 && stored.log[0].amount === 6, 'target, unit and log are saved', JSON.stringify(stored));
    ok(/Ahead of pace|On track|Just started/.test(await page.locator('.goal', { hasText: 'Read 24 books' }).textContent()), 'shows a pace');

    // Steps, tagged to a quarter.
    const fold = page.locator('.goal', { hasText: 'Read 24 books' }).locator('.goal-steps');
    await fold.locator('summary').click();
    await fold.locator('.goal-step-form input').fill('Get a library card');
    await fold.locator('.goal-step-form select').selectOption('1');
    await fold.locator('.goal-step-form button').click();
    await page.waitForFunction(() => document.querySelector('.goal-step-list li'));
    ok(await page.locator('.goal', { hasText: 'Read 24 books' }).locator('.goal-steps').getAttribute('open') !== null, 'steps stay open after adding');
    ok((await saved(page)).goals.find(item => item.title === 'Read 24 books').steps[0].quarter === 1, 'step saved with its quarter');

    // Year plan.
    ok(await page.locator('#plan-year').inputValue() === '2027' || new Date().getMonth() !== 11, 'in December the plan is for next year');
    const year = Number(await page.locator('#plan-year').inputValue());
    await page.locator('#plan-year').selectOption(String(year));
    ok(await page.locator('#quarter-grid .quarter').count() === 4, 'four quarters');
    const q1 = page.locator('[data-quarter="1"]');
    ok(/Get a library card/.test(await q1.textContent()), 'Q1 lists the step tagged to it');
    ok(/reach \d+/.test(await page.locator('[data-quarter="4"]').textContent()), 'quarters show checkpoints', await page.locator('[data-quarter="4"]').textContent());

    // Finish by logging the rest.
    const again = page.locator('.goal', { hasText: 'Read 24 books' });
    await again.locator('.goal-amount').fill('18');
    await again.locator('.goal-log button').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).goals.some(goal => goal.title === 'Read 24 books' && goal.done && goal.doneAt));
    ok(true, 'reaching the target marks the goal done with a date');

    // Delete with undo.
    await page.locator('[data-goal="goals-old"] .x').click();
    await page.waitForFunction(() => !document.querySelector('[data-goal="goals-old"]'));
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => document.querySelector('[data-goal="goals-old"]'));
    ok(true, 'goal delete can be undone');
    await ctx.close();
  }

  // ---------- Year in review ----------
  {
    const year = new Date().getFullYear();
    const d = (m, day) => `${year}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const { page, ctx } = await open(seed({
      habitLogs: { [d(3, 1)]: { h: { status: 'yes' } }, [d(3, 2)]: { h: { status: 'yes' } }, [d(3, 3)]: { h: { status: 'yes' } } },
      workoutSessions: [{ id: 'w', title: 'Push', date: d(3, 3), startedAt: 0, finishedAt: 3600000, exercises: [] }],
      goals: [{ id: 'g', title: 'Read 12 books', done: true, doneAt: d(6, 1) }]
    }), 'progress.html');
    const section = page.locator('#year-review');
    await section.locator('.review-tiles').first().waitFor();
    const text = await section.textContent();
    ok(new RegExp(`${year} in review`).test(text), 'titled with the year');
    ok(/Days you showed up\s*3/.test(text) && /Workouts\s*1/.test(text) && /Goals finished\s*1/.test(text), 'tiles count the year', text.slice(0, 300));
    ok(/3 days in a row/.test(text) && /Read 12 books/.test(text), 'highlights in plain words');
    ok(await section.locator('[data-chart="year"] svg').count() === 1, 'month chart drawn');
    await ctx.close();
  }

  // ---------- Deleting study things ----------
  {
    const note = { id: 'n-bio', title: 'Cells', body: 'Mitochondria: powerhouse of the cell\nRibosome: makes proteins', notebook: 'Biology', createdAt: 1, updatedAt: 1 };
    const { page, ctx } = await open(seed({
      studyNotebooks: ['General', 'Biology', 'Spanish'], studyNotes: [note],
      studyCards: { 'c-hand': { manual: true, front: 'Hola', back: 'Hello', deck: 'Spanish' }, 'c-hand-2': { manual: true, front: 'Adiós', back: 'Goodbye', deck: 'Spanish' } },
      studyExams: { Biology: '2099-01-01' },
      studyMissed: [{ id: 'm1', deck: 'Spanish', topic: 'Greetings', question: 'Hola means?', choices: ['Hello', 'Bye', 'Thanks', 'Please'], answer: 0, misses: 3, stage: 0, due: 0 }]
    }), 'focus.html#study');
    await page.locator('.deck').first().waitFor();
    const spanish = page.locator('.deck', { hasText: 'Spanish' });
    await spanish.locator('.deck-manage summary').click();
    await spanish.locator('[data-delete-card="c-hand"]').click();
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('lassitude')).studyCards['c-hand']);
    ok(true, 'a hand-made card can be deleted');
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).studyCards['c-hand']);
    ok(true, 'and undone');

    // Weak topic dismiss.
    const weak = page.locator('[data-dismiss-topic="Greetings"]');
    if (await weak.count()) {
      await page.evaluate(() => document.querySelector('[data-dismiss-topic="Greetings"]').closest('details')?.setAttribute('open', ''));
      await weak.click();
      await page.waitForFunction(() => !JSON.parse(localStorage.getItem('lassitude')).studyMissed.length);
      ok(true, 'a weak topic can be removed');
    } else ok(false, 'weak topic has a remove button');

    // Delete a whole class.
    await page.locator('.deck', { hasText: 'Biology' }).locator('.deck-manage summary').click();
    await page.locator('[data-delete-deck="Biology"]').click();
    const dialog = page.locator('dialog[open]');
    ok(/1 note/.test(await dialog.textContent()) && /2 flashcards/.test(await dialog.textContent()), 'asks first and says what goes', await dialog.textContent());
    await dialog.getByRole('button', { name: 'Delete class' }).click();
    await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('lassitude')); return !s.studyNotebooks.includes('Biology') && !s.studyNotes.length && !s.studyExams.Biology; });
    ok(await page.locator('.deck', { hasText: 'Biology' }).count() === 0, 'class, notes and test date are gone');
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes.length === 1);
    ok((await saved(page)).studyNotebooks.includes('Biology'), 'undo brings the class back');

    // From the Notes tab chips.
    await page.goto(BASE + 'focus.html#notes', { waitUntil: 'networkidle' });
    await page.locator('.nb-chip', { hasText: 'Spanish' }).click();
    await page.locator('[data-delete-class="Spanish"]').click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Delete class' }).click();
    await page.waitForFunction(() => { const s = JSON.parse(localStorage.getItem('lassitude')); return !s.studyNotebooks.includes('Spanish') && !Object.keys(s.studyCards).length; });
    ok(await page.locator('.nb-chip[aria-pressed="true"]').textContent() === 'All', 'Notes goes back to All after deleting the open class');
    ok(await page.locator('[data-delete-class="General"]').count() === 0, 'no delete button on All');
    await ctx.close();
  }

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
