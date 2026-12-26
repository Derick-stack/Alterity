const { chromium } = require('playwright');
const ok = (label, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest')); // already chose guest at the welcome screen
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutPrefs: { equipment: 'bodyweight', unit: 'lb' } })); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  // Home: one-tap habits
  await page.goto('http://localhost:8765/index.html'); await page.waitForTimeout(500);
  await page.click('.quick-habit[data-habit="workout"]'); await page.waitForTimeout(150);
  ok('Home: tapping a habit logs it', (await state()).habitLogs[await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })]?.workout?.status === 'yes');
  ok('Home: focus stays on the tapped button', await page.evaluate(() => document.activeElement?.dataset.habit === 'workout'));
  await page.click('.quick-habit-all'); await page.waitForTimeout(150);
  ok('Home: Mark all done completes the Daily Three', (await page.textContent('[data-today-count]')) === '3/3' && await page.isVisible('.day-complete'), await page.textContent('[data-today-count]'));
  await page.click('.day-complete button.ghost');
  ok('Home: workout idea matches bodyweight', !/dumbbell|machine/i.test(await page.textContent('#workoutNote')), await page.textContent('#workoutNote'));

  // Workouts: quick start with warm-up, lb logging, bodyweight PR
  await page.goto('http://localhost:8765/workouts.html'); await page.waitForTimeout(800);
  await page.click('text=Start today’s workout'); await page.waitForTimeout(300);
  ok('Workouts: warm-up shows first', await page.isVisible('text=Warm up for 2 minutes'));
  await page.click('text=Skip warm-up'); await page.waitForTimeout(200);
  ok('Workouts: form cues shown', await page.isVisible('.form-cue-box'));
  ok('Workouts: weight label uses lb', /Weight \(lb/.test(await page.textContent('.set-log-form')));
  const stageText = await page.textContent('#session-stage');
  ok('Workouts: no stray null', !/\bnull\b/.test(stageText));
  // log every set of every exercise quickly
  for (let guard = 0; guard < 40; guard++) {
    if (await page.isVisible('[data-skip-rest]')) { await page.click('[data-skip-rest]'); continue; }
    if (await page.isVisible('.set-log-form button')) { await page.click('.set-log-form button'); await page.waitForTimeout(60); continue; }
    if (await page.isVisible('text=Finish workout')) { await page.click('text=Finish workout'); break; }
    if (await page.isVisible('text=Next exercise')) { await page.click('text=Next exercise'); continue; }
  }
  await page.waitForTimeout(300);
  const summary = await page.textContent('#session-summary');
  ok('Workouts: bodyweight session gets a personal best', /New personal best/.test(summary), summary.slice(0, 160));
  const top = await page.evaluate(() => ({ title: document.querySelector('.week-empty-title')?.textContent, gold: [...document.querySelectorAll('.week-empty button')].filter(button => getComputedStyle(button).backgroundImage !== 'none').map(button => button.textContent).join() }));
  ok('Workouts: the top says it’s done, and points at planning the week next', /done today/i.test(top.title) && top.gold === 'Equip a program', JSON.stringify(top));
  ok('Workouts: history shows bodyweight reps', /reps/.test(await page.textContent('#history-summary')));
  ok('Workouts: personal bests list filled', !(await page.textContent('#personal-records')).includes('appear after'));
  const s = await state();
  ok('Workouts: quick routine kept out of weekly plan', s.workoutRoutines.some(r => r.quickStart && r.active === false));

  // Program preview
  if (await page.locator('#programs').evaluate(s => s.hasAttribute('data-folded'))) await page.click('#programs .fold-btn');
  await page.click('.program-item .program-use >> nth=0'); await page.waitForTimeout(300);
  ok('Workouts: Equip opens a preview first', await page.isVisible('dialog .equip-preview'), (await page.textContent('dialog h2')));
  await page.click('dialog button[value=cancel]'); await page.waitForTimeout(200);
  ok('Workouts: cancelling the preview equips nothing', !(await state()).workoutRoutines.some(r => r.programId));
  ok('Workouts: program size text', /split|days a week/.test(await page.textContent('.program-item small')), await page.textContent('.program-item small'));

  // lb conversion round trip
  await page.evaluate(() => { const st = JSON.parse(localStorage.getItem('lassitude')); st.workoutSessions.unshift({ id: 'w1', title: 'Bench', date: '2026-12-01', startedAt: 1, finishedAt: 2, durationSeconds: 60, volume: 480, prs: [], exercises: [{ id: 'db-bench-press', name: 'DB bench', muscle: 'Chest', unit: 'reps', sets: [{ reps: 8, weight: 60, unit: 'reps' }] }] }); localStorage.setItem('lassitude', JSON.stringify(st)); });
  await page.reload(); await page.waitForTimeout(600); await page.locator('#personal-records', { hasText: '132.5 lb' }).waitFor({ timeout: 6000 }).catch(() => {});
  ok('Workouts: 60 kg shows as 132.5 lb', (await page.textContent('#personal-records')).includes('132.5 lb'), (await page.textContent('#personal-records')).slice(0, 120));

  // Focus Study: no stray null
  await page.goto('http://localhost:8765/focus.html'); await page.waitForTimeout(600);
  const tab = await page.$('[data-panel="study"], #ftab-study, button:has-text("Study")');
  if (tab) { await tab.click(); await page.waitForTimeout(300); }
  ok('Focus: Study panel has no literal "null"', !(await page.evaluate(() => [...document.querySelectorAll('main *')].some(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === 'null')))));
  await page.click('#ftab-timer'); await page.waitForTimeout(200);
  ok('Focus: the sounds wait behind one line that says what is on', !(await page.isVisible('#sound-preview')) && /Off/.test(await page.textContent('#sound-fold summary')));
  await page.click('#sound-fold summary');
  ok('Focus: preview button present', await page.isVisible('#sound-preview'));

  // Sign-up age gate
  await page.goto('http://localhost:8765/login.html?mode=signup'); await page.waitForTimeout(400);
  if (!(await page.isVisible('#signup-form'))) await page.click('#tab-signup');
  await page.fill('#signup-email', 'test@example.com'); await page.fill('#signup-password', 'Abcdefgh12!');
  await page.click('#signup-form .auth-submit'); await page.waitForTimeout(300);
  ok('Login: sign-up blocked until age confirmed', /Confirm your age/.test(await page.textContent('[data-error-for="signup-age"]')));

  // Backup restore sanitizing (call store directly)
  await page.goto('http://localhost:8765/settings.html'); await page.waitForTimeout(400);
  const res = await page.evaluate(async () => { const m = await import('./js/store.js'); const evil = JSON.parse('{"schemaVersion":6,"name":"X","__proto__":{"polluted":1},"habits":{"constructor":{"prototype":{"bad":1}}},"weird":1}'); const clean = m.validateBackup(evil); return { keys: Object.keys(clean), habits: Object.keys(clean.habits), polluted: ({}).polluted }; });
  ok('Settings: backup drops unknown and dangerous keys', !res.keys.includes('weird') && !res.habits.includes('constructor') && res.polluted === undefined, JSON.stringify(res));
  ok('No page errors', !errors.length, errors.join(' | '));
  await browser.close();
})();
