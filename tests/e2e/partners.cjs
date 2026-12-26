// Accountability partners with Supabase mocked: rows render, cheers send, status publishes,
// invites create and accept, partners can be removed, and guests are asked to sign in.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const key = (offset = 0) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: { display_name: 'Ada' }, app_metadata: { provider: 'email' } };
const SAM = '00000000-0000-4000-8000-0000000000a1';
const LEE = '00000000-0000-4000-8000-0000000000b2';

async function setup(browser, { signedIn = true, partners = [], status = [], cheers = [], peek = { inviter_name: 'Sam', status: 'ok' } } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const calls = [];
  await ctx.addInitScript(({ me, signedIn }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 'test-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
  }, { me: ME, signedIn });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/functions/v1/notify-cheer', route => { calls.push({ method: 'POST', table: 'fn/notify-cheer', body: JSON.parse(route.request().postData() || '{}') }); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"sent":1}' }); });
  await ctx.route('**/rest/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.replace(/.*\/rest\/v1\//, '');
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    calls.push({ method: req.method(), table, url: url.search, body });
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (table === 'rpc/create_partner_invite') return json('abc123def456');
    if (table === 'rpc/peek_partner_invite') return json([peek]);
    if (table === 'rpc/accept_partner_invite') return json('11111111-1111-4111-8111-111111111111');
    if (req.method() === 'GET' && table === 'partnerships') return json(partners);
    if (req.method() === 'GET' && table === 'daily_status') return json(status);
    if (req.method() === 'GET' && table === 'cheers') return json(cheers);
    if (req.method() === 'GET') return json([]);
    if (req.method() === 'DELETE') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 201, body: '' });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, calls, errors };
}

(async () => {
  const browser = await chromium.launch();

  // 1. Two partners: scores, streak-free row, nudge, received cheer, sending a cheer, publishing, inviting, removing.
  {
    const partners = [
      { id: 'link-1', user_a: ME.id, user_b: SAM, name_a: 'Ada', name_b: 'Sam' },
      { id: 'link-2', user_a: LEE, user_b: ME.id, name_a: 'Lee', name_b: 'Ada' }
    ];
    const status = [
      { user_id: SAM, day: key(0), done_count: 2 }, { user_id: SAM, day: key(-1), done_count: 3 },
      { user_id: LEE, day: key(-3), done_count: 1 }
    ];
    const cheers = [{ from_user: SAM, to_user: ME.id, kind: 'pray', day: key(0) }, { from_user: ME.id, to_user: LEE, kind: 'proud', day: key(0) }];
    const { ctx, page, calls, errors } = await setup(browser, { partners, status, cheers });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('#partners [data-partner]');
    const card = page.locator('#partners');
    ok(await card.isVisible(), 'Partners card shows when signed in');
    const sam = card.locator(`[data-partner="${SAM}"]`);
    const lee = card.locator(`[data-partner="${LEE}"]`);
    ok(/Sam/.test(await sam.innerText()) && /2\/3 today/.test(await sam.innerText()), 'Sam row shows name and 2/3', await sam.innerText());
    ok(/Lee/.test(await lee.innerText()) && /0\/3 today/.test(await lee.innerText()), 'Lee row (I am user_b) shows the right name', await lee.innerText());
    ok(/Last check-in 3 days ago/.test(await lee.innerText()), 'quiet partner gets an encouragement prompt', await lee.innerText());
    ok(!/Last check-in/.test(await sam.innerText()), 'active partner has no prompt');
    ok(/Sam is praying for you/.test(await card.innerText()), 'received cheer is shown');
    ok(await lee.locator('button.cheer[aria-pressed=true]').count() === 1, 'cheer already sent today is marked sent');
    const published = calls.filter(c => c.method === 'POST' && c.table === 'daily_status');
    ok(published.length >= 1 && published[0].body.user_id === ME.id && published[0].body.day === key(0) && published[0].body.done_count === 0, 'publishes my score for today', JSON.stringify(published[0]?.body));
    ok(published.every(c => Object.keys(c.body).sort().join() === 'day,done_areas,done_count,updated_at,user_id'), 'publishes only score fields', JSON.stringify(published[0]?.body));

    await sam.locator('button.cheer', { hasText: '💪' }).click();
    await page.waitForTimeout(300);
    const sent = calls.find(c => c.method === 'POST' && c.table === 'cheers');
    ok(sent && sent.body.to_user === SAM && sent.body.kind === 'keep' && sent.body.from_user === ME.id, 'cheer is sent to Sam', JSON.stringify(sent?.body));
    ok(await sam.locator('button.cheer', { hasText: '💪' }).isDisabled(), 'sent cheer button is disabled');
    const notify = calls.find(c => c.table === 'fn/notify-cheer');
    ok(notify && notify.body.to === SAM && notify.body.kind === 'keep' && notify.body.day === key(0), 'asks the server to notify Sam', JSON.stringify(notify?.body));

    await page.locator('#today .today-check:not([disabled])').first().click();
    await page.waitForTimeout(1300);
    const after = calls.filter(c => c.method === 'POST' && c.table === 'daily_status').at(-1);
    ok(after.body.done_count === 1 && after.body.done_areas.length === 1, 'checking one off republishes 1/3', JSON.stringify(after.body));

    ok(!/null/.test(await card.innerText()), 'no stray "null" on the card');
    await card.getByRole('button', { name: 'Invite another partner' }).click();
    const inviteDialog = page.locator('dialog.invite-dialog');
    await inviteDialog.waitFor();
    ok(/index\.html\?partner=abc123def456$/.test(await inviteDialog.locator('input').inputValue()), 'invite window shows the link');
    ok(await inviteDialog.getByRole('button', { name: /Share/ }).count() === 0, 'no system share button on desktop');
    await inviteDialog.getByRole('button', { name: 'Copy link' }).click();
    await page.waitForTimeout(300);
    ok(/Copied/.test(await inviteDialog.innerText()), 'copy confirms');
    await inviteDialog.getByRole('button', { name: 'Done' }).click();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    ok(/index\.html\?partner=abc123def456$/.test(clip), 'invite link copied', clip);
    const rpc = calls.find(c => c.table === 'rpc/create_partner_invite');
    ok(rpc?.body?.p_name === 'Ada', 'invite carries my display name only', JSON.stringify(rpc?.body));

    await lee.getByRole('button', { name: 'Remove' }).click();
    await page.getByRole('button', { name: 'Remove partner' }).click();
    await page.waitForTimeout(400);
    const removed = calls.find(c => c.method === 'DELETE' && c.table === 'partnerships');
    ok(removed && /id=eq\.link-2/.test(removed.url), 'remove deletes that partnership', removed?.url);

    const fn = await page.evaluate(async ({ today, y1, y2, y3 }) => {
      const m = await import('/js/partners.js');
      const mine = { [today]: 1, [y1]: 3, [y2]: 3, [y3]: 3 };
      return {
        streak: m.sharedStreak(k => mine[k] || 0, { [today]: 3, [y1]: 3, [y2]: 3, [y3]: 2 }),
        both: m.sharedStreak(k => ({ ...mine, [today]: 3 })[k] || 0, { [today]: 3, [y1]: 3, [y2]: 3 }),
        none: m.sharedStreak(() => 3, {}),
        since: m.daysSinceCheckIn({ [y2]: 1, [y1]: 0 }), never: m.daysSinceCheckIn({ [y1]: 0 })
      };
    }, { today: key(0), y1: key(-1), y2: key(-2), y3: key(-3) });
    ok(fn.streak === 2, 'shared streak counts back from yesterday while today is open', fn.streak);
    ok(fn.both === 3, 'shared streak includes today once both finish', fn.both);
    ok(fn.none === 0 && fn.since === 2 && fn.never === null, 'streak and check-in helpers', JSON.stringify(fn));
    ok(errors.length === 0, 'no page errors (partners)', errors.join('|'));
    await ctx.close();
  }

  // 1b. Share button: shown on a phone, hidden on a Windows touchscreen laptop.
  for (const [label, options, expected] of [
    ['Android phone', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36', hasTouch: true, isMobile: true, viewport: { width: 412, height: 900 } }, 1],
    ['Windows touchscreen', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', hasTouch: true }, 0]
  ]) {
    const ctx = await browser.newContext({ ...options, serviceWorkers: 'block' });
    await ctx.addInitScript(me => {
      localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, accountSync: { migratedUserId: me.id } }));
      localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
      if (!navigator.share) navigator.share = () => Promise.resolve();
      const real = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(pointer: coarse)' ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} } : real(query);
    }, ME);
    await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
    await ctx.route('**/rest/v1/**', route => {
      const table = new URL(route.request().url()).pathname.replace(/.*\/rest\/v1\//, '');
      if (table === 'rpc/create_partner_invite') return route.fulfill({ status: 200, contentType: 'application/json', body: '"abc123def456"' });
      return route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }) : route.fulfill({ status: 201, body: '' });
    });
    const page = await ctx.newPage();
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.locator('#partners').getByRole('button', { name: 'Invite a partner' }).click();
    await page.locator('dialog.invite-dialog').waitFor();
    ok(await page.locator('dialog.invite-dialog').getByRole('button', { name: /Share/ }).count() === expected, `${label}: Share button ${expected ? 'shown' : 'hidden'}`);
    await ctx.close();
  }

  // 2. Accepting an invite link while signed in.
  {
    const { ctx, page, calls, errors } = await setup(browser);
    await page.goto(BASE + 'index.html?partner=abc123def456', { waitUntil: 'networkidle' });
    await page.waitForSelector('dialog[open]');
    ok(!/partner=/.test(page.url()), 'invite code removed from the address bar', page.url());
    ok(/Partner up with Sam/.test(await page.locator('dialog[open]').innerText()), 'asks before accepting');
    ok(/Nothing else in your account is shared/.test(await page.locator('dialog[open]').innerText()), 'says what is shared');
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.waitForTimeout(500);
    const accept = calls.find(c => c.table === 'rpc/accept_partner_invite');
    ok(accept?.body?.p_code === 'abc123def456' && accept.body.p_name === 'Ada', 'accept sends the code and my name', JSON.stringify(accept?.body));
    ok(/now partners/.test(await page.locator('#toast-region').innerText()), 'confirms the new partnership');
    ok(await page.evaluate(() => localStorage.getItem('alterity-partner-invite')) === null, 'pending code cleared');
    ok(errors.length === 0, 'no page errors (accept)', errors.join('|'));
    await ctx.close();
  }

  // 3. Own invite link: refused politely, nothing accepted.
  {
    const { ctx, page, calls } = await setup(browser, { peek: { inviter_name: 'Ada', status: 'own' } });
    await page.goto(BASE + 'index.html?partner=abc123def456', { waitUntil: 'networkidle' });
    await page.locator('.toast', { hasText: 'your own invite' }).waitFor({ timeout: 8000 }).catch(() => {}); // the page may load itself once more first
    ok(/your own invite/.test(await page.locator('#toast-region').innerText()), 'own invite explained');
    ok(!calls.some(c => c.table === 'rpc/accept_partner_invite'), 'own invite is not accepted');
    await ctx.close();
  }

  // 4. Guest opens an invite link: kept for later, asked to sign in, no partner calls made.
  {
    const { ctx, page, calls, errors } = await setup(browser, { signedIn: false });
    await page.goto(BASE + 'index.html?partner=abc123def456', { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const text = await page.locator('#partners').innerText();
    ok(/invited you/.test(text) && await page.locator('#partners a[href="login.html"]').innerText() === 'Sign in to accept', 'guest asked to sign in to accept', text);
    ok(await page.evaluate(() => localStorage.getItem('alterity-partner-invite')) === 'abc123def456', 'code saved until sign-in');
    ok(!calls.some(c => /partner|daily_status|cheers/.test(c.table)), 'guest makes no partner requests');
    ok(errors.length === 0, 'no page errors (guest)', errors.join('|'));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
