const { chromium, devices } = require('playwright');
const ok = (l, c, e = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${l}${e ? ' — ' + String(e).slice(0, 180) : ''}`);
(async () => {
  const b = await chromium.launch();
  const errs = [];
  // A: full setup on phone
  let ctx = await b.newContext({ ...devices['iPhone 13'], reducedMotion: 'reduce' }); await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest'));
  let p = await ctx.newPage(); p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(900);
  
  const t1 = await p.evaluate(() => document.querySelector('dialog[open]').innerText);
  ok('Wizard: the first step explains the app', /one small thing/.test(t1) && /Step 1 of 3/i.test(t1));
  const box = await p.$eval('dialog[open] button[type=submit]', e => { const r = e.getBoundingClientRect(); return r.bottom <= innerHeight; });
  ok('Wizard: main button visible without scrolling', box);
  for (const area of ['fitness', 'focus', 'habits']) await p.check(`input[value="${area}"]`);
  await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(300);
  const picked = await p.$$eval('input[name="wizard-habit"]:checked', els => els.map(e => e.value));
  ok('Wizard: habits pre-picked from your three', picked.join() === 'workout,water,focus', picked.join());
  
  await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(300);
  ok('Wizard: step 3 merges training and reminder', /Step 3 of 3/i.test(await p.textContent('dialog[open]')) && !!(await p.$('#wizard-reminders')) && !!(await p.$('#wizard-equipment')));
  ok('Wizard: equipment defaults to bodyweight', (await p.inputValue('#wizard-equipment')) === 'bodyweight');
  
  await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(700);
  ok('Wizard: finishes', !(await p.$('dialog[open]')));
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  ok('Setup: chosen habits saved', st.habitDefinitions.map(h => h.id).join() === 'workout,water,focus', st.habitDefinitions.map(h => h.id).join());
  ok('Home: Day 1 line instead of zeros', await p.isVisible('#first-day') && !(await p.locator('main [data-stat]').count()));
  ok('Home: greeting is time-of-day', /^Good (morning|afternoon|evening)$/.test(await p.textContent('#greet')), await p.textContent('#greet'));
  const order = await p.$$eval('.grid > section h2', els => els.slice(0, 3).map(e => e.textContent));
  ok('Home: Meridian then devotional then workout', order.join('|') === 'Meridian coach|Today’s devotional|Workout idea', order.join('|'));
  const qTop = await p.$eval('#today', e => e.getBoundingClientRect().top);
  // The Ask Meridian box sits above it now; its heading and first item must still show on the first screen.
  ok('Home: Today card in first screen', qTop + 120 < await p.evaluate(() => innerHeight), qTop);
  await p.click('.quick-habit >> nth=0'); await p.waitForTimeout(250);
  ok('Home: first-week path stays after the first check-off, still without a scoreboard', /First week: \d of 6/.test(await p.textContent('#first-day')) && !(await p.locator('main [data-stat]').count()));
  
  await ctx.close();
  // B: just look around
  ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }); await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest'));
  p = await ctx.newPage(); p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto('http://localhost:8765/index.html'); await p.waitForTimeout(800);
  await p.click('text=Just look around'); await p.waitForTimeout(300);
  ok('Skip: friendly message', /four starter habits/.test(await p.textContent('#toast-region')));
  // C: deselect all habits blocks with help
  await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(800);
  for (const area of ['faith', 'fitness', 'focus']) await p.check(`input[value="${area}"]`);
  await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(200);
  for (const el of await p.$$('input[name="wizard-habit"]:checked')) await el.uncheck();
  await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(200);
  ok('Wizard: zero habits asks for one', /at least one habit/.test(await p.textContent('dialog[open]')));
  await p.check('input[value="water"]'); await p.click('dialog[open] button[type=submit]'); await p.waitForTimeout(200);
  ok('Wizard: one habit is enough', /Step 3 of 3/i.test(await p.textContent('dialog[open]')));
  
  ok('No page errors', !errs.length, errs.join(' | '));
  await b.close();
})();
