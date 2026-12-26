// Opening a page: it appears once, finished, and nothing moves after that (Google calls it a good page when less than 0.1 of the
// screen shifts). The page you came from stays until the next one is drawn, and a page whose code never arrives still shows.
const { chromium } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const PAGES = ['index', 'calendar', 'habits', 'workouts', 'focus', 'faith', 'journal', 'progress', 'future', 'settings', 'start', 'account'];
const errors = [];

/** A phone with a month of data. Notes when the page can really be seen, when its numbers are in, and everything that moves. */
async function phone(browser, { state = filled(), width = 390, height = 844, ...options } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width, height }, hasTouch: true, ...options });
  await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ ...state, reminders: { enabled: false } }));
  await ctx.addInitScript(() => {
    window.moved = []; window.firstSeen = null;
    new PerformanceObserver(list => { for (const shift of list.getEntries()) window.moved.push({ at: shift.startTime, by: shift.value, what: shift.sources.map(({ node, previousRect, currentRect }) => { const el = node?.nodeType === 1 ? node : node?.parentElement; return `${el?.tagName}#${el?.id || el?.className} ${Math.round(previousRect.y)}→${Math.round(currentRect.y)}`; }).slice(0, 3).join(' | ') }); }).observe({ type: 'layout-shift', buffered: true });
    addEventListener('alterity-ready', () => { window.finished = performance.now(); });
    const look = () => {
      const main = document.querySelector('main'); const splash = getComputedStyle(document.documentElement, '::after');
      const clear = splash.display === 'none' || splash.content === 'none' || splash.visibility === 'hidden' || Number(splash.opacity) < .1;
      if (main && clear && Number(getComputedStyle(main).opacity) > .5) window.firstSeen = { at: performance.now(), ready: document.documentElement.dataset.ready === 'true' }; else requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const page = await ctx.newPage();
  page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(error.message); });
  return { ctx, page };
}
const settled = page => page.waitForFunction(() => window.firstSeen && window.finished, null, { timeout: 15000 });
const look = page => page.evaluate(() => ({ seen: window.firstSeen, moved: window.moved.filter(shift => shift.at >= window.firstSeen.at - 1) }));
const total = moved => moved.reduce((sum, shift) => sum + shift.by, 0);

(async () => {
  const browser = await chromium.launch();

  // Every page, with each file taking a moment to arrive like it does on a phone: first complete, then shown.
  for (const [label, options] of [['phone', {}], ['computer', { width: 1280, height: 800, hasTouch: false }]]) {
    const { ctx, page } = await phone(browser, options);
    await ctx.route(url => /\/js\//.test(url.pathname), async route => { await new Promise(done => setTimeout(done, 40)); route.continue().catch(() => {}); });
    for (const name of PAGES) {
      await page.goto(`${BASE}${name}.html`); await settled(page); await page.waitForTimeout(900);
      const { seen, moved } = await look(page);
      ok(seen.ready, `${label}: ${name} is finished when it appears`, JSON.stringify(seen));
      ok(total(moved) < .02, `${label}: nothing on ${name} moves after that`, `${total(moved).toFixed(3)}: ${moved.map(shift => shift.what).join(' ; ')}`);
    }
    await ctx.close();
  }

  // Going from page to page with the real links.
  {
    const { ctx, page } = await phone(browser);
    await ctx.route(url => /\/js\//.test(url.pathname), async route => { await new Promise(done => setTimeout(done, 30)); route.continue().catch(() => {}); });
    await page.goto(`${BASE}index.html`); await settled(page);
    for (const name of ['faith', 'workouts', 'focus', 'index']) {
      await page.locator(`.tabbar a[href="${name}.html"]`).tap(); await page.waitForURL(`**/${name}.html`); await settled(page); await page.waitForTimeout(700);
      const { seen, moved } = await look(page);
      ok(seen.ready && total(moved) < .02, `tap: ${name} opens finished and stays still`, JSON.stringify({ seen, moved: moved.map(shift => shift.what) }));
      ok(!await page.evaluate(() => getComputedStyle(document.documentElement, '::after').display !== 'none'), `tap: no opening screen is left over ${name}`);
    }
    await ctx.close();
  }

  // A tap answers at once, even when the next page takes a while: the tab lights up, then a line at the top says it's on its way.
  {
    const { ctx, page } = await phone(browser);
    // (Chrome can prepare a page while your finger is still down; here it doesn't, and the page is slow to come.)
    await ctx.addInitScript(() => { HTMLScriptElement.supports = () => false; });
    await page.goto(`${BASE}index.html`); await settled(page); await page.waitForTimeout(400);
    await ctx.route('**/faith.html', async route => { await new Promise(done => setTimeout(done, 1500)); route.continue().catch(() => {}); });
    // The page notes what it looked like while it waited; the next one reads the note.
    await page.evaluate(() => {
      const tab = document.querySelector('.tabbar a[href="faith.html"]'); const mark = document.querySelector('.tab-indicator');
      const now = getComputedStyle(document.querySelector('.tab-link[aria-current=page]')).color;
      const look = () => { const line = getComputedStyle(document.documentElement, '::before'); return { now, lit: getComputedStyle(tab).color, away: Math.round(Math.abs(mark.getBoundingClientRect().left - tab.getBoundingClientRect().left)), line: line.display === 'none' ? 0 : Number(line.transform.match(/matrix\(([\d.]+)/)?.[1] || 0) }; };
      tab.addEventListener('click', () => { [350, 1000].forEach(ms => setTimeout(() => sessionStorage.setItem(`look-${ms}`, JSON.stringify(look())), ms)); });
    });
    await page.locator('.tabbar a[href="faith.html"]').tap({ noWaitAfter: true });
    await page.waitForURL('**/faith.html'); await settled(page);
    const [early, later] = await page.evaluate(() => ['look-350', 'look-1000'].map(key => JSON.parse(sessionStorage.getItem(key))));
    ok(early?.lit === early?.now && early?.away < 60, 'the tab you tap lights up right away', JSON.stringify(early));
    ok(later?.away < 6 && later?.line > .1, 'a slow page shows a line at the top that it’s on its way', JSON.stringify(later));
    await page.goBack(); await page.waitForURL('**/index.html'); await settled(page);
    const calm = await page.waitForFunction(() => { const tab = document.querySelector('.tabbar a[href="index.html"]'); const mark = document.querySelector('.tab-indicator'); return tab && mark && Math.abs(mark.getBoundingClientRect().left - tab.getBoundingClientRect().left) < 6 && !document.querySelector('.tab-link[data-going]') && getComputedStyle(document.documentElement, '::before').display === 'none'; }, null, { timeout: 4000 }).then(() => true, () => false);
    ok(calm, 'after Back, the right tab is lit and the line is gone', await page.evaluate(() => JSON.stringify({ html: document.documentElement.className, going: document.querySelectorAll('.tab-link[data-going]').length, line: getComputedStyle(document.documentElement, '::before').display })));
    await ctx.close();
  }

  // A long talk with Meridian doesn't slow Today down: its messages are measured once, not one by one, and not at all while the chat is folded.
  {
    const { ctx, page } = await phone(browser, { reducedMotion: 'reduce' });
    await ctx.addInitScript(() => {
      if (!location.host) return;
      const list = Array.from({ length: 60 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', text: `Message ${index}`, actions: [], at: Date.now() - index * 1000 }));
      localStorage.setItem('lassitude-nadir-chat', JSON.stringify(list));
      window.measured = 0; const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight');
      Object.defineProperty(Element.prototype, 'scrollHeight', { ...real, get() { if (this.matches?.('[data-nadir-log],.coach-log,#coach-log')) window.measured++; return real.get.call(this); } });
    });
    await page.goto(`${BASE}index.html`); await settled(page);
    ok(await page.evaluate(() => document.querySelectorAll('[data-nadir-log] .nadir-msg').length) >= 30, 'the old messages are there', String(await page.evaluate(() => document.querySelectorAll('[data-nadir-log] .nadir-msg').length)));
    ok(await page.evaluate(() => window.measured) <= 1, 'a folded chat isn’t measured message by message', String(await page.evaluate(() => window.measured)));
    await page.evaluate(() => { document.querySelector('#more-today').open = true; }); await page.waitForTimeout(300);
    ok(await page.evaluate(() => { const log = document.querySelector('[data-nadir-log]'); return log.scrollTop + log.clientHeight >= log.scrollHeight - 30; }), 'opening the chat shows the newest message');
    await ctx.close();
  }

  // The code never arrives (blocked, a dead connection): what the page holds is shown anyway.
  {
    const { ctx, page } = await phone(browser);
    await ctx.route(url => /\/js\/(?!vt|gate)/.test(url.pathname), route => route.abort());
    await page.goto(`${BASE}privacy.html`); await page.waitForTimeout(3200);
    ok(await page.evaluate(() => Number(getComputedStyle(document.querySelector('main')).opacity) === 1 && ['none', 'hidden'].some(value => [getComputedStyle(document.documentElement, '::after').display, getComputedStyle(document.documentElement, '::after').visibility].includes(value))), 'without its code, a page still shows what it has', JSON.stringify(await page.evaluate(() => [getComputedStyle(document.querySelector('main')).opacity, getComputedStyle(document.documentElement, '::after').opacity])));
    await ctx.close();
  }

  // Going back is instant and never leaves the page hidden.
  {
    const { ctx, page } = await phone(browser);
    await page.goto(`${BASE}index.html`); await settled(page); await page.locator('.tabbar a[href="faith.html"]').tap(); await page.waitForURL('**/faith.html'); await settled(page);
    await page.goBack(); await page.waitForURL('**/index.html'); await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('main')).opacity) === 1, null, { timeout: 5000 }).catch(() => {});
    ok(await page.evaluate(() => Number(getComputedStyle(document.querySelector('main')).opacity) === 1), 'Back shows the page you left');
    await ctx.close();
  }

  ok(!errors.length, 'no errors', errors.join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
