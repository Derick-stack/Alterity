// What Apple's reviewers look for: a yes before anything goes to an AI company, a way to take it back,
// words that can't be shared, and blocking that's saved to the account.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765/';
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ` — ${x}`)); if (!c) fails++; };
const ME = { id: 'aaaaaaaa-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'ada@example.com', user_metadata: { display_name: 'Ada' }, app_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const SAM = 'bbbbbbbb-0000-4000-8000-000000000002';

async function setup(browser, { prayers = [], blockList = true, state = {} } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const sent = []; const calls = [];
  await ctx.addInitScript(({ me, state }) => {
    if (!location.host) return;
    localStorage.setItem('alterity-whats-new', '9999');
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, name: 'Ada', reminders: { enabled: false }, accountSync: { migratedUserId: me.id }, ...state }));
    if (!localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 864000, expires_at: Math.floor(Date.now() / 1000) + 864000, refresh_token: 'r', user: me }));
  }, { me: ME, state });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/functions/v1/nadir-coach', route => { sent.push(JSON.parse(route.request().postData() || '{}')); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: 'Volcanoes erupt when magma rises.' }) }); });
  await ctx.route('**/rest/v1/**', route => {
    const req = route.request(); const table = new URL(req.url()).pathname.replace(/.*\/rest\/v1\//, '');
    calls.push({ method: req.method(), table, body: req.postData() ? JSON.parse(req.postData()) : null });
    if (table === 'blocked_people' && !blockList) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.blocked_people' in the schema cache" }) });
    if (req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(table === 'shared_prayers' ? prayers : []) });
    return route.fulfill({ status: req.method() === 'POST' ? 201 : 204, body: '' });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); });
  return { ctx, page, sent, calls, errors };
}
const say = async (page, text) => { await page.locator('#nadir textarea, #nadir input[type=text]').first().fill(text); await page.locator('#nadir form button[type=submit]').first().click(); };
const chatText = page => page.locator('#nadir').innerText();

(async () => {
  const browser = await chromium.launch();
  const chatReady = page => page.waitForFunction(() => /AI replies on|AI answers are off/.test(document.querySelector('#nadir')?.innerText || ''));

  { // Say no: nothing is sent, it isn't asked again, and one tap turns it on.
    const { ctx, page, sent, errors } = await setup(browser);
    await page.goto(BASE + 'index.html#nadir', { waitUntil: 'networkidle' });
    await chatReady(page);
    ok(await page.locator('dialog[open]').count() === 0, 'opening the chat doesn’t ask yet');
    await say(page, 'add dentist friday at 3');
    await page.waitForSelector('#nadir .nadir-proposal');
    ok(await page.locator('dialog[open]').count() === 0 && sent.length === 0, 'things it does by itself don’t ask or send');
    await say(page, 'why do volcanoes erupt');
    const dialog = page.locator('dialog[open]');
    await dialog.waitFor();
    const words = await dialog.innerText();
    ok(/Groq/.test(words) && /Anthropic/.test(words) && /Never sent/.test(words) && /height and weight/.test(words), 'the question names the companies and what is sent', words);
    ok(sent.length === 0, 'nothing is sent while it asks');
    const box = await dialog.boundingBox();
    ok(box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 844, 'the question fits a phone', JSON.stringify(box));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/consent.png` });
    await dialog.getByRole('button', { name: 'No thanks' }).click();
    await page.waitForSelector('[data-ai-allow]');
    ok(sent.length === 0 && /AI answers are off/.test(await chatText(page)), 'no thanks: nothing is sent and the chat says so');
    ok(!/Sign in/.test(await page.locator('#nadir .nadir-bot').last().innerText()), 'a signed-in person isn’t told to sign in');
    await say(page, 'why is the sky blue');
    await page.waitForTimeout(900);
    ok(await page.locator('dialog[open]').count() === 0 && sent.length === 0, 'it doesn’t ask again on every message');
    await page.locator('[data-ai-allow]').click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Allow AI' }).click();
    await page.waitForFunction(() => /AI replies on/.test(document.querySelector('#nadir').innerText));
    await say(page, 'why do volcanoes erupt');
    await page.waitForFunction(() => /magma rises/.test(document.querySelector('#nadir').innerText));
    ok(sent.length === 1, 'after allowing it, AI answers', String(sent.length));
    // Taking it back in Settings.
    await page.goto(BASE + 'settings.html#chat', { waitUntil: 'networkidle' });
    await page.locator('#ai-allow-row').waitFor();
    ok(await page.locator('#ai-allow').isChecked(), 'Settings shows AI is allowed');
    if (process.env.SHOTS) { await page.locator('#ai-allow-row').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/setting.png` }); }
    await page.evaluate(() => localStorage.setItem('alterity-ai-cards-ok', '1'));
    await page.locator('#ai-allow').click();
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('alterity-ai-ok')).ok === false && !localStorage.getItem('alterity-ai-cards-ok')), 'turning it off covers the study tools too');
    ok(errors.length === 0, 'no page errors (AI question)', errors.join(' | '));
    await ctx.close();
  }

  { // Someone in danger gets help at once, never a question about AI. Another person's yes doesn't count.
    const { ctx, page, sent } = await setup(browser);
    await ctx.addInitScript(() => { if (location.host) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: 'someone-else', ok: true })); });
    await page.goto(BASE + 'index.html#nadir', { waitUntil: 'networkidle' });
    await chatReady(page);
    await say(page, 'i want to kill myself');
    await page.waitForFunction(() => /988/.test([...document.querySelectorAll('#nadir .nadir-bot')].at(-1)?.innerText || ''));
    ok(await page.locator('dialog[open]').count() === 0 && sent.length === 0, 'crisis help comes first, with no question and nothing sent');
    await page.reload({ waitUntil: 'networkidle' });
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(BASE + 'index.html#nadir', { waitUntil: 'networkidle' });
    await page.evaluate(() => import('./js/ai-consent.js').then(m => { window.mine = m.aiChoice('me'); }));
    ok(await page.evaluate(() => window.mine) === null, 'another account’s yes on this device doesn’t count');
    await ctx.close();
  }

  { // The weekly note shows up by itself, so it never sends anything without a yes, or with AI turned off by a parent.
    for (const [choice, noAI, want] of [[null, false, 0], [true, true, 0], [true, false, 1]]) {
      const { ctx, page, sent } = await setup(browser, { state: { appPrefs: { noAI } } });
      await ctx.addInitScript(([user, ok]) => { if (location.host && ok) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user, ok })); }, [ME.id, choice]);
      await page.clock.setFixedTime(new Date('2026-12-28T10:00:00'));
      await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
      await page.evaluate(() => import('./js/weekly-note.js').then(m => m.mountWeeklyNote(new Date('2026-12-28T10:00:00'))));
      await page.waitForTimeout(500);
      const weekly = sent.filter(body => body.task === 'weekly').length;
      ok(want ? weekly >= 1 : weekly === 0, `weekly note: ${choice ? 'allowed' : 'not asked yet'}${noAI ? ', AI off in Family controls' : ''} → ${want ? 'AI writes it' : 'nothing sent'}`, String(weekly));
      await ctx.close();
    }
  }

  const prayers = [{ id: 'p1', owner: SAM, owner_name: 'Sam', group_id: null, body: 'Pray for my grandma', answered: false, created_at: new Date().toISOString() },
    { id: 'p2', owner: 'cccccccc-0000-4000-8000-000000000003', owner_name: 'Lee', group_id: null, body: 'this is bullshit', answered: false, created_at: new Date().toISOString() }];
  for (const blockList of [true, false]) { // with the new database part installed, and before it is
    const { ctx, page, calls, errors } = await setup(browser, { prayers, blockList });
    await page.goto(BASE + 'faith.html#shared-prayers', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
    const card = page.locator('#shared-prayers');
    await card.locator('[data-shared="p1"]').waitFor();
    if (blockList) {
      ok(/Hidden: this has words/.test(await card.locator('[data-shared="p2"]').innerText()), 'a bad word in someone’s request is hidden');
      await card.locator('#shared-body').fill('pray for this sh1t');
      await card.getByRole('button', { name: 'Share request' }).click();
      await page.waitForTimeout(300);
      ok(!calls.some(call => call.method === 'POST' && call.table === 'shared_prayers') && await card.locator('#shared-body').inputValue() === 'pray for this sh1t', 'a request with a bad word isn’t shared, and the text stays to fix');
      await card.locator('#shared-body').fill('Pray for my exam');
      await card.getByRole('button', { name: 'Share request' }).click();
      await page.waitForTimeout(500);
      ok(calls.some(call => call.method === 'POST' && call.table === 'shared_prayers' && call.body.body === 'Pray for my exam'), 'an ordinary request is shared');
    }
    if (process.env.SHOTS && blockList) { await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/shared.png` }); }
    await card.locator('[data-shared="p1"]').getByRole('button', { name: 'Block this person' }).click();
    await page.locator('dialog[open]').getByRole('button', { name: 'Block' }).click();
    await page.waitForFunction(() => !document.querySelector('[data-shared="p1"]'));
    ok(calls.some(call => call.method === 'POST' && call.table === 'blocked_people' && call.body.blocked === SAM), 'blocking is saved to the account');
    ok((blockList ? /each other/ : /on this device/).test(await page.locator('body').innerText()), blockList ? 'and says it works both ways' : 'without the new database part it says “on this device”');
    await page.locator('[data-unhide]').click();
    await card.locator('[data-shared="p1"]').waitFor();
    ok(true, `unblocking brings them back (${blockList ? 'account' : 'device'})`);
    ok(errors.length === 0, 'no page errors (sharing)', errors.join(' | '));
    await ctx.close();
  }

  { // Pages a reviewer reads.
    const { ctx, page } = await setup(browser);
    await page.goto(BASE + 'privacy.html'); const privacy = await page.locator('main').innerText();
    ok(/Nothing is sent to an AI company until you say yes/.test(privacy) && !/never sent are sent/.test(privacy) && /Block this person/.test(privacy), 'privacy page explains the AI question and blocking');
    await page.goto(BASE + 'terms.html'); const terms = await page.locator('main').innerText();
    ok(/no tolerance for abusive people or objectionable content/.test(terms), 'terms say abuse isn’t tolerated');
    await page.goto(BASE + 'login.html'); ok(!/NIV|coming soon/i.test(await page.content()), 'sign-in page: no copyrighted verse, no “coming soon”');
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
