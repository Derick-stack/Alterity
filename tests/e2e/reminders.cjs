// Reminders reach you: on any page (not only Calendar), the way Android allows, after the fact if Alterity was
// closed, and through your phone's own calendar for when it stays closed.
const { chromium, devices } = require('playwright');
const { readFileSync } = require('fs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 300))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const DAY = '2027-01-05'; // a Tuesday
const at = (hours, minutes = 0, seconds = 0) => new Date(2027, 0, 5, hours, minutes, seconds);
const base = { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, appPrefs: { mode: 'dark', smartReminders: { habits: false, tests: false, goals: false, time: '20:00' } } };
const event = (id, title, time, extra = {}) => ({ id, title, date: DAY, time, type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: true, remindedFor: '', ...extra });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  // mode: 'android' (only the service worker may show notifications), 'desktop', 'off' (blocked), 'none' (iPhone Safari: no such thing)
  const open = async (state, now, mode = 'desktop', { push = false, arrived = [] } = {}) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    await ctx.addInitScript(({ data, how, push, arrived }) => {
      if (push) localStorage.setItem('alterity-push', '1'); // the server sends this device its reminders
      if (arrived.length && !localStorage.getItem('test-arrived')) { localStorage.setItem('test-arrived', '1'); void caches.open('alterity-pushed').then(cache => arrived.forEach(tag => cache.put(`pushed/${encodeURIComponent(tag)}`, new Response('1')))); }
      localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', data);
      const shown = () => JSON.parse(localStorage.getItem('test-shown') || '[]');
      const record = (via, title, options) => localStorage.setItem('test-shown', JSON.stringify([...shown(), { via, title, body: options?.body || '', url: options?.data?.url || '' }]));
      if (how === 'none') { delete window.Notification; return; }
      window.Notification = class { constructor(title, options) { if (how === 'android') throw new TypeError('Illegal constructor. Use ServiceWorkerRegistration.showNotification() instead.'); record('page', title, options); } static get permission() { return how === 'off' ? 'denied' : 'granted'; } static async requestPermission() { return this.permission; } };
      Object.defineProperty(navigator, 'serviceWorker', { configurable: true, get: () => ({ getRegistration: async () => (how === 'android' ? { active: {}, showNotification: async (title, options) => record('worker', title, options) } : undefined), register: async () => ({}), ready: new Promise(() => {}), addEventListener() {}, controller: null }) });
    }, { data: JSON.stringify({ ...base, ...state }), how: mode, push, arrived });
    const page = await ctx.newPage(); page.on('pageerror', error => errors.push(`${page.url()} ${error.message}`));
    await page.clock.install({ time: now });
    return { ctx, page };
  };
  // The page loads in real time; only its clock is fast-forwarded. A short real pause lets it act on what came due.
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const pass = async (page, ms) => { for (let left = ms; left > 0; left -= 10000) { await page.clock.runFor(Math.min(left, 10000)); await pause(40); } await pause(120); };
  const go = async (page, path) => { await page.goto(BASE + path); await page.waitForSelector('.dock'); await pause(700); await pass(page, 1500); };
  const shown = page => page.evaluate(() => JSON.parse(localStorage.getItem('test-shown') || '[]'));
  const toasts = page => page.locator('#toast-region').innerText();
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));

  { // An event reminder rings on whatever page you're on, on Android too.
    const { ctx, page } = await open({ calendarEvents: [event('e1', 'Chem study group', '16:00')] }, at(15, 59, 30), 'android');
    await go(page, 'habits.html');
    ok(!(await shown(page)).length, 'nothing before it’s time');
    await pass(page, 60000);
    const rung = await shown(page);
    ok(rung.length === 1 && rung[0].via === 'worker' && /Chem study group/.test(rung[0].title) && /4:00/.test(rung[0].body), 'an event reminder rings on the Habits page, through the service worker', JSON.stringify(rung));
    await pass(page, 120000); await go(page, 'index.html'); await pass(page, 60000);
    ok((await shown(page)).length === 1, 'once, also after changing pages', JSON.stringify(await shown(page)));
    await ctx.close();
  }
  { // It came due while the app was closed.
    const { ctx, page } = await open({ calendarEvents: [event('e1', 'Dentist', '14:00'), event('e2', 'Old thing', '03:00', { date: '2027-01-04' })] }, at(16, 30));
    await go(page, 'index.html'); await pass(page, 30000);
    const rung = await shown(page);
    ok(rung.length === 1 && /Dentist/.test(rung[0].title) && /Earlier/i.test(rung[0].title + rung[0].body), 'one you missed shows when you open Alterity, and says it’s late', JSON.stringify(rung));
    await go(page, 'habits.html'); await pass(page, 30000);
    ok((await shown(page)).length === 1, 'only once');
    await ctx.close();
  }
  { // Notifications blocked, or an iPhone in Safari: it shows in the app.
    for (const mode of ['off', 'none']) {
      const { ctx, page } = await open({ calendarEvents: [event('e1', 'Call Grandma', '16:00')] }, at(15, 59, 50), mode);
      await go(page, 'faith.html');
      for (let tries = 0; tries < 14 && !/Call Grandma/.test(await toasts(page)); tries += 1) await pass(page, 3000); // it stays up for 12 seconds
      ok(/Call Grandma/.test(await toasts(page)) && (await data(page)).calendarEvents[0].remindedFor === DAY, mode === 'off' ? 'with notifications blocked, the reminder shows in the app' : 'and on an iPhone in Safari', await toasts(page));
      await ctx.close();
    }
  }
  { // The daily reminder.
    const { ctx, page } = await open({ reminders: { enabled: true, time: '18:00', lastSent: '' }, dailyChecks: { [DAY]: { faith: true } } }, at(17, 59, 50));
    await go(page, 'workouts.html'); await pass(page, 40000);
    const rung = await shown(page);
    ok(rung.length === 1 && /fitness and focus/i.test(rung[0].body) && !/faith/i.test(rung[0].body), 'the daily reminder says what’s left of your three', JSON.stringify(rung));
    await pass(page, 60000); await go(page, 'index.html'); await pass(page, 30000);
    ok((await shown(page)).length === 1, 'once a day');
    await ctx.close();
    const done = await open({ reminders: { enabled: true, time: '18:00', lastSent: '' }, dailyChecks: { [DAY]: { faith: true, fitness: true, focus: true } }, dailyDone: { [DAY]: true } }, at(17, 59, 50));
    await go(done.page, 'workouts.html'); await pass(done.page, 60000);
    ok(!(await shown(done.page)).length, 'and stays quiet when you’ve finished');
    await done.ctx.close();
  }
  { // With push on, the server's notification and the open app never say the same thing twice, and nothing is lost if the server is down.
    const chem = { calendarEvents: [event('e1', 'Chem study group', '16:00')] };
    const near = await open(chem, at(15, 59, 50), 'desktop', { push: true });
    await go(near.page, 'habits.html');
    for (let tries = 0; tries < 14 && !/Chem study group/.test(await toasts(near.page)); tries += 1) await pass(near.page, 3000); // it stays up for 12 seconds
    ok(!(await shown(near.page)).length && /Chem study group/.test(await toasts(near.page)), 'with push on, the open app just says it; the notification comes from the server', JSON.stringify([await shown(near.page), await toasts(near.page)]));
    await near.ctx.close();
    const told = await open(chem, at(17), 'desktop', { push: true, arrived: [`event-e1-${DAY}`] });
    await go(told.page, 'index.html'); await go(told.page, 'habits.html'); await pass(told.page, 30000);
    ok(!(await shown(told.page)).length && !/Chem study group/.test(await toasts(told.page)) && (await data(told.page)).calendarEvents[0].remindedFor === DAY, 'one that already arrived as a push isn’t said again', JSON.stringify([await shown(told.page), await toasts(told.page), (await data(told.page)).calendarEvents[0].remindedFor]));
    await told.ctx.close();
    const lost = await open(chem, at(17), 'desktop', { push: true });
    await go(lost.page, 'index.html'); await pass(lost.page, 30000);
    ok((await shown(lost.page)).filter(item => /Chem study group/.test(item.title)).length === 1, 'one that never arrived shows when you open the app', JSON.stringify(await shown(lost.page)));
    await lost.ctx.close();
    const daily = { reminders: { enabled: true, time: '18:00', lastSent: '', push: true }, dailyChecks: { [DAY]: { faith: true } } };
    const server = await open(daily, at(18, 5), 'desktop', { push: true });
    await go(server.page, 'index.html'); await pass(server.page, 30000);
    ok(!(await shown(server.page)).length, 'the daily reminder waits for the server too', JSON.stringify(await shown(server.page)));
    await server.ctx.close();
    const quiet = await open(daily, at(20), 'desktop', { push: true, arrived: [`daily-${DAY}`] });
    await go(quiet.page, 'index.html'); await go(quiet.page, 'habits.html'); await pass(quiet.page, 30000);
    ok(!(await shown(quiet.page)).length, 'and isn’t repeated once it came', JSON.stringify(await shown(quiet.page)));
    await quiet.ctx.close();
    const down = await open(daily, at(20), 'desktop', { push: true });
    await go(down.page, 'index.html'); await pass(down.page, 30000);
    ok((await shown(down.page)).length === 1, 'but shows if it never did', JSON.stringify(await shown(down.page)));
    await down.ctx.close();
    const other = await open(daily, at(18, 1));
    await go(other.page, 'index.html'); await pass(other.page, 30000);
    ok((await shown(other.page)).length === 1, 'and a device without push, signed in to the same account, still reminds you itself', JSON.stringify(await shown(other.page)));
    await other.ctx.close();
  }
  { // Making one: it's kept even when the browser says no, and your phone's calendar can ring instead.
    const { ctx, page } = await open({}, at(12), 'none');
    await go(page, 'calendar.html');
    await page.click('#calendar-add'); await page.fill('#event-name', 'Bio quiz'); await page.fill('#event-date', '2027-01-07'); await page.fill('#event-time', '09:30'); await page.check('#event-reminder');
    await page.locator('.calendar-event-form button[type=submit]').click(); await pass(page, 500);
    const saved = (await data(page)).calendarEvents[0];
    ok(saved?.reminder === true && saved.title === 'Bio quiz', 'asking for a reminder keeps it, also without notifications', JSON.stringify(saved));
    await page.locator('.toast-action', { hasText: /phone/i }).last().click(); await pass(page, 300);
    const dialog = page.locator('dialog[open]');
    ok(/closed/.test(await dialog.innerText()), 'it offers your phone’s calendar, which rings with Alterity closed', await dialog.innerText());
    const google = await dialog.locator('a[href^="https://calendar.google.com/"]').getAttribute('href');
    ok(/text=Bio\+quiz/.test(google) && /20270107T093000/.test(google), 'as a Google Calendar link', google);
    const [file] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /calendar file|Apple/i }).click()]);
    const ics = readFileSync(await file.path(), 'utf8');
    ok(/DTSTART:20270107T093000/.test(ics) && /BEGIN:VALARM[\s\S]*TRIGGER:PT0M[\s\S]*END:VALARM/.test(ics) && /DTSTAMP:\d{8}T\d{6}Z/.test(ics), 'or a calendar file with an alarm in it', ics);
    await ctx.close();
  }
  { // An event for a time that already passed doesn't ring the moment you add it.
    const { ctx, page } = await open({}, at(12));
    await go(page, 'calendar.html');
    await page.click('#calendar-add'); await page.fill('#event-name', 'Breakfast'); await page.fill('#event-date', DAY); await page.fill('#event-time', '08:00'); await page.check('#event-reminder');
    await page.locator('.calendar-event-form button[type=submit]').click(); await pass(page, 60000);
    ok(!(await shown(page)).length, 'adding something that already happened stays quiet', JSON.stringify(await shown(page)));
    await ctx.close();
  }
  { // Settings: the daily reminder in your phone's calendar.
    const { ctx, page } = await open({}, at(12), 'none');
    await go(page, 'settings.html#notifications');
    await page.locator('label[for="reminder-enabled"]').click(); await page.fill('#reminder-time', '18:30'); await page.locator('#reminderForm button[type=submit], #reminderForm button:not([type])').first().click(); await pass(page, 500);
    ok((await data(page)).reminders.enabled === true && /6:30/.test(await page.locator('#reminder-status').innerText()), 'the daily reminder turns on without browser notifications', await page.locator('#reminder-status').innerText());
    await page.click('#reminder-phone'); await pass(page, 300);
    const [file] = await Promise.all([page.waitForEvent('download'), page.locator('dialog[open]').getByRole('button', { name: /calendar file|Apple/i }).click()]);
    const ics = readFileSync(await file.path(), 'utf8');
    ok(/RRULE:FREQ=DAILY/.test(ics) && /T183000/.test(ics) && /BEGIN:VALARM/.test(ics), 'and one tap puts it in your phone’s calendar, every day', ics);
    await ctx.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
