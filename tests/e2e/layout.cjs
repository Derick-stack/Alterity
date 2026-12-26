// What you came for is on the first screen of a phone: the Daily Three on Today, Start on Focus, "Add a habit"
// on Habits. And no heading ever splits a word in two.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 300))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = back => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const logs = Object.fromEntries([0, 1, 2, 3, 4].map(back => [key(back), { water: { status: 'yes', note: '', updatedAt: 1 } }]));
const guest = { name: 'Sam', xp: 90, onboarding: { completed: true, skipped: true, startedAt: 1 }, habitLogs: logs,
  habitDefinitions: ['Drink 8 glasses of water', 'Read scripture', 'Workout', 'Focus session'].map((title, order) => ({ id: ['water', 'scripture', 'workout', 'focus'][order], title, schedule: { type: 'daily', days: [], target: 3 }, archived: false, order })) };
const SIZES = [['a phone in Safari', 390, 664], ['a small phone in Safari', 375, 553], ['a narrow Android', 360, 640]];

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, height, state = guest) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width, height }, serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage(); page.on('pageerror', error => errors.push(`${page.url()} ${error.message}`));
    return { ctx, page };
  };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForTimeout(700); };
  // Fully above the tab bar, so it can be read and tapped without scrolling.
  const inReach = (page, selector) => page.evaluate(sel => { const box = document.querySelector(sel)?.getBoundingClientRect(); const bar = document.querySelector('.dock').getBoundingClientRect(); return box && box.height > 0 ? { ok: box.top >= 0 && box.bottom <= bar.top, bottom: Math.round(box.bottom), bar: Math.round(bar.top) } : { ok: false, bottom: 'missing' }; }, selector);

  for (const [name, width, height] of SIZES) {
    const { ctx, page } = await open(width, height);
    await go(page, 'index.html');
    const line = await page.locator('#backup-nudge').boundingBox();
    ok(line && line.height <= 52, `on ${name}, the backup reminder is one line`, line ? `${Math.round(line.height)}px tall` : 'missing');
    const ask = await page.locator('#ask-meridian').boundingBox();
    ok(ask.height <= 72 && await page.locator('#ask-input').isVisible(), 'Ask Meridian is one line above the Daily Three', `${Math.round(ask.height)}px tall`);
    if (height > 600) { const first = await inReach(page, '.today-item'); ok(first.ok, 'and the Daily Three starts on the first screen', JSON.stringify(first)); }
    await go(page, 'focus.html');
    const start = await inReach(page, '#start'); ok(start.ok, `“Start focus” is in reach on ${name}`, JSON.stringify(start));
    await go(page, 'habits.html');
    const yes = await inReach(page, '#habit-list .habit-status-controls button'); if (height > 600) ok(yes.ok, 'so is checking off your first habit', JSON.stringify(yes));
    const add = await inReach(page, '#habit-new'); ok(add.ok, 'and “+ Add” for a new one', JSON.stringify(add));
    await ctx.close();
  }

  for (const width of [320, 360, 375]) {
    const { ctx, page } = await open(width, 640);
    await go(page, 'index.html');
    const cut = await page.locator('.tab-link span').evaluateAll(labels => labels.filter(label => label.scrollWidth > label.clientWidth).map(label => label.textContent));
    ok(!cut.length, `tab names aren’t cut off at ${width} px`, cut.join());
    await ctx.close();
  }

  { // The backup line opens to say why, and what you can do.
    const { ctx, page } = await open(390, 664);
    await go(page, 'index.html');
    await page.locator('#backup-nudge summary').click(); await page.waitForTimeout(200);
    const text = await page.locator('#backup-nudge').innerText();
    ok(/Add to Home Screen/.test(text) && /Save a backup file/.test(text) && /Sign in/.test(text) && /Not now/.test(text), 'opening the line explains the risk and offers each way out', text);
    const covered = await page.evaluate(() => { const button = document.querySelector('[data-dismiss-backup]').getBoundingClientRect(); const hit = document.elementFromPoint(button.left + button.width / 2, button.top + button.height / 2); return Boolean(hit?.closest('[data-dismiss-backup]')); });
    ok(covered, 'and nothing sits on top of the buttons');
    const [backup] = await Promise.all([page.waitForEvent('download'), page.click('[data-quick-backup]')]);
    ok(/alterity-backup-.*\.json$/.test(backup.suggestedFilename()), 'one tap saves a backup file');
    ok(!(await page.locator('#backup-nudge').isVisible()), 'and once you’re backed up the line goes away');
    // The circles beside the Daily Three are circles.
    const circles = await page.locator('.today-check').evaluateAll(all => all.map(item => { const box = item.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; }));
    ok(circles.every(([w, h]) => Math.abs(w - h) <= 1 && w >= 40), 'check circles are round and big enough to tap', JSON.stringify(circles));
    await ctx.close();
  }

  { // Changing a habit from far down the list: the form opens, and saving takes you back to the habit.
    const { ctx, page } = await open(390, 664);
    await go(page, 'habits.html');
    ok(!(await page.locator('#habit-title').isVisible()), 'the add form is folded away until you want it');
    const row = page.locator('.habit-item', { hasText: 'Focus session' });
    await row.locator('summary').click(); await row.getByRole('button', { name: 'Edit' }).click(); await page.waitForTimeout(300);
    ok(await page.locator('#habit-title').inputValue() === 'Focus session' && await page.locator('#habit-title').isVisible(), 'Edit opens the form with the habit in it');
    await page.fill('#habit-title', 'Focus for an hour'); await page.click('#habit-save'); await page.waitForTimeout(400);
    const back = await page.evaluate(() => { const item = [...document.querySelectorAll('.habit-item')].find(li => /Focus for an hour/.test(li.textContent)); const box = item?.getBoundingClientRect(); return box && box.top >= 0 && box.top < innerHeight; });
    ok(back, 'and saving brings you back to that habit');
    await go(page, 'future.html'); await go(page, 'habits.html#habit-goal');
    ok(await page.locator('#habit-goal').isVisible(), 'a link to part of the form opens it');
    await ctx.close();
  }

  { // The chat on a phone: the time on your own message is as readable as the message, and nothing sits on the next line.
    const { ctx, page } = await open(390, 664);
    await go(page, 'index.html');
    await page.fill('#ask-input', 'hello'); await page.press('#ask-input', 'Enter');
    await page.locator('.nadir-user .nadir-time').first().waitFor({ timeout: 6000 }).catch(() => {});
    const chat = await page.evaluate(() => {
      const mine = document.querySelector('.nadir-user'); const [note, pills] = [document.querySelector('[data-nadir-note]'), document.querySelector('.nadir-head-tools')].map(item => item.getBoundingClientRect());
      return { same: getComputedStyle(mine.querySelector('.nadir-time')).color === getComputedStyle(mine).color, gap: Math.round(note.top - pills.bottom) };
    });
    ok(chat.same, 'the time on your own message is readable'); ok(chat.gap >= 6, 'the note under the chat’s buttons has room', String(chat.gap));
    await ctx.close();
  }

  { // Tapping into the Ask box brings up its buttons, and they stay while you use them.
    const { ctx, page } = await open(390, 664);
    await go(page, 'index.html');
    const chips = page.locator('[data-ask-chips] button');
    ok(!(await chips.first().isVisible()), 'the Ask buttons wait until you tap in the box');
    await page.locator('#ask-input').tap(); await page.waitForTimeout(150);
    ok(await chips.first().isVisible(), 'then they show');
    await page.locator('h1').first().tap(); await page.waitForTimeout(100);
    await chips.filter({ hasText: 'Remind me' }).tap(); await page.waitForTimeout(100);
    ok(await page.locator('#ask-input').inputValue() === 'Remind me to ', 'and a tap starts the sentence for you', await page.locator('#ask-input').inputValue());
    await ctx.close();
    const tall = await open(430, 860);
    await go(tall.page, 'index.html');
    await tall.page.locator('[data-ask-chips] button').first().waitFor({ timeout: 6000 }).catch(() => {});
    ok(await tall.page.locator('[data-ask-chips] button').first().isVisible(), 'on a tall phone there’s room for them right away');
    await tall.ctx.close();
  }

  { // Text sits in the middle of its button, also when the button is really a link.
    const { ctx, page } = await open(390, 844, require('../filled-state.cjs')());
    const high = new Set();
    for (const path of ['index.html', 'progress.html', 'faith.html', 'workouts.html', 'focus.html#study']) {
      await go(page, 'terms.html'); await go(page, path);
      await page.evaluate(() => document.querySelectorAll('details').forEach(item => { item.open = true; }));
      (await page.evaluate(() => [...document.querySelectorAll('button, a.btn')].flatMap(button => {
        const box = button.getBoundingClientRect(); const style = getComputedStyle(button); const text = document.createRange(); text.selectNodeContents(button); const words = text.getBoundingClientRect();
        if (!box.height || box.height > 90 || !words.height || words.height > box.height || (style.borderTopWidth === '0px' && style.backgroundImage === 'none')) return [];
        return Math.abs((words.top - box.top) - (box.bottom - words.bottom)) > 6 ? [button.textContent.trim().slice(0, 30)] : [];
      }))).forEach(text => high.add(text));
    }
    ok(!high.size, 'button text is centred', [...high].join(' | '));
    await ctx.close();
  }

  // Small things that look broken: numbers under their labels, a fold arrow on a line of its own, a label with no
  // number, a box behind the tab bar on slower phones, and an example cut off in its field.
  {
    const { ctx, page } = await open(390, 844, require('../filled-state.cjs')());
    await go(page, 'progress.html');
    const stats = await page.evaluate(() => [...document.querySelectorAll('.hero .stats > span:not([hidden])')].map(tile => { const [number, label] = [tile.querySelector('b').getBoundingClientRect(), tile.querySelector('span').getBoundingClientRect()]; return { apart: label.top - number.bottom, border: getComputedStyle(tile.querySelector('span')).borderTopWidth }; }));
    ok(stats.length === 2 && stats.every(tile => tile.apart >= -1 && tile.border === '0px'), 'the numbers on Progress stand clear of their labels', JSON.stringify(stats));
    await go(page, 'habits.html');
    const fold = await page.locator('#habit-add > summary').boundingBox();
    ok(fold.height <= 48, '“Add a habit” is one line, arrow included', `${Math.round(fold.height)}px tall`);
    await go(page, 'workouts.html');
    const week = await page.locator('.week-summary').innerText();
    ok(/7 training days/i.test(week) && !/min per session/.test(week), 'the week summary has no label without a number', week);
    await go(page, 'calendar.html');
    const example = await page.evaluate(() => { const field = document.querySelector('#quick-add-input'); const canvas = document.createElement('canvas').getContext('2d'); const style = getComputedStyle(field); canvas.font = `${style.fontSize} ${style.fontFamily}`; return { text: canvas.measureText(field.placeholder).width, room: field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), words: field.placeholder }; });
    ok(example.text <= example.room, 'the calendar’s example fits its field', JSON.stringify(example));
    await ctx.close();
    for (const mode of ['dark', 'light']) {
      const slow = await open(390, 844, { ...guest, light: mode === 'light', appPrefs: { mode } });
      await slow.ctx.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 }));
      await go(slow.page, 'habits.html');
      const bar = await slow.page.evaluate(() => ({ lite: document.documentElement.classList.contains('lite-glass'), behind: getComputedStyle(document.querySelector('.dock')).backgroundColor, bar: getComputedStyle(document.querySelector('.tabbar')).backgroundColor, search: getComputedStyle(document.querySelector('.dock-search')).backgroundColor }));
      const solid = color => !/^rgba\(.*, 0\)$|transparent|\/ 0?\.\d/.test(color);
      ok(bar.lite && !solid(bar.behind) && solid(bar.bar) && solid(bar.search), `on a slower phone (${mode}), the tab bar is solid with no box behind it`, JSON.stringify(bar));
      await slow.ctx.close();
    }
  }

  // Every heading on every page keeps its words whole.
  for (const width of [360, 390, 430]) {
    const { ctx, page } = await open(width, 800);
    const broken = [];
    for (const path of ['index', 'focus', 'habits', 'workouts', 'faith', 'calendar', 'progress', 'journal', 'future', 'start', 'settings', 'login', 'privacy', 'terms']) {
      await go(page, `${path}.html`);
      if (path === 'index') await page.evaluate(() => { document.querySelector('#more-today').open = true; });
      broken.push(...await page.evaluate(name => {
        const out = [];
        document.querySelectorAll('h1, h2, h3').forEach(heading => {
          if (!heading.offsetParent) return;
          const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) for (const match of walker.currentNode.textContent.matchAll(/[\p{L}\p{N}’']{2,}/gu)) {
            const range = document.createRange(); range.setStart(walker.currentNode, match.index); range.setEnd(walker.currentNode, match.index + match[0].length);
            if (new Set([...range.getClientRects()].filter(box => box.width > 0).map(box => Math.round(box.top))).size > 1) out.push(`${name}: ${heading.textContent.trim().slice(0, 40)}`);
          }
        });
        return out;
      }, path));
    }
    ok(!broken.length, `no heading splits a word at ${width} px`, [...new Set(broken)].join(' | '));
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
