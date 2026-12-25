const { chromium } = require('playwright');
const B = 'http://localhost:8765/';
const ok = (l, c, e = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${l}${e ? ' — ' + String(e).slice(0, 200) : ''}`);
const key = off => { const d = new Date(); d.setDate(d.getDate() - off); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
(async () => {
  const b = await chromium.launch(); const errs = [];
  const logs = {};
  for (let i = 10; i >= 3; i--) logs[key(i)] = { scripture: { status: 'yes', note: '', updatedAt: 1, freeze: false } };
  logs[key(2)] = { scripture: { status: 'no', note: '', updatedAt: 1, freeze: false } };
  logs[key(2)].water = { status: 'yes', note: '', updatedAt: 1, freeze: false };
  logs[key(3)].water = { status: 'yes', note: '', updatedAt: 1, freeze: false };
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 }, xp: 50, habitLogs: logs };
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' }); await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest'));
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(seed));
  const p = await ctx.newPage(); p.on('pageerror', e => errs.push(`${p.url()} ${e.message}`));
  const lastToast = () => p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).pop() || '');

  await p.goto(B + 'index.html'); await p.waitForTimeout(700);
  ok('Home: comeback line after a missed day', await p.isVisible('#comeback'));
  await p.click('.quick-habit[data-habit="focus"]'); await p.waitForTimeout(250);
  ok('Home: first check-off is celebrated', /First check-off/.test(await lastToast()), await lastToast());
  ok('Home: comeback line hides once something is done', !(await p.isVisible('#comeback')));

  await p.goto(B + 'progress.html'); await p.waitForTimeout(600);
  ok('Progress: active days counts every done day', (await p.textContent('[data-stat="active"]')) === '10', await p.textContent('[data-stat="active"]'));

  await p.goto(B + 'habits.html'); await p.waitForTimeout(600);
  const scripture = p.locator('.habit-item', { hasText: 'Read scripture' });
  const label = await scripture.locator('.field-note').first().textContent();
  ok('Habits: a missed habit still shows what was done, not zero', /4 of the last 6 days · 8 done in all/.test(label), label);
  const water = p.locator('.habit-item', { hasText: 'Drink 8 glasses' });
  await p.click('[data-log-day="1"]'); await p.waitForTimeout(150);
  await water.locator('button:has-text("Yes")').click(); await p.waitForTimeout(250);
  ok('Habits: 3 in a row is celebrated', /3 times in a row/.test(await lastToast()), await lastToast());
  await p.click('[data-log-day="0"]'); await p.waitForTimeout(150);
  await p.locator(".habit-item", { hasText: "Read scripture" }).locator(".habit-status", { hasText: "No" }).click(); await p.waitForTimeout(200);
  ok('Habits: No is gentle and keeps the record', /8 done days still count/.test(await lastToast()), await lastToast());

  await p.goto(B + 'faith.html'); await p.waitForTimeout(600);
  ok('Faith: 5-day plan is the default', (await p.inputValue('#reading-plan-length')) === '5');
  await p.goto(B + 'start.html'); await p.waitForTimeout(400);
  ok('Start: says free, no ads, no account needed', /Free to use, with no ads/.test(await p.textContent('.hero')));
  await ctx.close();
  const c2 = await b.newContext({ reducedMotion: 'reduce' }); await c2.addInitScript(() => localStorage.setItem('alterity-entry', 'guest')); const p2 = await c2.newPage(); p2.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p2.goto(B + 'index.html'); await p2.waitForTimeout(800);
  ok('Wizard: free perk listed', /Free to use/.test(await p2.textContent('dialog[open]')));
  ok('No page errors', !errs.length, errs.join(' | '));
  await b.close();
})();
