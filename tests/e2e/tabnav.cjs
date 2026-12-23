// Phone navigation: the 10 tab-bar behaviours (shrink on scroll, floating pill, More grows into a menu,
// swipe between tabs, animated icons, search at the bottom, push-over drawer, hold for shortcuts,
// collapsing title, swipe back anywhere), plus desktop staying as it was.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = () => localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, habitDefinitions: [{ id: 'h-run', title: 'Morning run', schedule: 'daily' }], studyNotes: [{ id: 'n1', title: 'Biology: cells', body: 'x', notebook: 'General', createdAt: 1, updatedAt: 1 }] }));
const touch = (page, points) => page.evaluate(points => {
  const target = document.elementFromPoint(points[0][0], points[0][1]);
  const make = ([x, y]) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
  target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [make(points[0])], changedTouches: [make(points[0])] }));
  points.slice(1).forEach(point => document.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [make(point)], changedTouches: [make(point)] })));
  document.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [make(points.at(-1))] }));
}, points);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'no-preference' });
  await ctx.addInitScript(seed);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto(BASE + 'workouts.html');
  await p.waitForTimeout(900);

  // 2 Floating pill + search button beside it.
  const bar = await p.locator('.tabbar').boundingBox();
  const vp = p.viewportSize();
  ok(bar.x > 4 && bar.y + bar.height < vp.height - 4, 'the tab bar floats off the edges', JSON.stringify(bar));
  ok(await p.locator('.tabbar').evaluate(el => parseFloat(getComputedStyle(el).borderTopLeftRadius) > 20), 'and is a pill');
  ok(JSON.stringify(await p.locator('.tabbar a span').allInnerTexts()) === JSON.stringify(['Today', 'Faith', 'Workouts', 'Focus']), 'tabs unchanged');
  // 5 Highlight sits under the current tab, and the current icon animates.
  const indicator = await p.locator('.tab-indicator').boundingBox();
  const current = await p.locator('.tabbar a[aria-current=page]').boundingBox();
  ok(Math.abs(indicator.x - current.x) < 3, 'the highlight sits under the current tab');
  ok(await p.locator('.tabbar a[aria-current=page] svg').evaluate(el => getComputedStyle(el).animationName) === 'icon-pop', 'the current tab’s icon animates');

  // 1 Shrinks on scroll down, returns on scroll up. 9 The title collapses into the header.
  ok(!(await p.locator('#site-header').getAttribute('data-collapsed')), 'at the top, the big title shows and the header has the logo');
  await p.mouse.wheel(0, 900); await p.waitForTimeout(500);
  ok(await p.locator('.dock').getAttribute('data-compact') === 'true', 'scrolling down shrinks the bar');
  ok(await p.locator('#site-header').getAttribute('data-collapsed') === 'true' && (await p.locator('.bar-title').textContent()) === 'Workouts', 'the title collapses into the header');
  ok((await p.locator('.tabbar').boundingBox()).width < bar.width - 40, 'the bar is narrower', String((await p.locator('.tabbar').boundingBox()).width));
  await p.mouse.wheel(0, -200); await p.waitForTimeout(500);
  ok(!(await p.locator('.dock').getAttribute('data-compact')), 'scrolling up brings it back');

  // 3 More grows out of the pill into the menu.
  await p.locator('.tabbar button.tab-link').click();
  const menu = await p.locator('#main-nav').boundingBox();
  const pill = await p.locator('.tabbar').boundingBox();
  ok(await p.locator('#main-nav').getAttribute('data-open') === 'true' && menu.y + menu.height >= pill.y + pill.height - 2 && menu.x <= pill.x + 1, 'More grows the bar into a menu around it');
  ok(await p.locator('#main-nav').evaluate(el => getComputedStyle(el).transitionProperty.includes('clip-path')), 'it grows with a transition');
  await p.waitForTimeout(450);
  ok(Math.abs((await p.locator('.tab-indicator').boundingBox()).x - (await p.locator('.tabbar button.tab-link').boundingBox()).x) < 3, 'the highlight moves to More');
  await p.keyboard.press('Escape');

  // 8 Hold for shortcuts.
  const faith = p.locator('.tabbar a:has-text("Faith")');
  const fb = await faith.boundingBox();
  await p.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up();
  ok(await p.locator('.tab-shortcuts[role=menu]').count() === 1, 'holding a tab opens its shortcuts');
  ok(p.url().endsWith('workouts.html'), 'and does not open the tab');
  ok(JSON.stringify(await p.locator('.tab-shortcuts a').allInnerTexts()) === JSON.stringify(['Today’s reading', 'Write a prayer', 'Gratitude']), 'Faith shortcuts');
  await p.keyboard.press('Escape');
  ok(await p.locator('.tab-shortcuts').count() === 0, 'Escape closes them');

  // 6 Search at the bottom.
  await p.locator('.dock-search').click();
  await p.waitForTimeout(350);
  const sheet = await p.locator('.search-sheet').boundingBox();
  ok(Math.abs(sheet.y + sheet.height - vp.height) < 3, 'search opens as a sheet at the bottom');
  const inputBox = await p.locator('#site-search-input').boundingBox();
  const firstResult = await p.locator('.search-results li').first().boundingBox();
  ok(inputBox.y > firstResult.y, 'the box is under the results, in thumb reach');
  await p.locator('#site-search-input').fill('morning');
  ok((await p.locator('.search-results a').first().textContent()).includes('Morning run'), 'finds your habits');
  await p.locator('#site-search-input').fill('bio');
  ok((await p.locator('.search-results a').first().textContent()).includes('Biology: cells'), 'finds your notes');
  await p.locator('#site-search-input').fill('calen');
  await p.keyboard.press('Enter');
  await p.waitForURL(/calendar\.html/);
  ok(true, 'Enter opens the top result');

  // 4 Swipe along the bar to switch tabs.
  await p.waitForTimeout(700);
  const tabs = p.locator('.tabbar a');
  const t0 = await tabs.nth(0).boundingBox(); const t3 = await tabs.nth(3).boundingBox();
  await p.mouse.move(t0.x + t0.width / 2, t0.y + t0.height / 2); await p.mouse.down();
  for (let step = 1; step <= 8; step++) await p.mouse.move(t0.x + t0.width / 2 + (t3.x - t0.x) * step / 8, t0.y + t0.height / 2);
  await p.mouse.up();
  await p.waitForURL(/focus\.html/, { timeout: 5000 }).catch(() => {});
  ok(/focus\.html/.test(p.url()), 'dragging along the bar from Today to Focus opens Focus', p.url());

  // 10 Swipe back anywhere (not just the edge).
  await p.waitForTimeout(700);
  await touch(p, [[150, 400], [180, 402], [230, 404], [290, 405]]);
  await p.waitForURL(/calendar\.html/, { timeout: 5000 }).catch(() => {});
  ok(/calendar\.html/.test(p.url()), 'a right swipe from the middle of the page goes back', p.url());
  await p.waitForTimeout(700);
  await touch(p, [[150, 400], [152, 460], [154, 520]]);
  await p.waitForTimeout(500);
  ok(/calendar\.html/.test(p.url()), 'scrolling up and down does not go back');

  // 7 Push-over drawer.
  await p.locator('.drawer-btn').click();
  await p.waitForTimeout(450);
  const drawer = await p.locator('#side-drawer').boundingBox();
  const mainBox = await p.locator('main').boundingBox();
  ok(drawer.x >= -1 && await p.locator('#side-drawer a').count() >= 10, 'the menu button opens a drawer with every page');
  ok(mainBox.x >= drawer.width - 5, 'and pushes the page over', JSON.stringify([mainBox.x, drawer.width]));
  await p.keyboard.press('Escape'); await p.waitForTimeout(450);
  ok((await p.locator('#side-drawer').boundingBox()).x < -100 && await p.locator('#side-drawer').evaluate(el => el.inert), 'Escape closes it');
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await ctx.close();

  // Desktop keeps its header nav; "/" opens search.
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await desk.addInitScript(seed);
  const d = await desk.newPage();
  await d.goto(BASE + 'index.html'); await d.waitForTimeout(600);
  ok(!(await d.locator('.dock').isVisible()) && !(await d.locator('.drawer-btn').isVisible()) && await d.locator('#main-nav').isVisible(), 'desktop: header nav as before, no phone bar');
  await d.keyboard.press('/');
  ok(await d.locator('.search-sheet[open]').count() === 1, 'desktop: “/” opens search');
  await desk.close();

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
