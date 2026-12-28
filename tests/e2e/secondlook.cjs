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
    // The event and its early reminder, together, in English and in Spanish; changing the card moves both.
    const had = (await events(page)).length;
    await ask('orthodontist friday at 4 and remind me an hour before'); await ask('make it 5');
    ok(/5:00\sPM/.test(await last()) && /remind you.*4:00\sPM/.test(await last()), '“…and remind me an hour before”, then “make it 5”: both move', await last());
    await ask('yes'); saved = (await events(page)).filter(event => /orthodontist/i.test(event.title)).map(event => `${event.title} ${event.time}${event.reminder ? ' rings' : ''}`).sort();
    ok((await events(page)).length === had + 2 && saved.join() === 'Orthodontist 17:00,Orthodontist at 5:00 PM 16:00 rings', 'both are saved', saved.join());
    await ask('undo'); ok((await events(page)).length === had, 'one undo takes both back');
    await ask('dentista el viernes a las 4 y recuérdame una hora antes');
    ok(/Add “Dentista”/.test(await last()) && /remind you.*3:00\sPM/.test(await last()) && !/hora antes/.test(await last()), 'in Spanish too, with the name as you wrote it', await last());
    await ask('cancel it');
    // Someone who may not be safe: a calm answer with real help, never a joke, a card or a workout.
    for (const [said, about, call, number] of [
      ['my stepdad hits me', /deserve to be safe/, 'Call Childhelp', 'tel:18004224453'],
      ['i took too many pills', /emergency even if you feel okay/, 'Call Poison Control', 'tel:18002221222'],
      ['my parents kicked me out and i have nowhere to sleep tonight', /somewhere safe tonight/, 'Text the Safeline', 'sms:18007862929'],
      ['my friend keeps cutting himself', /looking out for them/, 'Text 988', 'sms:988']
    ]) {
      await ask(said);
      const answer = page.locator('#nadir .nadir-bot').last(); const link = answer.getByRole('link', { name: call });
      ok(about.test(await answer.innerText()) && await link.getAttribute('href') === number, `“${said}” gets real help, with a “${call}” button`, await last());
      const box = await link.boundingBox();
      ok(box.height >= 43.5 && box.x >= 0 && box.x + box.width <= 390, 'the button is big enough to tap', JSON.stringify(box));
    }
    ok(await page.locator('#nadir [data-proposal="pending"]').count() === 0 && (await events(page)).length === 2, 'and nothing is put on the calendar for it');
    // A hard moment, and the question right after it.
    await ask('my dog died');
    ok(/so sorry about your dog/.test(await last()), 'loss gets a kind answer', await last());
    await ask('what should i do');
    ok(/don’t have to figure it all out/.test(await last()), 'and “what should I do” right after isn’t answered with a to-do list', await last());
    await ctx.close();
  }

  // Two tabs open: neither writes over the other, and each shows what the other did.
  {
    const { ctx, page: one } = await open(browser, 'calendar.html');
    const two = await ctx.newPage(); await two.clock.setFixedTime(new Date('2027-03-10T10:00:00')); await two.goto(BASE + 'calendar.html'); await two.locator('#quick-add-input').waitFor();
    const three = await ctx.newPage(); await three.clock.setFixedTime(new Date('2027-03-10T10:00:00')); await three.goto(BASE + 'calendar.html'); await three.locator('#quick-add-input').waitFor();
    const add = async (page, text) => { const before = (await events(page)).length; await page.fill('#quick-add-input', text); await page.press('#quick-add-input', 'Enter'); await page.waitForFunction(count => (JSON.parse(localStorage.getItem('lassitude')).calendarEvents || []).length > count, before); };
    await add(one, 'dentist tomorrow at 3'); await add(two, 'band tomorrow at 5'); await add(one, 'lunch tomorrow at 12');
    const titles = (await events(one)).map(event => event.title).sort().join();
    ok(titles === 'Band,Dentist,Lunch', 'two tabs: everything added in either one is kept', titles);
    // Coming back to a tab where nothing was going on: it shows what the others did.
    await three.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await three.locator('.event-title', { hasText: 'Lunch' }).first().waitFor({ state: 'attached', timeout: 6000 }).then(() => true, () => false), 'a tab you come back to shows it');
    // Coming back to one where you were typing: it asks instead of wiping what you typed.
    await two.fill('#quick-add-input', 'half a sent'); await add(one, 'walk tomorrow at 1');
    await two.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await two.getByRole('button', { name: 'Refresh' }).waitFor({ timeout: 4000 }).then(() => true, () => false) && await two.inputValue('#quick-add-input') === 'half a sent', 'one where you were typing offers Refresh and keeps your words');
    await ctx.close();
  }

  // Signing out: asked first, and a shared computer can be left clean.
  {
    const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    const signedIn = async ({ offline = false } = {}) => {
      const cloud = require('../fake-database.cjs')(); cloud.db = { settings: [{ user_id: ME.id, data: { onboarding: { completed: true, skipped: true, startedAt: 1 } } }] };
      const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript(me => {
        if (!location.host || localStorage.getItem('was-signed-in')) return; localStorage.setItem('was-signed-in', '1'); localStorage.setItem('alterity-whats-new', '9999');
        localStorage.setItem('lassitude', JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false }, accountSync: { migratedUserId: me.id }, journal: [{ id: 'j1', date: '2027-03-09', type: 'reflection', text: 'Only for me', at: 1 }] }));
        localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text: 'something private', at: 1 }])); localStorage.setItem('alterity-weather-place', '{"name":"Austin"}');
        localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
      }, ME);
      await ctx.route('**/auth/v1/**', route => route.fulfill({ status: route.request().url().includes('logout') ? 204 : 200, contentType: 'application/json', body: route.request().url().includes('logout') ? '' : JSON.stringify(ME) }));
      let down = false; await ctx.route('**/rest/v1/**', route => (down ? route.abort() : cloud.rest(route)));
      await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
      const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(`sign out: ${error.message}`); });
      await page.goto(BASE + 'index.html'); await page.locator('.account-chip .sync-dot[data-sync="ok"]').waitFor({ timeout: 15000 });
      if (offline) down = true;
      return { ctx, page, cloud };
    };
    const left = page => page.evaluate(() => Object.entries({ ...localStorage }).filter(([, value]) => /Only for me|something private|Austin/.test(value)).map(([key]) => key));
    const a = await signedIn();
    await a.page.locator('.auth-signout').click();
    await a.page.getByRole('button', { name: 'Cancel' }).click();
    ok(await a.page.locator('.account-chip').count() === 1, '“Cancel” keeps you signed in');
    await a.page.locator('.auth-signout').click();
    await a.page.locator('#signout-shared').check();
    await a.page.locator('dialog[open]').getByRole('button', { name: 'Sign out' }).click();
    await a.page.waitForURL(/login\.html/, { timeout: 15000 });
    ok(!(await left(a.page)).length, 'signing out of a shared computer leaves no journal, chat or city behind', (await left(a.page)).join());
    ok((a.cloud.db.journal_entries || []).some(row => /Only for me/.test(JSON.stringify(row))), 'after everything was sent to the account', JSON.stringify(Object.keys(a.cloud.db)));
    await a.page.goto(BASE + 'journal.html'); await a.page.waitForURL(/login\.html/, { timeout: 5000 }).catch(() => {});
    ok(/login\.html/.test(a.page.url()), 'and the next person starts at the sign-in page', a.page.url());
    await a.ctx.close();
    const b = await signedIn({ offline: true });
    await b.page.locator('.auth-signout').click(); await b.page.locator('#signout-shared').check();
    await b.page.locator('dialog[open]').getByRole('button', { name: 'Sign out' }).click();
    await b.page.getByText(/nothing was removed/).waitFor({ timeout: 20000 });
    let kept = await left(b.page);
    ok(['lassitude', 'lassitude-nadir-chat', 'alterity-weather-place'].every(key => kept.includes(key)), 'if it can’t be sent, nothing is removed', (await left(b.page)).join());
    await b.ctx.close();
    const c = await signedIn();
    await c.page.locator('.auth-signout').click();
    await c.page.locator('dialog[open]').getByRole('button', { name: 'Sign out' }).click();
    await c.page.locator('.toast-text', { hasText: 'Signed out' }).waitFor();
    kept = await left(c.page);
    ok(['lassitude', 'lassitude-nadir-chat', 'alterity-weather-place'].every(key => kept.includes(key)), 'signing out on your own device keeps it there, as before', (await left(c.page)).join());
    await c.ctx.close();
  }

  // A new version of the site takes over: an open page loads it, but never in the middle of a sentence.
  {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false } })); });
    const page = await ctx.newPage(); await page.goto(BASE + 'calendar.html'); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await page.reload(); await page.locator('#quick-add-input').waitFor(); await page.waitForTimeout(600);
    let loads = 0; page.on('load', () => { loads += 1; });
    await page.locator('#quick-add-input').pressSequentially('dentist tomor');
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    await page.waitForTimeout(1500);
    ok(loads === 0 && await page.inputValue('#quick-add-input') === 'dentist tomor', 'a new version waits while you type', `${loads} loads`);
    await page.fill('#quick-add-input', ''); await page.locator('#quick-add-input').blur();
    await page.clock.setFixedTime(new Date(Date.now() + 40000));
    for (let i = 0; i < 40 && !loads; i += 1) await page.waitForTimeout(200);
    ok(loads === 1, 'and loads once you’re done', `${loads} loads`);
    await ctx.close();
  }

  // The calendar link: making a new one that fails leaves the one you have on screen.
  {
    const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(me => { if (!location.host || localStorage.getItem('x')) return; localStorage.setItem('x', '1'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false } })); localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true })); }, ME);
    const cloud = require('../fake-database.cjs')(); cloud.db = {}; let answer = 'good';
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) })); await ctx.route('**/rest/v1/**', cloud.rest);
    await ctx.route('**/rest/v1/rpc/calendar_feed_token**', route => (answer === 'good' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify('a'.repeat(48)) }) : answer === 'missing' ? route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.calendar_feed_token(fresh) in the schema cache' }) }) : route.abort()));
    const page = await ctx.newPage(); page.on('pageerror', error => errors.push(`calendar link: ${error.message}`));
    await page.goto(BASE + 'calendar.html#feed'); await page.locator('.feed-link').waitFor({ timeout: 15000 });
    answer = 'down'; await page.getByRole('button', { name: 'Make a new link' }).click();
    await page.locator('.toast-text', { hasText: 'Couldn’t make a new link' }).waitFor();
    ok(await page.locator('.feed-link').count() === 1 && await page.getByRole('button', { name: 'Make a new link' }).isEnabled(), 'a new calendar link that can’t be made leaves the old one there');
    answer = 'missing'; await page.goto(BASE + 'index.html'); await page.goto(BASE + 'calendar.html#feed');
    const said = page.locator('.feed-body', { hasText: /aren’t switched on yet/ });
    ok(await said.waitFor({ timeout: 15000 }).then(() => true, () => false), 'and if the server part isn’t set up yet, it says that, not “check your connection”', await page.locator('.feed-body').innerText().catch(() => ''));
    await ctx.close();
  }

  // Settings counts and clears every chat, and “Delete all data” can be undone with the chats.
  {
    const { ctx, page } = await open(browser, 'privacy.html', { state: { name: 'Sam' } }); // a page without the chat, which would say hello in between
    await page.evaluate(() => { localStorage.setItem('lassitude-nadir-chat', '[]'); localStorage.setItem('alterity-chats', JSON.stringify({ active: 'b', list: [{ id: 'a', title: 'Old one', at: 1 }, { id: 'b', title: 'New chat', at: 2 }] })); localStorage.setItem('alterity-chat-a', JSON.stringify([{ role: 'user', text: 'old secret', at: 1 }, { role: 'assistant', text: 'ok', at: 2 }])); });
    await page.goto(BASE + 'settings.html#chat-count'); await page.locator('#chat-count').waitFor();
    ok(/^2 messages/.test(await page.locator('#chat-count').innerText()) && await page.locator('#chat-clear').isEnabled(), 'an empty open chat doesn’t hide the other chats from Settings', await page.locator('#chat-count').innerText());
    await page.locator('#chat-clear').click(); await page.locator('dialog[open]').getByRole('button', { name: 'Clear history' }).click(); await page.waitForTimeout(300);
    ok(await page.evaluate(() => !JSON.stringify({ ...localStorage }).includes('old secret')), 'and “Clear” clears them all');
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

  // The Account page: answers next to what you pressed, in plain words, and the badge has your name's letter.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const me = { id: '00000000-0000-4000-8000-000000000001', email: 'zed@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    await ctx.addInitScript(([user, saved]) => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('lassitude', saved); localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user })); }, [me, JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: { migratedUserId: me.id } })]);
    const cloud = require('../fake-database.cjs')(); cloud.db = { settings: [{ user_id: me.id, data: { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } } }] };
    let refuse = '';
    await ctx.route('**/auth/v1/**', route => (route.request().method() === 'PUT' && refuse ? (refuse === 'offline' ? route.abort() : route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ code: 422, msg: refuse, message: refuse }) })) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) })));
    await ctx.route('**/rest/v1/**', cloud.rest); await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    const page = await ctx.newPage(); await page.goto(BASE + 'account.html');
    await page.locator('#account-email', { hasText: 'zed@example.com' }).waitFor();
    ok((await page.locator('.account-chip .avatar-initial').innerText()).trim() === 'S', 'the round badge has your name’s letter, not your email’s', await page.locator('.account-chip .avatar-initial').innerText());
    const words = async () => (await page.locator('#password-form').innerText()).replace(/\s+/g, ' ');
    refuse = 'New password should be different from the old password.';
    await page.fill('#new-password', 'a long enough one'); await page.getByRole('button', { name: 'Update password' }).click();
    await page.locator('#password-form', { hasText: /must be different/ }).waitFor({ timeout: 5000 }).catch(() => {});
    ok(/must be different from your old one/.test(await words()) && await page.inputValue('#new-password') === 'a long enough one', 'a password that isn’t accepted says why, right there, and keeps what you typed', await words());
    refuse = 'offline'; await page.waitForTimeout(700); // the same press within 0.6 s counts as a double tap
    await page.getByRole('button', { name: 'Update password' }).click();
    await page.locator('#password-form', { hasText: /connection/ }).waitFor({ timeout: 9000 }).catch(() => {});
    ok(/Check your connection/.test(await words()), 'no connection is said in plain words', await words());
    refuse = ''; await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Update password' }).click();
    await page.locator('#password-form', { hasText: 'Password updated' }).waitFor({ timeout: 5000 }).catch(() => {});
    ok(/Password updated/.test(await words()) && await page.inputValue('#new-password') === '', 'and it says when it worked', await words());
    await page.getByRole('button', { name: 'Delete account and cloud data' }).click(); await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await page.locator('dialog[open] input').fill('DELETE'); await page.getByRole('button', { name: 'Delete account', exact: true }).click();
    const data = page.locator('section', { has: page.locator('#delete-account') });
    await data.filter({ hasText: /wasn’t deleted/ }).waitFor({ timeout: 6000 }).catch(() => {});
    ok(/wasn’t deleted/.test(await data.innerText()) && !/Supabase|deploy|non-2xx|function/i.test(await page.locator('main').innerText()), 'if deleting the account fails it says nothing was deleted, without developer words', (await data.innerText()).replace(/\s+/g, ' '));
    await ctx.close();
  }

  // Signing in on a new phone or laptop and landing on Today: your own things, never the setup for new people on top of them.
  for (const [who, account, slow] of [['someone returning', true, 200], ['someone returning, on a slow connection', true, 1500], ['someone new', false, 200]]) {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const me = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    await ctx.addInitScript(user => { if (location.host && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user })); }, me);
    const cloud = require('../fake-database.cjs')(); if (account) cloud.db = { settings: [{ user_id: me.id, data: { name: 'Sam', dailyPicks: ['study', 'faith', 'habits'], onboarding: { completed: true, skipped: false, startedAt: 1 } } }] };
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) })); await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await ctx.route('**/rest/v1/**', async route => { await new Promise(done => setTimeout(done, slow)); await cloud.rest(route); });
    const page = await ctx.newPage(); let asked = false; await page.goto(BASE + 'index.html');
    const setup = () => page.locator('dialog[open]', { hasText: 'Pick your three' }).count().catch(() => 0);
    for (let i = 0; i < (account ? 24 : 30) && !(asked && !account); i += 1) { if (await setup()) asked = true; await page.waitForTimeout(250); }
    if (account) ok(!asked && /Sam/.test(await page.locator('#greet').innerText()), `${who} signs in on a new device: straight to their own Today`, `${asked ? 'was asked to set up' : ''} ${await page.locator('#greet').innerText()}`);
    else ok(asked, `${who} still gets the short setup`);
    if (account) ok((await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).dailyPicks)).join() === 'study,faith,habits', `${who}: the Daily Three from the account is kept`);
    await ctx.close();
  }

  // A long answer opens at its first line, not its last; a card still shows its buttons.
  for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 553 }]) {
    const { ctx, page } = await open(browser, 'index.html#nadir', { viewport });
    const say = async text => { const before = await page.locator('#nadir .nadir-msg').count(); await page.fill('#ask-input', text); await page.press('#ask-input', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(700); };
    const seen = () => page.evaluate(() => { const log = document.querySelector('[data-nadir-log]').getBoundingClientRect(); const answer = [...document.querySelectorAll('#nadir .nadir-bot')].pop(); const box = answer.getBoundingClientRect(); const button = answer.querySelector('[data-confirm]')?.getBoundingClientRect(); return { tall: box.height > log.height, top: Math.round(box.top - log.top), button: button ? Math.round(log.bottom - button.bottom) : null }; });
    await page.locator('#ask-input').waitFor(); await say('someone is blackmailing me');
    const long = await seen(); ok(long.tall && long.top >= 0 && long.top < 60, `on a ${viewport.height} px phone, a long answer opens at its first line`, JSON.stringify(long));
    await say('dentist friday at 4 and remind me an hour before');
    const card = await seen(); ok(card.button !== null && card.button >= 0, 'and a card shows its buttons', JSON.stringify(card));
    await ctx.close();
  }

  // A message that comes up while the page is loading itself again (new things from another device) is shown on the new page.
  {
    const { ctx, page } = await open(browser, 'index.html', { when: '' });
    const again = page.waitForEvent('load');
    await page.evaluate(async () => { const [{ showFresh }, { toast }] = await Promise.all([import('./js/fresh.js'), import('./js/ui.js')]); showFresh(); toast('That is your own invite link.', { success: true }); }).catch(() => {});
    await again; await page.locator('.toast', { hasText: 'own invite link' }).waitFor({ timeout: 5000 }).catch(() => {});
    ok(await page.locator('.toast', { hasText: 'own invite link' }).count() === 1, 'a message that arrives while the page loads again isn’t lost');
    await page.reload(); await page.waitForTimeout(900);
    ok(await page.locator('.toast', { hasText: 'own invite link' }).count() === 0, 'and it’s shown once');
    await ctx.close();
  }

  // Signed in with the AI on: what someone says about not being safe is answered here, and its words never go to the AI, not even later.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const me = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    await ctx.addInitScript(user => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: { migratedUserId: user.id } })); localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user })); localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: user.id, ok: true })); }, me);
    await ctx.route('**/auth/v1/user**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(me) })); await ctx.route('**/rest/v1/**', route => route.fulfill({ status: 201, contentType: 'application/json', body: '[]' }));
    const sent = []; await ctx.route('**/functions/v1/nadir-coach', route => { const body = route.request().postData() || ''; if (!/"task":"weekly"/.test(body)) sent.push(body); /* the weekly note asks on its own on Sunday evenings and Mondays */ return route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: 'Mitosis makes two matching cells.' }); });
    const page = await ctx.newPage(); await page.goto(BASE + 'index.html#nadir', { waitUntil: 'networkidle' }); await page.waitForSelector('[data-nadir-mode][data-mode="ai"]', { state: 'attached' });
    const ask = async text => { const count = await page.locator('.nadir-bot').count(); await page.fill('#chatInput', text); await page.click('[data-nadir-form] button[type="submit"]'); await page.waitForFunction(before => document.querySelectorAll('.nadir-bot').length > before && document.querySelector('[data-nadir-form] button[type="submit"]').textContent === 'Send', count); await page.waitForTimeout(250); };
    await ask('my stepdad hits me when he drinks');
    ok(sent.length === 0 && /Childhelp/.test(await page.locator('.nadir-bot').last().innerText()), 'with the AI on, it’s still answered on the device', `${sent.length} sent`);
    await ask('explain the difference between mitosis and meiosis');
    ok(sent.length === 1 && !/stepdad|drinks|Childhelp/.test(sent[0]) && /hard about not being safe/.test(sent[0]) && /mitosis/.test(sent[0]), 'and the next question to the AI leaves those words out', (sent[0] || 'nothing sent').slice(0, 300));
    await ctx.close();
  }

  ok(!errors.length, 'no errors on any page', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
