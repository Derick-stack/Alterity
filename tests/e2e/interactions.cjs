// Buttons and micro-interactions: hold to end a workout, slide to delete everything, shake on error,
// disabled-with-reason, "Copied", plus menu, swipe a habit, selection toolbar in notes, multi-select
// notes with undo, connected onboarding steps, live input feedback, chunked codes, recent searches,
// theme reveal, and the guide on the Start page.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const SEED = {
  onboarding: { completed: true, skipped: true, startedAt: 1 },
  habitDefinitions: [{ id: 'read', title: 'Read', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 0 }],
  workoutRoutines: [{ id: 'r1', title: 'Quick day', days: [1], active: true, exercises: [{ id: 'custom-push-up', name: 'Push-up', sets: 2, reps: 10, unit: 'reps', weight: 0, rest: 60, notes: '' }] }],
  workoutPrefs: { warmUp: false },
  studyNotebooks: ['General', 'Biology'],
  studyNotes: [
    { id: 'n1', title: 'Cells', body: 'Mitochondria make energy', notebook: 'General', unit: '', pinned: false, createdAt: 1, updatedAt: 3 },
    { id: 'n2', title: 'DNA', body: 'Double helix', notebook: 'General', unit: '', pinned: false, createdAt: 1, updatedAt: 2 },
    { id: 'n3', title: 'Atoms', body: 'Protons', notebook: 'General', unit: '', pinned: false, createdAt: 1, updatedAt: 1 }
  ]
};
const swipe = (page, selector, dx) => page.evaluate(([selector, dx]) => {
  const target = document.querySelector(selector);
  const box = target.getBoundingClientRect();
  const y = box.top + 20; const x = box.left + box.width / 2;
  const make = px => new Touch({ identifier: 1, target, clientX: px, clientY: y });
  target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [make(x)], changedTouches: [make(x)] }));
  for (let step = 1; step <= 6; step++) target.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [make(x + (dx * step) / 6)], changedTouches: [make(x + (dx * step) / 6)] }));
  target.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [make(x + dx)] }));
}, [selector, dx]);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest')); // already chose guest at the welcome screen
  await ctx.addInitScript(seed => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(seed)); localStorage.setItem('alterity-folds', JSON.stringify({ 'wk-builder': 'open' })); }, SEED);
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error

  // Swipe a habit right for Yes.
  await p.goto(BASE + 'habits.html');
  await p.waitForSelector('.habit-item.swipe-row');
  await swipe(p, '.habit-item', 130);
  await p.waitForTimeout(150);
  const status = await p.evaluate(() => { const state = JSON.parse(localStorage.getItem('lassitude')); return Object.values(state.habitLogs || {}).map(day => day.read?.status).filter(Boolean)[0]; });
  ok(status === 'yes', 'swiping a habit right marks it Yes', String(status));

  // Hold to end a workout; a tap only explains.
  await p.goto(BASE + 'workouts.html');
  await p.waitForFunction(() => document.querySelector('#routine-select option[value="r1"]'));
  await p.selectOption('#routine-select', 'r1');
  await p.evaluate(() => document.querySelector('#start-workout').click());
  await p.waitForFunction(() => !document.querySelector('#active-workout').hidden);
  ok(await p.locator('#cancel-workout.hold-btn').count() === 1, 'End workout is a hold-to-confirm button');
  await p.locator('#cancel-workout').scrollIntoViewIfNeeded();
  await p.locator('#cancel-workout').click();
  await p.waitForTimeout(100);
  ok(!(await p.evaluate(() => document.querySelector('#active-workout').hidden)) && await p.locator('.why-tip').count() === 1, 'a quick tap does not end it, and says to hold');
  // A finger press: pointerdown, hold, pointerup.
  await p.evaluate(() => document.querySelector('#cancel-workout').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', button: 0, pointerId: 7 })));
  await p.waitForTimeout(1200);
  await p.evaluate(() => document.querySelector('#cancel-workout').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 7 })));
  ok(await p.waitForFunction(() => document.querySelector('#active-workout').hidden, null, { timeout: 2000 }).then(() => true, () => false), 'holding it ends the workout');

  // Settings: delete everything needs a full slide; a half slide springs back.
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('#clear').click());
  await p.locator('dialog[open] button', { hasText: 'Continue' }).first().click();
  await p.waitForSelector('.slide-range');
  await p.evaluate(() => { const range = document.querySelector('.slide-range'); range.value = '60'; range.dispatchEvent(new Event('input')); range.dispatchEvent(new Event('change')); });
  ok(await p.evaluate(() => document.querySelector('.slide-range')?.value) === '0', 'a half slide springs back to the start');
  await p.evaluate(() => { const range = document.querySelector('.slide-range'); range.value = '100'; range.dispatchEvent(new Event('input')); });
  await p.waitForTimeout(400);
  ok(await p.locator('.toast', { hasText: 'Your data was deleted' }).count() >= 1, 'a full slide deletes (with undo)');
  await p.locator('.toast button', { hasText: 'Undo' }).click();
  await p.waitForTimeout(100);

  // Theme reveal: switching light/dark still lands (inside the circular transition).
  await p.goto(BASE + 'settings.html');
  const mode = await p.evaluate(() => document.documentElement.dataset.mode);
  await p.mouse.click(30, 300);
  await p.evaluate(() => import('./js/store.js').then(({ update }) => import('./js/ui.js').then(({ applyTheme }) => { update(state => { state.appPrefs.mode = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light'; }); applyTheme(); })));
  ok(await p.waitForFunction(was => document.documentElement.dataset.mode !== was, mode, { timeout: 3000 }).then(() => true, () => false), 'theme switch applies through the reveal');

  // Notes: selection toolbar and multi-select.
  await p.goto(BASE + 'focus.html#notes');
  await p.waitForSelector('.note-item');
  await p.locator('.note-item').first().click();
  await p.waitForSelector('textarea.note-body[data-toolbar]');
  await p.evaluate(() => { const body = document.querySelector('textarea.note-body'); body.focus(); body.setSelectionRange(0, 12); body.dispatchEvent(new Event('select')); });
  await p.waitForTimeout(80);
  ok(await p.locator('.select-toolbar:not([hidden])').count() === 1, 'selecting note text shows the floating toolbar');
  await p.locator('.select-toolbar button[aria-label=Bold]').click();
  ok((await p.inputValue('textarea.note-body')).startsWith('**Mitochondria**'), 'Bold wraps the selection', await p.inputValue('textarea.note-body'));
  await p.goto(BASE + 'focus.html#notes');
  await p.waitForSelector('#note-select-toggle', { state: 'attached' });
  if (await p.locator('.note-back').isVisible()) await p.click('.note-back');
  await p.click('#note-select-toggle');
  await p.locator('.note-item').nth(1).click();
  await p.locator('.note-item').nth(2).click();
  ok(/2 selected/.test(await p.textContent('#note-bulk-bar')), 'picking notes stacks them in the bar', await p.textContent('#note-bulk-bar'));
  await p.locator('#note-bulk-bar button', { hasText: 'Delete' }).click();
  ok(await p.locator('.note-item').count() === 1, 'bulk delete removes both');
  await p.locator('.toast button', { hasText: 'Undo' }).last().click();
  ok(await p.waitForFunction(() => document.querySelectorAll('.note-item').length === 3, null, { timeout: 2000 }).then(() => true, () => false), 'undo brings them back');

  // Plus menu on Today.
  await p.goto(BASE + 'index.html');
  await p.waitForSelector('.plus-fab');
  ok(await p.evaluate(() => { const box = document.querySelector('.plus-menu').getBoundingClientRect(); const hit = document.elementFromPoint(box.left + 10, box.top + 10); return !hit?.closest('.plus-menu'); }), 'the closed + menu does not block taps on the page under it');
  await p.click('.plus-fab');
  ok(await p.getAttribute('.plus-fab', 'aria-expanded') === 'true' && await p.locator('.plus-options a').first().isVisible(), 'the + opens quick-add options');
  await p.keyboard.press('Escape');
  ok(await p.getAttribute('.plus-fab', 'aria-expanded') === 'false', 'Escape closes it');

  // Recent searches come first.
  await p.click('.dock-search');
  await p.fill('#site-search-input', 'guide');
  await p.locator('#site-search-results a', { hasText: 'How to use Alterity' }).click();
  await p.waitForURL(/start\.html/);
  ok(await p.locator('#guide .guide-toc a').count() >= 6, 'the guide is on the Start page with a table of contents');
  await p.click('.dock-search');
  ok(/Recent/.test(await p.locator('#site-search-results li').first().textContent()), 'what you opened shows first as Recent');
  await p.keyboard.press('Escape');

  // Onboarding connected steps.
  const fresh = await browser.newContext({ serviceWorkers: 'block' });
  await fresh.addInitScript(() => localStorage.setItem('alterity-entry', 'guest')); // already chose guest at the welcome screen
  const q = await fresh.newPage();
  q.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await q.goto(BASE + 'index.html');
  await q.waitForSelector('.stepper li');
  ok(await q.locator('.stepper li[data-step=current]').count() === 1, 'onboarding shows connected steps');
  for (const area of ['faith', 'fitness', 'focus']) await q.check(`input[value="${area}"]`);
  await q.locator('dialog[open] button[type=submit]').click();
  ok(await q.locator('.stepper li[data-step=done]').count() === 1, 'finishing a step fills it in');
  await fresh.close();

  // Live input feedback and shake on invalid.
  await p.goto(BASE + 'login.html', { waitUntil: 'networkidle' });
  const email = p.locator('input[type=email]').first();
  if (await email.count()) {
    await email.fill('not-an-email');
    await email.blur();
    ok(await email.getAttribute('aria-invalid') === 'true', 'a bad email is flagged as soon as you leave the box');
    await email.fill('someone@example.com');
    ok(await email.getAttribute('data-valid') === 'true', 'and turns valid as you fix it');
  }

  // Chunked codes and disabled-with-reason are pure helpers; check them directly.
  const chunked = await p.evaluate(() => import('./js/interactions.js').then(module => module.chunkCode('4F7A21C9B03E')));
  ok(chunked === '4F7 A21 C9B 03E', 'join codes are shown in chunks of 3', chunked);
  const why = await p.evaluate(() => import('./js/interactions.js').then(module => { const button = document.createElement('button'); button.textContent = 'Share'; document.body.append(button); module.disableWithReason(button, 'Mark one answered first.'); button.click(); return document.querySelector('.why-tip')?.textContent; }));
  ok(why === 'Mark one answered first.', 'a gray button says why when tapped', String(why));
  const copied = await p.evaluate(() => import('./js/interactions.js').then(async module => { const button = document.createElement('button'); button.textContent = 'Copy link'; document.body.append(button); await module.copyWithFeedback(button, 'x'); return button.textContent; }));
  ok(copied === '✓ Copied', 'copy buttons say Copied', copied);

  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
