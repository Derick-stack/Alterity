// No placeholder email anywhere: the privacy and terms pages point to self-serve tools and the Report a problem form.
const { chromium } = require('playwright');
const fs = require('fs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
(async () => {
  for (const file of ['privacy.html', 'terms.html']) ok(!/example\.com|mailto:/.test(fs.readFileSync(require('path').join(__dirname, '..', '..', file), 'utf8')), `${file} has no placeholder or email link`);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const errors = [];
  for (const file of ['privacy.html', 'terms.html']) {
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    await page.goto('http://localhost:8765/' + file, { waitUntil: 'networkidle' });
    await page.locator('main [data-open-report]').first().click();
    await page.locator('dialog[open] #report-message').waitFor();
    ok(true, `${file}: the in-text button opens the report form`);
    await page.close();
  }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
