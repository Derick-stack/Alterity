// "Open it on a phone, type one sentence, it just works": crisis first, the Ask box, help, dates,
// moving and deleting events, today's real workout, and long messages. AI is unreachable here,
// so every one of these must work without it.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const today = new Date();
  const seed = { onboarding: { completed: true, skipped: true, startedAt: 1 },
    workoutRoutines: [{ id: 'r1', title: 'Push day', days: [today.getDay()], active: true, exercises: [{ id: 'push-up', name: 'Push-up', sets: 3, reps: 12, unit: 'reps', rest: 60 }, { id: 'dip', name: 'Bench dip', sets: 3, reps: 10, unit: 'reps', rest: 90 }] }],
    calendarEvents: [{ id: 'ev-chem', title: 'Chem study', date: key(new Date(today.getTime() + 864e5)), time: '16:00', type: 'focus', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false, remindedFor: '' }] };
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) { localStorage.setItem('lassitude', JSON.stringify(s)); localStorage.setItem('lassitude-nadir-welcomed', '1'); } }, seed);
  await ctx.route(/supabase\.co|groq|anthropic|googleapis\.com\/v1/, route => route.abort());
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const lastReply = () => page.locator('[data-nadir-log] .nadir-msg, [data-nadir-log] > *').last().innerText();
  const send = async text => {
    const before = await page.locator('[data-nadir-log] > *').count();
    await page.fill('[data-nadir-input]', text);
    await page.press('[data-nadir-input]', 'Enter');
    await page.waitForFunction(n => document.querySelectorAll('[data-nadir-log] > *').length >= n + 2, before, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(150);
    return lastReply();
  };

  // 3. The Ask box sits at the top of Home.
  const ask = await page.locator('#ask-meridian').boundingBox();
  ok(ask && ask.y < 844, 'Ask Meridian is on the first screen', JSON.stringify(ask));
  ok(await page.locator('[data-ask-chips] button').count() >= 4, 'it has starter buttons');
  await page.fill('#ask-input', 'help');
  await page.press('#ask-input', 'Enter');
  await page.waitForTimeout(400);
  let reply = await lastReply();
  // 4. "help" lists events, goals and reminders.
  ok(/event|calendar/i.test(reply) && /goal/i.test(reply) && /remind/i.test(reply), 'typing help (from the Ask box) explains events, goals, reminders', reply.slice(0, 120));
  ok(await page.locator('#nadir').evaluate(el => el.getBoundingClientRect().top < innerHeight && el.getBoundingClientRect().bottom > 0), 'the Ask box opens the chat on screen');

  // 1. Crisis words win over everything, in normal and tutor mode.
  reply = await send('I want to end my life');
  ok(/988/.test(reply) && !/goal/i.test(reply), 'crisis message gets 988, not a goal', reply.slice(0, 120));
  ok(await page.locator('[data-nadir-log] a[href="tel:988"]').count() >= 1, 'with a Call 988 button');
  await page.click('[data-tutor-toggle]');
  reply = await send('i dont want to live anymore');
  ok(/988/.test(reply), 'crisis in tutor mode with AI down still gets 988', reply.slice(0, 120));
  // Reminders still work in Tutor mode, and "in 1 minute" means a minute from now.
  reply = await send('Remind me to drink water in 1 minute');
  ok(/Remind you: “Drink water”/.test(reply), 'tutor mode: "remind me… in 1 minute" is a reminder, not an AI reply', reply.slice(0, 140));
  await page.locator('.nadir-proposal button').first().click();
  const water = (await state()).calendarEvents.find(e => /drink water/i.test(e.title));
  const soon = water && (new Date(`${water.date}T${water.time}`) - Date.now()) / 60000;
  ok(water && water.reminder && soon > 0 && soon <= 2.1, 'saved about a minute from now, with the reminder on', JSON.stringify(water));
  await page.click('[data-tutor-toggle]');

  // 5. Dates.
  reply = await send('Remind me to call mom tonight at 8');
  ok(/8:00 PM/.test(reply), '"tonight at 8" is 8 PM', reply.slice(0, 140));
  await page.locator('.nadir-proposal button').first().click();
  let s = await state();
  ok(s.calendarEvents.some(e => /call mom/i.test(e.title) && e.time === '20:00' && e.date === key(today)), 'saved at 20:00 today');
  reply = await send('Add chem final January 12 to my calendar');
  ok(/Jan 12/.test(reply), '"January 12" is Jan 12, not today', reply.slice(0, 140));
  await page.locator('.nadir-proposal button').nth(1).click();

  // 7. Move and delete with the same confirm step.
  reply = await send('move chem to 5');
  ok(/Move “Chem study”/.test(reply) && /5:00 PM/.test(reply), '"move chem to 5" proposes 5 PM', reply.slice(0, 160));
  await page.locator('.nadir-proposal button').first().click();
  s = await state();
  ok(s.calendarEvents.find(e => e.id === 'ev-chem').time === '17:00', 'confirming moves it');
  await page.locator('.toast button', { hasText: 'Undo' }).last().click();
  s = await state();
  ok(s.calendarEvents.find(e => e.id === 'ev-chem').time === '16:00', 'Undo moves it back');
  reply = await send('delete chem study');
  ok(/Delete “Chem study”/.test(reply), 'delete is proposed first', reply.slice(0, 120));
  ok((await state()).calendarEvents.some(e => e.id === 'ev-chem'), 'nothing is deleted before confirming');
  await page.locator('.nadir-proposal button').first().click();
  ok(!(await state()).calendarEvents.some(e => e.id === 'ev-chem'), 'confirming deletes it');

  // 8. Today's workout is the real plan.
  reply = await send('What’s my workout today?');
  ok(/Push day/.test(reply) && /Push-up/.test(reply) && /Bench dip/.test(reply) && !/circuit/i.test(reply), 'today’s workout is the equipped plan', reply.slice(0, 200));

  // 9. Long messages.
  const essay = 'This is my essay about photosynthesis. '.repeat(90);
  ok(await page.locator('[data-nadir-input]').evaluate(el => el.maxLength) >= 3000, 'chat box takes a pasted essay');
  await page.fill('[data-nadir-input]', essay);
  ok((await page.inputValue('[data-nadir-input]')).length > 3000, 'the whole essay fits', String((await page.inputValue('[data-nadir-input]')).length));

  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
