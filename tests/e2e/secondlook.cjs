// The second look at the whole app: what went wrong when every page and Meridian were gone through again.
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
const events = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).calendarEvents || []);

(async () => {
  const browser = await chromium.launch();

  // Meridian: answering a card in words
  {
    const { ctx, page } = await open(browser, 'index.html#nadir');
    const last = () => page.locator('#nadir .nadir-bot').last().innerText();
    const ask = async text => { const before = await page.locator('#nadir .nadir-msg').count(); await page.fill('#ask-input', text); await page.press('#ask-input', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(650); };
    await page.locator('#ask-input').waitFor();
    await ask('dentist friday at 4');
    ok((await events(page)).length === 0, 'a card alone changes nothing');
    await ask('yes');
    let saved = await events(page);
    ok(saved.length === 1 && saved[0].title === 'Dentist' && saved[0].time === '16:00', '“yes” after a card adds it', JSON.stringify(saved));
    ok(/Added “Dentist”/.test(await last()), 'and Meridian says it’s added', await last());
    await ask('make it 5 instead');
    await ask('ok do it');
    saved = await events(page);
    ok(saved.length === 1 && saved[0].time === '17:00', '“make it 5 instead”, then “ok do it”, changes the same event', JSON.stringify(saved));
    await ask('undo');
    ok((await events(page))[0].time === '16:00', 'and “undo” takes that back');
    await ask('piano saturday at 11');
    await ask('thanks!');
    ok((await events(page)).length === 1 && /isn’t added yet/.test(await last()), '“thanks” doesn’t add it, and says so', await last());
    await ask('sounds good, add it');
    ok((await events(page)).length === 2, '“sounds good, add it” does');
    await ask('party saturday at 6');
    await ask('no');
    ok((await events(page)).length === 2 && await page.locator('#nadir [data-proposal="pending"]').count() === 0, '“no” puts the card away', await last());
    await ask('book club tuesday at 7');
    await ask('how many cups in a gallon');
    await ask('yes');
    ok((await events(page)).length === 2, '“yes” to something else doesn’t confirm an older card');
    await ask('make it 8');
    ok(/8:00\sPM/.test(await last()), 'an older card can still be changed', await last());
    await ask('cancel it');
    ok(await page.locator('#nadir [data-proposal="pending"]').count() === 0 && /nothing was changed|won’t add it/i.test(await last()), '“cancel it” drops it', await last());
    // A hard moment, and the question right after it.
    await ask('my dog died');
    ok(/so sorry about your dog/.test(await last()), 'loss gets a kind answer', await last());
    await ask('what should i do');
    ok(/don’t have to figure it all out/.test(await last()), 'and “what should I do” right after isn’t answered with a to-do list', await last());
    await ctx.close();
  }

  // The "are you sure?" box says what it is to a screen reader.
  {
    const { ctx, page } = await open(browser, 'faith.html', { state: filled(), when: null });
    await page.getByRole('button', { name: 'Stop this plan' }).click();
    const box = page.getByRole('dialog', { name: /stop/i });
    ok(await box.count() === 1, 'the “are you sure?” box has a name', await page.locator('dialog[open]').innerText().catch(() => 'none'));
    await ctx.close();
  }

  // Sending a form before the page's code has arrived (a slow phone): it waits, and nothing typed is lost.
  for (const [path, field, check, what] of [
    ['index.html', '#ask-input', page => page.locator('#nadir .nadir-user', { hasText: 'what day is it' }).waitFor({ timeout: 9000 }), 'a message to Meridian'],
    ['calendar.html', '#quick-add input', async page => { for (let i = 0; i < 40 && !(await events(page)).length; i += 1) await page.waitForTimeout(150); if (!(await events(page)).some(event => event.title === 'Band')) throw new Error(JSON.stringify(await events(page))); }, 'a quick event']
  ]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false } })); });
    await ctx.route(url => /\/js\/(?:pages\/|ui\.js|store\.js)/.test(url.pathname), route => setTimeout(() => route.continue().catch(() => {}), 2500));
    const page = await ctx.newPage();
    await page.goto(BASE + path, { waitUntil: 'commit' });
    const said = path === 'index.html' ? 'what day is it' : 'band tomorrow at 5';
    await page.locator(field).first().fill(said, { force: true }); await page.locator(field).first().press('Enter');
    await page.waitForTimeout(400);
    ok(!page.url().includes('?') && await page.locator(field).first().inputValue() === said, `${path}: sent before the page is ready, ${what} stays put`, page.url());
    const sent = await check(page).then(() => true, error => String(error.message).slice(0, 200));
    ok(sent === true, `and is sent once it is`, sent);
    await ctx.close();
  }

  ok(!errors.length, 'no errors on any page', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
