// Motion set: scale in, parallax, pinned section, marquee, hover lift, and reduced motion.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 } };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, seed);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(BASE + 'start.html', { waitUntil: 'networkidle' });

  // Marquee
  const m = await page.evaluate(() => { const t = document.querySelector('.marquee-track'); return { n: t.children.length, anim: getComputedStyle(t).animationName, hidden: t.parentElement.getAttribute('aria-hidden') }; });
  ok(m.n === 22 && m.anim === 'marquee', 'marquee loops a doubled row', JSON.stringify(m));
  const examples = await page.evaluate(() => { const all = [...document.querySelectorAll('.marquee-track > *')]; return { dead: all.filter(item => !item.matches('a[href]')).map(item => item.textContent), twice: all.slice(11).filter(item => item.getAttribute('aria-hidden') !== 'true' || item.tabIndex !== -1).length, first: all.slice(0, 11).filter(item => item.getAttribute('aria-hidden')).length }; });
  ok(!examples.dead.length && !examples.twice && !examples.first, 'every example goes somewhere, and screen readers and keyboards meet each one once', JSON.stringify(examples));
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the marquee never widens the page');

  // Parallax
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('.hero h1')).animationName === 'hero-drift'), 'the page title drifts as you scroll (scroll timeline)');

  // Pinned section
  await page.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
  const steps = page.locator('[data-pin-step]');
  const stage = page.locator('.pin-stage');
  const labels = []; const tops = [];
  for (let i = 0; i < 4; i++) {
    await steps.nth(i).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(250);
    labels.push(await stage.locator('.pin-label').textContent());
    tops.push(Math.round((await stage.boundingBox()).y));
  }
  ok(labels.join('|') === 'Morning|During the day|Training|Evening', 'the pinned panel changes with each part of the day', labels.join('|'));
  const held = tops.slice(1);
  const headerBottom = await page.evaluate(() => document.getElementById('site-header').getBoundingClientRect().bottom);
  ok(Math.max(...held) - Math.min(...held) <= 2 && held[0] >= headerBottom - 1 && held[0] < 200, 'the panel holds still just under the header while the steps scroll', `${tops.join(',')} header ${headerBottom}`);
  ok(await page.locator('.pin-dots i.is-on').count() === 4, 'its progress dots fill as you go');

  // Scale in
  await page.evaluate(() => { const d = document.createElement('dialog'); d.className = 'dialog'; d.textContent = 'x'; document.body.append(d); d.showModal(); });
  ok(await page.evaluate(() => getComputedStyle(document.querySelector('dialog.dialog[open]')).animationName === 'scale-in'), 'dialogs scale in');
  await page.evaluate(() => document.querySelector('dialog.dialog[open]').close());

  // Hover lift: only with a mouse (this context is a phone-like touch screen in the next check).
  const desk = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 900 } });
  await desk.addInitScript(s => localStorage.setItem('lassitude', JSON.stringify(s)), seed);
  const dp = await desk.newPage();
  await dp.goto(BASE + 'start.html', { waitUntil: 'networkidle' });
  const link = dp.locator('.guide-toc a').first();
  await link.hover(); await dp.waitForFunction(el => getComputedStyle(el).transform !== 'none', await link.elementHandle(), { timeout: 5000 }).catch(() => {});
  ok(await link.evaluate(el => getComputedStyle(el).transform !== 'none'), 'a tile lifts under the mouse');
  // A mouse resting on the bottom edge: what lifts must not slip out from under it, drop back, and shake.
  for (const [tag, cls, name] of [['button', '', 'a button'], ['a', 'btn', 'a link button'], ['section', 'card', 'a card'], ['article', 'program-item', 'a program'], ['button', 'template', 'a note template'], ['li', 'agenda-item', 'a calendar row']]) {
    await dp.mouse.move(3, 3);
    await dp.evaluate(([tag, cls]) => { document.querySelector('#lifts')?.remove(); const el = document.createElement(tag); el.id = 'lifts'; el.className = cls; el.textContent = 'Lifts'; el.style.cssText = 'position:fixed;left:200px;top:300px;width:320px;height:120px;margin:0;z-index:99999'; document.body.append(el); }, [tag, cls]);
    await dp.waitForTimeout(200); await dp.mouse.move(360, 419); await dp.waitForTimeout(500);
    const seen = { places: new Set(), lifted: '' };
    for (let i = 0; i < 24; i += 1) { await dp.mouse.move(360 + (i % 2), 419); await dp.waitForTimeout(25); const now = await dp.locator('#lifts').evaluate(el => [el.getBoundingClientRect().top.toFixed(1), getComputedStyle(el).transform]); seen.places.add(now[0]); [, seen.lifted] = now; }
    seen.places = seen.places.size;
    ok(seen.places === 1 && seen.lifted !== 'none', `the mouse on the bottom edge of ${name}: it lifts and holds still`, JSON.stringify(seen));
  }
  await dp.evaluate(() => document.querySelector('#lifts').remove());
  // Pressing shrinks a button a little. A press near its edge still counts.
  const edges = await dp.evaluate(() => { const b = document.createElement('button'); b.type = 'button'; b.id = 'wide'; b.textContent = 'Wide'; b.style.cssText = 'position:fixed;left:200px;top:300px;width:600px;margin:0;z-index:99999'; b.addEventListener('click', () => { window.pressed = (window.pressed || 0) + 1; }); document.body.append(b); const r = b.getBoundingClientRect(); return [[r.left + 2, r.top + r.height / 2], [r.right - 2, r.top + r.height / 2], [r.left + 300, r.top + 1], [r.left + 300, r.bottom - 1]]; });
  for (const [x, y] of edges) { await dp.mouse.move(400, 700); await dp.waitForTimeout(250); await dp.mouse.move(x, y); await dp.waitForTimeout(250); await dp.mouse.down(); await dp.waitForTimeout(200); await dp.mouse.up(); }
  ok(await dp.evaluate(() => window.pressed) === 4, 'a mouse press right at a button’s edge still counts', `${await dp.evaluate(() => window.pressed)} of 4`);
  // Pressing and then sliding off still cancels, also in a row of pills, which don't lift or shrink.
  for (const cls of ['', 'segmented-pills']) {
    await dp.evaluate(name => { const b = document.querySelector('#wide'); window.pressed = 0; b.style.cssText = 'width:600px;margin:0'; const holder = document.querySelector('#holder') || document.createElement('div'); holder.id = 'holder'; holder.className = name; holder.style.cssText = 'position:fixed;left:200px;top:300px;width:600px;z-index:99999;padding:0;border:0'; document.body.append(holder); holder.append(b); }, cls);
    await dp.mouse.move(400, 324); await dp.waitForTimeout(200); await dp.mouse.down(); await dp.waitForTimeout(150); await dp.mouse.move(400, 600); await dp.waitForTimeout(60); await dp.mouse.up();
    ok(await dp.evaluate(() => window.pressed) === 0, `pressing a button${cls ? ' in a row of pills' : ''} and sliding off it still cancels`);
  }
  const phone = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pp = await phone.newPage();
  await pp.goto(BASE + 'start.html', { waitUntil: 'networkidle' });
  ok(await pp.evaluate(() => !matchMedia('(hover:hover) and (pointer:fine)').matches), 'on a touch phone the lift rules are off (no stuck hover)');
  // A slow tap near the edge of a wide button on a phone.
  const spots = await pp.evaluate(() => { const b = document.createElement('button'); b.type = 'button'; b.style.cssText = 'position:fixed;left:10px;top:300px;width:370px;margin:0;z-index:99999'; b.textContent = 'Wide'; b.addEventListener('click', () => { window.pressed = (window.pressed || 0) + 1; }); document.body.append(b); const r = b.getBoundingClientRect(); return [[r.left + 2, r.top + 24], [r.right - 2, r.top + 24], [r.left + 180, r.top + 1], [r.left + 180, r.bottom - 1]]; });
  const touch = await phone.newCDPSession(pp);
  for (const [x, y] of spots) { await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await pp.waitForTimeout(220); await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await pp.waitForTimeout(350); }
  ok(await pp.evaluate(() => window.pressed) === 4, 'a slow tap right at a button’s edge counts on a phone', `${await pp.evaluate(() => window.pressed)} of 4`);

  // Reduced motion
  const calm = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await calm.addInitScript(s => localStorage.setItem('lassitude', JSON.stringify(s)), seed);
  const cp = await calm.newPage();
  await cp.goto(BASE + 'start.html', { waitUntil: 'networkidle' });
  const r = await cp.evaluate(() => ({ marquee: getComputedStyle(document.querySelector('.marquee-track')).animationName, hero: getComputedStyle(document.querySelector('.hero h1')).animationName, wide: document.documentElement.scrollWidth > innerWidth }));
  ok(r.marquee === 'none' && r.hero === 'none' && !r.wide, 'reduced motion: the marquee stands still and the title doesn’t drift', JSON.stringify(r));
  ok(await cp.locator('.pin-label').textContent() === 'Morning', 'reduced motion: the pinned panel still works, just without animation');

  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
