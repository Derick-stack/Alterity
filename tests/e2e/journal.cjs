// One Journal: reflections, gratitude, prayers and workout notes are written in one place and read in one list.
// Quick notes from Today and the devotional land there too, and nothing half-written is lost.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 280))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const NOW = new Date(2027, 0, 5, 20, 0, 0); // a Tuesday evening
const key = back => { const d = new Date(2027, 0, 5 - back, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const base = { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } };
const old = {
  journal: [{ id: 'j1', date: key(1), text: 'Ran further than last week' }, { id: 'd1', date: key(2), text: 'Patience, again', type: 'devotional' }, { id: 'e1', date: key(3), text: 'Good dinner with Mom', type: 'evening' }, { d: key(9), t: 'An entry from the old version' }],
  gratitude: [{ id: 'g1', date: key(1), text: 'My brother' }],
  prayerEntries: [{ id: 'p1', date: key(4), text: 'Peace about the test' }],
  workoutPosts: [{ id: 'w1', date: key(5), text: 'Legs felt heavy', mood: 'challenged', energy: 4, exercises: [{ id: 'squat', name: 'Squat', sets: [{ reps: 5, weight: 0, unit: 'reps' }] }], photo: '', private: true }]
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (state = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify({ ...base, ...state }));
    const page = await ctx.newPage(); page.on('pageerror', error => errors.push(`${page.url()} ${error.message}`));
    await page.clock.setFixedTime(NOW);
    return { ctx, page };
  };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForTimeout(700); };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const kind = (page, name) => page.locator('#journal-kinds label', { hasText: name });
  const write = async (page, text) => { await page.fill('#journal-text', text); await page.click('#journal-save'); await page.waitForTimeout(200); };
  const list = page => page.locator('#journal-list');
  const chosen = page => page.locator('#journal-kinds input:checked').inputValue();

  { // Writing: one box, four kinds.
    const { ctx, page } = await open();
    await go(page, 'journal.html');
    ok(await page.locator('h1').innerText() === 'Journal' && await page.locator('main textarea').count() === 1, 'the Journal has one place to write', await page.locator('main textarea').count());
    ok(await page.evaluate(() => !document.activeElement.matches('textarea')), 'and doesn’t pop the keyboard up');
    ok(/Nothing here yet/.test(await list(page).innerText()), 'an empty journal says so kindly', await list(page).innerText());
    await write(page, 'Finished my essay early');
    let state = await data(page);
    ok(state.journal[0]?.text === 'Finished my essay early' && state.journal[0].date === key(0) && state.journal[0].id && state.firstWeek.journalWritten, 'a reflection is saved', JSON.stringify(state.journal));
    ok(await page.inputValue('#journal-text') === '' && /Today[\s\S]*Finished my essay early/.test(await list(page).innerText()), 'the box empties and it shows under Today', await list(page).innerText());
    await kind(page, 'Gratitude').click(); await write(page, 'Warm coffee');
    await kind(page, 'Prayer').click(); await write(page, 'Thank you for today');
    state = await data(page);
    ok(state.gratitude[0]?.text === 'Warm coffee' && state.prayerEntries[0]?.text === 'Thank you for today' && state.journal.length === 1, 'gratitude and prayers go where they always did', JSON.stringify([state.gratitude, state.prayerEntries]));
    await page.fill('#journal-text', '   '); await page.click('#journal-save'); await page.waitForTimeout(150);
    ok((await data(page)).prayerEntries.length === 1, 'an empty entry isn’t saved');
    await write(page, '<img src=x onerror="window.hacked=1">');
    ok(!(await page.evaluate(() => window.hacked)) && !(await list(page).locator('img').count()), 'what you type is shown as text, never run');
    await go(page, 'index.html');
    ok(await page.locator('.today-item[data-area=faith]').evaluate(item => item.classList.contains('is-done')), 'a prayer still checks off Faith on Today');
    await ctx.close();
  }
  { // Reading: everything in one list, newest first.
    const { ctx, page } = await open(old);
    await go(page, 'journal.html');
    const text = await list(page).innerText();
    const order = ['Ran further', 'My brother', 'Patience, again', 'Good dinner', 'Peace about', 'Legs felt heavy', 'old version'].map(part => text.indexOf(part));
    ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), 'old entries of every kind are in one list, newest first', order.join());
    ok(/Yesterday/.test(text) && /Devotional/i.test(text) && /Evening/i.test(text) && /Workout/i.test(text), 'with the day and what kind each one is', text);
    ok(/Squat/.test(text) && /energy 4/i.test(text), 'workout notes keep their details', text);
    const [card] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /share card/i }).click()]);
    ok(/alterity-workout/.test(card.suggestedFilename()), 'and their share card');
    await page.locator('#journal-filter').selectOption('gratitude'); await page.waitForTimeout(150);
    ok(/My brother/.test(await list(page).innerText()) && !/Ran further/.test(await list(page).innerText()), 'you can show just one kind', await list(page).innerText());
    await page.locator('#journal-filter').selectOption('all'); await page.waitForTimeout(150);
    await page.locator('#journal-list li', { hasText: 'Good dinner' }).getByRole('button', { name: /Delete/ }).click(); await page.waitForTimeout(150);
    ok(!/Good dinner/.test(await list(page).innerText()) && (await data(page)).journal.length === 3, 'an entry can be deleted');
    await page.locator('.toast-action', { hasText: 'Undo' }).last().click(); await page.waitForTimeout(150);
    ok((await data(page)).journal.map(entry => entry.id || 'old').join() === 'j1,d1,e1,old', 'and undone, back in its place', JSON.stringify((await data(page)).journal.map(entry => entry.id)));
    await ctx.close();
  }
  { // Half-written words survive leaving.
    const { ctx, page } = await open();
    await go(page, 'journal.html#prayer');
    ok(await chosen(page) === 'prayer', 'a link can open the kind you want', await chosen(page));
    await page.fill('#journal-text', 'Lord, today was'); await page.waitForTimeout(100);
    await go(page, 'index.html'); await go(page, 'journal.html');
    ok(await page.inputValue('#journal-text') === 'Lord, today was' && await chosen(page) === 'prayer', 'leaving halfway keeps the words and the kind', `${await page.inputValue('#journal-text')} / ${await chosen(page)}`);
    await write(page, 'Lord, today was hard'); await page.reload(); await page.waitForTimeout(600);
    ok(await page.inputValue('#journal-text') === '' && (await data(page)).prayerEntries.length === 1, 'saving clears the draft');
    await go(page, 'faith.html'); await page.fill('#devotional-note', 'Trust more'); await page.waitForTimeout(100);
    await go(page, 'index.html'); await go(page, 'faith.html');
    ok(await page.inputValue('#devotional-note') === 'Trust more', 'the devotional reflection keeps its words too', await page.inputValue('#devotional-note'));
    await page.locator('#devotional-form button', { hasText: 'Save' }).click(); await page.waitForTimeout(200);
    await go(page, 'journal.html');
    ok(/Devotional/i.test(await list(page).innerText()) && /Trust more/.test(await list(page).innerText()), 'and shows in the Journal once saved', await list(page).innerText());
    await go(page, 'index.html'); await page.fill('#evening-reflection', 'Laughed a lot'); await page.locator('.today-moment-form button').first().click(); await page.waitForTimeout(200);
    await go(page, 'journal.html');
    ok(/Laughed a lot/.test(await list(page).innerText()), 'so does the evening line from Today');
    await ctx.close();
  }
  { // Workout notes, with what you did today attached.
    const { ctx, page } = await open({ workoutSessions: [{ id: 's1', title: 'Push day', date: key(0), startedAt: NOW.getTime() - 36e5, finishedAt: NOW.getTime() - 6e5, durationSeconds: 3000, exercises: [{ id: 'push-up', name: 'Push-up', unit: 'reps', sets: [{ reps: 12, weight: 0, unit: 'reps' }] }] }] });
    await go(page, 'journal.html#workout');
    ok(await chosen(page) === 'workout' && await page.locator('#journal-energy').isVisible() && await page.getByLabel('Push-up').isChecked(), 'a workout note offers mood, energy, a photo and today’s exercises');
    await kind(page, 'Reflection').click();
    ok(!(await page.locator('#journal-energy').isVisible()), 'which other kinds don’t show');
    await kind(page, 'Workout').click();
    await page.selectOption('#journal-mood', 'energized'); await page.fill('#journal-energy', '9');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAIAAAACUFjqAAAAEklEQVR4nGP8z4APMOGVHbHSAEEsAROxCnMTAAAAAElFTkSuQmCC', 'base64');
    await page.setInputFiles('#journal-photo', { name: 'gym.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(400);
    await write(page, 'Best session yet');
    const post = (await data(page)).workoutPosts[0];
    ok(post?.text === 'Best session yet' && post.mood === 'energized' && post.energy === 9 && post.exercises[0].name === 'Push-up' && /^data:image\/jpeg/.test(post.photo), 'and saves all of it', JSON.stringify({ ...post, photo: String(post?.photo).slice(0, 20) }));
    ok(await list(page).locator('img').count() === 1, 'the photo shows in the list');
    await ctx.close();
  }
  { // The old places point here instead of keeping lists of their own.
    const { ctx, page } = await open(old);
    await go(page, 'progress.html');
    ok(!(await page.locator('main textarea').count()) && await page.locator('a[href="journal.html"]').count() >= 1, 'Progress links to the Journal');
    await go(page, 'faith.html');
    ok(!(await page.locator('#prayer-entry-form, #gratitude-form').count()) && await page.locator('main a[href="journal.html#prayer"]').count() === 1 && await page.locator('main a[href="journal.html#gratitude"]').count() === 1, 'Faith links to a prayer and to gratitude');
    await go(page, 'workouts.html');
    ok(!(await page.locator('#post-form').count()) && await page.locator('main a[href="journal.html#workout"]').count() >= 1, 'Workouts links to a workout note');
    const menu = await page.locator('#main-nav a').evaluateAll(links => links.map(link => link.textContent));
    ok(menu.includes('Journal'), 'the Journal is in the menu', menu.join());
    await ctx.close();
  }
  { // Faith switched off: no prayer option. Private mode: the list is covered.
    const { ctx, page } = await open({ hiddenSections: ['faith'], dailyPicks: ['fitness', 'focus', 'study'], appPrefs: { mode: 'dark', privateMode: true }, journal: old.journal });
    await go(page, 'journal.html');
    ok(!(await kind(page, 'Prayer').count()), 'with Faith hidden, there’s no prayer option');
    ok(await list(page).evaluate(element => getComputedStyle(element).filter.includes('blur')), 'Private mode covers what you wrote', await list(page).evaluate(element => getComputedStyle(element).filter));
    await ctx.close();
  }
  { // Drafts are personal: another profile, or a wiped device, starts clean.
    const { ctx, page } = await open();
    await go(page, 'journal.html'); await page.fill('#journal-text', 'Secret'); await page.waitForTimeout(100);
    await go(page, 'index.html');
    await page.evaluate(async () => { const extras = await import('/js/extras.js'); extras.switchProfile(extras.addProfile('Sis')); }); await page.waitForTimeout(1500);
    await go(page, 'journal.html');
    ok(await page.inputValue('#journal-text') === '', 'another profile doesn’t see your draft', await page.inputValue('#journal-text'));
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
