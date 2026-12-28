// Daily rhythm features for guests: Bible plans on Faith and Today, the evening strip and weekly
// note, the rest day, and hiding sections from Settings.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = extra => JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, name: 'Ada', ...extra });
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

async function open(browser, { at, state = {} } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  if (at) await ctx.clock.setFixedTime(at);
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, seed(state));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, errors };
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

(async () => {
  const browser = await chromium.launch();

  // 1. Bible plan: pick, read, Faith checks off, Today shows the next day.
  {
    const { ctx, page, errors } = await open(browser, { at: new Date(2026, 11, 16, 10) });
    await page.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
    const card = page.locator('#bible-plan');
    ok(await card.isVisible(), 'Faith page shows the Bible plan card');
    await card.getByLabel('Choose a plan').selectOption('gospels-30');
    ok(/10 minutes/.test(await card.innerText()), 'plan picker explains the daily load');
    await card.getByRole('button', { name: 'Start this plan' }).click();
    ok((await card.locator('[data-bible-ref]').innerText()) === 'Matthew 1–2', 'day 1 passage shown', await card.locator('[data-bible-ref]').innerText());
    const link = await card.getByRole('link', { name: /Open on BibleGateway/ }).getAttribute('href');
    ok(/biblegateway\.com\/passage\/\?search=Matthew%201-2&version=KJV/.test(link), 'Open passage links to the KJV text', link);
    ok(await card.getByRole('link', { name: /Open on BibleGateway/ }).getAttribute('target') === '_blank', 'passage opens in a new tab');
    await card.getByRole('button', { name: 'Mark day 1 read' }).click();
    let state = await saved(page);
    ok(state.biblePlan.done['1'] === '2026-12-16' && state.devotionalRead['2026-12-16'], 'reading saves the day and counts as the devotional');
    ok(/Read today/i.test(await card.innerText()) && (await card.locator('[data-bible-ref]').innerText()) === 'Matthew 3–5', 'next day ready to read ahead', await card.innerText());
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const faith = page.locator('[data-today-list] [data-area="faith"]');
    ok(/Faith done/.test(await faith.innerText()), 'Faith is checked off on Today automatically', await faith.innerText());
    ok(errors.length === 0, 'no page errors (Bible plan)', errors.join(' | '));
    await ctx.close();
  }

  // 2. A plan two days behind: Today shows the unread day, not the calendar day.
  {
    const { ctx, page } = await open(browser, { at: new Date(2026, 11, 16, 14), state: { biblePlan: { id: 'bible-365', startDate: '2026-12-13', done: { 1: '2026-12-13' } } } });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const faith = page.locator('[data-today-list] [data-area="faith"]');
    ok(/Day 2: Genesis 4–6/.test(await faith.innerText()), 'Today suggests the next unread day', await faith.innerText());
    await page.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
    ok(/3 days to catch up, no rush/.test(await page.locator('#bible-plan').innerText()), 'behind is shown kindly', await page.locator('#bible-plan').innerText());
    await ctx.close();
  }

  // 3. Evening on a Sunday: the evening strip and the weekly note; a plan made tonight shows tomorrow morning.
  {
    const sunday = new Date(2026, 11, 20, 19, 30);
    const done = {};
    for (const offset of [1, 2, 3]) { const d = new Date(sunday); d.setDate(d.getDate() - offset); done[keyOf(d)] = { faith: true, fitness: true, focus: true }; }
    const { ctx, page, errors } = await open(browser, { at: sunday, state: { dailyChecks: done } });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const strip = page.locator('[data-today-moment]');
    ok(await strip.isVisible() && /This evening/i.test(await strip.innerText()), 'evening strip shows after 5 pm');
    await strip.getByLabel('How did today go?').fill('Prayed before practice');
    await strip.getByRole('button', { name: 'Save' }).click();
    ok(/reflection saved/.test(await strip.innerText()), 'evening reflection saves');
    await strip.getByLabel('First thing tomorrow').fill('Finish the essay intro');
    await strip.getByRole('button', { name: 'Plan it' }).click();
    const state = await saved(page);
    ok(state.journal.some(entry => entry.type === 'evening' && entry.text === 'Prayed before practice'), 'reflection is in the private journal');
    ok(state.tomorrowPlan.text === 'Finish the essay intro' && state.tomorrowPlan.date === '2026-12-21' && state.focusTasks.some(task => task.title === 'Finish the essay intro'), 'tomorrow’s plan is saved and added to Focus tasks');
    const note = page.locator('#weekly-note');
    ok(await note.isVisible(), 'weekly note shows on Sunday evening');
    ok(/all three on 3 of 7 days/.test(await note.innerText()), 'weekly note uses the real week', await note.innerText());
    ok(/Written on this device/.test(await note.innerText()), 'guest note is written on the device, no AI');
    await note.getByRole('button', { name: 'Hide until next week' }).click();
    ok(!(await note.isVisible()), 'weekly note can be hidden for the week');
    ok(errors.length === 0, 'no page errors (evening)', errors.join(' | '));
    await ctx.close();

    const morning = await open(browser, { at: new Date(2026, 11, 21, 8), state: { tomorrowPlan: { date: '2026-12-21', text: 'Finish the essay intro' } } });
    await morning.page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const strip2 = morning.page.locator('[data-today-moment]');
    ok(await strip2.isVisible() && /plan from last night: Finish the essay intro/.test(await strip2.innerText()), 'morning shows last night’s plan', await strip2.innerText());
    ok(await morning.page.locator('[data-today-list] [data-area="faith"] .today-go:not(.quiet)').count() === 1, 'morning leads with Faith');
    await morning.ctx.close();
  }

  // 4. Rest day and the monthly saver on Today; Settings hides sections and pages.
  {
    const sunday = new Date(2026, 11, 20, 13);
    const checks = {};
    for (const offset of [1, 3, 4]) { const d = new Date(sunday); d.setDate(d.getDate() - offset); checks[keyOf(d)] = { faith: true, fitness: true, focus: true }; }
    const { ctx, page, errors } = await open(browser, { at: sunday, state: { dailyChecks: checks, restDay: 0 } });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const foot = await page.locator('[data-today-foot]').innerText();
    ok(/Rest day: your streak is safe/.test(foot), 'rest day message on Today', foot);
    ok(/Full-day streak: 3/.test(foot), 'the saver bridged Thursday so the streak is 3', foot);
    await page.goto(BASE + 'settings.html#profile', { waitUntil: 'networkidle' });
    ok(await page.locator('#rest-day').inputValue() === '0', 'rest day shows in Settings');
    await page.locator('#rest-day').selectOption('6');
    await page.getByRole('switch', { name: 'Daily challenge' }).uncheck();
    await page.getByRole('switch', { name: 'Calendar' }).uncheck();
    const state = await saved(page);
    ok(state.restDay === 6 && state.hiddenSections.includes('challenge') && state.hiddenSections.includes('calendar'), 'Settings saves rest day and hidden sections', JSON.stringify(state.hiddenSections));
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    ok(await page.locator('[data-section="challenge"]').isHidden(), 'Challenge card is hidden');
    ok(!/challenge/.test(await page.locator('[data-more-list]').innerText()), 'More for today summary drops it');
    ok(await page.locator('#main-nav a[href="calendar.html"]').count() === 0, 'Calendar leaves the menu');
    await page.goto(BASE + 'calendar.html', { waitUntil: 'networkidle' });
    ok(await page.locator('#main-nav a[href="calendar.html"]').count() === 1, 'a hidden page still works when opened directly');
    ok(errors.length === 0, 'no page errors (settings)', errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
