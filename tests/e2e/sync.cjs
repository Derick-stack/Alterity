// Sync between two devices signed in to the same account, against an in-memory stand-in for the
// database: a stale device merges instead of overwriting, and an open page picks up the other
// device's changes when it comes back into view (or the connection returns).
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const db = {};
const writes = [];

function filters(url) {
  return [...url.searchParams].filter(([key]) => !['select', 'on_conflict', 'order', 'limit'].includes(key)).map(([key, value]) => [key, value.replace(/^eq\./, '')]);
}
async function fakeRest(route) {
  const req = route.request();
  const url = new URL(req.url());
  const table = url.pathname.replace(/.*\/rest\/v1\//, '');
  const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
  if (table.startsWith('rpc/')) return json([]);
  db[table] ??= [];
  const match = row => filters(url).every(([key, value]) => String(row[key]) === value);
  if (req.method() === 'GET') return json(db[table].filter(match));
  if (req.method() === 'POST') {
    const rows = [].concat(JSON.parse(req.postData() || '[]'));
    const keys = (url.searchParams.get('on_conflict') || 'user_id').split(',');
    for (const row of rows) {
      const index = db[table].findIndex(existing => keys.every(key => String(existing[key]) === String(row[key])));
      if (index >= 0) db[table][index] = { ...db[table][index], ...row }; else db[table].push(row);
    }
    writes.push(table);
    return route.fulfill({ status: 201, contentType: 'application/json', body: '' });
  }
  if (req.method() === 'DELETE') { db[table] = db[table].filter(row => !match(row)); return route.fulfill({ status: 204, body: '' }); }
  return json([]);
}

async function device(browser, name) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: name === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 } });
  await ctx.addInitScript(me => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: { migratedUserId: me.id } }));
    localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
  }, ME);
  await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', fakeRest);
  await ctx.route('**/functions/v1/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'index.html');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).accountSync?.lastSyncedAt, null, { timeout: 15000 });
  return { ctx, page, errors };
}
const addNote = (page, id, body) => page.evaluate(async ([id, body]) => {
  const { update } = await import('./js/store.js');
  update(state => { state.studyNotes.push({ id, title: id, body, notebook: 'General', createdAt: Date.now(), updatedAt: Date.now() }); });
}, [id, body]);
const localNotes = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes.map(note => note.id).sort());
const cloudNotes = () => (db.settings?.[0]?.data?.studyNotes || []).map(note => note.id).sort();
const waitFor = async (check, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await check()) return true; await new Promise(r => setTimeout(r, 150)); } return false; };

(async () => {
  const browser = await chromium.launch();
  const phone = await device(browser, 'phone');
  const laptop = await device(browser, 'laptop');

  await addNote(laptop.page, 'laptop-note', 'Mitochondria: makes energy');
  ok(await waitFor(() => cloudNotes().includes('laptop-note')), 'a note written on the laptop reaches the cloud', JSON.stringify(cloudNotes()));

  // The phone has been open the whole time and doesn't know about that note. Its next save must not erase it.
  await addNote(phone.page, 'phone-note', 'Nucleus: holds DNA');
  ok(await waitFor(() => cloudNotes().includes('phone-note')), 'the phone’s note reaches the cloud');
  ok(JSON.stringify(cloudNotes()) === JSON.stringify(['laptop-note', 'phone-note']), 'the stale phone merged instead of overwriting the laptop’s note', JSON.stringify(cloudNotes()));
  ok(await waitFor(async () => JSON.stringify(await localNotes(phone.page)) === JSON.stringify(['laptop-note', 'phone-note'])), 'the phone now shows both notes too');

  // The laptop tab comes back into view: it picks up the phone's note and reloads to show it.
  await laptop.page.waitForTimeout(5200);
  const reloaded = laptop.page.waitForEvent('load', { timeout: 10000 }).then(() => true, () => false);
  await laptop.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await reloaded, 'coming back to the tab reloads it with the other device’s changes');
  ok(await waitFor(async () => JSON.stringify(await localNotes(laptop.page)) === JSON.stringify(['laptop-note', 'phone-note'])), 'the laptop now has the phone’s note', JSON.stringify(await localNotes(laptop.page)));

  // Deleting on the laptop removes it from the phone, and a page that's busy gets a Refresh button instead of a reload.
  await laptop.page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).accountSync?.lastSyncedAt, null, { timeout: 15000 });
  await laptop.page.waitForTimeout(500);
  await laptop.page.evaluate(async () => { const { update } = await import('./js/store.js'); update(state => { state.studyNotes = state.studyNotes.filter(note => note.id !== 'phone-note'); }); });
  ok(await waitFor(() => JSON.stringify(cloudNotes()) === JSON.stringify(['laptop-note'])), 'a deletion on the laptop reaches the cloud', JSON.stringify(cloudNotes()));
  await phone.page.evaluate(() => { const box = document.createElement('input'); box.id = 'typing-here'; document.body.append(box); box.focus(); });
  let phoneReloaded = false;
  phone.page.once('load', () => { phoneReloaded = true; });
  await phone.page.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await waitFor(async () => JSON.stringify(await localNotes(phone.page)) === JSON.stringify(['laptop-note'])), 'the phone drops the deleted note', JSON.stringify(await localNotes(phone.page)));
  ok(await waitFor(async () => /changes from your other device/.test(await phone.page.locator('.toast').allTextContents().then(list => list.join(' ')))), 'while typing, the phone offers Refresh instead of reloading');
  ok(!phoneReloaded, 'and does not reload under the person’s fingers');

  ok(!phone.errors.length && !laptop.errors.length, 'no page errors', [...phone.errors, ...laptop.errors].join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
