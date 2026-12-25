// Meridian as a mentor: typed commands become proposals you confirm, the Settings controls for what it
// can see and remember, and corrections after a 👎.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' })); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => { if (!/^Transition was aborted/.test(e.message)) errors.push(e.message); });
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  const say = async text => { await p.fill('#chatInput', text); await p.click('.nadir-form button[type=submit]'); await p.waitForTimeout(400); };
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  await say('Create a physics study session for tomorrow at 4pm');
  ok(await p.locator('.nadir-proposal').count() === 1 && /Physics study/.test(await p.locator('.nadir-proposal').innerText()), 'a command shows a proposal to review');
  ok((await state()).calendarEvents.length === 0, 'nothing changes before you confirm');
  await p.locator('[data-confirm]').click();
  const events = (await state()).calendarEvents;
  ok(events.length === 1 && events[0].title === 'Physics study' && events[0].time === '16:00', 'confirming adds the event', JSON.stringify(events));
  ok(await p.locator('.nadir-proposal-result').count() === 1, 'and the card says what happened');

  await say('Add learning electrical circuits to my goals');
  await p.locator('[data-cancel]').last().click();
  ok((await state()).goals.length === 0 && /Nothing was changed/.test(await p.locator('.nadir-proposal-result').last().innerText()), 'Cancel changes nothing');
  await p.waitForTimeout(650); // the same words again within 0.6 seconds count as a double tap (js/ui.js) and aren't sent twice
  await say('Add learning electrical circuits to my goals');
  await p.locator('[data-confirm]').last().click();
  ok((await state()).goals.some(goal => goal.title === 'Learning electrical circuits'), 'a goal can be added by asking');
  await say('Show me the projects I haven’t finished');
  ok(/Learning electrical circuits/.test(await p.locator('.nadir-bot').last().innerText()), 'it lists what you haven’t finished');
  await p.reload({ waitUntil: 'networkidle' });
  ok(await p.locator('[data-confirm]').count() === 0, 'after reload, finished proposals stay finished (no stray buttons)');

  // Settings: style, memory, what it can see.
  await p.goto(BASE + 'settings.html#chat', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('[data-panel=chat]')?.click());
  await p.selectOption('#ai-style', 'short');
  await p.locator('#ai-access input[value=goals]').evaluate(el => el.click());
  const prefs = (await state()).appPrefs;
  ok(prefs.aiStyle === 'short' && prefs.aiAccess.goals === false && prefs.aiAccess.study === true, 'reply style and what Meridian can see are saved', JSON.stringify(prefs.aiAccess));
  ok(await p.locator('#ai-memory').isChecked(), 'memory is on by default');
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
