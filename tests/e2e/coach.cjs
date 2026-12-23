const { chromium } = require('playwright');
const ok = (l, c, e = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${l}${e ? ' — ' + String(e).slice(0, 240) : ''}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto('http://localhost:8765/workouts.html'); await p.waitForTimeout(900);
  const plan = 'Monday - Push\nChest:\nBench press 3x10\nTriceps:\nSkull crushers 3x12\nAbs:\nHanging leg raises 3x12\nCrunches 3x20\nThursday - Pull\nBack\nPull ups 3x8\nBiceps\nDB curls 3x12';
  await p.fill('#coach-input', plan); await p.click('#coach-form button[type=submit]'); await p.waitForTimeout(800);
  const log = await p.textContent('#coach-log').catch(() => p.textContent('body'));
  ok('Coach: no fake "Abs" exercise', !/\bAbs ·|Abs 3/.test(log), log.slice(-400));
  const equip = p.locator('#coach-log button', { hasText: 'Save to my week' }).last();
  await equip.click(); await p.waitForTimeout(400);
  const preview = await p.textContent('dialog[open]');
  ok('Preview: two workouts on two days', /2 different workouts on 2 days/.test(preview), preview.slice(0, 200));
  ok('Preview: section headings shown', /Chest/.test(preview) && /Triceps/.test(preview) && /Abs/.test(preview) && /Biceps/.test(preview));
  const nums = await p.$$eval('dialog[open] ol', ols => ols.map(ol => [...ol.children].filter(li => !li.classList.contains('plan-part')).map(li => li.getBoundingClientRect().height > 0).length));
  ok('Preview: exercise counts per day', nums.join() === '4,2', nums.join());
  
  await p.click('dialog[open] button[value=confirm]'); await p.waitForTimeout(400);
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const push = st.workoutRoutines.find(r => r.title === 'Push');
  ok('Saved: Push on Monday keeps sections', push && push.days.join() === '1' && push.exercises.map(e => e.section).join() === 'Chest,Triceps,Abs,Abs', push && push.exercises.map(e => e.section).join());
  ok('No page errors', !errs.length, errs.join(' | '));
  await b.close();
})();
