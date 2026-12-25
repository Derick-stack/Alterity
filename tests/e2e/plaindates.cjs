// Dates read like dates everywhere: "Tue, Jan 19", never "2027-01-19". Fills the app with data, then opens
// every page, tab and folded section and looks for one that slipped through (labels for screen readers too).
const { chromium } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const PLACES = ['index.html', 'start.html', 'calendar.html', 'workouts.html', 'progress.html', 'journal.html', 'faith.html', 'habits.html', 'future.html', 'account.html', 'help.html', 'focus.html', ...['study', 'notes', 'glossary', 'guide', 'grades', 'missed', 'tests', 'planner', 'tutor'].map(part => `focus.html#${part}`), ...['profile', 'appearance', 'notifications', 'training', 'chat', 'data', 'account', 'legal'].map(part => `settings.html#${part}`)];
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'America/New_York', locale: 'en-US' });
  await ctx.addInitScript(state => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', state); }, JSON.stringify(filled()));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); });
  const raw = () => page.evaluate(() => {
    const found = new Set(); const pattern = /\b20\d\d-\d\d-\d\d\b/;
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) { const node = walk.currentNode; if (pattern.test(node.nodeValue) && !node.parentElement.closest('script,style,template')) found.add(node.nodeValue.trim().slice(0, 90)); }
    document.querySelectorAll('[aria-label],[title],[placeholder],[aria-valuetext]').forEach(element => ['aria-label', 'title', 'placeholder', 'aria-valuetext'].forEach(name => { const value = element.getAttribute(name); if (value && pattern.test(value)) found.add(`${name}: ${value.slice(0, 90)}`); }));
    return [...found];
  });
  for (const place of PLACES) {
    await page.goto('about:blank'); await page.goto(BASE + place); await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelectorAll('details').forEach(item => { item.open = true; }));
    await page.waitForTimeout(250);
    const seen = await raw();
    ok(!seen.length, `${place}: dates in words`, seen.join(' | '));
  }
  // Inside a workout, where the last time you did an exercise is shown.
  await page.goto(BASE + 'workouts.html'); await page.waitForTimeout(700);
  await page.locator('#week-plan').getByRole('button', { name: 'Start', exact: true }).first().click(); await page.waitForTimeout(900);
  const last = await page.evaluate(() => document.body.innerText.match(/Last time \([^)]*\)/)?.[0] || '');
  ok(/^Last time \((?!20\d\d-)[^)]+\)$/.test(last) && !(await raw()).length, 'inside a workout too', last || JSON.stringify(await raw()));
  // Search.
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(600);
  await page.click('.dock-search'); await page.waitForSelector('.search-sheet[open]');
  await page.fill('#site-search-input', 'chemistry test'); await page.waitForTimeout(300);
  const found = await page.locator('#site-search-results').innerText();
  ok(/Chemistry test/.test(found) && !/20\d\d-\d\d-\d\d/.test(found), 'and in search', found.slice(0, 200));
  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
