// Search finds every page, every part of a page and every setting by the words people use for them, and each
// result opens on the thing it names.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 300))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
// What someone types, and where the first few results have to include.
const WORDS = {
  goals: 'future.html', goal: 'future.html', flashcards: 'focus.html#study', quiz: 'focus.html#study', 'practice test': 'focus.html#study', homework: 'focus.html#study', 'grade calculator': 'focus.html#study-tools', grades: 'focus.html#study-tools',
  bible: 'faith.html', prayer: 'journal.html#prayer', journal: 'journal.html', diary: 'journal.html', gratitude: 'journal.html#gratitude', reminders: 'settings.html#notifications', notifications: 'settings.html#notifications',
  'text size': 'settings.html#text-options', 'bigger letters': 'settings.html#text-options', 'dark mode': 'settings.html#mode-options', kilograms: 'settings.html#weight-unit', pounds: 'settings.html#weight-unit', 'rest day': 'settings.html#rest-day',
  running: 'workouts.html#cardio', '1rm': 'workouts.html#strength-tools', exercises: 'workouts.html#exercise-library-section', 'personal record': 'workouts.html#history', water: 'progress.html#water', streak: 'progress.html', xp: 'progress.html#levels',
  pomodoro: 'focus.html#timer', 'rain sound': 'focus.html#timer', events: 'calendar.html', schedule: 'calendar.html', backup: 'settings.html#export', 'delete my account': 'settings.html#account', password: 'settings.html#account', 'sign out': 'settings.html#account',
  'how do i change my name': 'settings.html#name', calender: 'calendar.html', exersises: 'workouts.html#exercise-library-section', meridian: 'index.html#nadir', 'ai chat': 'index.html#nadir', vision: 'future.html#vision', letter: 'future.html#future-letter', partners: 'index.html#partners'
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
  await ctx.addInitScript(s => { if (location.protocol === 'about:') return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, glossary: [{ id: 'g1', term: 'Impedance', definition: 'Resistance to alternating current', deck: '', at: 1 }], studyNotes: [{ id: 'n1', title: 'Cells', notebook: 'Biology', body: 'Mitosis: cell division', updatedAt: 1 }], studyNotebooks: ['General', 'Biology'], scriptureCards: [{ id: 'c1', reference: 'John 3:16', text: 'For God so loved', box: 1, dueDate: '2020-01-01', reviews: 0 }] }));
  const page = await ctx.newPage(); page.on('pageerror', error => errors.push(`${page.url()} ${error.message}`));
  const results = () => page.locator('#site-search-results a').evaluateAll(links => links.map(link => link.getAttribute('href')));
  const search = async text => { await page.fill('#site-search-input', text); await page.waitForTimeout(40); return results(); };

  await page.goto(BASE + 'index.html'); await page.waitForTimeout(800);
  await page.click('.dock-search'); await page.waitForSelector('.search-sheet[open]');
  const missed = [];
  for (const [text, place] of Object.entries(WORDS)) { const found = await search(text); if (!found.slice(0, 4).includes(place)) missed.push(`“${text}” → ${found.slice(0, 3).join(', ') || 'nothing'}`); }
  ok(!missed.length, `${Object.keys(WORDS).length} everyday words find the right place`, missed.join(' | '));
  const own = await search('impedance');
  ok(own[0] === 'focus.html#glossary', 'your own things still come first', own.slice(0, 2).join());
  await search('zzzzqq');
  const none = await page.locator('#site-search-results').innerText();
  ok(/Nothing/.test(none) && await page.locator('#site-search-results a[href="index.html#nadir"]').count() === 1, 'no match says so, and offers to ask Meridian', none);

  // Every place in the list exists, and opening it shows it.
  const places = await page.evaluate(async () => (await import('/js/places.js')).PLACES.map(place => place.url));
  ok(places.length >= 60 && new Set(places).size === places.length, `${places.length} places, each once`, places.filter((url, index) => places.indexOf(url) !== index).join());
  const byPage = {}; places.concat('focus.html#glossary', 'faith.html#flashcard-review').forEach(url => { const [file, hash] = url.split('#'); (byPage[file] ??= new Set()).add(hash || ''); });
  const lost = [];
  for (const [file, hashes] of Object.entries(byPage)) for (const hash of hashes) {
    if (!hash || (file === 'index.html' && ['nadir'].includes(hash))) continue;
    await page.goto('about:blank'); await page.goto(`${BASE}${file}#${hash}`); await page.waitForTimeout(750);
    const look = () => page.evaluate(id => {
      const panel = document.getElementById(`panel-${id}`) || document.getElementById(`fpanel-${id}`) || document.getElementById(id);
      if (file_is_kind(id)) return true;
      if (!panel) return 'no such part';
      const target = panel.getClientRects().length ? panel : panel.closest('label, .setting-row') || panel;
      const box = target.getBoundingClientRect();
      return box.height > 0 && box.top < innerHeight - 80 && box.bottom > 40 ? true : `at ${Math.round(box.top)}, ${Math.round(box.height)} tall`;
      function file_is_kind(kind) { return location.pathname.endsWith('journal.html') && document.querySelector('#journal-kinds input:checked')?.value === kind; }
    }, hash);
    let seen = await look();
    for (let tries = 0; seen !== true && tries < 20; tries += 1) { await page.waitForTimeout(200); seen = await look(); } // a busy computer draws it later
    if (seen !== true) lost.push(`${file}#${hash}: ${seen}`);
  }
  ok(!lost.length, 'every link opens on the thing it names', lost.join(' | '));
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
