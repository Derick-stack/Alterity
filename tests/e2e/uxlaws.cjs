// The design rules every page keeps (docs/design-rules.md says where they come from): one gold button at a time, everything big enough
// to tap, text big enough to read, short lines, and what matters most first.
const { chromium } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const VIEWS = ['index', 'calendar', 'habits', 'workouts', 'focus', 'focus#notes', 'focus#study', 'faith', 'journal', 'progress', 'future', 'settings', 'settings#appearance', 'settings#notifications', 'settings#training', 'settings#meridian', 'settings#data', 'account', 'start', 'login', 'privacy'];
const errors = [];

async function open(browser, { state = filled(), width = 390, height = 844, when = '2027-03-10T10:00:00', ...options } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height }, hasTouch: width < 800, isMobile: width < 800, ...options });
  await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, ...state, reminders: { enabled: false } }));
  const page = await ctx.newPage();
  if (when) await page.clock.setFixedTime(new Date(when));
  page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(error.message); });
  const go = async view => { const [file, hash] = view.split('#'); await page.goto('about:blank'); await page.goto(`${BASE}${file}.html${hash ? `#${hash}` : ''}`); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true'); await page.waitForTimeout(350); };
  return { ctx, page, go };
}

/** What a person meets on this page: gold buttons, how much of each control answers a finger, small text, long lines. */
const measure = page => page.evaluate(() => {
  const seen = el => { const box = el.getBoundingClientRect(); return box.width > 1 && box.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[inert],[aria-hidden=true]'); };
  const name = el => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${[...el.classList].slice(0, 2).map(c => `.${c}`).join('')} “${(el.getAttribute('aria-label') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 30)}”`;
  // Solid gold is the page saying "this one next".
  const gold = getComputedStyle(document.documentElement).getPropertyValue('--gold').trim(); const probe = document.createElement('i'); probe.style.color = gold; document.body.append(probe); const rgb = getComputedStyle(probe).color; probe.remove();
  const loud = [...document.querySelectorAll('a,button,label,[role=tab],summary')].filter(seen).filter(el => { const style = getComputedStyle(el); const over = getComputedStyle(el, '::before'); return style.backgroundImage.includes(rgb) && !/today-check|habit-week|calendar-day/.test(el.className) && !el.closest('.nadir-log,.coach-log') && over.content !== 'gold'; });
  const pill = [...document.querySelectorAll('.glide-pill')].filter(el => el.getBoundingClientRect().width > 1 && getComputedStyle(el).backgroundImage.includes(rgb));
  const tops = [...loud, ...pill].map(el => ({ el, top: el.getBoundingClientRect().top + scrollY }));
  const together = Math.max(0, ...tops.map(({ top }) => tops.filter(other => other.top >= top && other.top < top + innerHeight).length));
  const first = tops.filter(({ top }) => top < innerHeight).map(({ el }) => name(el));

  // How far from its middle a control still answers.
  const target = el => (el.matches('input[type=checkbox],input[type=radio]') && (el.closest('label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)))) || el;
  const inText = el => el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement.innerText.trim().length > el.innerText.trim().length + 3;
  const small = [];
  for (const el of document.querySelectorAll('a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=switch]')) {
    if (!seen(el) || inText(el) || el.matches('.skip-link,.calendar-day-number')) continue;
    const own = target(el); own.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const box = own.getBoundingClientRect(); const x = box.left + box.width / 2; const y = box.top + box.height / 2;
    const mine = (px, py) => { const hit = document.elementFromPoint(px, py); return Boolean(hit) && (own.contains(hit) || el.contains(hit) || (hit.closest('label')?.contains(el) ?? false)); };
    if (!mine(x, y)) continue;
    const reach = (dx, dy) => { let n = 0; while (n < 30 && mine(x + dx * (n + 1), y + dy * (n + 1))) n++; return n; };
    const wide = reach(-1, 0) + reach(1, 0) + 1; const tall = reach(0, -1) + reach(0, 1) + 1;
    if (Math.min(wide, tall) < 43) small.push(`${wide}×${tall} ${name(el)}`);
  }
  scrollTo(0, 0);

  const texts = []; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) { const at = walk.currentNode.parentElement; if (walk.currentNode.data.trim() && at && seen(at) && !at.closest('svg,script,style,.sr,kbd,sup')) texts.push(at); }
  const tiny = [...new Set(texts.filter(el => parseFloat(getComputedStyle(el).fontSize) < (el.closest('.tabbar') ? 11 : 12)).map(el => `${getComputedStyle(el).fontSize} ${name(el)}`))];
  const zooms = [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]):not([type=color]),select,textarea')].filter(seen).filter(el => parseFloat(getComputedStyle(el).fontSize) < 16).map(name);
  const long = [...document.querySelectorAll('main :is(p,li,dd,small)')].filter(seen).filter(el => el.innerText.length > 100 && !el.querySelector('p,li,div')).map(el => { const range = document.createRange(); range.selectNodeContents(el); const rows = new Set([...range.getClientRects()].map(box => Math.round(box.top / 8))); return { per: Math.round(el.innerText.length / Math.max(1, rows.size)), what: name(el) }; }).filter(({ per }) => per > 82).map(({ per, what }) => `${per} ${what}`);
  return { together, first, small: [...new Set(small)], tiny, zooms, long, screens: document.documentElement.scrollHeight / innerHeight };
});

(async () => {
  const browser = await chromium.launch();

  for (const [who, options] of [['phone', {}], ['phone, brand new', { state: {} }], ['computer', { width: 1280, height: 800 }]]) {
    const { ctx, page, go } = await open(browser, options);
    for (const view of VIEWS) {
      await go(view);
      const { together, first, small, tiny, zooms, long } = await measure(page);
      ok(first.length <= 1, `${who}: ${view} opens with one main button at most`, first.join(', '));
      ok(together <= 2, `${who}: ${view} never shows more than two gold buttons at once`, String(together));
      if (who !== 'computer') {
        ok(!small.length, `${who}: everything on ${view} is easy to tap (44 px)`, `${small.length}: ${small.slice(0, 8).join(', ')}`);
        ok(!zooms.length, `${who}: tapping a box on ${view} never zooms the page`, zooms.join(', '));
      } else ok(!long.length, `${who}: lines on ${view} are short enough to read`, long.slice(0, 5).join(', '));
      ok(!tiny.length, `${who}: no tiny text on ${view}`, tiny.slice(0, 6).join(', '));
    }
    await ctx.close();
  }

  // What comes next is on top, and one thing says so: the line under your name, the first card and the gold button agree.
  for (const [when, area, words] of [['2027-03-10T09:00:00', 'faith', /devotional/i], ['2027-03-10T14:00:00', 'focus', /focus block/i], ['2027-03-10T19:30:00', 'focus', /focus block/i]]) {
    const { ctx, page, go } = await open(browser, { state: { dailyPicks: ['faith', 'fitness', 'focus'] }, when });
    await go('index');
    const seen = await page.evaluate(() => { const go = document.querySelector('.today-go:not(.quiet)'); return { first: document.querySelector('.today-item').dataset.area, gold: go.closest('.today-item').dataset.area, bottom: Math.round(go.getBoundingClientRect().bottom), dock: Math.round(document.querySelector('.dock').getBoundingClientRect().top), line: document.querySelector('#greet-line').textContent }; });
    ok(seen.first === area && seen.gold === area && words.test(seen.line), `${when.slice(11, 16)}: the line, the first card and the gold button all point at ${area}`, JSON.stringify(seen));
    ok(seen.bottom <= seen.dock, `${when.slice(11, 16)}: and that button is on the first screen`, JSON.stringify(seen));
    await page.locator('.today-item').first().locator('.today-check').tap(); await page.waitForTimeout(200);
    ok(await page.locator('.today-item').first().getAttribute('data-area') === area, 'checking it off doesn’t make the cards jump around');
    await ctx.close();
  }

  {
    const { ctx, page, go } = await open(browser);
    // Workouts: start today's without scrolling past the days before it.
    await go('workouts');
    const start = page.locator('.plan-start'); const box = await start.boundingBox();
    ok(await start.innerText() === 'Start' && box.y + box.height < 844 - 72 && box.width > 200, 'today’s workout can be started from the first screen, with a big button', JSON.stringify(box));
    ok(!(await page.locator('.plan-table').isVisible()), 'the seven days wait behind one line');
    await page.locator('.week-fold > summary').tap(); ok(await page.locator('.plan-table tbody tr').count() === 7 && await page.locator('.plan-table').isVisible(), 'and one tap shows them');
    // A part that folds opens from anywhere on its heading.
    await page.locator('#cardio .section-heading h2').tap(); ok(await page.locator('#cardio-form').isVisible(), 'tapping the title of a folded part opens it');
    await page.locator('#cardio .section-heading h2').tap(); ok(!(await page.locator('#cardio-form').isVisible()), 'and closes it again');
    ok(await page.locator('#goal-plan').evaluate(part => part.hasAttribute('data-folded')), 'with a plan in place, the form for making one is folded');

    // A one-line box: its button lights up when there's something to send.
    await go('calendar');
    const gold = () => page.locator('.quick-add-bar button').evaluate(button => getComputedStyle(button).backgroundImage !== 'none');
    ok(!(await gold()), 'an empty box has a quiet button'); await page.fill('#quick-add-input', 'Bio test Friday 3pm'); ok(await gold(), 'and it lights up when you type');
    // The month and its arrows share one row; "Today" is there only when it takes you somewhere.
    const row = await page.evaluate(() => { const box = q => document.querySelector(q).getBoundingClientRect(); return { title: box('#calendar-heading'), next: box('#calendar-next'), prev: box('#calendar-prev') }; });
    ok(row.next.top < row.title.bottom && row.next.bottom > row.title.top, 'the month and its arrows are on one row', JSON.stringify(row));
    ok(!(await page.locator('#calendar-today').isVisible()), 'no “Today” button while you’re looking at today');
    await page.locator('#calendar-next').tap(); const after = await page.locator('#calendar-next').boundingBox();
    ok(await page.locator('#calendar-today').isVisible() && Math.abs(after.x - row.next.x) < 2, 'it comes in when you leave, and the arrow stays under your finger', JSON.stringify([row.next.x, after.x]));
    await page.locator('#calendar-today').tap(); ok(/March 2027/.test(await page.locator('#calendar-heading').innerText()), 'and brings you back');

    // Settings: a row answers anywhere, once.
    await go('settings');
    const before = await page.locator('#section-challenge').isChecked();
    const words = await page.locator('.setting-row', { has: page.locator('#section-challenge') }).locator('p').evaluate(text => { text.scrollIntoView({ block: 'center', behavior: 'instant' }); const box = text.getBoundingClientRect(); return { x: box.left + 40, y: box.top + box.height / 2 }; });
    await page.waitForTimeout(100); await page.touchscreen.tap(words.x, words.y);
    ok(await page.locator('#section-challenge').isChecked() !== before, 'a tap on a setting’s words flips its switch');
    await page.locator('#section-challenge').tap(); ok(await page.locator('#section-challenge').isChecked() === before, 'and the switch itself still works, once per tap');
    ok(await page.locator('#profile-list button:disabled').count() === 0, 'the open profile has no button that does nothing');

    // Faith: read, then mark it read.
    await go('faith');
    const next = () => page.locator('#bible-plan button').evaluateAll(all => all.filter(button => getComputedStyle(button).backgroundImage !== 'none').map(button => button.textContent.replace(/\d+/, 'N')));
    ok((await next()).join() === 'Read here (KJV)', 'the reading comes first', (await next()).join());

    await ctx.close();
  }

  // Today's workout, once it's done, says so and stops asking. With two on one day, the second one is next.
  {
    const now = new Date(); const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const lift = { id: 'goblet-squat', sets: 3, reps: 10, unit: 'reps', weight: 45, rest: 60, notes: '' }; const every = [0, 1, 2, 3, 4, 5, 6];
    const routines = [{ id: 'one', title: 'Morning lift', days: every, active: true, exercises: [lift] }, { id: 'two', title: 'Evening run', days: every, active: true, exercises: [lift] }];
    const did = id => ({ id: `s-${id}`, routineId: id, title: id, date: day, startedAt: Date.now() - 36e5, finishedAt: Date.now() - 18e5, durationSeconds: 1800, volume: 100, prs: [], exercises: [] });
    for (const [sessions, look, says] of [[[], 'gold', /^today$/i], [[did('one')], 'gold', /1 of 2 done/i], [[did('one'), did('two')], 'quiet', /done today/i]]) {
      const { ctx, page, go } = await open(browser, { when: '', state: { ...filled(), workoutRoutines: routines, workoutSessions: sessions } });
      await go('workouts'); const card = page.locator('.plan-today'); const button = card.locator('button').first();
      const gold = await button.evaluate(el => getComputedStyle(el).backgroundImage !== 'none');
      ok(says.test((await card.locator('.eyebrow').innerText()).trim()) && gold === (look === 'gold'), `Workouts, ${sessions.length} of 2 done today: the card says so`, `${await card.innerText()} (${gold ? 'gold' : 'quiet'})`);
      if (sessions.length === 1) { await button.tap(); await page.waitForTimeout(400); ok(/Evening run/.test(await page.locator('#session-title').innerText()), 'and Start starts the one that’s left', await page.locator('#session-title').innerText()); }
      await ctx.close();
    }
  }

  // Habits: the trend starts with your first week (two weeks of check-offs here), not with ten empty ones.
  {
    const { ctx, page, go } = await open(browser, { when: '' });
    await go('habits');
    const days = await page.locator('#momentum-grid [role=img]').count();
    ok(days > 7 && days <= 28 && await page.locator('#momentum-grid').isVisible(), 'the trend starts with your first week, not with empty ones', String(days));
    await ctx.close();
  }

  // Someone brand new: no empty grids, no forms that do nothing.
  {
    const { ctx, page, go } = await open(browser, { state: {} });
    await go('habits');
    ok(!(await page.locator('#momentum-grid').isVisible()) && /Log a few days/.test(await page.locator('#momentum-summary').innerText()), 'no empty grid before you’ve logged anything');
    ok(!(await page.locator('#habit-day-note').isVisible()), 'and nothing about last night on your first day');
    await go('account');
    ok(await page.locator('#account-guest').isVisible() && !(await page.locator('#account-profile-form, #email-form, #password-form, #delete-account').evaluateAll(all => all.some(part => part.checkVisibility()))), 'without an account, Account says what one is for and shows no forms that do nothing');
    ok(await page.locator('#account-export').isVisible(), 'and you can still save a copy of your data');
    await go('start');
    const pills = await page.locator('#steps span').allInnerTexts(); ok(pills.filter(text => text === 'Next').length === 1 && pills[0] === 'Next', 'only the first step says Next', pills.join());
    await go('focus');
    ok(/Off/.test(await page.locator('#sound-fold > summary').innerText()) && !(await page.locator('#sound-pills').isVisible()), 'the sounds wait behind one line that says what’s on');
    await page.locator('#sound-fold > summary').tap(); await page.locator('label[for="sound-rain"]').tap(); ok(/Rain/.test(await page.locator('#sound-now').innerText()), 'and it says so when you pick one');
    await ctx.close();
  }

  // What you came for is first: your habits, your goals, your numbers. Forms, news and extras come after.
  {
    const { ctx, page, go } = await open(browser, { when: '' });
    const top = selector => page.locator(selector).first().evaluate(el => Math.round(el.getBoundingClientRect().top + scrollY));
    const inReach = selector => page.locator(selector).first().evaluate(el => { scrollTo(0, 0); const box = el.getBoundingClientRect(); return box.height > 0 && box.bottom <= document.querySelector('.dock').getBoundingClientRect().top; });
    await go('index');
    const today = { three: await top('#today'), habits: await top('.home-habits'), news: await top('#whats-new'), more: await top('#more-today') };
    ok(today.three < today.habits && today.habits < today.news && today.habits < today.more, 'Today: your habits come right after your Daily Three, before any news', JSON.stringify(today));

    await go('habits');
    ok(await inReach('.habit-status-controls button'), 'Habits: the first habit can be checked off without scrolling');
    ok(await top('#habit-list') < await top('#habit-add'), 'and the form for a new one is below the list');
    ok(await inReach('#habit-new'), 'with “+ Add” at the top'); await page.locator('#habit-new').tap(); await page.waitForTimeout(300);
    ok(await page.locator('#habit-title').isVisible() && await page.locator('#habit-add').evaluate(box => { const { top } = box.getBoundingClientRect(); return top >= 0 && top < innerHeight / 2; }), 'one tap opens the form and brings it into view');
    const water = await page.locator('[data-habit-id="water"] .habit-title-row p').innerText();
    ok(/done today/.test(water) && !/due today/.test(water), 'a habit you’ve done says done, not due', water);
    await page.locator('[data-log-day="1"]').tap(); ok(!/due yesterday/.test(await page.locator('[data-habit-id="water"] .habit-title-row p').innerText()), 'the same goes for yesterday');

    // Changing a habit asks about that habit only.
    await page.locator('[data-log-day="0"]').tap(); await page.locator('[data-habit-id="water"] .habit-more > summary').tap(); await page.locator('[data-habit-id="water"] button', { hasText: 'Edit' }).tap(); await page.waitForTimeout(200);
    ok(!(await page.locator('#habit-presets').isVisible()) && await page.locator('label[for="habit-title"]').innerText() === 'Name' && await page.inputValue('#habit-title') === 'Drink 8 glasses of water', 'changing a habit shows its name and schedule, not a list of new ones', await page.locator('label[for="habit-title"]').innerText());
    await page.locator('#habit-cancel-edit').tap(); ok(await page.locator('label[for="habit-title"]').evaluate(label => label.textContent) === 'Or name your own', 'and the form for a new one is back after');

    // Meridian: the conversation is near the top, and what to be careful with is said where you type.
    await go('index#nadir'); await page.waitForTimeout(400);
    const chat = await page.evaluate(() => { const top = selector => document.querySelector(`#nadir ${selector}`).getBoundingClientRect().top; return { log: Math.round(top('.nadir-log') - document.querySelector('#nadir').getBoundingClientRect().top), after: top('.ai-notice') > top('.nadir-form'), near: Math.round(top('.ai-notice') - document.querySelector('#nadir .nadir-form').getBoundingClientRect().bottom) }; });
    ok(chat.log <= 310 && chat.after && chat.near < 24, 'Meridian: the conversation starts near the top, and the note about private things is right under the box', JSON.stringify(chat));

    await go('future');
    ok(await page.locator('.goal').first().evaluate(goal => goal.getBoundingClientRect().top < document.querySelector('.dock').getBoundingClientRect().top - 60), 'Goals: your first goal is on the first screen', String(await top('.goal')));
    ok(!(await page.locator('#goalTarget').isVisible()), 'a new goal asks for its name; a number and a date are one tap away');
    await page.locator('.goal-more > summary').tap(); await page.fill('#g', 'Run 50 miles'); await page.fill('#goalTarget', '50'); await page.fill('#goalUnit', 'miles'); await page.locator('#goalForm button').tap();
    ok(/0 of 50 miles/.test(await page.locator('.goal', { hasText: 'Run 50 miles' }).innerText()), 'and it still becomes a goal with a number');

    await go('progress');
    ok(await page.locator('.review-tile').evaluateAll(tiles => tiles.filter(tile => tile.checkVisibility()).length) === 4, 'Progress: the year starts with four numbers');
    await page.locator('.review-more > summary').tap(); ok(await page.locator('.review-tile').evaluateAll(tiles => tiles.filter(tile => tile.checkVisibility()).length) > 6 && await page.locator('[data-chart="year"] svg').isVisible(), 'the rest is one tap away');
    const words = await page.locator('.chart-axis, .chart-value').evaluateAll(all => Math.min(...all.filter(text => text.checkVisibility()).map(text => parseFloat(getComputedStyle(text).fontSize) * text.ownerSVGElement.getBoundingClientRect().width / text.ownerSVGElement.viewBox.baseVal.width)));
    ok(words >= 11, 'the words on the charts are big enough to read', words.toFixed(1));
    const wide = await page.locator('.chart-svg').evaluateAll(all => all.filter(svg => svg.checkVisibility()).flatMap(svg => { const edge = svg.closest('.card').getBoundingClientRect(); const texts = [...svg.querySelectorAll('.chart-axis')].map(text => text.getBoundingClientRect()); const under = texts.filter(box => box.top > svg.getBoundingClientRect().top + svg.getBoundingClientRect().height * .85).sort((a, b) => a.left - b.left); return [...texts.filter(box => box.left < edge.left + 4 || box.right > edge.right - 4).map(() => 'out of the card'), ...under.slice(1).filter((box, index) => box.left < under[index].right + 1).map(() => 'on top of the next one')]; }));
    ok(!wide.length, 'and none of them runs out of its card or into the next', wide.join());
    await ctx.close();
  }
  {
    const { ctx, page, go } = await open(browser, { state: {}, when: '' });
    await go('progress'); ok(await page.locator('.chart-svg').evaluateAll(all => all.filter(svg => svg.checkVisibility()).length) === 0 && await page.locator('[data-trends-empty]').isVisible(), 'someone new sees what to do first, not empty charts');
    await ctx.close();
  }
  // Big letters on the smallest phone: nothing is cut off at the edge, and no word breaks in two.
  {
    const { ctx, page, go } = await open(browser, { when: '', width: 320, height: 640, state: { ...filled(), appPrefs: { mode: 'dark', textSize: 'larger' } } });
    for (const view of ['index', 'calendar', 'habits', 'workouts', 'focus', 'focus#notes', 'focus#study', 'faith', 'journal', 'progress', 'future', 'settings', 'settings#appearance', 'settings#data', 'account', 'start', 'login']) {
      await go(view);
      await page.evaluate(() => { document.querySelectorAll('main details').forEach(fold => { fold.open = true; }); document.querySelectorAll('main section[data-folded]').forEach(part => part.unfold?.()); }); await page.waitForTimeout(250);
      const found = await page.evaluate(() => {
        const name = el => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} “${(el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 26)}”`;
        const seen = el => { const box = el.getBoundingClientRect(); return box.width > 1 && box.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[aria-hidden=true],.sr,.marquee-track,svg'); };
        const cut = []; const split = [];
        for (const el of document.querySelectorAll('main *')) {
          if (!seen(el) || ['absolute', 'fixed'].includes(getComputedStyle(el).position)) continue;
          let edge = innerWidth; let scrolls = false;
          for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) { const flow = getComputedStyle(up).overflowX; if (/auto|scroll/.test(flow)) { scrolls = true; break; } if (/hidden|clip/.test(flow) || up.matches('.card,.goal,.vision-card,.workout-section,li')) edge = Math.min(edge, up.getBoundingClientRect().right); }
          if (!scrolls && el.getBoundingClientRect().right > edge + 1.5) cut.push(name(el));
        }
        const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) { const node = walk.currentNode; const at = node.parentElement; if (!at || at.closest('script,style,textarea,option') || !seen(at)) continue; for (const word of node.data.matchAll(/[\p{L}\p{N}’']{3,}/gu)) { const range = document.createRange(); range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length); if (new Set([...range.getClientRects()].map(box => Math.round(box.top))).size > 1) split.push(`${word[0]} in ${name(at)}`); } }
        return { cut, split };
      });
      ok(!found.cut.length, `smallest phone, largest letters: nothing on ${view} is cut off`, `${found.cut.length}: ${found.cut.slice(0, 6).join(', ')}`);
      ok(!found.split.length, `smallest phone, largest letters: no word on ${view} breaks in two`, found.split.slice(0, 6).join(', '));
    }
    await ctx.close();
  }
  // On a computer, a page's title doesn't push the page down.
  {
    const { ctx, page, go } = await open(browser, { when: '', width: 1280, height: 800 });
    for (const view of ['calendar', 'habits', 'workouts', 'faith', 'journal', 'progress', 'future']) { await go(view); const next = await page.evaluate(() => Math.round(document.querySelector('main > .hero').nextElementSibling.getBoundingClientRect().top)); ok(next <= 330, `computer: ${view} starts high on the screen`, String(next)); }
    await go('index'); const three = await page.evaluate(() => Math.round(document.querySelector('.today-go:not(.quiet)').getBoundingClientRect().bottom)); ok(three <= 740, 'computer: what to do next on Today is well inside the first screen', String(three));
    await ctx.close();
  }

  // Messages: long enough to read, longer when they offer something, and they wait while you're on them.
  {
    const { ctx, page, go } = await open(browser, { when: '', width: 1280, height: 800 });
    await go('index');
    const say = (text, options = {}) => page.evaluate(async ([words, given]) => { const { toast } = await import('./js/ui.js'); toast(words, { ...given, onAction: () => { window.undone = (window.undone || 0) + 1; } }); }, [text, options]);
    const showing = text => page.locator('.toast', { hasText: text }).count();
    await say('Goal deleted.', { actionLabel: 'Undo', duration: 1000 }); await say('Saved', { duration: 500 });
    await page.waitForTimeout(4200);
    ok(await showing('Goal deleted.') === 1 && await showing('Saved') === 0, 'a message with Undo stays when a short one has left');
    await page.keyboard.press('Control+z'); await page.waitForTimeout(100); ok(await page.evaluate(() => window.undone) === 1 && await showing('Goal deleted.') === 0, 'Ctrl+Z takes it back');
    await say('Read me slowly', { duration: 1000 }); await page.locator('.toast', { hasText: 'Read me slowly' }).hover(); await page.waitForTimeout(4500);
    ok(await showing('Read me slowly') === 1, 'it waits while the mouse is on it'); await page.mouse.move(5, 5); await page.waitForTimeout(3600); ok(await showing('Read me slowly') === 0, 'and leaves after');
    for (const word of ['one', 'two', 'three', 'four']) await say(`Message ${word}`); ok(await page.locator('.toast').count() === 2, 'they never pile up over the page', String(await page.locator('.toast').count()));
    await page.locator('#ask-input').fill('words'); await page.locator('#ask-input').focus(); await say('Habit archived.', { actionLabel: 'Undo' }); await page.keyboard.press('Control+z'); ok(await showing('Habit archived.') === 1, 'while you type, Ctrl+Z is about your typing');
    await ctx.close();
  }

  ok(!errors.length, 'no errors', errors.join(' | '));
  await browser.close();
  process.exit(fails ? 1 : 0);
})();
