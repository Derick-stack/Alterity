// Signing in on a device that already has guest data (like a new iPhone home-screen app): the person
// chooses combine or "use my account only"; saying no to both signs out instead of staying signed in
// without syncing. The account chip shows sync status, a failed sync retries by itself, and a signed-out
// home-screen app explains that it is separate from the browser.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const cloud = require('../fake-database.cjs')();
const cloudWith = notes => { cloud.db = { settings: [{ user_id: ME.id, data: { studyNotes: notes, onboarding: { completed: true, skipped: true, startedAt: 1 } } }] }; };
const note = id => ({ id, title: id, body: 'x', notebook: 'General', createdAt: 1, updatedAt: 1 });
const waitFor = async (check, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await (async () => check())().catch(error => { if (/context was destroyed|navigation/i.test(error.message)) return false; throw error; })) return true; await new Promise(r => setTimeout(r, 150)); } return false; };

async function device(browser, { signedIn = true, linked = true, guestNotes = [], standalone = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(([me, signedIn, linked, guestNotes, standalone]) => {
    if (standalone) Object.defineProperty(navigator, 'standalone', { value: true });
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotes: guestNotes, accountSync: linked ? { migratedUserId: me.id } : {} }));
    if (signedIn && !localStorage.getItem('was-signed-in')) { localStorage.setItem('was-signed-in', '1'); localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); }
  }, [ME, signedIn, linked, guestNotes, standalone]);
  await ctx.route('**/auth/v1/**', route => route.fulfill({ status: route.request().url().includes('logout') ? 204 : 200, contentType: 'application/json', body: route.request().url().includes('logout') ? '' : JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', cloud.rest);
  await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'index.html');
  return { ctx, page, errors };
}
// The page may load itself again at any moment to show what arrived: a question asked right then is asked once more.
const steady = async ask => { for (let tries = 0; ; tries += 1) { try { return await ask(); } catch (error) { if (tries >= 6 || !/context was destroyed|navigation/i.test(error.message)) throw error; await new Promise(done => setTimeout(done, 300)); } } };
const localNotes = page => steady(() => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes.map(item => item.id).sort().join(',')));
const dot = page => page.locator('.account-chip .sync-dot').getAttribute('data-sync').catch(() => null);
const allErrors = [];

(async () => {
  const browser = await chromium.launch();

  // 1. A normal signed-in device: the chip turns green and says when it synced.
  cloudWith([note('laptop-note')]);
  {
    const d = await device(browser);
    ok(await waitFor(async () => await dot(d.page) === 'ok'), 'signed in: the account chip shows synced', String(await dot(d.page)));
    ok(await waitFor(async () => /Synced/.test(await d.page.locator('.account-chip').getAttribute('title'))), 'and says so on hover / to screen readers');
    // Opening the next page never flashes “Sign in” at someone who's signed in.
    await d.page.addInitScript(() => { window.asked = 0; new MutationObserver(() => { if (document.querySelector('.auth-link')) window.asked += 1; }).observe(document, { childList: true, subtree: true }); });
    await d.page.goto(BASE + 'habits.html'); await d.page.locator('.account-chip').waitFor();
    ok(await d.page.evaluate(() => window.asked) === 0, 'and the next page never shows “Sign in” first', String(await d.page.evaluate(() => window.asked)));
    await d.page.goto(BASE + 'account.html');
    ok(await waitFor(async () => /last synced/.test(await d.page.locator('#sync-line').textContent())), 'Account page: “This device last synced …”', await d.page.locator('#sync-line').textContent());
    allErrors.push(...d.errors); await d.ctx.close();
  }

  // 1b. What the person called out: the workout schedule and settings come across, plus the planner answers and tomorrow's plan.
  cloudWith([]);
  cloud.db.settings[0].data = { ...cloud.db.settings[0].data, workoutPrefs: { warmUp: false, setRest: 75, exerciseRest: 150 }, buildProfile: { build: 'lean', age: '16-17' }, tomorrowPlan: { date: '2099-01-01', text: 'Leg day' } };
  cloud.db.workouts = [{ user_id: ME.id, routine_id: 'r-mon', title: 'Monday: Back + Biceps', schedule_days: [1], data: { id: 'r-mon', title: 'Monday: Back + Biceps', days: [1], active: true, exercises: [{ id: 'custom-row', name: 'One-arm dumbbell rows', sets: 4, reps: 12, unit: 'reps', weight: 20, rest: 90, notes: '' }] } }];
  {
    const d = await device(browser, { linked: false });
    await waitFor(async () => await dot(d.page) === 'ok');
    const got = await steady(() => d.page.evaluate(() => JSON.parse(localStorage.getItem('lassitude'))));
    ok(got.workoutRoutines.some(routine => routine.id === 'r-mon' && routine.exercises[0].weight === 20), 'the workout schedule comes across', JSON.stringify(got.workoutRoutines.map(routine => routine.id)));
    ok(got.workoutPrefs.setRest === 75 && got.workoutPrefs.exerciseRest === 150, 'workout settings come across');
    ok(got.buildProfile.build === 'lean' && got.tomorrowPlan.text === 'Leg day', 'planner answers and tomorrow’s plan come across', JSON.stringify([got.buildProfile, got.tomorrowPlan]));
    allErrors.push(...d.errors); await d.ctx.close();
  }
  cloud.db.workouts = [];

  // 2. A new device with its own guest data: "Use my account only" loads the account and drops the guest data.
  cloudWith([note('laptop-note')]);
  {
    const d = await device(browser, { linked: false, guestNotes: [note('phone-guest')] });
    const dialog = d.page.locator('dialog[open]');
    await dialog.waitFor();
    ok(/own data/.test(await dialog.textContent()), 'asks what to do with this device’s data');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await d.page.locator('dialog[open]', { hasText: 'Use your account only' }).getByRole('button', { name: 'Use my account only' }).click();
    ok(await waitFor(async () => await localNotes(d.page) === 'laptop-note'), 'use my account only: this device now shows the account', await localNotes(d.page));
    ok(await waitFor(async () => await dot(d.page) === 'ok'), 'and is syncing');
    ok(!(cloud.db.settings[0].data.studyNotes || []).some(item => item.id === 'phone-guest'), 'the guest note was not copied to the account');
    allErrors.push(...d.errors); await d.ctx.close();
  }

  // 3. Combine: both sets end up in the account.
  cloudWith([note('laptop-note')]);
  {
    const d = await device(browser, { linked: false, guestNotes: [note('phone-guest')] });
    await d.page.locator('dialog[open]').getByRole('button', { name: 'Combine with my account' }).click();
    ok(await waitFor(() => (cloud.db.settings[0].data.studyNotes || []).map(item => item.id).sort().join(',') === 'laptop-note,phone-guest'), 'combine: the account gets both', JSON.stringify(cloud.db.settings[0].data.studyNotes?.map(item => item.id)));
    ok(await waitFor(async () => await localNotes(d.page) === 'laptop-note,phone-guest'), 'and this device shows both');
    allErrors.push(...d.errors); await d.ctx.close();
  }

  // 4. No to both: signed out, never "signed in but not syncing".
  cloudWith([note('laptop-note')]);
  {
    const d = await device(browser, { linked: false, guestNotes: [note('phone-guest')] });
    await d.page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
    await d.page.locator('dialog[open]', { hasText: 'Use your account only' }).getByRole('button', { name: 'Cancel' }).click();
    ok(await waitFor(async () => await d.page.locator('#auth-controls a', { hasText: 'Sign in' }).count() === 1), 'declining both signs out instead of staying signed in without syncing');
    ok(await localNotes(d.page) === 'phone-guest', 'the guest data stays on the device');
    ok(/stays a guest/.test((await d.page.locator('.toast').allTextContents()).join(' ')), 'and says so');
    allErrors.push(...d.errors); await d.ctx.close();
  }

  // 5. A failed sync shows red, then retries by itself.
  cloudWith([]);
  {
    const d = await device(browser);
    await waitFor(async () => await dot(d.page) === 'ok');
    cloud.failWrites = true;
    await d.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.studyNotes.push({ id: 'offline-note', title: 'o', body: 'x', notebook: 'General', createdAt: 1, updatedAt: 1 }); }); });
    ok(await waitFor(async () => await dot(d.page) === 'error'), 'a failed sync turns the dot red', String(await dot(d.page)));
    ok(/keep trying/.test((await d.page.locator('.toast').allTextContents()).join(' ')), 'and says it will keep trying');
    cloud.failWrites = false;
    ok(await waitFor(() => (cloud.db.settings?.[0]?.data?.studyNotes || []).some(item => item.id === 'offline-note'), 25000), 'it retries by itself and the note reaches the cloud');
    ok(await waitFor(async () => await dot(d.page) === 'ok'), 'and the dot goes back to green');
    allErrors.push(...d.errors); await d.ctx.close();
  }

  // 6. A signed-out home-screen app explains why it isn't synced; a signed-in one doesn't.
  {
    const d = await device(browser, { signedIn: false, linked: false, standalone: true });
    const notice = d.page.locator('.standalone-signin');
    ok(await waitFor(async () => await notice.count() === 1), 'signed-out home-screen app shows the sign-in notice');
    ok(/separate from your browser/.test(await notice.textContent()), 'explaining it is separate from the browser');
    await notice.locator('.x').click();
    await d.page.reload();
    await d.page.waitForTimeout(800);
    ok(await notice.count() === 0, 'dismissing it sticks');
    allErrors.push(...d.errors); await d.ctx.close();
    const s = await device(browser, { standalone: true });
    await waitFor(async () => await dot(s.page) === 'ok');
    ok(await s.page.locator('.standalone-signin').count() === 0, 'a signed-in home-screen app shows no notice');
    const browserTab = await device(browser, { signedIn: false, linked: false });
    await browserTab.page.waitForTimeout(800);
    ok(await browserTab.page.locator('.standalone-signin').count() === 0, 'and a normal browser tab never does');
    allErrors.push(...s.errors, ...browserTab.errors); await s.ctx.close(); await browserTab.ctx.close();
  }

  ok(!allErrors.length, 'no page errors', allErrors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
