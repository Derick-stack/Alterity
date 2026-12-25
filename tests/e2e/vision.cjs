// Living vision board on Future: commit check, plan backward, one-tap habit, cards that fill with
// how its habit is going, stale dreams that ask, the weekly review and the sealed letter.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = offset => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const seed = {
    onboarding: { completed: true, skipped: true, startedAt: 1 },
    vision: [{ id: 'vision-old', title: 'Learn guitar', date: key(60), touched: key(45), committed: false }],
    futureLetters: [{ id: 'letter-1', text: 'Hey, remember the summer you started running.', written: key(200), opens: key(1), opened: false }]
  };
  await ctx.addInitScript(seed => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(seed)); }, seed);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'future.html', { waitUntil: 'networkidle' });
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  // Stale dream asks once.
  const old = page.locator('[data-vision="vision-old"]');
  ok(await old.evaluate(node => node.classList.contains('is-stale')), 'a dream untouched for 30+ days fades');
  ok(await old.getByText('Still want this?').isVisible(), 'and asks if you still want it');
  await old.getByRole('button', { name: 'Let it go' }).click();
  ok(!(await read()).vision.some(item => item.id === 'vision-old'), 'Let it go removes an uncommitted dream without a prompt');

  // Add → commit check.
  await page.getByLabel('Something you’re aiming for').fill('Run a half marathon');
  await page.getByRole('button', { name: 'Add', exact: true }).last().click();
  const dialog = page.getByRole('dialog', { name: /Commit to “Run a half marathon”/ });
  ok(await dialog.isVisible(), 'adding a dream opens the commit check');
  await dialog.getByRole('button', { name: 'Commit' }).click();
  ok(/Fill in both/.test(await dialog.getByRole('alert').innerText()), 'cannot commit without why and trade-off');
  await dialog.getByLabel('Why does this matter to you?').fill('Prove I can finish hard things');
  await dialog.getByLabel('What will you give up or trade to make room for it?').fill('An hour of gaming on weekdays');
  ok(await dialog.getByLabel('Area').inputValue() === 'fitness', 'area guessed from the title');
  await dialog.getByRole('button', { name: 'Commit' }).click();
  let state = await read();
  const item = state.vision.find(entry => entry.title === 'Run a half marathon');
  ok(item?.committed && item.trade === 'An hour of gaming on weekdays' && /^\d{4}-\d{2}$/.test(item.target), 'commitment saved', JSON.stringify(item));
  const card = page.locator(`[data-vision="${item.id}"]`);
  ok(await card.evaluate(node => node.classList.contains('is-committed')), 'card is committed, no longer an outline');

  await card.getByRole('button', { name: 'Plan backward' }).click();
  await card.locator('.vision-path li').first().waitFor();
  const path = await card.locator('.vision-path').innerText();
  ok(/This month/.test(path) && /Run a half marathon: done/.test(path), 'plan runs from the target back to this month', path);
  await card.getByRole('button', { name: /\+ Add habit: 20 minutes of training/ }).click();
  state = await read();
  const habit = state.habitDefinitions.find(entry => entry.schedule.goal === item.id);
  ok(habit && habit.schedule.floor && state.vision.find(entry => entry.id === item.id).habitId === habit.id, 'one tap adds a linked habit with a floor rep', JSON.stringify(habit));
  const lifeBefore = Number(await card.evaluate(node => getComputedStyle(node).getPropertyValue('--life')));

  // Ten days of the habit: the card fills in.
  await page.evaluate(({ id, keys }) => { const s = JSON.parse(localStorage.getItem('lassitude')); keys.forEach(k => { s.habitLogs[k] = { ...(s.habitLogs[k] || {}), [id]: { status: 'yes', note: '', updatedAt: 1 } }; }); localStorage.setItem('lassitude', JSON.stringify(s)); }, { id: habit.id, keys: [...Array(10)].map((_, i) => key(i + 1)) });
  await page.reload({ waitUntil: 'networkidle' });
  const lifeAfter = Number(await card.evaluate(node => getComputedStyle(node).getPropertyValue('--life')));
  ok(lifeAfter > lifeBefore + 0.4, 'card fills with colour as you do the habit', `${lifeBefore} → ${lifeAfter}`);
  ok(/\d of the last \d days/.test(await card.locator('.vision-life').innerText()), 'card says how the habit’s week went', await card.locator('.vision-life').innerText());

  // Habits shows the link.
  // Weekly review.
  const review = page.locator('#vision-review');
  ok(await review.isVisible(), 'weekly review shows once something is committed');
  await review.getByLabel('Moved it').check();
  await review.getByRole('button', { name: 'Save review' }).click();
  ok(/Reviewed this week/.test(await review.innerText()), 'review saved for the week');
  state = await read();
  ok(Object.values(state.vision.find(entry => entry.id === item.id).reviews)[0] === 2, 'score stored on the vision');

  // Letters.
  const letters = page.locator('#future-letter');
  ok(/Ready to open/i.test(await letters.innerText()) && !(await letters.getByText('remember the summer').isVisible()), 'a due letter waits, still closed');
  await letters.getByRole('button', { name: 'Open it' }).click();
  ok(await letters.getByText('remember the summer').isVisible(), 'opening shows the letter');
  await letters.getByLabel(/Write to who you’ll be/).fill('Dear me, I hope the half went well.');
  await letters.getByRole('button', { name: 'Seal the letter' }).click();
  ok(/Sealed letter · opens/.test(await letters.innerText()) && !(await letters.innerText()).includes('I hope the half went well'), 'a new letter is sealed and hidden');

  await card.getByRole('button', { name: 'Achieved' }).click();
  state = await read();
  ok(state.miles[0]?.title === 'Achieved: Run a half marathon', 'achieving adds a milestone');

  await page.goto(BASE + 'habits.html', { waitUntil: 'networkidle' });
  ok(/Moves: Run a half marathon/.test(await page.locator('#habit-list').innerText()), 'Habits shows which vision the habit moves');

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
