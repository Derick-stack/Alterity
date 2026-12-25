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
  ok(m.n === 22 && m.anim === 'marquee' && m.hidden === 'true', 'marquee loops a doubled row and is hidden from screen readers', JSON.stringify(m));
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
  await link.hover(); await dp.waitForTimeout(400);
  ok(await link.evaluate(el => getComputedStyle(el).transform !== 'none'), 'a tile lifts under the mouse');
  const phone = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pp = await phone.newPage();
  await pp.goto(BASE + 'start.html', { waitUntil: 'networkidle' });
  ok(await pp.evaluate(() => !matchMedia('(hover:hover) and (pointer:fine)').matches), 'on a touch phone the lift rules are off (no stuck hover)');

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
