// How things look: light and dark, older phones, the first moment of a page, small screens and bigger text. Nothing see-through, cut off, covered or squeezed.
const { chromium } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const errors = [];

/** A page of the app on a phone, as a guest with a used app. `when` sets the clock (so "tonight" and weekdays are the same every run). */
async function open(browser, path, { state = {}, when = '2027-03-10T10:00:00', viewport = { width: 390, height: 844 }, ...options } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport, hasTouch: true, ...options });
  await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false }, ...state }));
  const page = await ctx.newPage();
  if (when) await page.clock.setFixedTime(new Date(when));
  page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(`${path}: ${error.message}`); });
  await page.goto(BASE + path);
  await page.waitForFunction(() => document.readyState === 'complete');
  return { ctx, page };
}

(async () => {
  const browser = await chromium.launch();

  // Dark means dark: the browser's own date pickers, round buttons and scroll bars, and the colour past the end of the page.
  for (const mode of ['dark', 'light']) {
    const { ctx, page } = await open(browser, 'calendar.html', { state: { ...filled(), appPrefs: { mode }, light: mode === 'light' } });
    const seen = await page.evaluate(() => ({ scheme: getComputedStyle(document.documentElement).colorScheme, under: getComputedStyle(document.body).backgroundColor }));
    ok(seen.scheme === mode, `${mode}: the browser’s own controls are ${mode} too`, JSON.stringify(seen));
    ok(/^rgb\(/.test(seen.under), `${mode}: pulling past the end of a page shows the app’s colour, not white`, JSON.stringify(seen));
    await ctx.close();
  }

  // Older phones get no blur, so everything that floats over the page has to be solid to be readable.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, hasTouch: true });
    await ctx.addInitScript(saved => { if (!location.host) return; Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }); if (localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', saved); }, JSON.stringify(filled()));
    const page = await ctx.newPage(); await page.goto(BASE + 'calendar.html'); await page.waitForSelector('html.lite-glass .dock');
    await page.evaluate(async () => { const { toast } = await import('./js/ui.js'); toast('Saved'); });
    await page.waitForSelector('.toast');
    const seeThrough = await page.evaluate(() => {
      const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const solid = color => { probe.clearRect(0, 0, 1, 1); probe.fillStyle = color; probe.fillRect(0, 0, 1, 1); return probe.getImageData(0, 0, 1, 1).data[3] / 255; };
      const box = html => { const holder = document.createElement('div'); holder.innerHTML = html; document.body.append(holder); return holder; };
      box('<div class="tab-shortcuts" data-probe>a</div><div class="plus-options"><a data-probe class="plus-link">a</a></div><div class="cal-more-menu" data-probe>a</div><nav class="page-jump glide" data-probe>a</nav><nav class="nav-links" data-open="true" data-probe>a</nav><div class="select-toolbar" data-probe>a</div><div class="bulk-bar" data-probe>a</div><div class="settings-tabs" data-probe>a</div>');
      const found = [...document.querySelectorAll('.toast,.dock-search,[data-probe]')].map(el => [el.className, solid(getComputedStyle(el).backgroundColor)]);
      return [...(found.some(([name]) => /toast/.test(name)) ? [] : ['no message to look at']), ...found.filter(([, alpha]) => alpha < .99).map(([name, alpha]) => `${name} ${alpha.toFixed(2)}`)];
    });
    ok(!seeThrough.length, 'without blur, messages, menus and bars are solid', seeThrough.join(', '));
    await ctx.close();
  }

  // Your look is there from the first moment: no dark flash in light mode, no jump when the bigger text or the top bar arrives.
  for (const [width, page0] of [[390, 'calendar.html'], [320, 'habits.html'], [1280, 'settings.html']]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height: 844 } });
    await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ ...filled(), theme: 'ocean', light: true, appPrefs: { ...(filled().appPrefs || {}), mode: 'light', textSize: 'larger', reduceMotion: 'on' } }));
    const page = await ctx.newPage(); let slow = true;
    await ctx.route(url => /\/js\/(?!vt|gate)/.test(url.pathname), async route => { while (slow) await new Promise(done => setTimeout(done, 60)); route.continue().catch(() => {}); });
    const look = () => page.evaluate(() => ({ ...document.documentElement.dataset, bar: document.querySelector('meta[name=theme-color]').content, top: Math.round(document.querySelector('main').getBoundingClientRect().top + scrollY) }));
    for (const visit of ['first visit after the update', 'every visit after that']) {
      slow = true;
      await page.goto(BASE + page0, { waitUntil: 'commit' }); await page.waitForSelector('main h1'); await page.waitForTimeout(150);
      const first = await look();
      slow = false; await page.waitForSelector('#site-header a'); await page.waitForTimeout(700);
      const settled = await look();
      ok(first.mode === 'light' && first.theme === 'ocean' && first.text === 'larger' && first.motion === 'reduce', `${width} px, ${visit}: light mode, colours and text size are there before the app’s code is`, JSON.stringify(first));
      ok(settled.bar === '#f1f7fa' && (visit.startsWith('first') || first.bar === '#f1f7fa'), `${width} px, ${visit}: the phone’s own bar matches`, `${first.bar} then ${settled.bar}`);
      ok(Math.abs(first.top - settled.top) <= (visit.startsWith('first') ? 10 : 2), `${width} px, ${visit}: nothing jumps when the top bar arrives`, `${first.top} then ${settled.top}`);
    }
    await ctx.close();
  }

  // Messages, the + button and the last line of the page never sit on top of each other.
  for (const width of [320, 390]) {
    const { ctx, page } = await open(browser, 'index.html', { state: { ...filled(), reminders: { enabled: false } }, when: null, viewport: { width, height: 740 } });
    await page.waitForSelector('.plus-fab');
    const under = selector => page.evaluate(wanted => [...document.querySelectorAll(wanted)].flatMap(el => [...el.getClientRects()].map(box => { const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2), corner = document.elementFromPoint(box.right - 6, box.bottom - 6); return [top, corner].some(hit => hit?.closest('.plus-fab, .dock')) ? el.textContent.trim() : ''; }).filter(Boolean)), selector);
    let tall = 0; for (let i = 0; i < 12; i += 1) { const now = await page.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); return document.documentElement.scrollHeight; }); await page.waitForTimeout(250); if (now === tall) break; tall = now; }
    const links = await under('body > footer a, body > footer button');
    ok(!links.length && await page.locator('body > footer a', { hasText: 'Privacy' }).isVisible(), `${width} px: the links at the end of Today aren’t under the + button`, links.join(', '));
    await page.evaluate(async () => { const { toast } = await import('./js/ui.js'); toast('Your Daily Three. Still open today: faith and fitness. A small version counts.', { duration: 9000, actionLabel: 'Open', onAction() {} }); });
    await page.waitForTimeout(400);
    const button = await under('.toast .toast-action');
    ok(!button.length, `${width} px: the + button isn’t on top of a message’s button`, button.join(', '));
    await ctx.close();
  }

  // The evening reminder: it waits while you type, gets out of the way when you start, and “Open” on Today goes to your three.
  {
    const state = { ...filled(), reminders: { enabled: true, push: false, time: '18:00', lastSent: '' }, appPrefs: { ...(filled().appPrefs || {}), smartReminders: { habits: false, tests: false, goals: false } } };
    const { ctx, page } = await open(browser, 'index.html', { state, when: '2027-03-10T20:30:00' });
    const note = page.locator('.toast', { hasText: 'Your Daily Three' });
    await note.waitFor({ timeout: 6000 }).catch(() => {});
    ok(await note.count() === 1, 'the evening reminder shows');
    await page.locator('#ask-input').click(); await page.waitForTimeout(200);
    ok(await note.count() === 0, 'and moves out of the way when you start typing to Meridian');
    await ctx.close();
    const again = await open(browser, 'index.html', { state, when: '2027-03-10T20:30:00' });
    await again.page.locator('.toast', { hasText: 'Your Daily Three' }).waitFor({ timeout: 6000 });
    await again.page.evaluate(() => { window.sameVisit = true; scrollTo(0, 1500); });
    await again.page.getByRole('button', { name: 'Open', exact: true }).last().click(); await again.page.waitForTimeout(900);
    ok(await again.page.evaluate(() => { const box = document.querySelector('#today-card, #today, [data-tour=today]')?.getBoundingClientRect(); return Boolean(window.sameVisit && box && box.top > 0 && box.top < 400); }), '“Open” on Today goes to your Daily Three without loading the page again', await again.page.evaluate(() => `${window.sameVisit} ${scrollY}`));
    await again.ctx.close();
  }

  // Progress, last 7 days: the bars can be seen, and nobody does 2 of 1.
  {
    const { ctx, page } = await open(browser, 'progress.html', { state: filled(), when: null });
    await page.waitForSelector('#chart li');
    const rows = await page.locator('#chart li').evaluateAll(list => list.map(row => ({ words: row.innerText.replace(/\s+/g, ' '), bar: row.querySelector('.meter')?.getBoundingClientRect().width || 0 })));
    ok(rows.length === 7 && rows.every(row => row.bar > 60), 'the last 7 days have bars you can see', JSON.stringify(rows));
    ok(rows.every(row => { const [, done, of] = /(\d+)\/(\d+)/.exec(row.words) || [0, 0, 0]; return Number(done) <= Number(of); }), 'and never more done than there were', JSON.stringify(rows.map(row => row.words)));
    await ctx.close();
  }

  // Nothing cut off, broken in two or squeezed together on a phone.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, hasTouch: true });
    await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ ...filled(), reminders: { enabled: false } }));
    const page = await ctx.newPage(); const found = [];
    for (const path of ['index.html', 'calendar.html', 'habits.html', 'workouts.html', 'focus.html', 'focus.html#study', 'faith.html', 'progress.html', 'future.html', 'account.html', 'start.html', 'login.html']) {
      await page.goto('about:blank'); await page.goto(BASE + path); await page.waitForFunction(() => document.documentElement.dataset.ready); await page.waitForTimeout(500);
      await page.evaluate(() => { document.querySelectorAll('main details:not([open])').forEach(fold => { fold.open = true; }); document.querySelectorAll('main section[data-folded]').forEach(section => section.unfold?.()); }); await page.waitForTimeout(250);
      found.push(...await page.evaluate(where => {
        const out = []; const pen = document.createElement('canvas').getContext('2d');
        const wide = (el, words) => { const look = getComputedStyle(el); pen.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`; return pen.measureText(words).width; };
        const room = el => { const look = getComputedStyle(el); return el.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight); };
        const shown = el => { const box = el.getBoundingClientRect(); return box.width > 3 && box.height > 3 && getComputedStyle(el).visibility !== 'hidden'; };
        document.querySelectorAll('main input[placeholder]').forEach(el => { if (shown(el) && wide(el, el.placeholder) > room(el) + 1) out.push(`${where}: the hint “${el.placeholder}” is cut off`); });
        document.querySelectorAll('main select').forEach(el => { const words = el.selectedOptions[0]?.textContent.trim() || ''; if (shown(el) && !el.multiple && wide(el, words) > room(el) - 14) out.push(`${where}: the choice “${words}” is cut off`); });
        document.querySelectorAll('main button, main a.btn').forEach(el => { if (!shown(el)) return; const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node; while ((node = walk.nextNode())) for (const word of node.textContent.matchAll(/[\p{L}\p{N}’']{3,}/gu)) { const range = document.createRange(); range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length); if (new Set([...range.getClientRects()].filter(box => box.width > .5).map(box => Math.round(box.top))).size > 1) out.push(`${where}: “${word[0]}” is broken in two`); } });
        const cards = [...document.querySelectorAll('main .card, main .goal')].filter(shown).map(el => [el, el.getBoundingClientRect()]);
        cards.forEach(([a, x]) => cards.forEach(([b, y]) => { if (a !== b && !a.contains(b) && !b.contains(a) && y.top - x.bottom > -1 && y.top - x.bottom < 4 && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 12) out.push(`${where}: “${a.innerText.trim().slice(0, 20)}” touches “${b.innerText.trim().slice(0, 20)}”`); }));
        return [...new Set(out)].map(line => line.replace(/\s+/g, ' '));
      }, path));
    }
    ok(!found.length, 'no hint, choice or button is cut off or broken, and no cards touch', found.join(' | '));
    await ctx.close();
  }

  // Flashcards on a phone: Again, Hard, Good and Easy in one even row, none under the bottom bar; and the grade calculator has room for scores.
  for (const [width, textSize, height] of [[390, 'default', 740], [375, 'default', 667], [320, 'default', 568], [390, 'larger', 844]]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ ...filled(), reminders: { enabled: false }, appPrefs: { ...(filled().appPrefs || {}), textSize } }));
    const page = await ctx.newPage(); await page.goto(BASE + 'focus.html#study'); await page.waitForSelector('#study-tools');
    await page.locator('#grade-calculator').evaluate(fold => { fold.open = true; });
    const scores = await page.locator('#grade-s-tests').evaluate(el => { const look = getComputedStyle(el); return el.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight); });
    ok(scores >= 76, `${width} px, ${textSize} text: the grade calculator shows at least three scores`, String(scores));
    await page.getByRole('button', { name: /^Study now/ }).click();
    const show = page.getByRole('button', { name: /show answer/i }); await show.waitFor({ timeout: 6000 }).catch(() => {});
    const middle = await show.evaluate(el => { const box = el.getBoundingClientRect(); return Math.abs(box.x + box.width / 2 - innerWidth / 2); }).catch(() => 999);
    ok(middle < 12, `${width} px, ${textSize} text: “Show answer” is in the middle`, String(middle));
    await show.click();
    const boxes = await page.locator('.grades .grade').evaluateAll(list => list.map(el => { const box = el.getBoundingClientRect(); return { y: Math.round(box.y), w: Math.round(box.width), under: box.bottom > document.querySelector('.dock').getBoundingClientRect().top }; }));
    ok(boxes.length === 4 && new Set(boxes.map(box => box.y)).size === 1 && Math.max(...boxes.map(box => box.w)) - Math.min(...boxes.map(box => box.w)) <= 2, `${width} px, ${textSize} text: Again, Hard, Good and Easy are one even row`, JSON.stringify(boxes));
    ok(boxes.every(box => !box.under), `${width} px, ${textSize} text: and none is under the bottom bar`, JSON.stringify(boxes));
    ok(await page.locator('.grades kbd:visible').count() === 0, `${width} px, ${textSize} text: no keyboard numbers on a phone`);
    await ctx.close();
  }

  // In the gym: which set, last time, reps, weight and “Log set” are all there without scrolling, even with tips and rest settings below.
  for (const [width, height] of [[390, 740], [375, 667]]) {
    const { ctx, page } = await open(browser, 'workouts.html', { state: { ...filled(), reminders: { enabled: false } }, when: null, viewport: { width, height } });
    await page.getByRole('button', { name: 'Start', exact: true }).first().click(); await page.locator('.set-log-form').waitFor(); await page.waitForTimeout(700);
    const see = await page.evaluate(() => { const floor = document.querySelector('.dock').getBoundingClientRect().top; const roof = document.querySelector('#site-header').getBoundingClientRect().bottom; const at = el => { const box = el.getBoundingClientRect(); return { top: Math.round(box.top), bottom: Math.round(box.bottom), shown: box.top >= roof - 1 && box.bottom <= floor + 1 }; }; const form = document.querySelector('.set-log-form'); return { name: at(document.querySelector('#session-stage h3')), last: at(document.querySelector('.previous-set')), inputs: [...form.querySelectorAll('input')].map(at), log: at(form.querySelector('button')), order: Boolean(form.compareDocumentPosition(document.querySelector('.form-cue-box')) & 4) }; });
    ok(see.name.shown && see.last.shown && see.inputs.every(box => box.shown) && see.log.shown, `${width}×${height}: everything to log a set is on the screen at once`, JSON.stringify(see));
    ok(see.order && see.inputs[0].top === see.inputs[1].top, `${width}×${height}: reps and weight side by side, tips after them`, JSON.stringify(see));
    await ctx.close();
  }

  // The gold highlight in the bottom bar stays on the page you're on when the bar shrinks.
  {
    const { ctx, page } = await open(browser, 'focus.html', { state: filled(), when: null });
    const off = () => page.evaluate(() => { const a = document.querySelector('.tab-indicator').getBoundingClientRect(); const b = document.querySelector('.tabbar [aria-current=page]').getBoundingClientRect(); return Math.round(Math.abs(a.x + a.width / 2 - b.x - b.width / 2)); });
    await page.waitForTimeout(400);
    const before = await off();
    await page.evaluate(() => scrollTo(0, 900)); await page.waitForSelector('.dock[data-compact=true]'); await page.waitForTimeout(500);
    ok(before <= 1 && await off() <= 1, 'the highlight in the bottom bar stays on the right icon when you scroll, with less motion on too', `${before} then ${await off()} px off`);
    await ctx.close();
  }

  ok(!errors.length, 'no errors on any page', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
