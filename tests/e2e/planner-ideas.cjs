// The planner pieces, on a phone, signed out: "Clear your head" on Today, several lines sent to Meridian at once,
// sleep (Today's morning question, Progress, and "I slept 7 hours"), the day percent, one line a day, the word of
// the year and the life wheel, and "Your day at a glance".
const { chromium, devices } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const SHOTS = process.env.SHOTS || '';
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (state = filled(), hour = 15) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(hourOfDay => { const RealDate = Date; const shift = (() => { const d = new RealDate(); const t = new RealDate(d); t.setHours(hourOfDay, 5, 0, 0); return t - d; })();
      // A fixed hour of today, so the morning question and the calendar can be checked.
      class FakeDate extends RealDate { constructor(...args) { super(...(args.length ? args : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } }
      window.Date = FakeDate; }, hour);
    await ctx.addInitScript(s => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(`${page.url()} ${error.message}`); });
    return { ctx, page };
  };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const shot = async (page, name, target) => { if (!SHOTS) return; if (typeof target === 'string') await page.locator(target).screenshot({ path: `${SHOTS}/${name}.png` }); else await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  const msgs = page => page.locator('#nadir .nadir-msg');
  const ask = async (page, text) => { const before = await msgs(page).count(); await page.fill('#ask-input', text); await page.press('#ask-input', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(150); return msgs(page).last(); };
  const today = await (async () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

  // 1. Clear your head, on Today.
  const state = filled();
  state.focusTasks = []; state.sleepLogs = {};
  let { ctx, page } = await open(state, 15);
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(700);
  ok(await page.locator('#clear-head').isVisible() && !(await page.locator('#clear-input').isVisible()), 'Clear your head starts folded on Today');
  await page.click('#clear-head > summary');
  await page.fill('#clear-input', 'dentist tue 4pm\ngym every mon wed fri 7pm\nbuy flowers');
  await page.click('#clear-head button[type=submit]');
  const rows = page.locator('#clear-head .clear-row');
  await rows.first().waitFor({ timeout: 5000 }).catch(() => {});
  ok(await rows.count() === 3, 'three lines, three rows', await rows.count());
  const texts = await rows.allInnerTexts();
  ok(/Dentist/.test(texts[0]) && /every Monday, Wednesday and Friday/.test(texts[1]) && /to-do/.test(texts[2]), 'each one says where it goes', texts.join(' | '));
  await shot(page, 'clear-head', '#clear-head');
  await rows.nth(2).locator('input').uncheck();
  ok(/Add 2/.test(await page.locator('#clear-head .clear-actions button').first().innerText()), 'unticking one changes the button');
  await page.locator('#clear-head .clear-actions button').first().click();
  let saved = await data(page);
  ok(saved.calendarEvents.some(e => e.title === 'Dentist') && saved.calendarEvents.some(e => e.title === 'Gym') && !saved.focusTasks.some(t => t.title === 'Buy flowers'), 'only the checked ones are added');
  ok(await page.locator('#clear-input').inputValue() === '', 'the box is emptied');
  await page.locator('.toast button', { hasText: 'Undo' }).click();
  saved = await data(page);
  ok(!saved.calendarEvents.some(e => e.title === 'Dentist') && /dentist/.test(await page.locator('#clear-input').inputValue()), 'Undo takes them back out and puts the text back');

  // 2. Several lines to Meridian at once.
  let reply = await ask(page, 'hi');
  ok(await page.locator('#chatInput').isVisible(), 'the chat is open');
  { const before = await msgs(page).count(); await page.fill('#chatInput', 'chem quiz thursday\ncall grandma saturday at 11\nbuy poster board'); await page.press('#chatInput', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(150); }
  const card = page.locator('#nadir .nadir-proposal').last();
  ok(/Here’s where each one goes/.test(await card.innerText()) && /Chem quiz/.test(await card.innerText()) && /Buy poster board/.test(await card.innerText()), 'Meridian sorts several lines in one card', await card.innerText());
  await card.locator('button', { hasText: /Add all 3/ }).click(); await page.waitForTimeout(300);
  saved = await data(page);
  ok(Object.keys(saved.studyExams || {}).some(name => /^Chem quiz$/i.test(name)) && saved.calendarEvents.some(e => e.title === 'Call grandma') && saved.focusTasks.some(t => t.title === 'Buy poster board'), 'and adds them all', JSON.stringify([saved.calendarEvents.map(e => e.title), saved.focusTasks.map(t => t.title), await msgs(page).last().innerText()]));

  // 3. Sleep from chat, and the day percent.
  reply = await ask(page, 'I slept 6 and a half hours');
  await page.locator('#nadir .nadir-proposal').last().locator('button', { hasText: 'Log it' }).click(); await page.waitForTimeout(300);
  ok((await data(page)).sleepLogs[today] === 6.5, 'I slept 6 and a half hours is saved', JSON.stringify((await data(page)).sleepLogs));
  ok(await page.locator('[data-day-percent]').isVisible() && /% of today/.test(await page.locator('[data-day-percent-text]').innerText()), 'the day percent shows under the Daily Three', await page.locator('[data-day-percent-text]').innerText().catch(() => ''));

  // 4. Your day at a glance.
  await page.click('[data-glance]');
  const glance = page.locator('dialog.glance');
  await glance.waitFor();
  const all = await glance.innerText();
  ok(/Daily Three/.test(all) && /Today’s plan/.test(all) && /Habits/.test(all) && /Water/.test(all) && /Sleep/.test(all) && /6h 30m/.test(all) && /One line/.test(all), 'every part of today is on one screen', all.slice(0, 300));
  ok(/days until \d{4}/.test(all), 'with the countdown to the new year');
  await shot(page, 'glance');
  const water = (await data(page)).water?.[today] || 0;
  await glance.locator('[data-key=water-plus]').click(); await page.waitForTimeout(200);
  ok(((await data(page)).water?.[today] || 0) === water + 1, 'water can be added right there');
  ok(await page.evaluate(() => document.activeElement?.dataset?.key) === 'water-plus', 'and the button keeps focus after the redraw');
  const habit = glance.locator('.glance-tile', { hasText: 'Habits' }).locator('input[type=checkbox]').first();
  if (await habit.count()) { const was = await habit.isChecked(); await habit.click(); await page.waitForTimeout(200); ok(await glance.locator('.glance-tile', { hasText: 'Habits' }).locator('input[type=checkbox]').first().isChecked() !== was, 'a habit can be checked right there'); }
  const width = await page.evaluate(() => document.querySelector('dialog.glance').scrollWidth <= window.innerWidth + 1);
  ok(width, 'nothing runs off the side on a phone');
  await glance.locator('.glance-close').click(); await page.waitForTimeout(500);
  ok(!(await page.locator('dialog.glance').count()), 'Close closes it');
  reply = await ask(page, 'show me my day');
  await reply.locator('a', { hasText: /glance/ }).click(); await page.waitForTimeout(400);
  ok(await page.locator('dialog.glance').isVisible(), '“show me my day” opens it from the chat');
  await ctx.close();

  // 5. The morning question on Today, and the Progress card.
  const morning = filled(); morning.sleepLogs = {}; morning.tomorrowPlan = { date: '', text: '' };
  ({ ctx, page } = await open(morning, 8));
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(700);
  const askSleep = page.locator('.sleep-ask');
  ok(await askSleep.isVisible(), 'in the morning, Today asks how long you slept');
  await askSleep.locator('button', { hasText: '8h' }).click(); await page.waitForTimeout(300);
  ok((await data(page)).sleepLogs[today] === 8 && !(await page.locator('.sleep-ask').count()), 'one tap saves it and the question goes away');
  await page.goto(BASE + 'progress.html'); await page.waitForTimeout(700);
  ok(/8h/.test(await page.locator('#sleep .sleep-stats').innerText()), 'Progress shows last night');
  ok(await page.locator('#sleep .sleep-col').count() === 7, 'and seven nights');
  await page.fill('#sleep-hours', '7.5'); await page.click('#sleep .sleep-form button'); await page.waitForTimeout(200);
  ok((await data(page)).sleepLogs[today] === 7.5, 'last night can be fixed on Progress');
  await shot(page, 'sleep', '#sleep');

  // 6. One line a day, on the Journal.
  await page.goto(BASE + 'journal.html'); await page.waitForTimeout(700);
  await page.fill('#one-line-input', 'Finally beat my mile time');
  await page.click('#one-line .one-line-form button');
  ok(/Finally beat my mile time/.test(await page.locator('#one-line .one-line-mine').innerText()), 'one line a day is saved and shown');
  ok((await data(page)).journal.some(e => e.type === 'line' && e.date === today), 'in the Journal');
  await shot(page, 'one-line', '#one-line');

  // 7. Word of the year and the life wheel.
  await page.goto(BASE + 'future.html'); await page.waitForTimeout(700);
  await page.locator('#year-word-box .chip', { hasText: 'Steady' }).click();
  await page.fill('#year-why', 'Small steps, every day');
  await page.click('#year-word-box button:has-text("Save my word")');
  ok(/Steady/i.test(await page.locator('#year-word-box .year-word').innerText()), 'the word of the year is saved', await page.locator('#year-word-box').innerText());
  ok(await page.locator('#life-wheel svg.wheel polygon.wheel-now').count() === 1 && await page.locator('#life-wheel input[type=range]').count() === 8, 'the life wheel has eight parts and a shape');
  const before = await page.locator('#life-wheel polygon.wheel-now').getAttribute('points');
  await page.locator('#wheel-health').fill('9');
  ok(await page.locator('#life-wheel polygon.wheel-now').getAttribute('points') !== before, 'moving a slider reshapes the wheel');
  await page.locator('#wheel-money').fill('2');
  await page.click('#life-wheel button:has-text("Save this check-in")');
  saved = await data(page);
  ok(saved.lifeWheel[0]?.scores.health === 9 && saved.lifeWheel[0]?.scores.money === 2, 'the check-in is saved');
  ok(/Lowest right now: money/.test(await page.locator('.toast').last().innerText()), 'and names the lowest part');
  await shot(page, 'year', '#year-word-box'); await shot(page, 'wheel', '#life-wheel');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  ok(overflow, 'the Future page fits a phone');
  await ctx.close();

  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
