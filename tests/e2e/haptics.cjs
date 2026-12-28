// Haptics after getting things done, on an Android phone (navigator.vibrate is recorded, not felt): a light tick
// for a check, a firmer one for something saved or confirmed, the longest when all three are done, and
// nothing at all with Haptics off in Settings.
const { chromium, devices } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const TICK = '8', DONE = '[12,50,20]', DAY = '[15,60,15,60,40]';
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async state => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(() => { window.__felt = []; Object.defineProperty(navigator, 'vibrate', { value: pattern => { window.__felt.push(JSON.stringify(pattern)); return true; }, configurable: true }); });
    await ctx.addInitScript(s => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(`${page.url()} ${error.message}`); });
    return { ctx, page };
  };
  const felt = page => page.evaluate(() => window.__felt.splice(0));

  // Today: one of your three, then the third one, then a habit.
  const state = filled();
  state.dailyChecks = {}; state.dailyDone = {}; state.habitLogs = {}; state.focusSessions = []; state.workoutLogs = []; state.journal = []; state.faithLogs = {}; state.studyDays = {};
  let { ctx, page } = await open(state);
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(900);
  await felt(page);
  const checks = page.locator('#today .today-check:not([disabled])');
  const count = await checks.count();
  ok(count >= 1, 'there is something to check on Today', count);
  await checks.first().click(); await page.waitForTimeout(250);
  let got = await felt(page);
  ok(got.length === 1 && got[0] === TICK, 'checking one of your three is a light tick', got);
  await page.waitForTimeout(400);
  while (await page.locator('#today .today-check[aria-pressed=false]:not([disabled])').count()) { await page.locator('#today .today-check[aria-pressed=false]:not([disabled])').first().click(); await page.waitForTimeout(450); }
  got = await felt(page);
  ok(got.includes(DAY), 'finishing all three is the long one', got);
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(900); await felt(page);
  const habit = page.locator('#quick-habits button').first();
  if (await habit.count()) { await habit.click(); await page.waitForTimeout(250); got = await felt(page); ok(got.length >= 1 && got[0] === TICK, 'a habit from Today is a tick', got); }

  // A Meridian card confirmed: the firmer one, once (not again for its "saved" message).
  await page.waitForTimeout(400); await felt(page);
  await page.fill('#ask-input', 'dentist friday at 4'); await page.press('#ask-input', 'Enter');
  await page.locator('#nadir [data-confirm]').last().waitFor();
  await felt(page);
  await page.locator('#nadir [data-confirm]').last().click(); await page.waitForTimeout(300);
  got = await felt(page);
  ok(got.length === 1 && got[0] === DONE, 'confirming a Meridian card is felt once, firmly', got);

  // Water on Progress: a tick. A message carried over from the page before is not felt.
  await page.goto(BASE + 'progress.html'); await page.waitForTimeout(900); await felt(page);
  await page.click('#wPlus'); await page.waitForTimeout(250);
  got = await felt(page);
  ok(got.length >= 1 && got[0] === TICK, 'a glass of water is a tick', got);
  await page.evaluate(() => sessionStorage.setItem('alterity-message', JSON.stringify({ message: 'Saved', success: true })));
  await page.reload(); await page.waitForTimeout(900);
  got = await felt(page);
  ok(!got.length, 'a message carried over from the last page is not felt', got);
  await ctx.close();

  // Haptics off in Settings: nothing.
  const off = filled(); off.appPrefs = { ...(off.appPrefs || {}), haptics: false }; off.dailyChecks = {}; off.dailyDone = {};
  ({ ctx, page } = await open(off));
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(900); await felt(page);
  await page.locator('#today .today-check:not([disabled])').first().click(); await page.waitForTimeout(250);
  await page.goto(BASE + 'progress.html'); await page.waitForTimeout(900); await page.click('#wPlus'); await page.waitForTimeout(250);
  got = await felt(page);
  ok(!got.length, 'with Haptics off, nothing vibrates', got);
  await page.goto(BASE + 'settings.html'); await page.waitForTimeout(900);
  ok(/check off a habit/.test(await page.locator('#haptics').locator('xpath=ancestor::div[contains(@class,"setting-row")]').innerText()), 'Settings says what it does');
  await ctx.close();

  // iPhone: Safari only ticks when your own tap flips a switch, so armed buttons carry a see-through one.
  const iphone = async st => {
    const c = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await c.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await c.addInitScript(s => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(st));
    const p = await c.newPage(); p.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(`${p.url()} ${error.message}`); });
    return { ctx: c, page: p };
  };
  const flips = (page, selector) => page.evaluate(sel => [...document.querySelectorAll(sel)].map(el => el.querySelector(':scope > [data-haptic-label] input[switch]')?.checked ?? null), selector);
  const fresh = filled(); fresh.dailyChecks = {}; fresh.dailyDone = {}; fresh.habitLogs = {};
  ({ ctx, page } = await iphone(fresh));
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(1000);
  const before = await flips(page, '#today .today-check');
  ok(before.length && before.every(v => v === false), 'on an iPhone, the Daily Three checks carry a hidden switch', before);
  const pressedBefore = await page.locator('#today .today-check').first().getAttribute('aria-pressed');
  await page.locator('#today .today-check').first().tap(); await page.waitForTimeout(600);
  const pressedAfter = await page.locator('#today .today-check').first().getAttribute('aria-pressed');
  ok(pressedBefore === 'false' && pressedAfter === 'true', 'the tap still checks it, once', `${pressedBefore} → ${pressedAfter}`);
  const habitSwitch = await flips(page, '#quick-habits .quick-habit');
  if (habitSwitch.length) {
    const label = page.locator('#quick-habits .quick-habit').first();
    await label.tap(); await page.waitForTimeout(300);
    ok((await flips(page, '#quick-habits .quick-habit'))[0] !== null, 'habit buttons are armed again after Today redraws them');
  }
  // The switch flipping is what plays the tick: check it on a button that isn't redrawn by its own tap.
  await page.goto(BASE + 'progress.html'); await page.waitForTimeout(900);
  const w0 = await flips(page, '#wPlus');
  const glasses0 = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).water?.[Object.keys(JSON.parse(localStorage.getItem('lassitude')).water || {}).sort().pop()] ?? 0);
  await page.locator('#wPlus').tap(); await page.waitForTimeout(400);
  const w1 = await flips(page, '#wPlus');
  ok(w0[0] === false && w1[0] === true, 'a tap flips the hidden switch (that is the tick)', `${w0} → ${w1}`);
  ok(await page.locator('#water [data-haptic-label]').evaluate(el => getComputedStyle(el).opacity !== '0' && el.getBoundingClientRect().width > 20 && !el.textContent.trim()), 'the switch covers the button and adds nothing you can see or read');
  await ctx.close();

  // A "Log set" button is a form's submit button: it still sends its form, once.
  const lift = filled(); lift.workoutPrefs = { ...(lift.workoutPrefs || {}), setRest: 0, exerciseRest: 0 };
  ({ ctx, page } = await iphone(lift));
  await page.goto(BASE + 'workouts.html'); await page.waitForTimeout(1000);
  const start = page.getByRole('button', { name: /^Start/ }).first();
  if (await start.count()) {
    await start.tap(); await page.waitForTimeout(800);
    const logSet = page.locator('.set-log-form button[type=submit]');
    if (await logSet.count()) {
      await page.evaluate(() => { window.__sent = 0; document.addEventListener('submit', () => { window.__sent += 1; }, true); });
      await logSet.tap(); await page.waitForTimeout(600);
      const sent = await page.evaluate(() => window.__sent);
      ok(sent === 1, 'Log set still sends its form, once', sent);
    } else ok(true, 'no set form on this routine');
  }
  await ctx.close();

  // Haptics off: the switch can't flip, so an iPhone feels nothing either.
  const offI = filled(); offI.appPrefs = { ...(offI.appPrefs || {}), haptics: false };
  ({ ctx, page } = await iphone(offI));
  await page.goto(BASE + 'progress.html'); await page.waitForTimeout(900);
  await page.locator('#wPlus').tap(); await page.waitForTimeout(400);
  ok((await flips(page, '#wPlus'))[0] === false, 'with Haptics off, the iPhone switch stays still');
  await ctx.close();

  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
