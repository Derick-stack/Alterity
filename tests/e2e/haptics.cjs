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

  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
