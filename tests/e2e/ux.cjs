const { chromium } = require('playwright');
const B = 'http://localhost:8765/';
const ok = (label, cond, extra = '') => console.log(`${cond ? 'PASS' : 'FAIL'} ${label}${extra ? ' — ' + String(extra).slice(0, 200) : ''}`);
const key = off => { const d = new Date(); d.setDate(d.getDate() - off); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); if (!localStorage.getItem('alterity-folds')) localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open', 'wk-builder': 'open', 'wk-journal': 'open', 'wk-worship': 'open', 'hb-archived': 'open', 'fa-requests': 'open', 'fa-cards': 'open' })); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(`${page.url()}: ${e.message}`));
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const lastToast = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).pop() || '');

  // 1. Meridian first visit
  await page.goto(B + 'index.html'); await page.locator('[data-nadir-log] .nadir-action').first().waitFor({ timeout: 8000 }).catch(() => {}); await page.waitForTimeout(300);
  const first = await page.textContent('[data-nadir-log]');
  ok('Meridian: warm first greeting', /glad you’re here/.test(first) && !/next best three/.test(first), first);
  ok('Meridian: three starter buttons', (await page.$$('[data-nadir-log] .nadir-action')).length === 3);
  ok('Meridian: badge says Built-in coach', (await page.textContent('[data-nadir-mode]')) === 'Built-in coach');
  ok('Meridian: mode note explains offline', /basic built-in replies/.test(await page.textContent('[data-nadir-note]')), await page.textContent('[data-nadir-note]'));
  await page.click('[data-nadir-log] .nadir-action:has-text("10-minute reset")'); await page.waitForTimeout(700);
  ok('Meridian: reset button answers', /Here’s a 10-minute reset/.test(await page.textContent('[data-nadir-log]')));
  await page.click('[data-nadir-log] .nadir-action:has-text("Set up my week")'); await page.waitForTimeout(700);
  const weekText = await page.textContent('[data-nadir-log]');
  ok('Meridian: week button answers (no progress report)', /set up your week/.test(weekText) && !/Last 7 days/.test(weekText));
  await page.fill('#chatInput', 'line one'); await page.press('#chatInput', 'Shift+Enter'); await page.type('#chatInput', 'line two');
  ok('Meridian: Shift+Enter adds a line', (await page.inputValue('#chatInput')).includes('\n'));
  await page.press('#chatInput', 'Enter'); await page.waitForTimeout(700);
  ok('Meridian: Enter sends', (await page.inputValue('#chatInput')) === '' && /line two/.test(await page.textContent('[data-nadir-log]')));
  await page.reload(); await page.waitForTimeout(500); await page.locator('[data-nadir-log] .nadir-action:has-text("Workout idea")').first().waitFor({ timeout: 6000 }).catch(() => {});
  ok('Meridian: reply buttons still work after reload', (await page.$$('[data-nadir-log] .nadir-action:has-text("Workout idea")')).length === 1);
  await page.click('[data-nadir-log] .nadir-action:has-text("Workout idea")'); await page.waitForTimeout(700);
  ok('Meridian: workout idea answers', /circuit/.test(await page.textContent('[data-nadir-log]')));

  // 2. Home workout log -> habit
  await page.fill('#workoutMinutes', '20'); await page.click('#workoutLogForm button'); await page.waitForTimeout(200);
  let st = await state();
  ok('Home log: Workout habit checked off today', st.habitLogs[key(0)]?.workout?.status === 'yes');
  ok('Home log: toast says so, with Undo', /checked off too/.test(await lastToast()) && /Saved to this browser/.test(await lastToast()), await lastToast());
  await page.click('.toast:last-child .toast-action'); await page.waitForTimeout(150);
  ok('Home log: Undo clears habit', !(await state()).habitLogs[key(0)]?.workout);
  await page.fill('#workoutMinutes', '15'); await page.selectOption('#workoutWhen', '1'); await page.click('#workoutLogForm button'); await page.waitForTimeout(200);
  st = await state();
  ok('Home log: catch up logs yesterday', st.workoutLogs[0].date === key(1) && st.habitLogs[key(1)]?.workout?.status === 'yes' && (await page.inputValue('#workoutWhen')) === '0');

  // 3. Meridian not fresh -> plan greeting
  await page.click('[data-nadir-clear]'); await page.waitForTimeout(300);
  ok('Meridian: returning user with activity gets plan', /next best three|Good (morning|afternoon|evening)/.test(await page.textContent('[data-nadir-log]')), await page.textContent('[data-nadir-log]'));

  // 4. Auto habit off -> prompt button
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('lassitude')); s.workoutPrefs.autoHabit = false; delete s.habitLogs[Object.keys(s.habitLogs).sort().pop()]; localStorage.setItem('lassitude', JSON.stringify(s)); });
  await page.goto(B + 'settings.html#training'); await page.waitForTimeout(400);
  ok('Settings: auto-habit switch reflects off', !(await page.isChecked('#workout-auto-habit')));
  await page.goto(B + 'index.html'); await page.waitForTimeout(400);
  await page.fill('#workoutMinutes', '10'); await page.click('#workoutLogForm button'); await page.waitForTimeout(200);
  ok('Auto off: habit not auto-marked', (await state()).habitLogs[key(0)]?.workout?.status !== 'yes');
  ok('Auto off: offers one-tap button', /Mark “Workout” done/.test(await lastToast()), await lastToast());
  await page.click('.toast-action:has-text("Mark")'); await page.waitForTimeout(150);
  ok('Auto off: button marks habit', (await state()).habitLogs[key(0)]?.workout?.status === 'yes');
  ok('Footer: links to data settings', (await page.getAttribute('footer a', 'href')) === 'settings.html#data');

  // 5. Habits page
  await page.goto(B + 'habits.html'); await page.waitForSelector('#habit-presets .starter-chip');
  const chips = await page.$$eval('#habit-presets .starter-chip', els => els.map(e => e.textContent));
  ok('Habits: quick-add chips shown', chips.length >= 6 && !chips.some(c => /Drink 8 glasses/.test(c)), chips.join(' | '));
  ok('Habits: status help visible', await page.isVisible('.habit-status-help'));
  await page.click('#habit-presets .starter-chip:has-text("Stretch")'); await page.waitForTimeout(200);
  ok('Habits: chip adds habit', (await state()).habitDefinitions.some(h => h.title === 'Stretch' && !h.archived) && !(await page.$('#habit-presets .starter-chip:has-text("Stretch")')));
  ok('Habits: focus stays in chips', await page.evaluate(() => document.activeElement?.classList.contains('starter-chip')));
  await page.click('.toast-action:has-text("Undo")'); await page.waitForTimeout(200);
  ok('Habits: Undo removes it', !(await state()).habitDefinitions.some(h => h.title === 'Stretch'));
  await page.click('[data-log-day="1"]'); await page.waitForTimeout(200);
  ok('Habits: yesterday mode note', /Logging for yesterday/.test(await page.textContent('#habit-day-note')));
  const scripture = page.locator('.habit-item', { hasText: 'Read scripture' });
  await scripture.locator('button:has-text("Yes")').click(); await page.waitForTimeout(200);
  st = await state();
  const sid = st.habitDefinitions.find(h => h.title === 'Read scripture').id;
  ok('Habits: Yes logs yesterday only', st.habitLogs[key(1)]?.[sid]?.status === 'yes' && !st.habitLogs[key(0)]?.[sid], await lastToast());
  await page.click('[data-log-day="0"]'); await page.waitForTimeout(150);
  ok('Habits: back to today shows unlogged', (await page.locator('.habit-item', { hasText: 'Read scripture' }).locator('button:has-text("Yes")').getAttribute('aria-pressed')) === 'false');

  // 6. Save toasts
  await page.goto(B + 'progress.html'); await page.waitForTimeout(400);
  await page.fill('#prayerIn', '7'); await page.click('#prayerForm button'); await page.waitForTimeout(150);
  ok('Toast: prayer minutes confirmed', /7 prayer minutes logged/.test(await lastToast()) && await page.$('.toast-success'), await lastToast());
  await page.goto(B + 'journal.html'); await page.waitForTimeout(400);
  await page.fill('#journal-text', 'Grateful today'); await page.press('#journal-text', 'Control+Enter'); await page.waitForTimeout(150);
  ok('Journal: Ctrl+Enter saves', (await state()).journal?.[0]?.text === 'Grateful today');
  ok('Journal: shortcut hint shown', (await page.$$('.key-hint')).length > 0);

  // 7. Focus keyboard + notes
  await page.goto(B + 'focus.html'); await page.waitForTimeout(500);
  const before = await page.textContent('#start');
  await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
  ok('Focus: Enter starts timer', (await page.textContent('#start')) !== before, `${before} -> ${await page.textContent('#start')}`);
  await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  ok('Focus: Enter pauses timer', (await page.textContent('#start')) !== 'Pause', await page.textContent('#start'));
  const notesTab = await page.$('[data-ftab="notes"]');
  if (notesTab) {
    await notesTab.click(); await page.waitForTimeout(300);
    const newBtn = await page.$('#new-note'); if (newBtn) { await newBtn.click(); await page.waitForTimeout(200); await page.click('.template >> nth=0'); await page.waitForTimeout(300); }
    await page.click('.note-body'); await page.keyboard.type('Hello note'); await page.keyboard.press('Control+s'); await page.waitForTimeout(200);
    ok('Notes: Ctrl+S confirms save', /Note saved/.test(await lastToast()), await lastToast());
  } else ok('Notes tab found', false);

  // 8. Calendar save toast + no errors elsewhere
  for (const p of ['calendar.html', 'faith.html', 'workouts.html', 'settings.html', 'start.html', 'future.html']) { await page.goto(B + p); await page.waitForTimeout(400); }
  ok('No page errors', !errors.length, errors.join(' | '));
  await browser.close();
})();
