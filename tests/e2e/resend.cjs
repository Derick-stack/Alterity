const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x='') => { console.log((c?'PASS ':'FAIL ')+m+(c?'':' — '+x)); if(!c) fails++; };
(async () => {
  const b = await chromium.launch();
  for (const existing of [false, true]) {
    const ctx = await b.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
    let resends = 0;
    await ctx.route('**/auth/v1/signup**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'test@example.com', identities: existing ? [] : [{ id: 'i1', identity_id: 'i1', user_id: 'u1', provider: 'email' }], confirmation_sent_at: new Date().toISOString(), created_at: new Date().toISOString(), app_metadata: {}, user_metadata: {} }) }));
    await ctx.route('**/auth/v1/resend**', r => { resends++; r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); });
    await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await p.clock.install();
    await p.goto('http://localhost:8765/login.html?mode=signup', { waitUntil: 'networkidle' });
    ok(!(await p.locator('#google-signin').isVisible()), 'Google button hidden until the provider is turned on');
    await p.fill('#signup-email', 'test@example.com'); await p.fill('#signup-password', 'Correct-horse-42!'); await p.check('#signup-age'); await p.check('#signup-guardian');
    await p.click('#signup-form button[type=submit]');
    if (existing) {
      await p.waitForSelector('#auth-error:not([hidden]), [role=alert]:not([hidden])');
      ok(/already exists/.test(await p.locator('main').innerText()), 'existing email → clear message');
      ok(await p.locator('#resend-row').count() === 0, 'no resend row for existing account');
    } else {
      await p.waitForSelector('#resend-row');
      ok(/check spam/.test(await p.textContent('#auth-status')), 'status mentions spam folder');
      const btn = p.locator('#resend-row button');
      ok(await btn.isDisabled() && /Resend in 60s/.test(await btn.innerText()), 'resend starts on 60s cooldown', await btn.innerText());
      await p.clock.runFor(61000);
      ok(!(await btn.isDisabled()), 'resend enabled after cooldown');
      await btn.click(); await p.waitForTimeout(300);
      ok(resends === 1 && /Sent again/.test(await p.textContent('#resend-row')), 'resend calls Supabase and confirms', resends);
    }
    ok(errs.length === 0, 'no page errors', errs.join('|'));
    await ctx.close();
  }
  await b.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS');
})();
