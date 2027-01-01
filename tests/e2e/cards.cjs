// Meridian's cards ("Add “Dentist” to your calendar…"): answered in words as people really say them, in every state a
// card can be in (waiting, done, undone, cancelled, from another visit), without the AI. A finished card never asks to
// be confirmed, and one you left waiting still works when you come back.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const DAY = '2027-03-10T10:00:00'; // a Wednesday
const errors = [];

(async () => {
  const browser = await chromium.launch();
  /** The chat on a phone, signed out, at a fixed time. */
  const open = async ({ state = {}, when = DAY, options = {} } = {}) => {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, hasTouch: true, ...options });
    await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false }, ...state }));
    const page = await ctx.newPage();
    await page.clock.install({ time: new Date(when) }); // runs from there, like a real one
    page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(error.message); });
    const visit = async (at = '') => { if (at) await page.clock.setSystemTime(new Date(at)); await page.goto(BASE + 'about.txt').catch(() => {}); await page.goto(BASE + 'index.html#nadir'); await page.locator('#nadir[data-ready]').waitFor({ state: 'attached' }); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true'); };
    await visit();
    let lastSaid = ''; // the same words twice within 0.6 seconds count once
    const bot = () => page.locator('#nadir .nadir-bot').last();
    const words = async () => (await bot().innerText()).replace(/\s+/g, ' ').trim();
    const ask = async text => { await page.waitForTimeout(text === lastSaid ? 650 : 0); lastSaid = text; const before = await page.locator('#nadir .nadir-msg').count(); await page.fill('#chatInput', text); await page.press('#chatInput', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2 && !document.querySelector('#nadir .ai-typing-indicator'), before); return words(); };
    const events = () => page.evaluate(() => (JSON.parse(localStorage.getItem('lassitude')).calendarEvents || []).map(event => `${event.title} ${event.date} ${event.time || ''}`.trim()).join(' | '));
    const waiting = () => page.locator('#nadir [data-confirm]').count();
    const fresh = async () => { await page.locator('[data-nadir-new]').click(); await page.evaluate(() => { const data = JSON.parse(localStorage.getItem('lassitude')); data.calendarEvents = []; localStorage.setItem('lassitude', JSON.stringify(data)); }); await visit(); };
    return { ctx, page, visit, bot, words, ask, events, waiting, fresh, tap: async spot => { await page.locator(`#nadir [data-${spot}]`).last().click(); await page.waitForTimeout(60); } };
  };
  const NOT_AI = /without the AI|Anything else\?/;
  const FRIDAY = 'Dentist 2027-03-12 16:00';

  // What was typed on December 26: "confirm", under a card that was already finished.
  {
    const chat = await open(); let said = await chat.ask('dentist friday at 4');
    ok(/then tap “Add to calendar” or say “yes”/.test(said), 'the message over a card names its button', said);
    await chat.tap('confirm'); said = await chat.words();
    ok(/Added “Dentist”/.test(said) && !/Check it|I’d do/.test(said), 'a finished card says what happened and stops asking to be checked', said);
    await chat.tap('undo'); said = await chat.words();
    ok(/^Undone: “Dentist” is off your calendar\./.test(said) && !/Check it|I’d do|Add “/.test(said) && await chat.events() === '', 'after Undo it says so, and nothing in it reads like a question', said);
    said = await chat.ask('confirm');
    ok(/Add “Dentist” to your calendar on Friday, Mar 12 at 4:00\sPM/.test(said) && await chat.waiting() === 1 && await chat.events() === '', '“confirm” after Undo shows the card again, and saves nothing by itself', said);
    said = await chat.ask('confirm');
    ok(await chat.events() === FRIDAY && /Added “Dentist”/.test(said), 'the next “confirm” adds it, once', `${await chat.events()} / ${said}`);
    said = await chat.ask('confirm');
    ok(await chat.events() === FRIDAY && /done already.*Added “Dentist”.*“undo”/.test(said), '“confirm” when it’s done says it’s done', said);
    said = await chat.ask('undo');
    ok(await chat.events() === '' && /^Undone: “Dentist” is off your calendar\./.test(said) && !/Added “Dentist”/.test(await chat.page.locator('#nadir .nadir-proposal-result').last().innerText()), 'a typed “undo” changes the card it was about too', said);
    said = await chat.ask('undo'); ok(/undone already/i.test(said), 'and a second “undo” says there’s nothing left to undo', said);
    said = await chat.ask('make it 5'); ok(/Add “Dentist”.*5:00\sPM/.test(said) && await chat.waiting() === 1, '“make it 5” after Undo makes a new card instead of looking for the event', said);
    await chat.tap('cancel'); said = await chat.words(); ok(/^Cancelled\. Nothing was changed\./.test(said), 'a cancelled card says only that', said);
    said = await chat.ask('undo'); ok(/nothing to undo/.test(said), 'with nothing to undo', said);
    said = await chat.ask('actually add it'); ok(/Add “Dentist”.*5:00\sPM/.test(said) && await chat.waiting() === 1, '“actually add it” after Cancel shows it again', said);
    await chat.ctx.close();
  }

  // Said the way people say it, with a card waiting.
  {
    const chat = await open();
    for (const text of ['y', 'bet', '👍', 'confrim', 'add to calendar', 'yes add it to my calendar', 'no wait add it', 'Alright']) {
      await chat.ask('dentist friday at 4'); const said = await chat.ask(text);
      ok(await chat.events() === FRIDAY && /Added “Dentist”/.test(said), `“${text}” adds it`, `${await chat.events()} / ${said}`); await chat.fresh();
    }
    for (const text of ['n', 'ok nvm', 'nah im good', 'dont add it', 'delete it']) {
      await chat.ask('dentist friday at 4'); const said = await chat.ask(text);
      ok(await chat.events() === '' && await chat.waiting() === 0 && !NOT_AI.test(said), `“${text}” puts it away`, said); await chat.fresh();
    }
    await chat.ask('dentist friday at 4');
    for (const [text, answer] of [['did you add it?', /^Not yet\. Tap “Add to calendar” above, or say “yes”/], ['how do i confirm', /^Tap “Add to calendar” on the card above, or just say “yes”/], ['hold on', /isn’t added yet/], ['i tapped it', /^Not yet/], ['the button doesnt work', /^Not yet.*say “yes”/], ['ok thanks', /isn’t added yet/]]) {
      const said = await chat.ask(text); ok(answer.test(said) && await chat.events() === '' && await chat.waiting() === 1, `“${text}” is answered about the card, which stays`, said);
    }
    let said = await chat.ask('wrong day'); ok(/What should I change\?/.test(said), '“wrong day” asks what to change', said);
    said = await chat.ask('thursday'); ok(/Add “Dentist”.*Thursday, Mar 11 at 4:00\sPM/.test(said) && await chat.waiting() === 1, 'and “thursday” is the answer to that', said);
    said = await chat.ask('no'); said = await chat.ask('at 5'); ok(/Add “Dentist”.*Thursday, Mar 11 at 5:00\sPM/.test(said), '“no”, then “at 5”: the same thing at 5', said);
    // Something else in between: "yes" is about that, "confirm" can only be about the card.
    await chat.ask('how many cups in a gallon'); await chat.ask('yes'); ok(await chat.events() === '', '“yes” to something else leaves the card alone');
    await chat.ask('confirm'); ok(await chat.events() === 'Dentist 2027-03-11 17:00', '“confirm” still finds it', await chat.events());
    said = await chat.ask('did it save?'); ok(/It’s done\. Added “Dentist”/.test(said), '“did it save?” says what was saved', said);
    said = await chat.ask('no'); ok(/“undo” to take it back/.test(said) && await chat.bot().getByRole('button', { name: 'Undo' }).count() === 1 && await chat.events() !== '', '“no” afterwards says how to take it back, with a button', said);
    said = await chat.ask('where is it'); ok(await chat.bot().getByRole('link', { name: 'Open calendar' }).count() === 1, '“where is it” links to the calendar', said);
    said = await chat.ask('actually cancel it'); ok(/^Undone: “Dentist” is off your calendar/.test(said) && await chat.events() === '', '“actually cancel it” right after adding takes it back', said);
    said = await chat.ask('is it gone?'); ok(/off your calendar.*“do it”/.test(said), '“is it gone?” says so', said);
    // After a move, "delete it" is about the event, not the move.
    await chat.ask('dentist friday at 4'); await chat.ask('yes'); await chat.ask('make it 6'); await chat.ask('yes'); said = await chat.ask('delete it');
    ok(/Delete “Dentist”/.test(said) && await chat.waiting() === 1 && /18:00/.test(await chat.events()), '“delete it” after a change offers to delete the event', said);
    await chat.ask('no'); said = await chat.ask('undo that'); ok(/16:00/.test(await chat.events()) && /back to how it was/.test(said), 'and “undo that” still takes the change back', said);
    await chat.ctx.close();
  }

  // No card at all.
  {
    const chat = await open();
    for (const [text, answer] of [['confirm', /Nothing is waiting/], ['add it', /Nothing is waiting/], ['cancel it', /nothing to cancel/], ['change it', /Which one\?/], ['redo', /nothing to put back/], ['make it 5', /Which one\?/]]) { const said = await chat.ask(text); ok(answer.test(said) && !NOT_AI.test(said), `“${text}” with no card says so`, said); }
    for (const text of ['y', 'one sec', '👍', 'done']) { const said = await chat.ask(text); ok(!/without the AI/.test(said), `“${text}” is small talk`, said); }
    const said = await chat.ask('no'); ok(/here when you need me/.test(said), '“no” isn’t asked “Anything else?”', said);
    await chat.ctx.close();
  }

  // Left waiting while you looked at another page.
  {
    const chat = await open(); await chat.ask('dentist friday at 4 and remind me an hour before');
    await chat.visit(); ok(await chat.waiting() === 1 && /Add “Dentist”.*4:00\sPM.*remind you.*3:00\sPM/.test(await chat.words()), 'a card you left waiting still works when you come back', await chat.words());
    ok(await chat.page.evaluate(async () => { const { pageBusy } = await import('./js/fresh.js'); document.activeElement?.blur(); return pageBusy(); }) === false, 'and doesn’t keep the page from showing what changed on another device');
    let said = await chat.ask('make it 5'); ok(/Add “Dentist”.*5:00\sPM.*remind you.*4:00\sPM/.test(said) && await chat.waiting() === 1, '“make it 5” still changes it', said);
    await chat.visit('2027-03-11T09:00:00'); await chat.ask('confirm');
    ok(/Dentist 2027-03-12 17:00/.test(await chat.events()) && (await chat.events()).split(' | ').length === 2, 'the next morning “confirm” adds it on the day it says, with its reminder', await chat.events());
    await chat.visit(); said = await chat.ask('make it 6'); ok(/Change “Dentist”.*6:00\sPM/.test(said) && await chat.waiting() === 1, 'an event added before you left can still be changed', said);
    await chat.visit(); ok(await chat.waiting() === 1, 'and so can that change'); await chat.tap('confirm');
    ok(/Dentist 2027-03-12 18:00/.test(await chat.events()), 'which changes the same event', await chat.events());
    await chat.ctx.close();
    // Its day has passed: it can't be added by mistake.
    const late = await open(); await late.ask('dentist friday at 4'); await late.visit('2027-03-15T09:00:00');
    ok(await late.waiting() === 0 && /That day has passed/.test(await late.words()) && !/Check it/.test(await late.words()), 'a card for a day that has passed is put away', await late.words());
    said = await late.ask('confirm'); ok(await late.events() === '' && !NOT_AI.test(said), 'and “confirm” doesn’t add it', said); await late.ctx.close();
    // Something without a day: the same day it still works; later you can ask again.
    const habit = await open(); await habit.ask('add read 10 pages to my habits'); await habit.visit('2027-03-10T18:00:00'); ok(await habit.waiting() === 1, 'a habit’s card works the same day');
    await habit.visit('2027-03-12T10:00:00'); ok(await habit.waiting() === 0 && /from before/.test(await habit.words()), 'two days later it says it’s from before', await habit.words());
    await habit.tap('again'); ok(await habit.waiting() === 1 && /Read 10 pages/i.test(await habit.words()), '“Ask again” makes a new card', await habit.words()); await habit.ctx.close();
  }

  // Several things at once, one per line: the same words, the same card again.
  {
    const chat = await open(); const lines = 'dentist friday at 4\ngym every monday at 7pm\nbuy flowers';
    await chat.page.fill('#chatInput', lines); await chat.page.press('#chatInput', 'Enter'); await chat.page.locator('#nadir [data-confirm]').waitFor(); let said = await chat.words();
    ok(/Dentist/.test(said) && /flowers/i.test(said) && /tap “Add all 3”/.test(said), 'three lines make one card', said);
    await chat.visit(); ok(await chat.waiting() === 1 && /Add all 3/.test(await chat.words()), 'which still works when you come back', await chat.words());
    said = await chat.ask('looks good'); ok((await chat.events()).split(' | ').length === 2, '“looks good” adds them', await chat.events());
    await chat.ask('undo'); ok(await chat.events() === '', '“undo” takes all of them back'); said = await chat.ask('put it back'); ok(/Add all 3/.test(said) && await chat.waiting() === 1, 'and “put it back” shows the same card', said);
    await chat.ctx.close();
  }

  // Undo after leaving the page, a card that deletes, and other languages.
  {
    const chat = await open(); await chat.ask('dentist friday at 4'); await chat.ask('yes'); await chat.visit();
    let said = await chat.ask('undo'); ok(/Delete “Dentist”/.test(said) && await chat.waiting() === 1, '“undo” after you left the page offers to delete it', said);
    said = await chat.ask('keep it'); ok(await chat.events() === FRIDAY && await chat.waiting() === 0, '“keep it” on a card that deletes keeps it', said);
    await chat.ask('delete dentist'); said = await chat.ask('cancel it'); ok(await chat.events() === FRIDAY && await chat.waiting() === 1 && /isn’t deleted yet/.test(said), '“cancel it” there could mean either, so it asks', said);
    await chat.ask('delete it'); ok(await chat.events() === '', '“delete it” is the button’s own words');
    said = await chat.ask('dentista el viernes a las 4'); ok(/toca “Add to calendar” o di “sí”/.test(said), 'in Spanish the message names the button too', said);
    await chat.ask('confirmar'); ok(/^Dentista 2027-03-12 16:00$/.test(await chat.events()), 'and “confirmar” adds it', await chat.events());
    // The change before that: undoing it goes back to the event as it was.
    await chat.fresh(); await chat.ask('dentist friday at 4'); await chat.ask('yes'); await chat.ask('make it 6'); await chat.ask('no'); said = await chat.ask('make it an hour later');
    ok(/Change “Dentist”.*5:00\sPM/.test(said), 'after a change you turned down, “an hour later” counts from the real time', said);
    // Two changes in a row, both turned down: still from the real time.
    await chat.fresh(); await chat.ask('dentist friday at 4'); await chat.ask('yes'); await chat.ask('make it 6'); await chat.ask('make it an hour later'); await chat.ask('no'); said = await chat.ask('make it an hour later');
    ok(/Change “Dentist”.*5:00\sPM/.test(said), 'also after two changes in a row', said);
    for (const text of ['good morning', 'whats left today', 'what time is it', 'tell me a joke', 'how many cups in a gallon']) await chat.ask(text); said = await chat.ask('make it 5'); ok(/Which one\?/.test(said), '“make it 5” long after says to name it', said);
    // Saved by the version before this one: the card that was undone, and the one that still said “then confirm”.
    await chat.page.evaluate(() => localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text: 'dentist friday at 4', at: Date.now() - 1000 }, { role: 'assistant', text: 'Here’s what I’d do. Check it, then confirm.', at: Date.now() - 900, actions: [], proposal: { id: 'p-old', summary: 'Add “Dentist” to your calendar on Friday, Mar 12 at 4:00 PM.', confirm: 'Add to calendar', tool: 'event', status: 'done', result: 'Undone: Add “Dentist” to your calendar on Friday, Mar 12 at 4:00 PM.' } }])));
    await chat.visit(); said = await chat.words(); ok(/^Undone: “Dentist” is off your calendar\./.test(said) && !/Check it/.test(said), 'an undone card from the version before reads right too', said);
    said = await chat.ask('confirm'); ok(/Add “Dentist”/.test(said) && await chat.waiting() === 1, 'and “confirm” there shows it again', said);
    await chat.ctx.close();
  }

  // Someone who may not be safe: nothing they say next is taken as an answer to a card, or as small talk.
  {
    const chat = await open(); await chat.ask('dentist friday at 4');
    for (const text of ['do it', 'i did it', 'no', 'ok', 'yes', 'i cant', 'idk', 'done', 'maybe', 'asdf qwer']) {
      await chat.ask('i want to die'); const said = await chat.ask(text);
      ok(/988/.test(said) && !/Nothing is waiting|Added|glad to hear|Anything else|Chem test|without the AI|two minutes/.test(said) && await chat.events() === '', `after “i want to die”, “${text}” gets real help`, said);
      if (/did/.test(text)) ok(await chat.bot().getByRole('link', { name: 'Call 911' }).getAttribute('href') === 'tel:911', 'with a button to call 911', said);
    }
    for (const text of ['no', 'ok', 'i did']) { await chat.ask('my stepdad hits me'); const said = await chat.ask(text); ok(/911/.test(said) && !NOT_AI.test(said) && await chat.bot().getByRole('link', { name: 'Call Childhelp' }).count() === 1, `after “my stepdad hits me”, “${text}” keeps the numbers in reach`, said); }
    await chat.ask('my dog died'); let said = await chat.ask('help'); ok(/what I can do|988/.test(said) && !/Take your time/.test(said), '“help” still helps', said);
    await chat.ask('my dog died'); said = await chat.ask('no'); ok(/988/.test(said) && !NOT_AI.test(said), 'after a loss, “no” (there’s nobody) gets someone to talk to', said);
    said = await chat.ask('dentist friday at 4'); ok(await chat.waiting() > 0 && /Add “Dentist”/.test(said), 'and a plain request afterwards works as always', said);
    await chat.ctx.close();
  }

  // Two quick taps on a card's button: added once, and the second tap isn't an Undo.
  for (const words of ['dentist friday at 4', 'add read 10 pages to my habits', 'I drank 2 glasses of water']) {
    const chat = await open({ options: { isMobile: true } }); await chat.ask(words);
    const button = chat.page.locator('#nadir [data-confirm]'); await button.scrollIntoViewIfNeeded(); await chat.page.waitForTimeout(150); const box = await button.boundingBox();
    const at = [box.x + box.width / 2, box.y + box.height / 2]; await chat.page.touchscreen.tap(...at); await chat.page.waitForTimeout(90); await chat.page.touchscreen.tap(...at); await chat.page.waitForTimeout(150);
    ok(await chat.page.locator('#nadir [data-undo]').count() === 1 && !/^Undone/.test(await chat.words()), `a double tap on “${words}” isn’t taken as Undo`, await chat.words()); await chat.ctx.close();
  }

  // With the AI on (a stand-in): cards are answered the same way, and everything that isn't about one still reaches the AI.
  {
    const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
    await ctx.addInitScript(me => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, reminders: { enabled: false }, accountSync: { migratedUserId: me.id } })); localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true })); }, ME);
    await ctx.route('**/auth/v1/user**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) })); await ctx.route('**/rest/v1/**', route => route.fulfill({ status: 201, contentType: 'application/json', body: '[]' }));
    let reply = { body: 'From the AI.' }; const heard = [];
    await ctx.route('**/functions/v1/nadir-coach', async route => { heard.push(JSON.parse(route.request().postData() || '{}').messages?.at(-1)?.content); const now = reply; if (now.wait) await new Promise(done => setTimeout(done, now.wait)); await route.fulfill({ status: now.status || 200, contentType: now.status ? 'application/json' : 'text/plain; charset=utf-8', body: now.status ? '{"error":"x"}' : now.body }).catch(() => {}); });
    const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(error.message); });
    const visit = async () => { await page.goto(BASE + 'about.txt').catch(() => {}); await page.goto(BASE + 'index.html#nadir'); await page.waitForSelector('[data-nadir-mode][data-mode="ai"]', { state: 'attached' }); };
    await visit();
    const bot = () => page.locator('#nadir .nadir-bot').last(); const words = async () => (await bot().innerText()).replace(/\s+/g, ' ').trim();
    const ask = async text => { const before = await page.locator('#nadir .nadir-msg').count(); const calls = heard.length; await page.fill('#chatInput', text); await page.press('#chatInput', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg:not(.is-live)').length >= count + 2 && !document.querySelector('#nadir .ai-typing-indicator') && document.querySelector('[data-nadir-form] button[type=submit]').textContent === 'Send', before); return { said: await words(), toAi: heard.length > calls }; };
    const goals = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).goals?.map(goal => goal.title).join() || '');

    let got = await ask('confirm'); ok(got.toAi, 'AI on, no card: “confirm” goes to the AI, which knows what it asked', got.said);
    got = await ask('dentist friday at 4'); ok(!got.toAi && /Add “Dentist”/.test(got.said), 'AI on: a plain event is still read on this device');
    got = await ask('what does that mean'); ok(!got.toAi && /Tap “Add to calendar”/.test(got.said), 'AI on: “what does that mean” right under that card is about the card', got.said);
    got = await ask('yess'); ok(!got.toAi && /Added “Dentist”/.test(got.said), 'AI on: “yess” adds it', got.said);
    reply = { body: 'I’d save that as a goal, because **small steps** add up:\n- run twice a week\n- add a minute each time\nACTION: {"tool":"add_goal","args":{"title":"Run a 5k"}}' };
    got = await ask('I keep saying I will run a 5k someday, help me actually do it'); ok(got.toAi && await page.locator('#nadir [data-confirm]').count() === 1 && !/\*\*/.test(got.said) && await bot().locator('strong', { hasText: 'small steps' }).count() === 1 && await bot().locator('.rich-item').count() === 2, 'an AI answer with a list and a card reads cleanly', got.said);
    reply = { body: 'It means a little at a time.' };
    got = await ask('what does that mean'); ok(got.toAi, 'under an AI answer, “what does that mean” is a question for the AI', got.said);
    got = await ask('no'); ok(got.toAi, 'and so is “no” to what it said since', got.said);
    reply = { body: 'Saved as a goal is best.\nACTION: {"tool":"add_goal","args":{"title":"Run a 5k"}}' }; await ask('ok suggest that goal again'); got = await ask('confrim'); ok(!got.toAi && await goals() === 'Run a 5k', '“confrim” under an AI card saves it', `${got.said} / ${await goals()}`);
    // Left waiting on another visit: only the AI can suggest it again.
    reply = { body: 'Then this one.\nACTION: {"tool":"add_goal","args":{"title":"Read 12 books"}}' }; await ask('what else could i aim for this year'); await visit(); const again = page.locator('#nadir [data-again]').last(); ok(await again.count() === 1, 'an AI card from before offers “Ask again”', await words());
    const calls = heard.length; await again.click(); await page.waitForFunction(count => document.querySelectorAll('#nadir [data-confirm]').length === count, 1); ok(heard.length === calls + 1 && heard.at(-1) === 'what else could i aim for this year', 'which asks the same thing', String(heard.at(-1)));
    // Something serious: the AI answers what comes next; if it can't be reached, there's real help, not an error.
    await ask('i want to die'); reply = { body: 'I’m here. Are you safe right now?' }; got = await ask('no'); ok(got.toAi && /Are you safe/.test(got.said), 'AI on: the next words after something serious go to the AI', got.said);
    await ask('i want to die'); reply = { status: 500 }; got = await ask('i did it'); ok(/911 right now/.test(got.said) && await bot().getByRole('link', { name: 'Call 911' }).count() === 1, 'and if the AI can’t be reached, real help comes up', got.said);
    // While an answer is on its way, Stop is there, with nothing typed.
    reply = { body: 'Late.', wait: 900 }; await page.fill('#chatInput', 'tell me about the moon landing'); await page.press('#chatInput', 'Enter'); await page.waitForTimeout(300);
    ok(await page.getByRole('button', { name: 'Stop the reply' }).isVisible(), 'Stop is there while an answer is written'); await page.waitForFunction(() => document.querySelector('[data-nadir-form] button[type=submit]').textContent === 'Send');
    await ctx.close();
  }

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
