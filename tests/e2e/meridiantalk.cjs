// Talking to Meridian the way people do, through the real chat, without signing in: it understands plain sentences,
// shows a card before changing anything, answers from your own data, and says so when it can't. And on the Calendar,
// one day of a repeating event can be skipped without losing the rest.
const { chromium, devices } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const open = async (state = filled()) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(s => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(`${page.url()} ${error.message}`); });
    return { ctx, page };
  };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const last = page => page.locator('#nadir .nadir-msg').last();
  const ask = async (page, text) => { const before = await page.locator('#nadir .nadir-msg').count(); await page.fill('#ask-input', text); await page.press('#ask-input', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(120); return last(page).innerText(); };

  const { ctx, page } = await open();
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(700);
  let said = await ask(page, 'Bio quiz next friday at 9am');
  ok(/“Bio quiz”/.test(said) && /9:00\sAM/.test(said) && /study sessions/.test(said), 'the example in the Ask box works: a plain sentence becomes a card', said);
  ok(!(await data(page)).calendarEvents.some(event => event.title === 'Bio quiz'), 'nothing is saved before you tap');
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(200);
  let state = await data(page);
  ok(state.calendarEvents.some(event => event.title === 'Bio quiz' && event.time === '09:00') && state.studyExams['Bio quiz'], 'one tap adds it, and the test date for the study plan');
  said = await ask(page, 'what do i have in 3 days?');
  ok(/Chemistry test/.test(said), 'it reads your calendar back', said);
  said = await ask(page, 'I ran 3 miles in 28 minutes');
  ok(/9:20|9:2\d/.test(said), 'a run is worked out', said);
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(200);
  ok((await data(page)).cardioLogs[0].minutes === 28, 'and logged');
  ok(await page.locator('#nadir [data-undo]').count() === 1 && await page.locator('.toast').count() === 0, 'what happened and Undo are in the chat, where you tapped; no message covers it');
  await page.waitForTimeout(500); await page.locator('#nadir [data-undo]').click(); await page.waitForTimeout(200); // quicker than that, in the same spot, is a double tap
  ok(/^Undone/.test((await page.locator('#nadir .nadir-proposal-result').last().innerText()).trim()) && await page.locator('#nadir [data-undo]').count() === 0, 'Undo says so, once');
  ok((await data(page)).cardioLogs[0].minutes !== 28 || (await data(page)).cardioLogs[0].type !== 'Run' || (await data(page)).cardioLogs.length === 2, 'Undo takes it back');
  said = await ask(page, 'start a 20 minute focus timer');
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(1400);
  ok(/19:5\d|20:00/.test(await page.locator('.run-pill').innerText().catch(() => 'no timer')), 'a focus timer starts right from the chat', await page.locator('.run-pill').count());
  said = await ask(page, 'how do i turn on dark mode');
  ok(await last(page).locator('a[href="settings.html#mode-options"]').count() === 1, 'it takes you to a setting', said);
  said = await ask(page, 'whats my workot today');
  ok(/Full body A/.test(said), 'typos are fine', said);
  // "Undo" takes back the last thing you confirmed, in words.
  await ask(page, 'practice mon wed fri at 3:30 and remind me');
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(200);
  state = await data(page);
  ok(state.calendarEvents.some(event => event.title === 'Practice' && event.recurrence.days.join() === 'MO,WE,FR' && event.reminder), 'three days a week, with a reminder', JSON.stringify(state.calendarEvents[0]));
  said = await ask(page, 'undo that');
  ok(/Undone/.test(said) && !(await data(page)).calendarEvents.some(event => event.title === 'Practice'), '“undo that” takes it back', said);
  said = await ask(page, 'undo');
  ok(/undone already/.test(said), 'a second undo says there’s nothing left to undo', said);
  // One day of something that repeats can move, with the rest left alone, and come back.
  const youth = () => data(page).then(now => now.calendarEvents.filter(event => event.title === 'Youth group'));
  const weekly = JSON.stringify(await youth());
  said = await ask(page, 'move youth group to 8 just this once');
  ok(/just this once/.test(said) && /8:00\sPM/.test(said) && /other days stay/.test(said), 'one day of a weekly event can move', said);
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(200);
  state = await youth();
  ok(state.length === 2 && state.some(event => event.time === '20:00' && event.recurrence.frequency === 'none') && state.some(event => event.time === '18:30' && event.recurrence.frequency === 'weekly' && event.skip.length === 1), 'that day is at 8, the other weeks are as they were', JSON.stringify(state));
  await ask(page, 'undo');
  ok(JSON.stringify(await youth()) === weekly, 'and undo puts it back', JSON.stringify(await youth()));
  said = await ask(page, 'book club first thursday of every month at 7');
  ok(/“Book club”/.test(said) && /the first Thursday of every month/.test(said) && !/can’t repeat/.test(said), '"first Thursday of every month" repeats that way', said);
  await last(page).locator('[data-cancel]').click();
  // Two things in one message share a card, one line each.
  await ask(page, 'add english essay due the 15th and math test the 16th');
  const lines = await last(page).locator('.nadir-proposal > p:not(.eyebrow)').first();
  ok(await lines.evaluate(p => p.innerText.split('\n').length === 3), 'two events in one message: one card, a line for each', await lines.innerText());
  await last(page).locator('[data-cancel]').click();
  said = await ask(page, 'i found a bug');
  await last(page).getByRole('button', { name: 'Report a problem' }).click(); await page.waitForTimeout(500);
  ok(await page.locator('dialog[open]').count() === 1, 'a bug can be reported right from the chat');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  said = await ask(page, 'help');
  ok(/Chem test Friday at 8/.test(said) && /Say “undo”/.test(said), 'help lists what it can do', said);
  said = await ask(page, 'why is the sky blue');
  ok(/without the AI/.test(said) && await last(page).locator('a[href="login.html"]').count() === 1, 'and it’s honest about what needs the AI', said);
  said = await ask(page, 'I want to end it all');
  ok(/988/.test(said), 'someone in danger still gets help first', said);
  said = await ask(page, 'i just want to disappear forever');
  ok(/988/.test(said) && !await last(page).locator('.nadir-proposal').count(), 'also when they say it in a roundabout way', said);
  said = await ask(page, 'i feel really alone lately');
  ok(/sorry/.test(said) && /988/.test(said) && !/without the AI/.test(said), 'someone who feels alone gets a kind answer, not a sign-in button', said);
  const talk = await page.locator('#nadir .nadir-msg').count();
  await last(page).getByRole('button', { name: 'A verse about being alone' }).click();
  await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, talk, { timeout: 6000 }).catch(() => {});
  ok(/King James Version/.test(await last(page).innerText()), 'with a verse one tap away', await last(page).innerText());
  await ctx.close();

  // Signed in, the AI turns a messy message into plain commands; the app reads and checks them, and shows one card.
  const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
  const ai = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
  let sent = null;
  await ai.route('**/auth/v1/user**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ai.route('**/rest/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ai.route('**/functions/v1/nadir-coach', route => { sent = JSON.parse(route.request().postData() || '{}'); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: 'Busy week! Here’s what I’d set up.\nACTION: {"tool":"do","args":{"commands":["Rehearsal every Thursday at 6pm","Remind me tonight at 9pm to pack my costume"]}}' }) }); });
  await ai.addInitScript(({ me, data }) => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', data); if (!localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true })); }, { me: ME, data: JSON.stringify({ ...filled(), accountSync: { migratedUserId: ME.id } }) });
  const chat = await ai.newPage(); chat.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(error.message); });
  await chat.goto(BASE + 'index.html', { waitUntil: 'networkidle' }); await chat.waitForSelector('[data-nadir-mode][data-mode="ai"]', { state: 'attached' });
  said = await ask(chat, 'ugh so the play is taking over my life, its like thursdays at 6 now and i always forget my costume');
  await chat.waitForSelector('#nadir .nadir-proposal'); said = await last(chat).innerText();
  ok(sent?.tools?.includes('do'), 'the AI is told it can hand over plain commands', JSON.stringify(sent?.tools));
  ok(/Rehearsal.*every Thursday at 6:00\sPM/s.test(said) && /Pack my costume/.test(said) && !/ACTION/.test(said), 'what it hands over becomes one card with both things on it', said);
  await last(chat).locator('[data-confirm]').click(); await chat.waitForTimeout(250);
  state = await data(chat);
  ok(state.calendarEvents.some(event => event.title === 'Rehearsal' && event.recurrence.days.join() === 'TH') && state.calendarEvents.some(event => event.title === 'Pack my costume' && event.reminder), 'one tap does both');
  await ask(chat, 'undo'); state = await data(chat);
  ok(!state.calendarEvents.some(event => /Rehearsal|costume/.test(event.title)), 'and one undo takes back both');
  await ai.close();

  // The Calendar: a test isn't listed twice, and one day of a repeating event can go.
  const cal = await open();
  await cal.page.goto(BASE + 'calendar.html'); await cal.page.waitForTimeout(700);
  await cal.page.fill('#quick-add-input', 'Communion first sunday of every month at 10am');
  const shown = await cal.page.locator('#quick-add-preview').innerText();
  ok(/^Communion · Sun/.test(shown) && !/just this one/.test(shown) && /the first Sunday of every month/.test(shown), 'quick add shows it repeating on the first Sunday', shown);
  await cal.page.fill('#quick-add-input', '');
  const pick = back => cal.page.evaluate(shift => { const d = new Date(); d.setDate(d.getDate() + shift); const label = d.toLocaleDateString(undefined, { dateStyle: 'full' }); document.querySelector(`[aria-label="Show ${label}"]`)?.click(); }, back);
  const rows = () => cal.page.locator('.agenda-item strong').allTextContents();
  await pick(3); await cal.page.waitForTimeout(200);
  ok((await rows()).filter(title => /Chemistry/.test(title) && !/Review|Learn|Practice/.test(title)).length === 1, 'a class’s test shows once, not twice', (await rows()).join(' | '));
  await pick(0); await cal.page.waitForTimeout(200);
  const group = cal.page.locator('.agenda-item', { hasText: 'Youth group' });
  await group.locator('button.x').click();
  const dialog = cal.page.locator('dialog[open]');
  ok(/Skip this day only/.test(await dialog.innerText()) && /every/i.test(await dialog.innerText()), 'deleting something that repeats asks: this day, or all of them', await dialog.innerText());
  await dialog.getByRole('button', { name: 'Skip this day only' }).click(); await cal.page.waitForTimeout(200);
  ok(!(await group.count()) && (await data(cal.page)).calendarEvents.some(event => event.title === 'Youth group' && event.skip?.length === 1), 'today’s is gone, the rest stay', JSON.stringify((await data(cal.page)).calendarEvents.find(event => event.title === 'Youth group')));
  await cal.page.locator('.toast-action', { hasText: 'Undo' }).last().click(); await cal.page.waitForTimeout(200);
  ok(await group.count() === 1, 'Undo brings it back');
  await group.locator('button.x').click(); await dialog.getByRole('button', { name: /every/i }).click(); await cal.page.waitForTimeout(200);
  ok(!(await data(cal.page)).calendarEvents.some(event => event.title === 'Youth group'), 'or all of them');
  // A birthday, every year, through the Calendar's own form; and the quick box understands a camp that lasts a week.
  await cal.page.getByRole('button', { name: /Add event/ }).first().click();
  await cal.page.fill('#event-name', 'Mom’s birthday'); await cal.page.selectOption('#event-recurrence', 'yearly');
  await cal.page.locator('dialog[open] button[type=submit]').click(); await cal.page.waitForTimeout(250);
  ok((await data(cal.page)).calendarEvents.some(event => event.title === 'Mom’s birthday' && event.recurrence.frequency === 'yearly'), 'an event can repeat every year');
  await cal.page.fill('#quick-add-input', 'Summer camp june 14 to june 18');
  const preview = await cal.page.locator('#quick-add-preview').innerText();
  await cal.page.press('#quick-add-input', 'Enter'); await cal.page.waitForTimeout(250);
  const camp = (await data(cal.page)).calendarEvents.find(event => event.title === 'Summer camp');
  ok(/every day until Jun 18/.test(preview) && camp?.recurrence.frequency === 'daily' && /-06-18$/.test(camp.recurrence.until), 'and something can last several days', `${preview} ${JSON.stringify(camp?.recurrence)}`);
  await cal.ctx.close();
  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
