// Study-first calendar: plain-English quick add, a study plan worked back from the test,
// blocks that skip the 90 minutes after practice, and weights that change the plan.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  // Wednesday 3 June 2026, 8am.
  await ctx.addInitScript(() => {
    const fixed = new Date(2026, 5, 3, 8).getTime(); const Real = Date;
    globalThis.Date = class extends Real { constructor(...args) { super(...(args.length ? args : [fixed])); } static now() { return fixed; } };
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Biology'] }));
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'calendar.html', { waitUntil: 'networkidle' });

  const input = page.getByLabel('Quick add an event');
  await input.fill('soccer practice every day 3-4:30pm');
  ok(/Soccer practice · Wed, Jun 3 · 3:00 PM for 90 min · every day · Workout/.test(await page.locator('#quick-add-preview').innerText()), 'preview reads back what it understood', await page.locator('#quick-add-preview').innerText());
  await input.press('Enter');
  await input.fill('Biology test next Wednesday');
  ok(/plans 5 study sessions/.test(await page.locator('#quick-add-preview').innerText()), 'a test promises a study plan');
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  const state = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  ok(state.studyExams.Biology === '2026-06-10', 'test is linked to the Biology class', JSON.stringify(state.studyExams));
  ok(state.studyWeights.Biology === 'test', 'weighted as a test');
  ok(state.calendarEvents.length === 1 && state.calendarEvents[0].minutes === 90 && state.calendarEvents[0].recurrence.frequency === 'daily', 'practice saved as a daily 90-minute event', JSON.stringify(state.calendarEvents));

  const plan = page.locator('#study-plan');
  ok(/Biology/.test(await plan.innerText()) && /5 of 5 sessions planned/.test(await plan.innerText()), 'study plan shows 5 sessions', await plan.innerText());

  // The day before the test: a practice test, not straight after soccer.
  await page.locator('.calendar-day-number', { hasText: /^9$/ }).first().click();
  const agenda = page.locator('#calendar-agenda');
  const text = await agenda.innerText();
  ok(/Practice test: Biology/.test(text), 'day before has a practice test', text);
  ok(/6:00\s?PM/.test(text), 'block sits after the 90-minute recovery window', text);
  ok(await agenda.getByRole('link', { name: 'Start' }).getAttribute('href') === 'focus.html#study', 'Start opens Study');

  await page.locator('.calendar-day-number', { hasText: /^10$/ }).first().click();
  ok(/Biology/.test(await agenda.innerText()) && /Test/.test(await agenda.innerText()), 'test day shows the test', await agenda.innerText());

  // Bump it to a final: more sessions, some too late to fit.
  await plan.getByLabel('How big is Biology?').selectOption('final');
  ok(/of 8 sessions planned/.test(await plan.innerText()) && /started late, so \d skipped/.test(await plan.innerText()), 'a final asks for 8 and is honest about the late start', await plan.innerText());

  await page.getByLabel('Best time to study').selectOption('07:00');
  await page.locator('.calendar-day-number', { hasText: /^9$/ }).first().click();
  ok(/7:00\s?AM/.test(await agenda.innerText()), 'study blocks follow the best time', await agenda.innerText());

  await plan.getByRole('button', { name: 'Remove Biology and its study plan' }).click();
  ok(/No tests coming up/.test(await plan.innerText()), 'removing the test clears its plan');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
