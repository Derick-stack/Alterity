// Guest data safety and problem reports: the iPhone storage warning, the report dialog, what a
// report contains, and the offline fallback.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = extra => JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, name: 'Ada Lovelace', ...extra });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

(async () => {
  const browser = await chromium.launch();

  // 1. iPhone Safari, not installed, one day of progress: warned right away, pointed to sign in.
  {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
    await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, seed({ habitLogs: { [today()]: { water: { status: 'yes' } } }, xp: 10 }));
    const page = await ctx.newPage();
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const nudge = page.locator('#backup-nudge');
    ok(await nudge.isVisible(), 'iPhone guest with progress sees the storage warning');
    await nudge.locator('summary').click(); // one line until you open it
    ok(/7 days/.test(await nudge.innerText()) && /Home Screen/.test(await nudge.innerText()), 'warning explains the 7-day wipe and the fix', await nudge.innerText());
    ok(await nudge.locator('a').getAttribute('href') === 'login.html', 'warning links to sign in');
    await nudge.getByRole('button', { name: 'Not now' }).click();
    ok(!(await nudge.isVisible()), 'Not now hides it');
    const snooze = Number(await page.evaluate(() => localStorage.getItem('lassitude-backup-snooze')));
    ok(snooze - Date.now() < 4 * 864e5 && snooze - Date.now() > 2 * 864e5, 'iPhone warning comes back after 3 days, not 14');
    await ctx.close();
  }

  // 2. Same iPhone but opened from the Home Screen: no 7-day warning.
  {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
    await ctx.addInitScript(s => { Object.defineProperty(navigator, 'standalone', { value: true }); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, seed({ habitLogs: { [today()]: { water: { status: 'yes' } } }, xp: 10 }));
    const page = await ctx.newPage();
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    ok(!(await page.locator('#backup-nudge').isVisible()), 'installed iPhone app gets no wipe warning');
    await ctx.close();
  }

  // 3. Desktop guest on day one: no nagging yet.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, seed({ habitLogs: { [today()]: { water: { status: 'yes' } } }, xp: 10 }));
    const page = await ctx.newPage();
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    ok(!(await page.locator('#backup-nudge').isVisible()), 'desktop guest is not warned on day one');
    await ctx.close();
  }

  // 4. Reporting a problem as a guest.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
    await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, seed({}));
    const reports = [];
    let online = true;
    await ctx.route('**/rest/v1/problem_reports**', route => { reports.push({ headers: route.request().headers(), body: JSON.parse(route.request().postData()) }); return online ? route.fulfill({ status: 201, body: '' }) : route.abort(); });
    await ctx.route('**/auth/v1/**', r => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.goto(BASE + 'focus.html', { waitUntil: 'networkidle' });
    // An error the report should pick up, with an email and a code that must be scrubbed.
    await page.evaluate(() => setTimeout(() => { throw new Error('Sync broke for ada@example.com code abcdefabcdefabcdefabcdef12'); }));
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Report a problem' }).click();
    const dialog = page.locator('dialog.report-dialog');
    await dialog.waitFor();
    ok(await dialog.isVisible(), 'footer button opens the report dialog');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    ok(reports.length === 0 && await dialog.isVisible(), 'an empty report is not sent');
    await dialog.locator('textarea').fill('The timer stopped when I switched tabs');
    await dialog.getByRole('button', { name: 'Send report' }).click();
    await page.waitForTimeout(500);
    const sent = reports[0]?.body;
    ok(sent?.message === 'The timer stopped when I switched tabs' && sent.page === 'focus.html', 'report has the message and page', JSON.stringify(sent));
    ok(sent?.details?.errors?.length === 1 && /\[email\]/.test(sent.details.errors[0].message) && /\[id\]/.test(sent.details.errors[0].message), 'recent error included and scrubbed', JSON.stringify(sent?.details?.errors));
    const raw = JSON.stringify(sent);
    ok(!/Ada|ada@|Lovelace|abcdefabcdef/.test(raw), 'no name, email or codes in the report', raw);
    ok(sent?.details?.signedIn === false, 'report says the person is a guest');
    ok(/Thanks/.test(await page.locator('#toast-region').innerText()) && !(await dialog.isVisible()), 'thanks shown and dialog closed');

    online = false;
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await page.locator('dialog.report-dialog textarea').fill('Second problem');
    await page.locator('dialog.report-dialog').getByRole('button', { name: 'Send report' }).click();
    await page.waitForTimeout(500);
    ok(/copied/.test(await page.locator('dialog.report-dialog').innerText()), 'failed send offers the copied report');
    ok(/Second problem/.test(await page.evaluate(() => navigator.clipboard.readText())), 'clipboard holds the report');
    ok(errors.length === 1, 'no page errors besides the planted one', errors.join('|'));
    await ctx.close();
  }

  // 5. AI flashcards ask once before a note goes to an AI company; cancelling sends nothing.
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotes: [{ id: 'n1', title: 'Cells', body: 'Mitochondria: powerhouse of the cell', notebook: 'General', createdAt: 1, updatedAt: 1 }] })); });
    let sent = 0;
    await ctx.route('**/functions/v1/nadir-coach', route => { sent++; return route.fulfill({ status: 200, contentType: 'application/json', body: '{"cards":[]}' }); });
    const page = await ctx.newPage();
    await page.goto(BASE + 'focus.html#notes', { waitUntil: 'networkidle' });
    await page.locator('text=Cells').first().click();
    await page.evaluate(() => document.querySelectorAll('details.card-panel').forEach(d => { d.open = true; }));
    await page.getByRole('button', { name: /Improve with AI/ }).click();
    const dialog = page.locator('dialog[open]');
    ok(/Groq or, if Groq is unavailable, Anthropic/.test(await dialog.innerText()) && !/Google/.test(await dialog.innerText()) && /not prayers/.test(await dialog.innerText()), 'AI flashcards name the AI companies first');
    await dialog.getByRole('button', { name: 'No thanks' }).click();
    await page.waitForTimeout(300);
    ok(sent === 0 && await page.evaluate(() => localStorage.getItem('alterity-ai-cards-ok')) === null, 'cancelling sends nothing and asks again next time');
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
