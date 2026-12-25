// The service worker's side of push: a reminder shows as a notification with its own tag, and is noted so the
// open app doesn't repeat it; the daily one and a partner's cheer keep theirs. A real push message, sent through Chrome.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).slice(0, 400))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  // Playwright's small headless browser can't show notifications; the full one it installs beside it can.
  const browser = await chromium.launch({ channel: 'chromium' }).catch(() => chromium.launch());
  const ctx = await browser.newContext({ permissions: ['notifications'] });
  await ctx.addInitScript(() => { if (!location.host) return; localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  const page = await ctx.newPage();
  const client = await ctx.newCDPSession(page);
  const ids = new Set(); client.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations.forEach(item => { if (!item.isDeleted) ids.add(item.registrationId); }));
  await client.send('ServiceWorker.enable');
  await page.goto(BASE + 'habits.html');
  const ready = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(resolve => setTimeout(() => resolve(false), 30000))]));
  ok(ready, 'the app installs for offline use');
  if (!ready) { await browser.close(); process.exit(1); }
  // Without that, what the worker notes down is still checked, and the rest is said to be skipped, not passed.
  const shows = await page.evaluate(async () => { const worker = await navigator.serviceWorker.ready; await worker.showNotification('Test', { tag: 'probe' }).catch(() => {}); const found = await worker.getNotifications({ tag: 'probe' }); found.forEach(item => item.close()); return found.length === 1; });
  const seen = (check, label, extra) => { if (shows) ok(check, label, extra); else console.log(`SKIP ${label} (this browser can’t show notifications)`); };
  const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const send = async message => { await client.send('ServiceWorker.deliverPushMessage', { origin: BASE.slice(0, -1), registrationId: [...ids][0], data: JSON.stringify(message) }); await page.waitForTimeout(500); };
  const showing = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(item => ({ title: item.title, body: item.body, tag: item.tag })).filter(item => item.tag !== 'probe'));
  const noted = tag => page.evaluate(async tag => Boolean(await (await caches.open('alterity-pushed')).match(`pushed/${encodeURIComponent(tag)}`)), tag);
  await page.evaluate(() => caches.open('alterity-pushed').then(cache => cache.put('pushed/event-old-2020-01-01', new Response('1'))));
  const tag = `event-a?b#c@x-${today}`; // imported events can have odd ids
  await send({ title: 'Chem study group', body: 'Reminder · 4:00 PM', url: 'calendar.html', tag });
  let list = await showing();
  seen(list.length === 1 && list[0].title === 'Chem study group' && list[0].tag === tag, 'an event reminder shows, with its own tag', JSON.stringify(list));
  ok(await noted(tag), 'and it’s noted, so the open app won’t repeat it');
  ok(!(await noted('event-old-2020-01-01')), 'old notes are cleared');
  await send({ title: 'Chem study group', body: 'Reminder · 4:00 PM', url: 'calendar.html', tag });
  seen((await showing()).length === 1, 'the same one twice is still one notification');
  await send({ title: 'Alterity', body: 'Your Daily Three: faith.', url: 'index.html' });
  list = await showing();
  seen(list.length === 2 && list.some(item => item.tag === 'daily-reminder'), 'the daily reminder sits next to it', JSON.stringify(list));
  ok(await noted(`daily-${today}`), 'and is noted too');
  await send({ title: 'Ana cheered you on', body: '🎉', tag: 'cheer' }); await send({ title: 'Ben cheered you on', body: '💪', tag: 'cheer' });
  seen((await showing()).filter(item => /cheered/.test(item.title)).length === 2, 'cheers each show');
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
