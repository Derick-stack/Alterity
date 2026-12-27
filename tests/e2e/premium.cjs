// Phone polish from real-iPhone screenshots: no header overlap, a tab bar that stays at the bottom,
// one menu, search at the top, gliding tab pills, a tree that grows, a tour that shows what it explains,
// no stray "null" text, and haptics that can be turned off.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = () => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, habitDefinitions: [{ id: 'h1', title: 'Read', schedule: 'daily' }] })); };
const pointer = (page, selector, xs, y) => page.evaluate(([selector, xs, y]) => {
  const row = document.querySelector(selector);
  const fire = (type, x) => row.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
  fire('pointerdown', xs[0]); xs.slice(1).forEach(x => fire('pointermove', x)); fire('pointerup', xs[xs.length - 1]);
}, [selector, xs, y]);
const swipeOn = (page, selector, points, gapMs = 0, holdMs = 0) => page.evaluate(async ([selector, points, gapMs, holdMs]) => {
  const target = document.querySelector(selector);
  const make = ([x, y]) => new Touch({ identifier: 3, target, clientX: x, clientY: y });
  const send = (type, point, touches) => target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches, changedTouches: [make(point)] }));
  send('touchstart', points[0], [make(points[0])]);
  if (holdMs) await new Promise(r => setTimeout(r, holdMs));
  for (const point of points.slice(1)) { if (gapMs) await new Promise(r => setTimeout(r, gapMs)); send('touchmove', point, [make(point)]); }
  send('touchend', points.at(-1), []);
}, [selector, points, gapMs, holdMs]);
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  await ctx.addInitScript(seed);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => { if (!/^Transition was aborted/.test(e.message)) errors.push(e.message); });

  // Header: logo, account and help never overlap, even signed in with a long name.
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => { document.querySelector('.auth-controls').innerHTML = '<a class="account-chip" href="account.html"><span class="avatar-initial">A</span><span class="account-name">A very long display name</span></a><button class="auth-signout">Sign out</button>'; });
  const boxes = await p.evaluate(() => [...document.querySelectorAll('.bar > *')].filter(e => getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length && !(e.classList.contains('bar-title'))).map(e => e.getBoundingClientRect()).map(r => [r.left, r.right]));
  const overlap = boxes.some((a, i) => boxes.some((b, j) => i !== j && a[0] < b[1] - 1 && b[0] < a[1] - 1));
  ok(!overlap, 'header items do not overlap when signed in', JSON.stringify(boxes));
  ok(!(await p.locator('.account-name').isVisible()) && !(await p.locator('.auth-signout').isVisible()), 'phone header shows the avatar only (name and Sign out live on Account)');

  // The fixed tab bar has no view-transition name (Safari drew it mid-page) and stays at the bottom after scrolling.
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('.dock')).viewTransitionName === 'none' && getComputedStyle(document.getElementById('site-header')).viewTransitionName === 'none'), 'tab bar and header are not page-transition snapshots');
  await p.evaluate(() => scrollTo(0, 1200)); await p.waitForTimeout(400);
  const dock = await p.locator('.dock').boundingBox();
  ok(dock.y + dock.height > 664 - 40, 'tab bar stays at the bottom after scrolling', JSON.stringify(dock));

  // One menu.
  await p.locator('.tabbar button.tab-link').click(); await p.waitForTimeout(500);
  ok(await p.evaluate(() => document.documentElement.classList.contains('drawer-open')) && !(await p.locator('#main-nav').isVisible()), 'More opens the side drawer, not a second menu');
  ok(await p.locator('#side-drawer').evaluate(el => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'the menu is solid, not see-through');
  ok(!(await p.locator('.drawer-btn').isVisible()), 'no duplicate menu button in the header on phones');
  // Slide along the menu: the highlight follows the finger and letting go opens that page.
  const first = await p.locator('#side-drawer a').nth(0).boundingBox();
  const target = await p.locator('#side-drawer a', { hasText: 'Habits' }).boundingBox();
  await p.evaluate(() => { window.__picks = []; new MutationObserver(() => window.__picks.push(document.querySelector('.drawer-pick').style.transform)).observe(document.querySelector('.drawer-pick'), { attributes: true }); });
  await swipeOn(p, '#side-drawer a', [[first.x + 40, first.y + 20], [first.x + 40, first.y + 60], [first.x + 40, target.y + 20]], 16, 260);
  await p.waitForURL(/habits\.html/, { timeout: 5000 }).catch(() => {});
  ok(/habits\.html/.test(p.url()), 'sliding a finger down the menu and letting go opens the page under it', p.url());
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  await p.locator('.tabbar button.tab-link').click(); await p.waitForTimeout(500);
  const d0 = await p.locator('#side-drawer').boundingBox();
  await swipeOn(p, '#side-drawer a', [[200, 300], [180, 302], [120, 304], [60, 305]], 16);
  await p.waitForTimeout(500);
  ok(!(await p.evaluate(() => document.documentElement.classList.contains('drawer-open'))) && d0.x > -2, 'swiping left drags the menu closed');
  await p.locator('.tabbar button.tab-link').click(); await p.waitForTimeout(500);
  await swipeOn(p, '#side-drawer a', [[200, 300], [190, 301], [170, 302]], 16);
  await p.waitForTimeout(400);
  ok(await p.evaluate(() => document.documentElement.classList.contains('drawer-open')) && (await p.locator('#side-drawer').boundingBox()).x > -2, 'a short drag springs back open');
  await p.keyboard.press('Escape'); await p.waitForTimeout(450);

  // Search at the top.
  await p.locator('.dock-search').click(); await p.waitForTimeout(450);
  const input = await p.locator('#site-search-input').boundingBox();
  ok(input.y < 120, 'search box sits at the top while you type', JSON.stringify(input));
  await p.keyboard.press('Escape');

  // Focus tabs: the pill follows a drag and lands on the tab under the finger.
  await p.goto(BASE + 'focus.html#timer', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
  const pill = await p.locator('.focus-tabs .glide-pill').boundingBox();
  const timerTab = await p.locator('[data-ftab=timer]').boundingBox();
  ok(Math.abs(pill.x - timerTab.x) < 3 && Math.abs(pill.width - timerTab.width) < 3, 'Focus tabs have a pill under the current tab');
  const notesTab = await p.locator('[data-ftab=notes]').boundingBox();
  await pointer(p, '.focus-tabs', [timerTab.x + 20, timerTab.x + 60, notesTab.x + 30, notesTab.x + 40], timerTab.y + timerTab.height / 2);
  await p.waitForTimeout(600);
  ok(await p.locator('[data-ftab=notes]').getAttribute('aria-selected') === 'true', 'dragging along the tabs opens the one you let go on');
  const pill2 = await p.locator('.focus-tabs .glide-pill').boundingBox();
  ok(Math.abs(pill2.x - notesTab.x) < 3, 'and the pill slides there');

  // Sound: one audio context, unlocked by your tap, reused for the preview and every sound after.
  await p.evaluate(() => { window.__contexts = 0; const Real = window.AudioContext; window.AudioContext = class extends Real { constructor(...a) { super(...a); window.__contexts++; } }; });
  await p.locator('#sound-white').evaluate(el => el.click()); await p.waitForTimeout(400);
  ok(/White noise is playing/.test(await p.locator('#ambient-status').textContent()), 'picking a sound says it is playing', await p.locator('#ambient-status').textContent());
  await p.locator('#sound-rain').evaluate(el => el.click()); await p.waitForTimeout(300);
  await p.locator('#sound-preview').evaluate(el => el.click()); await p.waitForTimeout(3400);
  ok(await p.evaluate(() => window.__contexts) === 1, 'the same audio context is reused (iPhone blocks new ones made by timers)', String(await p.evaluate(() => window.__contexts)));
  await p.locator('#sound-off').evaluate(el => el.click());
  ok((await p.locator('#ambient-status').textContent()) === 'Sound off', 'Off stops it');

  // The tree grows during focus.
  await p.locator('[data-ftab=timer]').click(); await p.waitForTimeout(300);
  const grow0 = Number(await p.$eval('#plant', e => e.style.getPropertyValue('--grow')));
  await p.clock?.install?.().catch(() => {});
  await p.locator('#start').click(); await p.waitForTimeout(2300);
  await p.evaluate(() => document.querySelector('#start').click());
  const grow1 = Number(await p.$eval('#plant', e => e.style.getPropertyValue('--grow')));
  ok(grow0 >= 0.55 && grow1 > grow0, 'the tree gets bigger as the session runs', `${grow0} → ${grow1}`);

  // Workouts: the "Jump to" row is at the top of the page and scrolls away (it doesn't follow you).
  await p.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; document.querySelector('#routine-builder').scrollIntoView(); });
  await p.waitForTimeout(500);
  const row = await p.locator('.page-jump').boundingBox();
  ok(row.y < 0, 'the Jump to row scrolls away instead of covering the page', JSON.stringify(row));
  await p.evaluate(() => scrollTo(0, 0));
  await p.locator('.page-jump a', { hasText: 'Routines' }).click();
  await p.waitForTimeout(400);
  const jumped = await p.locator('#routine-builder h2').boundingBox();
  ok(jumped.y > 60 && jumped.y < 400, 'a link still jumps to its section, clear of the header', JSON.stringify(jumped));
  ok(await p.locator('.page-jump').evaluate(el => el.offsetHeight < 70), 'it stays on one line');

  // Guided tour: the area is lit, not blurred, and the text is specific.
  await p.evaluate(() => scrollTo(0, 0));
  await p.locator('#help-trigger').click();
  await p.getByRole('button', { name: 'Replay guided tour' }).click(); await p.waitForTimeout(900);
  ok(await p.locator('dialog[open]').count() === 0 && await p.locator('.tour-card').isVisible(), 'the tour is a card, not a blocking modal over the page');
  const tip = await p.locator('#tour-tip').textContent();
  ok(!/Use its visible controls/.test(tip) && tip.length > 30, 'tour text says what the area is for', tip);
  const spot = await p.locator('.tour-spot').boundingBox();
  const card = await p.locator('.tour-card').boundingBox();
  const heading = await p.locator('[data-tour]:not([hidden]) h2').first().boundingBox();
  ok(spot && heading.y >= spot.y - 2 && heading.y < spot.y + spot.height, 'the spotlight is on the area');
  ok(heading.y + heading.height < card.y || heading.y > card.y + card.height, 'the card does not cover the area’s heading');
  await p.getByRole('button', { name: 'End tour' }).click();
  ok(await p.locator('.tour-spot').count() === 0, 'End tour removes it');

  // In the morning, with no plan from last night (or no sleep question), nothing says "null" on Today.
  {
    const early = await p.context().browser().newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
    await early.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
    const dawn = await early.newPage(); const at = new Date(); at.setHours(7, 30, 0, 0); await dawn.clock.install({ time: at });
    await dawn.goto(BASE + 'index.html', { waitUntil: 'networkidle' }); await dawn.waitForFunction(() => document.documentElement.dataset.ready === 'true');
    const said = await dawn.evaluate(() => { const box = document.querySelector('[data-today-moment]'); return { hidden: box.hidden, text: box.textContent }; });
    ok(!said.hidden && /This morning/.test(said.text) && !/null|undefined/.test(said.text), 'the morning strip on Today has no stray “null”', JSON.stringify(said));
    await early.close();
  }

  // No literal "null" on Faith (shared prayers) or anywhere on the main pages.
  for (const page of ['faith.html', 'habits.html', 'index.html']) {
    await p.goto(BASE + page, { waitUntil: 'networkidle' });
    const nulls = await p.evaluate(() => { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const found = []; while (walker.nextNode()) if (/^\s*(null|undefined)\s*$/.test(walker.currentNode.textContent)) found.push(walker.currentNode.parentElement.className); return found; });
    ok(!nulls.length, `${page}: no stray null/undefined text`, JSON.stringify(nulls));
  }

  // Skill trees wait in one closed section on Progress, with a tab for each: training, focus and every class.
  const tctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  const { day } = require('../filled-state.cjs');
  const fs = Array.from({ length: 6 }, (_, i) => ({ id: 's' + i, type: 'focus', date: day(-i), focusMinutes: i < 1 ? 50 : 25, withered: false }));
  await tctx.addInitScript(fs => { localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, focusSessions: fs, gardenHistory: fs.map(x => ({ sessionId: x.id, date: x.date, outcome: 'grown' })), studyNotebooks: ['General', 'Physics'], studyNotes: [{ id: 'n1', title: 'Forces', body: 'Q: Newton 2? :: F=ma', notebook: 'Physics', createdAt: 1, updatedAt: 1 }] })); }, fs);
  const t = await tctx.newPage();
  await t.goto(BASE + 'progress.html#levels', { waitUntil: 'networkidle' }); await t.waitForTimeout(400);
  const tree = name => t.locator(`#levels [data-skill-tree="${name}"]`);
  const treeTab = name => t.locator('#levels [role=tab]', { hasText: name });
  await treeTab('Focus').click();
  ok(await tree('Focus').locator('.skill-node').count() === 16, 'the Focus tree is on Progress');
  // 6 sessions: Sessions 1 and 5 done; Hours 1 done (2 h 55); Deep work 1 done; Consistency 3 done.
  ok((await tree('Focus').locator('.skill-count').textContent()).startsWith('5 of 16'), 'its count comes from your sessions', await tree('Focus').locator('.skill-count').textContent());
  ok(/Sessions · step 3 of 5/.test(await tree('Focus').locator('.skill-detail').textContent()), 'it opens on the step you are working on');
  await tree('Focus').locator('.skill-node[data-branch="Deep work"][data-step="2"]').dispatchEvent('click');
  ok(/Finish the step before it first|Opens after/.test(await tree('Focus').locator('.skill-detail').textContent()), 'tapping a locked step says what opens it');
  ok(/^Physics\s*\d+ of \d+/.test(await treeTab('Physics').textContent()), 'each class has a tab that shows how far along it is', await treeTab('Physics').textContent());
  await treeTab('Physics').click();
  ok(await tree('Physics').count() === 1 && !(await tree('Focus').count()), 'and you can switch between them');
  await tctx.close();

  // Habit Yes draws a check.
  await p.goto(BASE + 'habits.html', { waitUntil: 'networkidle' });
  await p.locator('.habit-status', { hasText: 'Yes' }).first().click(); await p.waitForTimeout(300);
  ok(await p.locator('.habit-status[aria-pressed=true] .check-draw.is-fresh').count() === 1, 'tapping Yes draws a checkmark');

  // Haptics setting.
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  const haptics = p.locator('#haptics');
  ok(await haptics.isChecked(), 'haptics are on by default');
  await haptics.evaluate(el => el.click());
  ok(await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).appPrefs.haptics === false), 'and can be turned off');
  ok(await p.evaluate(async () => { const m = await import('/js/haptics.js'); m.tick(); m.success(); m.warn(); return true; }), 'haptics never throw (no vibrate API here)');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
