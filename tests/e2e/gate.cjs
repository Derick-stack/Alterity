// First visit: you choose create account / sign in / guest before using the app, then land where you were going.
// People who already chose, are signed in, or have data in this browser go straight in.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
(async () => {
  const browser = await chromium.launch();
  const fresh = await browser.newContext({ serviceWorkers: 'block' });
  const p = await fresh.newPage();
  const errors = [];
  p.on('pageerror', e => { if (!/^Transition was aborted/.test(e.message)) errors.push(e.message); });
  await p.goto(BASE + 'habits.html#list');
  await p.waitForURL(/login\.html/);
  ok(/next=habits\.html/.test(p.url()), 'a first visit goes to the welcome screen first, remembering the page', p.url());
  await p.waitForSelector('.first-choice');
  ok(await p.locator('.first-choice [data-choose]').allTextContents().then(t => t.join('|')) === 'Create an account|Sign in|Continue as guest', 'three clear choices are shown');
  ok(!(await p.locator('.dock').isVisible()), 'the app navigation stays hidden until they choose');
  await p.click('.first-choice [data-choose=signup]');
  ok(await p.locator('#signup-form').isVisible(), 'Create an account opens the sign-up form');
  await p.goto(BASE + 'login.html?next=' + encodeURIComponent('habits.html#list'));
  await p.waitForSelector('.first-choice');
  ok(await p.getAttribute('.first-choice [data-choose=guest]', 'href') === 'habits.html#list', 'guest goes to the page they were opening');
  await p.click('.first-choice [data-choose=guest]');
  await p.waitForURL(/habits\.html/);
  ok(/habits\.html#list$/.test(p.url()), 'Continue as guest lands on the page they were opening', p.url());
  await p.goto(BASE + 'focus.html');
  ok(/focus\.html/.test(p.url()), 'after choosing, pages open directly');
  ok(errors.length === 0, 'no page errors', errors.join(' | '));

  // Privacy and terms stay readable without choosing.
  const other = await browser.newContext({ serviceWorkers: 'block' });
  const q = await other.newPage();
  await q.goto(BASE + 'privacy.html');
  ok(/privacy\.html/.test(q.url()), 'privacy page opens without choosing');
  // Reading it, or looking at the sign-in page, isn't choosing: the app still asks.
  for (const page of ['privacy.html', 'login.html?left=1']) {
    await q.goto(BASE + page); await q.waitForFunction(() => document.documentElement.dataset.ready === 'true'); await q.waitForTimeout(300);
    await q.goto(BASE + 'habits.html'); await q.waitForURL(/login\.html/, { timeout: 5000 }).catch(() => {});
    ok(/next=habits\.html/.test(q.url()), `after ${page}, the first page of the app still asks how you want to use it`, q.url());
  }
  // Someone with data from before the gate existed isn't sent to it.
  await q.evaluate(() => localStorage.setItem('lassitude', '{}'));
  await q.goto(BASE + 'index.html');
  ok(/index\.html/.test(q.url()), 'existing users go straight in');
  // Only pages of this site are accepted as a destination.
  await q.evaluate(() => localStorage.clear());
  await q.goto(BASE + 'login.html?next=' + encodeURIComponent('https://evil.example/x.html'));
  await q.waitForSelector('.first-choice');
  ok(await q.getAttribute('.first-choice [data-choose=guest]', 'href') === 'index.html', 'an outside link as the destination is ignored');
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
