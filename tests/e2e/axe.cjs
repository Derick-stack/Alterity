const { chromium } = require('playwright');
const axeSource = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce', bypassCSP: true });
  await ctx.addInitScript(() => localStorage.setItem('alterity-entry', 'guest')); // already chose guest at the welcome screen
  // Slower phones (2 cores or fewer) get solid panels instead of blur, with their own background colours. Say which one this is.
  await ctx.addInitScript(cores => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => cores }), Number(process.env.CORES) || 8);
  await ctx.addInitScript(([mode, theme]) => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, appPrefs: { mode }, theme })); }, [process.env.MODE || 'dark', process.env.THEME || 'midnight']);
  const page = await ctx.newPage();
  const totals = {};
  for (const p of (process.argv[2] || 'index,start,focus,calendar,workouts,progress,journal,faith,habits,future,settings,login,account,privacy,terms').split(',')) {
    await page.goto(`http://localhost:8765/${p}.html`, { waitUntil: 'load' }); await page.waitForTimeout(1200);
    await page.addScriptTag({ content: axeSource });
    const res = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map(v => ({ id: v.id, n: v.nodes.length, ex: v.nodes.slice(0, 3).map(x => x.target.join(' ') + (x.any[0]?.data?.contrastRatio ? ` (${x.any[0].data.contrastRatio}:1 fg ${x.any[0].data.fgColor} bg ${x.any[0].data.bgColor})` : '')) })));
    for (const v of res) { console.log(p, v.id, v.n, '|', v.ex.join(' ; ')); totals[v.id] = (totals[v.id] || 0) + v.n; }
  }
  console.log('TOTALS', totals);
  await browser.close();
})();
