// Small groups and shared prayer requests with Supabase mocked: the group count, invites, joining
// by code, sharing a request, tapping Praying and marking a request answered.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: { display_name: 'Ada' }, app_metadata: { provider: 'email' } };
const SAM = '00000000-0000-4000-8000-0000000000a1';
const G1 = '11111111-1111-4111-8111-111111111111';

async function setup(browser, { signedIn = true, memberships = [], groups = [], members = [], prayers = [], support = [], peek = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
  const calls = [];
  await ctx.addInitScript(({ me, signedIn }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, name: 'Ada', accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 'test-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me }));
  }, { me: ME, signedIn });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.replace(/.*\/rest\/v1\//, '');
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    calls.push({ method: req.method(), table, url: url.search, body });
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (table === 'rpc/group_today') return json([{ members: 3, finished: 2 }]);
    if (table === 'rpc/peek_group') return json(peek ? [peek] : []);
    if (table === 'rpc/join_group' || table === 'rpc/create_group') return json(G1);
    if (req.method() === 'GET' && table === 'group_members') return json(url.search.includes('user_id=eq') ? memberships : members);
    if (req.method() === 'GET' && table === 'groups') return json(groups);
    if (req.method() === 'GET' && table === 'shared_prayers') return json(prayers);
    if (req.method() === 'GET' && table === 'prayer_support') return json(support);
    if (req.method() === 'GET') return json([]);
    if (req.method() === 'DELETE' || req.method() === 'PATCH') return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 201, body: '' });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, calls, errors };
}

(async () => {
  const browser = await chromium.launch();
  const group = { id: G1, name: 'Friday youth group', join_code: '4F7A21C9' };
  const members = [{ group_id: G1, user_id: ME.id, display_name: 'Ada', role: 'leader' }, { group_id: G1, user_id: SAM, display_name: 'Sam', role: 'member' }, { group_id: G1, user_id: 'x', display_name: 'Lee', role: 'member' }];

  // 1. Leader view: count, names, invite link, no per-person scores.
  {
    const { ctx, page, calls, errors } = await setup(browser, { memberships: [{ group_id: G1, role: 'leader' }], groups: [group], members });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('#groups [data-group]');
    const card = page.locator('#groups');
    ok(/2 of 3 finished their Daily Three today/.test(await card.innerText()), 'group shows a count of who finished', await card.innerText());
    ok(/Ada · Sam · Lee/.test(await card.innerText()), 'members are listed by display name');
    ok(!/\d\/3/.test(await card.locator('[data-group]').innerText()), 'no one’s individual score is shown');
    ok(/Leader/i.test(await card.innerText()) && await card.getByRole('button', { name: 'End group' }).isVisible(), 'leader sees leader controls');
    ok(calls.some(call => call.table === 'daily_status' && call.method === 'POST'), 'today’s score is published for the group count');
    await card.getByRole('button', { name: 'Invite' }).click();
    const link = await page.locator('#share-link').inputValue();
    ok(/index\.html\?group=4F7A21C9$/.test(link), 'invite link carries the group code', link);
    await page.getByRole('button', { name: 'Copy link' }).click();
    ok(await page.evaluate(() => navigator.clipboard.readText()) === link, 'Copy link copies it');
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    ok(errors.length === 0, 'no page errors (leader)', errors.join(' | '));
    await ctx.close();
  }

  // 2. Opening an invite link: confirm, then join_group is called with the code.
  {
    const { ctx, page, calls, errors } = await setup(browser, { peek: { name: 'Friday youth group', members: 5, status: 'ok' } });
    await page.goto(BASE + 'index.html?group=4f7a21c9', { waitUntil: 'networkidle' });
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    ok(/Join Friday youth group\?/.test(await dialog.innerText()) && /5 people/.test(await dialog.innerText()), 'invite asks before joining', await dialog.innerText());
    ok(!page.url().includes('group='), 'code is removed from the address bar');
    await dialog.getByRole('button', { name: 'Join group' }).click();
    await page.waitForTimeout(300);
    const join = calls.find(call => call.table === 'rpc/join_group');
    ok(join?.body?.p_code === '4F7A21C9' && join.body.p_display === 'Ada', 'join_group called with the code and name', JSON.stringify(join));
    ok(errors.length === 0, 'no page errors (join)', errors.join(' | '));
    await ctx.close();
  }

  // 3. Guest: asked to sign in, nothing loaded from the server.
  {
    const { ctx, page, calls } = await setup(browser, { signedIn: false });
    await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    ok(await page.locator('#groups').isHidden(), 'guest without an invite sees no empty groups card');
    await page.evaluate(() => { document.querySelector('#more-today').open = true; });
    ok(/Partners and groups/.test(await page.locator('#partners').innerText()), 'guest sees one short pointer to partners and groups');
    await page.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
    ok(/Sign in to share/.test(await page.locator('#shared-prayers').innerText()), 'guest sees a sign-in prompt for shared requests');
    ok(!calls.length, 'guests make no account requests', JSON.stringify(calls.map(call => call.table)));
    await ctx.close();
  }

  // 4. Shared prayer requests on Faith: share to a group, tap Praying, mark your own answered.
  {
    const prayers = [
      { id: 'p1', owner: SAM, owner_name: 'Sam', group_id: G1, body: 'My exam on Friday', answered: false, created_at: new Date().toISOString() },
      { id: 'p2', owner: ME.id, owner_name: 'Ada', group_id: null, body: 'Grandma’s surgery', answered: false, created_at: new Date(Date.now() - 864e5).toISOString() }
    ];
    const support = [{ prayer_id: 'p2', user_id: SAM }];
    const { ctx, page, calls, errors } = await setup(browser, { memberships: [{ group_id: G1 }], groups: [group], prayers, support });
    await page.goto(BASE + 'faith.html', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-shared="p1"]');
    const card = page.locator('#shared-prayers');
    ok(/Sam · Friday youth group · today/.test(await card.locator('[data-shared="p1"]').innerText()), 'group request shows who and where');
    ok(/You · Partners · yesterday/.test(await card.locator('[data-shared="p2"]').innerText()) && /1 praying/.test(await card.locator('[data-shared="p2"]').innerText()), 'own partner request shows how many are praying');
    await card.locator('[data-shared="p1"]').getByRole('button', { name: /Praying/ }).click();
    await page.waitForTimeout(200);
    ok(calls.some(call => call.method === 'POST' && call.table.startsWith('prayer_support') && call.body.prayer_id === 'p1'), 'Praying tap is saved');
    await card.getByLabel('Request', { exact: true }).fill('Wisdom for college choices');
    await card.getByLabel('Share with').selectOption(G1);
    await card.getByRole('button', { name: 'Share request' }).click();
    await page.waitForTimeout(200);
    const shared = calls.find(call => call.method === 'POST' && call.table.startsWith('shared_prayers'));
    ok(shared?.body?.body === 'Wisdom for college choices' && shared.body.group_id === G1 && shared.body.owner === ME.id, 'request is shared with the chosen group', JSON.stringify(shared));
    await card.locator('[data-shared="p2"]').getByRole('button', { name: 'Mark answered' }).click();
    await page.waitForTimeout(200);
    const answered = calls.find(call => call.method === 'PATCH' && call.table.startsWith('shared_prayers'));
    ok(answered?.body?.answered === true && /id=eq.p2/.test(answered.url), 'owner marks a request answered', JSON.stringify(answered));
    ok(await card.locator('[data-shared="p2"]').getByRole('button', { name: /Praying/ }).count() === 0, 'no Praying button on your own request');
    ok(errors.length === 0, 'no page errors (shared prayers)', errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
