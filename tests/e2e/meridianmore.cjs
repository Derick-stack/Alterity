// The newer Meridian features through the real chat, signed out: follow-ups ("make it 7 instead"), saving sets,
// another language, weather (with the forecast service faked), more than one chat, reading aloud, speaking first,
// and the Calendar's private link window.
const { chromium, devices } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const weatherCalls = [];
  const open = async (state = filled()) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.route('https://geocoding-api.open-meteo.com/**', route => { weatherCalls.push(route.request().url()); route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ results: [{ name: 'Austin', admin1: 'Texas', country_code: 'US', latitude: 30.2671, longitude: -97.7431 }] }) }); });
    await ctx.route('https://api.open-meteo.com/**', route => { weatherCalls.push(route.request().url()); route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { temperature_2m: 71, apparent_temperature: 71, weather_code: 2 }, daily: { weather_code: [2, 63, 0, 0, 3, 1, 0], temperature_2m_max: [78, 66, 70, 72, 74, 75, 76], temperature_2m_min: [60, 55, 50, 52, 54, 55, 56], precipitation_probability_max: [10, 80, 0, 0, 5, 0, 0] } }) }); });
    await ctx.addInitScript(() => {
      // A stand-in voice, so reading aloud can be checked.
      window.__spoken = [];
      window.SpeechSynthesisUtterance = function (text) { this.text = text; };
      Object.defineProperty(window, 'speechSynthesis', { value: { speak: u => { window.__spoken.push(u.text); setTimeout(() => u.onend?.(), 50); }, cancel() {} }, configurable: true });
    });
    await ctx.addInitScript(s => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage(); page.on('pageerror', error => { if (!/^Transition was aborted/.test(error.message)) errors.push(`${page.url()} ${error.message}`); });
    // 10 in the morning, whenever this runs: Meridian doesn't bring up a test after 9 pm.
    await page.clock.setFixedTime(new Date(new Date().setHours(10, 0, 0, 0)));
    return { ctx, page };
  };
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const msgs = page => page.locator('#nadir .nadir-msg');
  const last = page => msgs(page).last();
  const ask = async (page, text) => { const before = await msgs(page).count(); await page.fill('#ask-input', text); await page.press('#ask-input', 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2, before); await page.waitForTimeout(150); return last(page).innerText(); };

  const state = filled();
  const day = new Date(); day.setHours(12, 0, 0, 0);
  const key = offset => { const d = new Date(day); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  state.calendarEvents = [{ id: 'chem', title: 'Chem test', date: key(3), time: '08:00', type: 'study', recurrence: { frequency: 'none', interval: 1, days: [], until: '' } }];
  state.studyExams = {}; state.studyDays = {};
  const { ctx, page } = await open(state);
  await page.goto(BASE + 'index.html'); await page.waitForTimeout(800);
  let said = await ask(page, 'dentist friday at 4');
  const opening = await msgs(page).allInnerTexts();
  ok(opening.some(text => /Chem test in 3 days\. Study today\?/.test(text)), 'Meridian speaks first about a close test', opening.join(' | '));
  ok(opening.filter(text => /Study today\?/.test(text)).length === 1, 'once');

  ok(/“Dentist”/.test(said) && /4:00\sPM/.test(said), 'an event card', said);
  said = await ask(page, 'make it 5 instead');
  ok(/5:00\sPM/.test(said), 'a follow-up changes the card before saving', said);
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(250);
  ok((await data(page)).calendarEvents.some(event => event.title === 'Dentist' && event.time === '17:00'), 'and that is what is saved');
  said = await ask(page, 'actually make it thursday');
  ok(/Change “Dentist”/.test(said) && /Thursday/.test(said), 'after saving, a follow-up offers a change', said);

  // Sets, another language, a new class
  said = await ask(page, 'i benched 135 for 5');
  ok(/bench press/i.test(said) && /× 5 reps/.test(said), 'a set becomes a card', said);
  await last(page).locator('[data-confirm]').click(); await page.waitForTimeout(250);
  ok((await data(page)).workoutSessions.some(session => session.exercises.some(item => item.id === 'barbell-bench-press')), 'and is in the training history');
  said = await ask(page, 'recuérdame llamar a mamá mañana a las 5');
  ok(/Llamar a mamá|llamar a mamá/i.test(said) && /5:00\sPM/.test(said), 'Spanish is understood on the device', said);
  said = await ask(page, 'i got an 88 on my history test');
  ok(/“History” class/.test(said), 'a grade for a new class offers to add it', said);

  // Weather: nothing is sent until there is a place, and only the city then.
  said = await ask(page, "what's the weather");
  ok(/Which city/.test(said) && weatherCalls.length === 0, 'weather asks for a city first, sending nothing', said);
  said = await ask(page, 'set my weather city to Austin');
  ok(/In Austin, Texas right now: 71°/.test(said), 'then shows the forecast', said);
  ok(weatherCalls.length === 2 && weatherCalls.every(url => !/chem|dentist|bench/i.test(url)), 'only the city and rounded location are sent', weatherCalls.join(' '));
  said = await ask(page, 'do i need an umbrella tomorrow');
  ok(/Bring an umbrella/.test(said), 'and answers the umbrella question', said);

  // Read aloud
  await last(page).locator('.nadir-listen').click(); await page.waitForTimeout(150);
  const spoken = await page.evaluate(() => window.__spoken);
  ok(spoken.length === 1 && /umbrella/i.test(spoken[0]) && !/🌧/.test(spoken[0]), 'an answer is read out loud, without emoji', spoken.join(' | '));

  // More than one chat
  const count = await msgs(page).count();
  await page.locator('[data-nadir-new]').click(); await page.waitForTimeout(300);
  ok((await msgs(page).count()) < count && (await page.locator('[data-nadir-chats]').isVisible()), 'New chat starts fresh and shows the chat list');
  await ask(page, 'what is my streak');
  const options = await page.locator('[data-nadir-chats] option').allInnerTexts();
  ok(options.length === 2 && /what is my streak/i.test(options.join(' ')), 'both chats are listed', options.join(' | '));
  const other = await page.locator('[data-nadir-chats] option:not([selected])').getAttribute('value');
  await page.selectOption('[data-nadir-chats]', other); await page.waitForTimeout(300);
  ok((await msgs(page).allInnerTexts()).some(text => /Dentist/.test(text)), 'switching back shows the first chat');
  await page.locator('[data-nadir-clear]').click(); await page.waitForTimeout(300);
  ok(await page.locator('[data-nadir-chats]').isHidden(), 'deleting a chat leaves one, and the list hides');
  await ctx.close();

  // The calendar link needs an account.
  const cal = await open();
  await cal.page.goto(BASE + 'calendar.html#feed'); await cal.page.waitForTimeout(800);
  const dialog = cal.page.locator('dialog[open]');
  ok(/Google or Apple Calendar/.test(await dialog.innerText().catch(() => '')) && /needs a free account/.test(await dialog.innerText().catch(() => '')), 'the calendar link window explains it needs an account');
  await dialog.locator('button', { hasText: 'Close' }).click();
  await cal.page.locator('.cal-more summary').click();
  ok(await cal.page.locator('#calendar-feed').isVisible(), 'and it is in the calendar menu');
  await cal.ctx.close();

  ok(!errors.length, 'no page errors', [...new Set(errors)].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
