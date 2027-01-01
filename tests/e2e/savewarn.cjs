// When the browser won't keep what you do (private browsing, site data off, or its space is full), every page says
// so plainly, and a "Saved" message never claims otherwise.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
async function open(browser, mode, page = 'habits.html') {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.addInitScript(mode => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, ...(mode === 'nearly' ? { journalEntries: [{ id: 'j1', date: '2026-01-01', text: 'x'.repeat(2_100_000), updatedAt: 1 }] } : {}) }));
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this !== localStorage) return real.call(this, key, value);
      if (mode === 'blocked') throw new DOMException('no', 'SecurityError');
      if (mode === 'full' && key === 'lassitude' && window.fill) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, key, value);
    };
  }, mode);
  const tab = await ctx.newPage(); const errors = []; tab.on('pageerror', e => errors.push(e.message));
  await tab.goto(BASE + page); await tab.waitForSelector('main');
  return { ctx, tab, errors, note: () => tab.$eval('#save-problem', el => el.innerText).catch(() => '') };
}
(async () => {
  const browser = await chromium.launch();
  const fine = await open(browser, 'fine');
  ok(!(await fine.note()), 'nothing is shown when saving works');
  await fine.ctx.close();

  const blocked = await open(browser, 'blocked');
  ok(/isn’t letting Alterity save/.test(await blocked.note()), 'private browsing: the page says it can’t save', await blocked.note());
  ok(await blocked.tab.$eval('#save-problem', el => el.getAttribute('role')) === 'alert', 'and it’s read out');
  await blocked.tab.evaluate(async () => { const { saved } = await import('./js/ui.js'); saved('Habit added'); });
  const told = await blocked.tab.locator('.toast').last().innerText();
  ok(/only until you reload/i.test(told) && !(await blocked.tab.$('.toast-success')), '“Saved” says it only lasts until you reload', told);
  await blocked.tab.goto(BASE + 'calendar.html'); await blocked.tab.waitForSelector('main');
  ok(/isn’t letting Alterity save/.test(await blocked.note()), 'and every page says so');
  ok(!blocked.errors.length, 'no page errors', blocked.errors.join(' | '));
  await blocked.ctx.close();

  const full = await open(browser, 'full');
  ok(!(await full.note()), 'with room to spare, nothing shows');
  const kept = await full.tab.evaluate(async () => { window.fill = true; const { update } = await import('./js/store.js'); return update(s => { s.goals.push({ id: 'g', title: 'x' }); }); });
  ok(kept === false, 'a change that doesn’t fit is reported as not saved');
  ok(/wasn’t saved: this browser’s space for Alterity is full/.test(await full.note()), 'and the page says so at once', await full.note());
  ok(await full.tab.$eval('#save-problem a', a => a.getAttribute('href')) === 'settings.html#data', 'with a way to export a backup');
  await full.tab.evaluate(async () => { const { saved } = await import('./js/ui.js'); saved('Goal added'); });
  ok(/wasn’t saved/.test(await full.tab.locator('.toast').last().innerText()), 'and “Saved” isn’t claimed');
  await full.tab.evaluate(async () => { window.fill = false; const { update } = await import('./js/store.js'); update(s => { s.goals.pop(); }); });
  ok(!(await full.note()), 'once there’s room again, the note goes');
  await full.ctx.close();

  const nearly = await open(browser, 'nearly');
  ok(/nearly full/.test(await nearly.note()), 'nearly full is said early', await nearly.note());
  await nearly.tab.getByRole('button', { name: 'Not now' }).click();
  ok(!(await nearly.note()), '“Not now” puts it away');
  await nearly.tab.goto(BASE + 'index.html'); await nearly.tab.waitForSelector('main');
  ok(!(await nearly.note()), 'for the rest of the visit');
  await nearly.ctx.close();
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
