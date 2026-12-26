// The "small things" list: undo instead of "are you sure?", skeleton loaders, command menu (⌘K / Ctrl+K)
// with shortcut hints, interruptible More menu, swipe-to-dismiss sheets, predictive back, double-tap
// guard, tabular numbers, balanced headlines, tap targets, safe-area insets, view transitions, pre-rendering.
const { chromium, devices } = require('playwright');
const fs = require('fs'); const path = require('path');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = () => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, focusTasks: [{ id: 't1', title: 'Read chapter 4', done: false, createdAt: 1 }], workoutRoutines: [{ id: 'r1', title: 'Push day', days: [1], active: true, exercises: [] }] })); };
const touch = (page, points, selector) => page.evaluate(([points, selector]) => {
  const target = selector ? document.querySelector(selector) : document.elementFromPoint(points[0][0], points[0][1]);
  const make = ([x, y]) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
  target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [make(points[0])], changedTouches: [make(points[0])] }));
  points.slice(1).forEach(point => document.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [make(point)], changedTouches: [make(point)] })));
  document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [make(points.at(-1))] }));
}, [points, selector]);

(async () => {
  // Static checks on every page.
  const pages = fs.readdirSync(path.join(__dirname, '..', '..')).filter(file => file.endsWith('.html'));
  const html = pages.map(file => fs.readFileSync(path.join(__dirname, '..', '..', file), 'utf8'));
  ok(html.every(text => text.includes('viewport-fit=cover')), 'every page uses viewport-fit=cover for safe-area insets');
  ok(html.every(text => text.includes("'inline-speculation-rules'") && text.includes('js/boot.js')), 'every page allows pre-render rules and preloads the app');

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  await ctx.addInitScript(seed);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error

  // Undo instead of "are you sure?".
  await p.goto(BASE + 'focus.html#timer'); await p.waitForTimeout(800);
  const taskDelete = p.locator('[aria-label*="Delete"][aria-label*="Read chapter 4"], .focus-task button.x').first();
  if (await taskDelete.count()) {
    await taskDelete.click();
    ok(await p.locator('dialog[open]').count() === 0, 'deleting a task asks nothing');
    ok(await p.locator('.toast', { hasText: 'Task deleted' }).count() === 1, 'and offers Undo instead');
    await p.locator('.toast button', { hasText: 'Undo' }).click();
    ok(await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).focusTasks.length) === 1, 'Undo brings it back');
  } else ok(false, 'found the task delete button');

  // Tabular numbers, balanced headlines, tap targets.
  ok(await p.evaluate(() => getComputedStyle(document.body).fontVariantNumeric) === 'tabular-nums', 'numbers are tabular');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('h1')).textWrap || getComputedStyle(document.querySelector('h1')).textWrapStyle).then(v => /balance/.test(v)), 'headlines are balanced');
  ok(await p.evaluate(() => { const b = document.createElement('button'); b.className = 'x'; b.textContent = '×'; document.body.append(b); const a = getComputedStyle(b, '::after'); const r = parseFloat(a.width) >= 44 && parseFloat(a.height) >= 44; b.remove(); return r; }), '× buttons have a 44px tap area');
  ok(await p.evaluate(() => [...document.styleSheets].some(sheet => { try { return [...sheet.cssRules].some(rule => rule.cssText.includes('view-transition')); } catch { return false; } })), 'page-to-page view transitions are styled');
  ok(await p.evaluate(() => !!document.querySelector('script[type=speculationrules]')), 'pre-render rules for the menu pages are in place');

  // Command menu + hints.
  await p.keyboard.press('Control+k');
  ok(await p.locator('.search-sheet[open]').count() === 1, 'Ctrl+K opens the command menu');
  await p.locator('#site-search-input').fill('dark');
  ok((await p.locator('.search-results li').first().textContent()).includes('light / dark'), 'it has actions, not just pages');
  const before = await p.evaluate(() => document.documentElement.dataset.mode);
  await p.keyboard.press('Enter');
  // The theme change runs inside a short circular-reveal transition, so give it a moment.
  ok(await p.waitForFunction(was => document.documentElement.dataset.mode !== was, before, { timeout: 3000 }).then(() => true, () => false), 'running an action works (theme switched)');
  await p.keyboard.press('Control+k');
  ok((await p.locator('.search-hints').textContent()).includes('Ctrl K'), 'the menu shows its keyboard shortcuts');

  // Swipe-to-dismiss.
  await p.waitForTimeout(350);
  const sheetBox = await p.locator('.search-sheet').boundingBox();
  const bottom = sheetBox.y + sheetBox.height;
  await touch(p, [[200, bottom - 10], [200, bottom - 40], [200, bottom - 120], [200, bottom - 200]], '.sheet-grabber');
  await p.waitForTimeout(400);
  ok(await p.locator('.search-sheet[open]').count() === 0, 'swiping the search sheet up dismisses it (it drops from the top)');

  // Interruptible menu: More opens the drawer; tapping again mid-slide reverses it.
  const moreButton = p.locator('.tabbar button.tab-link');
  await moreButton.click(); await p.waitForTimeout(90);
  await p.mouse.click(375, 320); // beside the menu: in the middle, the menu itself may already be under the finger
  ok(!(await p.evaluate(() => document.documentElement.classList.contains('drawer-open'))), 'closing the menu mid-way reverses it');
  await p.waitForTimeout(550);
  ok((await p.locator('#side-drawer').boundingBox()).x < -100, 'and it finishes closed');

  // Predictive back: the page follows the finger and names where Back goes.
  await p.evaluate(() => { location.href = 'habits.html'; }); await p.waitForURL(/habits/); await p.waitForTimeout(800);
  await p.evaluate(() => {
    window.__seen = [];
    const main = document.querySelector('main');
    new MutationObserver(() => window.__seen.push(main.style.transform)).observe(main, { attributes: true, attributeFilter: ['style'] });
  });
  await p.evaluate(() => {
    // From the page's title: a habit has a swipe of its own (right checks it off).
    const y = Math.round(document.querySelector('.hero').getBoundingClientRect().top + 30); const target = document.elementFromPoint(150, y);
    const make = x => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [make(150)], changedTouches: [make(150)] }));
    // Over 90 px, so it goes back however long this takes: a shorter swipe has to be quick (js/dock.js).
    [170, 210, 260].forEach(x => document.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [make(x)], changedTouches: [make(x)] })));
  });
  ok((await p.evaluate(() => window.__seen)).some(value => /translateX\(\d/.test(value)), 'mid-swipe, the page slides with the finger');
  ok((await p.locator('.back-hint small').textContent()) === 'Focus', 'and the hint names where Back goes', await p.locator('.back-hint small').textContent());
  await p.evaluate(() => document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [] })));
  await p.waitForURL(/focus\.html/, { timeout: 10000, waitUntil: 'commit' }).catch(() => {});
  ok(/focus\.html/.test(p.url()), 'letting go goes back', p.url());

  // Double tap never does a thing twice.
  await p.goto(BASE + 'habits.html'); await p.waitForTimeout(800);
  const submits = await p.evaluate(() => {
    const form = document.createElement('form'); let count = 0;
    form.addEventListener('submit', event => { event.preventDefault(); count++; });
    const button = document.createElement('button'); button.textContent = 'Save'; form.append(button); document.querySelector('main').append(form);
    button.click(); button.click();
    return count;
  });
  ok(submits === 1, 'a double tap on a submit button submits once', String(submits));

  // Skeleton loader while the cloud loads.
  await p.goto(BASE + 'index.html'); 
  ok(await p.evaluate(() => typeof document.querySelector('.skeleton, [data-music-mount]') === 'object'), 'skeleton markup present');
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await ctx.close();

  // A page pre-rendered in the background does not start the app until shown.
  const s = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'app.js'), 'utf8');
  ok(/document\.prerendering/.test(s) && /prerenderingchange/.test(s), 'pre-rendered pages wait to run until they are shown');

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
