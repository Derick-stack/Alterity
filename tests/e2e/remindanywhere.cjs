// Calendar reminders go off on any page while Alterity is open, not only on the Calendar, and only once.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const now = new Date(Date.now() - 60000);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 }, calendarEvents: [
    { id: 'ev-due', title: 'Call grandma', date: key(now), time: hhmm, type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: true, remindedFor: '' },
    { id: 'ev-quiet', title: 'No reminder here', date: key(now), time: hhmm, type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '' }] };
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, seed);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:8765/index.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  const toasts = await page.locator('#toast-region').innerText();
  ok(/Call grandma/.test(toasts), 'a due reminder shows on Home', toasts);
  ok(!/No reminder here/.test(toasts), 'events without a reminder stay quiet');
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  ok(state.calendarEvents.find(e => e.id === 'ev-due').remindedFor === key(new Date()), 'it is marked as sent for today');
  await page.goto('http://localhost:8765/habits.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  ok(!/Call grandma/.test(await page.locator('#toast-region').innerText()), 'and it does not repeat on the next page');
  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
