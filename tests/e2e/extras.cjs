// The premium details: greeting by priorities, milestone memory, home layout, Private mode, smart
// reminders, profiles, glossary, readable export and app sounds.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = days => { const d = new Date(); d.setDate(d.getDate() - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 }, name: 'Sam', dailyPicks: ['faith'], goals: [{ id: 'g1', title: 'Run a 5K', done: true, doneAt: key(30) }], habitDefinitions: [{ id: 'h1', title: 'Read 10 pages', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 0 }], appPrefs: { smartReminders: { habits: true, tests: true, goals: true, time: '00:00' } } };
  await ctx.addInitScript(data => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude') && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('lassitude', JSON.stringify(data)); } }, seed);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => { if (!/^Transition was aborted/.test(e.message)) errors.push(e.message); });
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  // The line under your name and the first card of Today point at the same thing, at any time of day.
  const lead = await p.locator('.today-item').first().getAttribute('data-area');
  ok(({ faith: /devotional/i, fitness: /move today|walk/i, focus: /focus block/i })[lead].test(await p.locator('#greet-line').innerText()), 'the greeting names what Today asks for first', `${lead}: ${await p.locator('#greet-line').innerText()}`);
  ok(/A month ago today, you finished “Run a 5K”/.test(await p.locator('#memory-card').innerText()), 'a milestone memory from a month ago');
  await p.waitForSelector('.toast:has-text("Read 10 pages")', { timeout: 8000 }).then(() => ok(true, 'smart reminder: habit still open'), () => ok(false, 'smart reminder: habit still open'));
  await p.reload({ waitUntil: 'networkidle' });
  await p.waitForTimeout(4600);
  ok(!(await p.locator('.toast:has-text("Read 10 pages")').count()), 'and it fires only once a day');

  // Home layout: pin the devotional on top.
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#home-order li').count() === 7, 'home layout lists the cards (no Music)');
  await p.locator('[data-pin=devotional]').check();
  await p.locator('[data-card=devotional] [data-move=up]').click();
  await p.locator('[data-card=devotional] [data-move=up]').click();
  ok((await state()).appPrefs.homeOrder.slice(0, 2).join() === 'today,devotional', 'reordered', JSON.stringify((await state()).appPrefs.homeOrder));
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(await p.evaluate(() => { const d = document.querySelector('#devotional'); return !document.querySelector('#more-today').contains(d) && d.compareDocumentPosition(document.querySelector('.home-habits')) & Node.DOCUMENT_POSITION_FOLLOWING; }), 'the devotional shows on top, before habits');

  // Private mode from the menu.
  await p.locator('.more-btn, [data-more], .dock [aria-label="More"]').first().click().catch(() => {});
  await p.evaluate(() => document.querySelector('.drawer-private').click());
  await p.waitForTimeout(200);
  ok(await p.evaluate(() => document.documentElement.classList.contains('private-mode')), 'Private mode turns on from the menu');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('[data-nadir-log]')).filter.includes('blur')), 'the chat is blurred');
  await p.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
  ok(await p.evaluate(() => document.documentElement.classList.contains('private-mode')), 'it stays on across pages');
  await p.keyboard.press('Shift+P');
  ok(!(await state()).appPrefs.privateMode, 'Shift+P turns it off');

  // Glossary + search.
  await p.goto(BASE + 'focus.html#study', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('[data-tab=study], #tab-study, [aria-controls=panel-study]')?.click());
  await p.waitForSelector('#glossary > summary');
  await p.click('#glossary > summary');
  await p.waitForSelector('#glossary-term', { state: 'visible' });
  await p.fill('#glossary-term', 'Impedance');
  await p.fill('#glossary-definition', 'Resistance to alternating current');
  await p.click('.glossary-form button[type=submit]');
  ok((await state()).glossary[0]?.term === 'Impedance' && await p.locator('.glossary-list dt').count() === 1, 'a glossary term is added');
  await p.click('[data-glossary-card]');
  ok(Object.values((await state()).studyCards).some(card => card.manual && /Impedance/.test(card.front)), 'a term becomes a flashcard');
  await p.evaluate(() => document.querySelector('[data-open-search], .search-btn, [aria-label^="Search"]')?.click());
  await p.waitForSelector('#site-search-input');
  await p.fill('#site-search-input', 'alternating');
  await p.waitForTimeout(150);
  ok(/Impedance/.test(await p.locator('.search-results').innerText()), 'search finds the term by its definition');
  await p.keyboard.press('Escape');

  // Readable export.
  await p.goto(BASE + 'settings.html#data', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('[data-panel=data]')?.click());
  const [download] = await Promise.all([p.waitForEvent('download'), p.click('#export-readable')]);
  const text = require('fs').readFileSync(await download.path(), 'utf8');
  ok(/# Alterity export/.test(text) && /Impedance/.test(text) && /Run a 5K/.test(text), 'readable export has glossary and goals');

  // Sounds.
  await p.evaluate(() => document.querySelector('[data-panel=appearance]')?.click());
  await p.selectOption('#sound-theme', 'bell');
  ok((await state()).appPrefs.soundTheme === 'bell', 'sound theme saved');

  // Profiles: a separate space, then back.
  await p.evaluate(() => document.querySelector('[data-panel=profile]')?.click());
  await p.fill('#profile-name', 'School');
  await p.click('#profile-form button');
  const id = await p.evaluate(() => JSON.parse(localStorage.getItem('alterity-profiles')).list[1].id);
  await Promise.all([p.waitForEvent('load'), p.click(`[data-profile="${id}"]`)]);
  await p.waitForLoadState('networkidle');
  ok((await state()).glossary.length === 0 && (await state()).goals.length === 0, 'a new profile starts empty');
  await p.waitForSelector('.toast:has-text("Switched to School")').then(() => ok(true, 'says which profile is open'), () => ok(false, 'says which profile is open'));
  await p.evaluate(() => document.querySelector('[data-panel=profile]')?.click());
  await Promise.all([p.waitForEvent('load'), p.click('[data-profile="main"]')]);
  await p.waitForLoadState('networkidle');
  ok((await state()).glossary[0]?.term === 'Impedance', 'switching back brings your data back');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
