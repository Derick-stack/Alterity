// The first visit on a slow phone: Today shows before Meridian (the biggest part of the app) has arrived, and
// nothing typed in that moment is lost.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const today = readFileSync(`${__dirname}/../../index.html`, 'utf8');
  const starts = [...today.matchAll(/modulepreload" href="([^"]+)"/g)].map(match => match[1]);
  const weight = starts.reduce((sum, file) => sum + readFileSync(`${__dirname}/../../${file}`).length, 0);
  ok(!starts.some(file => /nadir|meridian-answers|commands|brain-dump|study\.js|tutor/.test(file)), 'Today starts without Meridian, its sorter or the study tools', starts.filter(file => /nadir|meridian-answers|commands|brain-dump|study\.js|tutor/.test(file)).join());
  ok(weight < 600_000, 'so it starts with well under 600 KB of code (was 1.3 MB)', String(weight));
  const settings = readFileSync(`${__dirname}/../../settings.html`, 'utf8');
  ok(!/nadir\.js|meridian-actions/.test(settings), 'Settings doesn’t load Meridian to show its chat count');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  // A slow connection: Meridian and the sorter take 2 seconds to arrive.
  await ctx.route(/\/js\/(nadir|brain-dump)\.js$/, async route => { await new Promise(done => setTimeout(done, 2000)); await route.continue(); });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + 'index.html#nadir');
  await page.waitForSelector('.today-card, #today', { state: 'attached', timeout: 1500 }).then(() => ok(true, 'Today shows before Meridian arrives'), () => ok(false, 'Today shows before Meridian arrives'));
  ok(!(await page.locator('#nadir[data-ready]').count()), 'Meridian is still on its way');
  await page.fill('#chatInput', 'What can you do?'); await page.press('#chatInput', 'Enter');
  ok(page.url().endsWith('index.html#nadir'), 'sending early doesn’t reload the page');
  await page.waitForSelector('#nadir[data-ready]', { state: 'attached', timeout: 8000 });
  const said = await page.waitForFunction(() => [...document.querySelectorAll('#nadir .nadir-msg')].some(item => /What can you do/.test(item.textContent)), null, { timeout: 5000 }).then(() => true, () => false);
  ok(said, 'what was typed early is sent once it arrives');
  await page.click('#clear-head > summary');
  await page.fill('#clear-input', 'buy flowers'); await page.click('#clear-head button[type=submit]');
  ok(await page.locator('#clear-head .clear-row').first().waitFor({ timeout: 6000 }).then(() => true, () => false), '“Clear your head” sorts once its sorter arrives');
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
