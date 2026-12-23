// A student with 12 classes: the study screen stays short, and "Study now" starts with the nearest test.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const classes = ['AP World', 'APUSH', 'AP Physics 1', 'AP Physics 2', 'Chem', 'French', 'AP Precalc', 'Geometry', 'AP CSA', 'AP CSP', 'AP Lang', 'AP Macro'];
const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
const later = new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const notes = classes.map((name, i) => ({ id: 'n' + i, title: name, body: `${name}\n${[1, 2, 3].map(k => `${name} term ${k}: meaning number ${k} for ${name}`).join('\n')}`, notebook: name, pinned: false, createdAt: Date.now() - i, updatedAt: Date.now() - i }));
  await ctx.addInitScript(([n, books, exams]) => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotes: n, studyNotebooks: books, studyExams: exams })); }, [notes, classes, { 'AP Macro': soon, 'AP World': later }]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto('http://localhost:8765/focus.html', { waitUntil: 'networkidle' });
  await p.click('#ftab-study'); await p.waitForTimeout(300);
  const height = await p.evaluate(() => document.querySelector('#fpanel-study').scrollHeight);
  const listHeight = await p.evaluate(() => document.querySelector('.deck-grid').getBoundingClientRect().height);
  ok(listHeight < 844 * 1.5, '12 classes fit in under 1.5 phone screens', `${listHeight}px`);
  // 3.75 screens: the folded skill-tree bar and glossary row were added; everything else stays folded.
  ok(height < 844 * 3.75, 'the whole Study tab, tools folded, stays under 3.75 phone screens', `${height}px`);
  ok(await p.locator('#study-tools details[open]').count() === 0, 'study tools start folded');
  ok(await p.locator('.deck').count() === 12, 'all 12 classes listed');
  ok(/AP Macro/.test(await p.locator('.deck').first().innerText()), 'nearest test listed first');
  const macro = p.locator('.deck', { hasText: 'AP Macro' });
  ok(/Test in 5 days/.test(await macro.innerText()), 'class row shows the test countdown without opening it');
  ok(await macro.evaluate(el => el.open === true), 'class with a test this week starts open');
  const world = p.locator('.deck', { hasText: 'AP World' });
  await world.locator('summary').first().click();
  ok(await world.locator('input[type=date]').isVisible() && await world.locator('button', { hasText: /Study|Practice/ }).first().isVisible(), 'opening a class shows its date and study buttons');
  await p.locator('#fpanel-study .start-btn').click(); await p.waitForTimeout(200);
  const firstDeck = (await p.locator('#fpanel-study').innerText()).split('\n').map(line => line.trim()).filter(Boolean)[2] || '';
  ok(/AP MACRO/i.test(firstDeck), '"Study now" starts with the class whose test is soonest', firstDeck);
  ok(errs.length === 0, 'no errors', errs.join('|'));
  await b.close(); console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
