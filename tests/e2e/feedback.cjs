// Fixes from the 40-person walkthrough: typed requests, hideable Faith, Bible in the app, prayers,
// cardio log, 1RM, go-easy joints, beginner hint, calendar export, app lock, iPhone backup, AI note.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 }, dailyPicks: ['faith', 'fitness', 'study'], workoutExperience: 'beginner', workoutPrefs: { unit: 'kg', unitSet: true }, biblePlan: { id: 'gospels-30', startDate: today(), done: {} }, appPrefs: { bibleVersion: 'KJV' }, calendarEvents: [{ id: 'e1', title: 'Chem study', date: today(), time: '16:00', type: 'focus', recurrence: { frequency: 'none', interval: 1, days: [], until: '' } }] };
  await ctx.addInitScript(data => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude') && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('lassitude', JSON.stringify(data)); } }, seed);
  // bible-api.com is stubbed: no real network in tests.
  let bibleCalls = 0;
  await ctx.route('https://bible-api.com/**', route => { bibleCalls += 1; const ref = decodeURIComponent(new URL(route.request().url()).pathname.slice(1)); route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ reference: ref, verses: [{ verse: 1, text: `First verse of ${ref}.` }, { verse: 2, text: 'Second verse.' }] }) }); });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => { if (!/^Transition was aborted/.test(e.message)) errors.push(e.message); });
  const state = () => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  // ---------- Faith: Bible in the app, prayers, Rosary ----------
  await p.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('#bible-plan')?.closest('details')?.setAttribute('open', ''));
  const read = p.locator('[data-bible-read]');
  ok(await read.count() === 1, 'KJV plan offers “Read here”');
  await read.click();
  await p.waitForSelector('.reader-text');
  ok(/First verse of Matthew 1/.test(await p.locator('[data-bible-reader]').innerText()), 'the passage shows inside the app', await p.locator('[data-bible-reader]').innerText());
  ok(bibleCalls >= 1 && bibleCalls <= 6, 'only the day’s chapters are fetched', String(bibleCalls));
  ok(await p.locator('#traditional-prayers summary').count() >= 5, 'traditional prayers are there');
  ok(/Today: the (Joyful|Sorrowful|Glorious|Luminous) Mysteries/.test(await p.locator('#rosary-today').textContent()), 'the Rosary names today’s mysteries');
  ok(await p.locator('#faith-music, [data-music-mount], iframe').count() === 0, 'no music player on the Faith page');

  // ---------- Settings: Catholic versions, hide Faith, go easy on knees ----------
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#bible-version option[value=NABRE], #bible-version option[value=RSVCE], #bible-version option[value=DRA]').count() === 3, 'Catholic translations to choose from');
  await p.evaluate(() => { const select = document.querySelector('#bible-version'); select.value = 'NABRE'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
  ok(await p.locator('[data-bible-read]').count() === 0 && /BibleGateway/.test(await p.locator('#bible-plan').innerText()), 'a copyrighted version opens on BibleGateway instead');
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => { const input = document.querySelector('#section-faith'); input.click(); });
  await p.waitForTimeout(200);
  let s = await state();
  ok(s.hiddenSections.includes('faith') && !s.dailyPicks.includes('faith') && s.dailyPicks.length === 3, 'hiding Faith swaps it out of the Daily Three', JSON.stringify(s.dailyPicks));
  await p.evaluate(() => document.querySelector('#avoid-joints input[value=knees]').click());
  await p.waitForTimeout(200);
  ok((await state()).workoutPrefs.avoid.includes('knees'), 'go easy on knees is saved');
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#devotional').isHidden(), 'the devotional is hidden on Today');
  ok(!(await p.locator('.tab-link:has-text("Faith")').count()), 'Faith leaves the bottom bar');

  // ---------- Typed requests ----------
  await p.evaluate(() => localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' })));
  await p.reload({ waitUntil: 'networkidle' });
  await p.fill('[data-nadir-input], #nadir-input, #nadir textarea', 'Schedule chem for Friday at 3pm');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.command-card, [data-command]', { timeout: 4000 }).catch(() => {});
  ok(/Add “Chem” to your calendar on Fri/i.test(await p.locator('#nadir').innerText()), '“Schedule chem for Friday” becomes a calendar proposal', (await p.locator('#nadir').innerText()).slice(-300));

  // ---------- Workouts: beginner hint, cardio, 1RM ----------
  await p.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
  ok(await p.locator('#beginner-hint').isVisible(), 'beginners get a “where to start” hint');
  await p.click('[data-hide-hint]');
  ok(await p.locator('#beginner-hint').isHidden(), 'and can dismiss it');
  await p.evaluate(() => localStorage.setItem('alterity-folds', JSON.stringify({ 'wk-cardio': 'open', 'wk-strength': 'open' })));
  await p.reload({ waitUntil: 'networkidle' });
  await p.fill('#cardio-distance', '5');
  await p.fill('#cardio-minutes', '28.5');
  await p.evaluate(() => document.querySelector('#cardio-form').requestSubmit());
  await p.waitForTimeout(200);
  s = await state();
  ok(s.cardioLogs.length === 1 && s.cardioLogs[0].distanceKm === 5 && s.workoutLogs.some(log => /Run 5 km/.test(log.title)), 'a run is logged and counts as a workout', JSON.stringify(s.cardioLogs));
  ok(/5:42\/km/.test(await p.locator('#cardio-list').innerText()), 'pace is shown', await p.locator('#cardio-list').innerText());
  await p.fill('#orm-weight', '100');
  await p.fill('#orm-reps', '5');
  await p.evaluate(() => document.querySelector('#orm-form').requestSubmit());
  ok(/Estimated max: 117 kg/.test(await p.locator('#orm-result').innerText()) && await p.locator('.orm-table tbody tr').count() === 8, '1RM estimate with a % table', await p.locator('#orm-result').innerText());

  // ---------- Calendar: send one event to Google or Apple ----------
  await p.goto(BASE + 'calendar.html', { waitUntil: 'networkidle' });
  const send = p.locator('.agenda-send').first();
  ok(await send.count() === 1, 'each event has “Add to…”');
  await send.locator('summary').click();
  ok(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&text=Chem\+study/.test(await send.locator('a').getAttribute('href')), 'Google Calendar link is prefilled');
  const [download] = await Promise.all([p.waitForEvent('download'), send.locator('button').click()]);
  ok(/\.ics$/.test(download.suggestedFilename()), 'Apple/Outlook gets a .ics file', download.suggestedFilename());

  // 100-user round: the event title keeps its width on a phone, and the buttons don't cover it.
  // Both boxes are read at the same moment: the page may still be scrolling to the button that was just tapped.
  const { titleBox, sendBox } = await p.locator('.agenda-item', { hasText: 'Chem study' }).first().evaluate(item => {
    const read = el => { const { y, width, height } = el.getBoundingClientRect(); return { y, width, height }; };
    return { titleBox: read(item.querySelector('.agenda-main strong')), sendBox: read(item.querySelector('.agenda-send a')) };
  });
  ok(titleBox.width > 120, 'the event title isn’t squeezed by its buttons', String(titleBox.width));
  ok(sendBox.y > titleBox.y + titleBox.height - 2, 'Add to… buttons sit below the title, not on top of it', JSON.stringify({ titleBox, sendBox }));

  // Swims in meters; distance box has room.
  await p.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' });
  ok((await p.locator('#cardio-distance').boundingBox()).width >= 60, 'the distance box has room to type', String((await p.locator('#cardio-distance').boundingBox()).width));
  await p.selectOption('#cardio-type', 'Swim');
  ok(await p.inputValue('#cardio-unit') === 'm', 'picking Swim switches to meters');
  await p.fill('#cardio-distance', '750');
  await p.fill('#cardio-minutes', '15');
  await p.evaluate(() => document.querySelector('#cardio-form').requestSubmit());
  await p.waitForTimeout(200);
  ok(/750 m · 15 min · 2:00\/100 m/.test(await p.locator('#cardio-list').innerText()), 'a swim reads in meters with pace per 100 m', await p.locator('#cardio-list').innerText());

  // Settings: find a setting; hiding XP can be undone.
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  await p.fill('#settings-find', 'app lock');
  ok(await p.locator('#app-lock-row').isVisible() && /match/.test(await p.textContent('#settings-find-status')), 'Find a setting shows the App lock row from another panel');
  ok(await p.locator('#hide-xp').isHidden(), 'and hides the rows that don’t match');
  await p.fill('#settings-find', 'hide xp');
  await p.click('#hide-xp');
  await p.locator('.toast button', { hasText: 'Undo' }).click();
  ok((await state()).appPrefs.hideXP === false && !(await p.isChecked('#hide-xp')), 'hiding XP has Undo');
  await p.fill('#settings-find', '');
  ok(/Family controls PIN/.test(await p.locator('#family-pin').locator('xpath=../..').innerText()), 'the two PINs have different names');

  // Today: Ask Meridian from the + menu opens the chat.
  await p.evaluate(() => localStorage.removeItem('alterity-folds'));
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  await p.click('.plus-fab');
  await p.click('.plus-options a[href="#nadir"]');
  await p.waitForTimeout(300);
  ok(await p.evaluate(() => document.querySelector('#more-today').open && document.activeElement === document.querySelector('#nadir textarea')), 'Ask Meridian opens the chat, ready to type');
  await p.fill('#nadir textarea', 'I finished my homework');
  await p.keyboard.press('Enter');
  await p.waitForTimeout(400);
  ok(/Nice work finishing your homework/.test(await p.locator('#nadir').innerText()), '“I finished my homework” gets an answer, not silence');

  // ---------- App lock ----------
  await p.goto(BASE + 'settings.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => document.querySelector('#app-lock').click());
  for (const title of ['Choose an app-lock PIN', 'Type the PIN again']) {
    const dialog = p.locator('dialog', { hasText: title });
    await dialog.waitFor();
    await dialog.locator('#family-pin-field').fill('2468');
    await dialog.locator('button[value=confirm]').click();
  }
  await p.waitForFunction(() => localStorage.getItem('alterity-lock'), null, { timeout: 4000 }).catch(() => {});
  const lock = await p.evaluate(() => localStorage.getItem('alterity-lock'));
  ok(lock && !lock.includes('2468'), 'the PIN is saved hashed, never as typed');
  await p.evaluate(() => document.querySelector('#lock-now').click());
  ok(await p.locator('.lock-screen').isVisible(), 'Lock now covers the app');
  ok(await p.evaluate(() => getComputedStyle(document.querySelector('main')).visibility === 'hidden'), 'and hides what was on screen');
  const second = await ctx.newPage();
  await second.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(await second.locator('.lock-screen').isVisible(), 'a new tab opens locked');
  await second.fill('#lock-pin', '1111');
  await second.click('.lock-card button');
  await second.waitForTimeout(300);
  ok(/isn’t right/.test(await second.locator('.lock-error').textContent()), 'a wrong PIN is refused');
  await second.waitForTimeout(600);
  await second.fill('#lock-pin', '2468');
  await second.click('.lock-card button');
  await second.waitForSelector('.lock-screen', { state: 'detached', timeout: 5000 }).catch(() => {});
  ok(!(await second.locator('.lock-screen').count()), 'the right PIN unlocks');
  await second.close();
  await p.evaluate(() => localStorage.removeItem('alterity-lock'));

  // ---------- iPhone: a one-tap backup ----------
  const phone = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', acceptDownloads: true });
  const days = {}; for (let i = 0; i < 4; i += 1) { const d = new Date(); d.setDate(d.getDate() - i); days[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`] = { water: { status: 'yes', note: '', updatedAt: 1 } }; }
  await phone.addInitScript(data => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(data)); }, { onboarding: { completed: true, skipped: true, startedAt: 1 }, habitLogs: days, xp: 50 });
  const ip = await phone.newPage();
  await ip.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(/^Keep your 4 days of progress safe\s*$/.test(await ip.locator('#backup-nudge').innerText()), 'iPhone guests with progress get a plain warning, on one line', await ip.locator('#backup-nudge').innerText());
  await ip.locator('#backup-nudge summary').click();
  const [backup] = await Promise.all([ip.waitForEvent('download'), ip.click('[data-quick-backup]')]);
  ok(/alterity-backup-.*\.json$/.test(backup.suggestedFilename()), 'and a one-tap backup file');
  ok(await ip.locator('#backup-nudge').isHidden(), 'the warning goes away once backed up');
  await phone.close();

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
