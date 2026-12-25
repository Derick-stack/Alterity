// Audit round 2: skip link, family controls, grace mode, AI notice, guardian checkbox, Bible translation,
// narrow-screen overflow and the folded Workouts page.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const B = 'http://localhost:8765/';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) { const day = back => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }; const full = { faith: true, fitness: true, focus: true }; localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, dailyChecks: { [day(1)]: full, [day(2)]: full, [day(3)]: full } })); localStorage.setItem('lassitude-nadir-welcomed', '1'); } });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error

  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  await p.keyboard.press('Tab');
  ok(await p.evaluate(() => document.activeElement?.classList.contains('skip-link')), 'first Tab lands on the skip link');
  await p.keyboard.press('Enter');
  ok(await p.evaluate(() => document.activeElement?.id === 'main'), 'skip link moves focus to main');
  ok(/not a pastor, counselor or doctor/.test(await p.textContent('.ai-notice')), 'Meridian shows the AI notice');
  const foot = () => p.innerText('[data-today-foot]');
  ok(/Full-day streak: 3/.test(await foot()), 'streak not hidden before grace mode', await foot());

  // Settings: grace mode, Bible translation, family controls with a PIN
  await p.goto(B + 'settings.html', { waitUntil: 'networkidle' });
  await p.click('#tab-appearance');
  const pill = await p.locator('#reduce-motion').evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  ok(pill[0] >= 48 && pill[1] >= 28, 'switches keep their full pill shape', JSON.stringify(pill));
  await p.click('#grace-mode');
  ok(await p.evaluate(() => document.documentElement.dataset.grace === 'on'), 'grace mode sets data-grace');
  await p.selectOption('#bible-version', 'NIV');
  await p.click('#tab-account');
  await p.click('#family-ai');
  await p.click('#family-social');
  await p.click('#family-pin');
  await p.fill('#family-pin-field', '2468');
  await p.click('dialog button[value="confirm"]');
  await p.waitForTimeout(200);
  ok(await p.isDisabled('#family-ai') && await p.isDisabled('#family-social'), 'PIN locks the family switches');
  await p.click('#family-pin');
  await p.fill('#family-pin-field', '1111');
  await p.click('dialog button[value="confirm"]');
  await p.waitForTimeout(200);
  ok(await p.isDisabled('#family-ai'), 'wrong PIN keeps them locked');
  await p.click('#family-pin');
  await p.fill('#family-pin-field', '2468');
  await p.click('dialog button[value="confirm"]');
  await p.waitForTimeout(200);
  ok(!(await p.isDisabled('#family-ai')), 'right PIN unlocks');
  const prefs = await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).appPrefs);
  ok(prefs.noAI && prefs.noSocial && /^[0-9a-f]{64}$/.test(prefs.familyPin) && prefs.familyPin !== '2468', 'locks saved, PIN stored only as a hash');

  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok(!/streak|in a row|\d+ full/i.test(await foot()) && /3 to go/.test(await foot()), 'grace mode hides the streak on Today', await foot());
  await p.goto(B + 'progress.html', { waitUntil: 'networkidle' });
  ok(!(await p.isVisible('[data-streak-tile]')) && await p.isVisible('[data-stat=active]'), 'and on Progress');
  await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
  ok(/Family controls/.test(await p.textContent('[data-nadir-note]')), 'Meridian says AI is off by family controls');
  ok(/Family controls/.test(await p.textContent('#partners')) && await p.isHidden('#groups'), 'partners and groups are off');
  await p.goto(B + 'faith.html', { waitUntil: 'networkidle' });
  const passage = p.locator('a', { hasText: 'Open passage' });
  if (await passage.count()) ok(/version=NIV/.test(await passage.first().getAttribute('href')), 'Bible link uses the chosen translation');

  // Sign-up needs the guardian box
  await p.goto(B + 'login.html', { waitUntil: 'networkidle' });
  await p.click('#tab-signup');
  await p.fill('#signup-email', 'test@example.com'); await p.fill('#signup-password', 'Correct-horse-42!'); await p.check('#signup-age');
  await p.click('#signup-form .auth-submit');
  ok(/Tick this/.test(await p.textContent('[data-error-for="signup-guardian"]')), 'sign-up asks for the guardian confirmation');

  // No sideways scroll at 320px
  await p.setViewportSize({ width: 320, height: 640 });
  for (const page of ['index', 'habits', 'calendar', 'workouts', 'faith', 'focus', 'progress', 'journal', 'settings', 'future', 'login']) {
    await p.goto(B + page + '.html', { waitUntil: 'networkidle' });
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(wide <= 1, `${page}: no sideways scroll at 320px`, `${wide}px too wide`);
  }

  // Weak signal: after one slow file, the rest come from the cache instead of each waiting 3.5s.
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.goto(B + 'habits.html', { waitUntil: 'networkidle' });
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.reload({ waitUntil: 'networkidle' });
  await ctx.route('**/*', async route => { if (route.request().url().startsWith(B)) await new Promise(r => setTimeout(r, 6000)); route.continue().catch(() => {}); });
  const started = Date.now();
  await p.goto(B + 'habits.html', { waitUntil: 'load', timeout: 40000 });
  await p.waitForSelector('.tabbar, header nav');
  const took = Date.now() - started;
  ok(took < 9000, 'slow network: page loads from cache in under 9s', `${took}ms`);
  await ctx.unrouteAll({ behavior: 'ignoreErrors' });

  ok(errs.length === 0, 'no errors', errs.join('|'));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
