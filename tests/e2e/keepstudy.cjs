// Nothing you type, and no test or lesson you're in the middle of, gets lost when you leave: notes, chat
// boxes, practice tests (saved ones and quick ones), timed or not.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).slice(0, 260))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const NOW = new Date(2027, 0, 5, 16, 0, 0); // a Tuesday, 4 pm
const at = minutes => new Date(NOW.getTime() + minutes * 60000);
const plan = { id: 'r1', title: 'Push day', days: [0, 1, 2, 3, 4, 5, 6], active: true, exercises: [{ id: 'push-up', name: 'Push-up', sets: 3, reps: 10, unit: 'reps', rest: 60, notes: '' }, { id: 'plank', name: 'Plank', sets: 2, reps: 30, unit: 'seconds', rest: 30, notes: '' }] };
const seed = (extra = {}) => ({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: NOW.getTime() - 30 * 864e5 }, workoutRoutines: [plan], ...extra });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (state = seed(), options = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', ...options });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.clock.setFixedTime(NOW);
    return { ctx, page };
  };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForTimeout(900); };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  // ---- What you type is kept, even if you leave the moment you stop ----
  const chemNotes = [{ id: 'n1', title: 'Moles', body: '', notebook: 'General', createdAt: 1, updatedAt: 2 }, { id: 'n2', title: 'Verbs', body: 'manger: to eat', notebook: 'General', createdAt: 1, updatedAt: 1 }];
  {
    const { ctx, page } = await open(seed({ studyNotes: chemNotes }));
    await go(page, 'focus.html#notes');
    await page.locator('.note-item', { hasText: 'Moles' }).first().click(); await page.waitForTimeout(200);
    await page.locator('.note-body').fill('Mole = 6.022 x 10^23 particles');
    await page.goto(BASE + 'index.html');
    const note = id => data(page).then(state => state.studyNotes.find(item => item.id === id).body);
    ok(await note('n1') === 'Mole = 6.022 x 10^23 particles', 'a note is saved when you leave right after typing', await note('n1'));
    await go(page, 'focus.html#notes');
    // Two notes, one after the other, without waiting for “Saved”.
    await page.evaluate(() => { document.dispatchEvent(new CustomEvent('open-note', { detail: 'n1' })); const box = document.querySelector('.note-body'); box.value += ' = one mole'; box.dispatchEvent(new Event('input', { bubbles: true })); document.dispatchEvent(new CustomEvent('open-note', { detail: 'n2' })); const next = document.querySelector('.note-body'); next.value += '\nboire: to drink'; next.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(700);
    ok(await note('n1') === 'Mole = 6.022 x 10^23 particles = one mole' && /boire/.test(await note('n2')), 'switching notes quickly saves both', JSON.stringify([await note('n1'), await note('n2')]));
    // The app going to the background (a text comes in) saves too.
    await page.evaluate(() => { const box = document.querySelector('.note-body'); box.value += '\nlire: to read'; box.dispatchEvent(new Event('input', { bubbles: true })); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    ok(/lire/.test(await note('n2')), 'and so does switching to another app', await note('n2'));
    await ctx.close();
  }
  {
    const { ctx, page } = await open();
    await go(page, 'index.html');
    await page.evaluate(() => { document.querySelectorAll('details').forEach(item => { item.open = true; }); });
    await page.locator('#chatInput').fill('Can you help me plan my chem week?');
    await go(page, 'habits.html'); await go(page, 'index.html');
    await page.waitForFunction(() => document.querySelector('#chatInput')?.value, null, { timeout: 6000 }).catch(() => {});
    ok(await page.locator('#chatInput').inputValue() === 'Can you help me plan my chem week?', 'a half-typed message to Meridian is still in the box', await page.locator('#chatInput').inputValue());
    await page.evaluate(() => { document.querySelectorAll('details').forEach(item => { item.open = true; }); });
    await page.locator('#chatInput').fill('what habits are left?'); await page.locator('#chatInput').press('Enter'); await page.waitForTimeout(900);
    await go(page, 'index.html');
    ok(await page.locator('#chatInput').inputValue() === '', 'and gone once it’s sent', await page.locator('#chatInput').inputValue());
    await go(page, 'workouts.html'); await page.locator('#coach-input').fill('Monday: squats 3x10'); await go(page, 'index.html'); await go(page, 'workouts.html');
    ok(await page.locator('#coach-input').inputValue() === 'Monday: squats 3x10', 'the same for the workout coach');
    await ctx.close();
  }

  // ---- Tests you're in the middle of ----
  const chem = [['How many particles are in a mole?', '6.022 x 10^23'], ['What is molar mass?', 'Grams per mole'], ['What runs out first?', 'The limiting reactant'], ['What is left over?', 'The excess reactant']];
  const mastery = { id: 'test-1', title: 'Moles practice', deck: 'Chemistry', difficulty: 'mixed', source: 'cards', createdAt: NOW.getTime(), timer: 0, best: 0, attempts: 0, questions: chem.slice(0, 3).map(([q, right], index) => ({ id: `q${index}`, q, choices: [right, 'Wrong A', 'Wrong B', 'Wrong C'], answer: 0, explain: '', topic: 'Moles', level: 'easy' })) };
  // The same address with a # doesn't reload, so go somewhere else in between, like a person would.
  const study = async page => { await go(page, 'index.html'); await go(page, 'focus.html#study'); };
  const question = page => page.locator('.study-session .flash-front').innerText();
  const place = page => page.locator('.study-session .session-top span').first().innerText();
  {
    const { ctx, page } = await open(seed({ studyTests: [mastery] }));
    const top = page.locator('[data-continue]');
    await study(page);
    ok(!(await top.count()), 'nothing to continue at first');
    await page.locator('[data-test="test-1"] button', { hasText: 'Start' }).click();
    const first = await question(page);
    await page.locator('.quiz-choice', { hasText: chem.find(([q]) => q === first)[1] }).click();
    await page.getByRole('button', { name: 'Next question' }).click(); await page.waitForTimeout(150);
    const second = await question(page);
    await study(page);
    ok(await top.isVisible() && /Moles practice/.test(await top.innerText()) && /question 2 of 3/i.test(await top.innerText()), 'a practice test you left can be continued', await top.count() ? await top.innerText() : 'nothing');
    await top.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(200);
    ok(await question(page) === second && /question 2 of 3/.test(await place(page)), 'on the same question', `${await question(page)} / ${second} / ${await place(page)}`);
    for (const left of [2, 3]) { const now = await question(page); await page.locator('.quiz-choice', { hasText: chem.find(([q]) => q === now)[1] }).click(); await page.getByRole('button', { name: left === 3 ? 'See my score' : 'Next question' }).click(); await page.waitForTimeout(150); }
    ok(/100%/.test(await page.locator('.mastery-result').innerText()), 'and the first answer still counts', await page.locator('.mastery-result').innerText());
    const kept = (await data(page)).studyTests[0];
    ok(kept.attempts === 1 && kept.best === 100, 'as one attempt', JSON.stringify([kept.attempts, kept.best]));
    await study(page);
    ok(!(await top.count()), 'finishing it clears the reminder');
    // Leaving during the clock doesn't stop it, and letting it go is one tap.
    await page.evaluate(() => { const state = JSON.parse(localStorage.getItem('lassitude')); state.studyTests[0].timer = 30; localStorage.setItem('lassitude', JSON.stringify(state)); });
    await study(page);
    await page.locator('[data-test="test-1"] button', { hasText: /Retake|Keep going/ }).click(); await page.waitForTimeout(300);
    ok(/1:30/.test(await page.locator('[data-test-clock]').innerText()), 'a timed test starts its clock', await page.locator('[data-test-clock]').innerText());
    await page.clock.setFixedTime(at(1)); await study(page);
    await top.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(300);
    ok(/0:30/.test(await page.locator('[data-test-clock]').innerText()), 'and it keeps running while you’re away, like a real test', await page.locator('[data-test-clock]').innerText());
    await study(page);
    await top.getByRole('button', { name: 'Discard' }).click(); await page.waitForTimeout(150);
    ok(!(await top.count()), 'or let it go');
    await study(page);
    ok(!(await top.count()), 'for good');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(seed({ studyNotes: [{ ...chemNotes[0], body: 'Mitochondria: makes energy\nNucleus: holds DNA\nRibosome: makes proteins\nMembrane: controls what enters' }] }));
    await study(page);
    await page.getByRole('button', { name: 'Practice test', exact: true }).click(); await page.waitForTimeout(150);
    await page.locator('.quiz-choice').first().click();
    await page.getByRole('button', { name: 'Next question' }).click(); await page.waitForTimeout(150);
    const second = await question(page);
    await study(page);
    const top = page.locator('[data-continue]');
    ok(await top.count() && /question 2 of 4/i.test(await top.innerText()), 'a quick practice test from your cards too', await top.count() ? await top.innerText() : 'nothing');
    await top.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(200);
    ok(await question(page) === second, 'on the same question', await question(page));
    await page.getByRole('button', { name: 'End test' }).click(); await page.waitForTimeout(150);
    ok(!(await top.count()), 'ending it on purpose ends it');
    await page.evaluate(() => localStorage.setItem('alterity-study-run', '{"kind":"quiz","at":9e15,"data":{"questions":"no"}}'));
    await study(page);
    ok(!(await top.count()) && await page.locator('.study-hero').isVisible(), 'a damaged one is ignored');
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
