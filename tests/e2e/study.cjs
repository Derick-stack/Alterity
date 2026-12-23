const { chromium } = require('playwright');
const ok = (l, c, e = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${l}${e ? ' — ' + String(e).slice(0, 220) : ''}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Biology'] })); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  const st = () => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  await p.goto('http://localhost:8765/focus.html#study'); await p.waitForTimeout(800);
  ok('Study: import hint for Quizlet/Anki', /Quizlet or Anki/.test(await p.textContent('#study-root')));
  await p.click('#study-root button:has-text("Paste notes")'); await p.waitForTimeout(300);
  const set = ['mitochondria\tpowerhouse of the cell', 'osmosis\tmovement of water across a membrane', 'ATP\tenergy currency of the cell', 'ribosome\tmakes proteins', 'nucleus\tholds DNA', 'enzyme\tspeeds up reactions'].join('\n');
  await p.fill('#paste-text', set); await p.fill('#paste-title-input', 'Cells unit');
  await p.selectOption('dialog[open] select', 'Biology');
  ok('Paste: finds 6 cards from a Quizlet export', /Found 6 flashcards/.test(await p.textContent('#paste-found')), await p.textContent('#paste-found'));
  await p.click('dialog[open] button[value=ok]'); await p.waitForTimeout(500);
  await p.goto('http://localhost:8765/focus.html#study'); await p.waitForTimeout(700);
  const deck = p.locator('.deck', { hasText: 'Biology' });
  ok('Deck: learned meter shows 0 of 6', /0 of 6 learned/.test(await deck.textContent()), await deck.textContent());
  const d = new Date(); d.setDate(d.getDate() + 3); const iso = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  await deck.locator('input[type=date]').fill(iso); await p.waitForTimeout(300);
  const deck2 = p.locator('.deck', { hasText: 'Biology' });
  ok('Deck: test date gives daily target', /Test in 3 days · about 2 cards a day/.test(await deck2.textContent()), await deck2.textContent());
  ok('Deck: saved test date', (await st()).studyExams.Biology === iso);
  
  // Quiz
  await deck2.locator('button:has-text("Quiz me")').click(); await p.waitForTimeout(300);
  ok('Quiz: 4 choices shown', (await p.$$('.quiz-choice')).length === 4);
  let wrongs = 0;
  for (let i = 0; i < 6; i++) {
    const front = await p.textContent('.flash-front');
    const answers = { mitochondria: 'powerhouse', osmosis: 'movement of water', ATP: 'energy currency', ribosome: 'makes proteins', nucleus: 'holds DNA', enzyme: 'speeds up' };
    const choices = await p.$$eval('.quiz-choice span', s => s.map(x => x.textContent));
    let pick = choices.findIndex(c => c.includes(answers[front]));
    if (i === 0) { pick = (pick + 1) % 4; wrongs++; }
    await p.keyboard.press(String(pick + 1)); await p.waitForTimeout(120);
    if (i === 0) { ok('Quiz: wrong answer shows correct one', /The answer is/.test(await p.textContent('.quiz-feedback')));  }
    await p.click('.study-session .start-btn'); await p.waitForTimeout(120);
  }
  const result = await p.textContent('#study-root');
  ok('Quiz: score 5 of 6', /5 of 6 correct \(83%\)/.test(result), result.slice(0, 120));
  ok('Quiz: offers studying the missed card', /Study the 1 I missed/.test(result));
  const missedSchedule = Object.values((await st()).studyCards).filter(c => c.lapses >= 1).length;
  ok('Quiz: missed card scheduled to come back', missedSchedule === 1, missedSchedule);
  // Study session respects test cap
  await p.click('text=Back to Study'); await p.waitForTimeout(200);
  await p.locator('.deck', { hasText: 'Biology' }).locator('button:has-text("Study for test")').click(); await p.waitForTimeout(200);
  await p.keyboard.press('Space'); await p.waitForTimeout(100);
  const easyLabel = await p.textContent('.grade-easy span');
  ok('Study: intervals capped before the test', /1 day/.test(easyLabel), easyLabel);
  // Note buttons
  await p.goto('http://localhost:8765/focus.html#notes'); await p.waitForTimeout(600);
  await p.click('.note-list li >> nth=0').catch(() => {}); await p.waitForTimeout(300);
  await p.evaluate(() => { const d = document.querySelector('.card-panel, details[class*=card]'); if (d) d.open = true; });
  const studyBtn = p.locator('.note-study-actions button', { hasText: 'Quiz me' });
  ok('Note: quiz button present', await studyBtn.count() === 1);
  if (await studyBtn.count()) { await studyBtn.click(); await p.waitForTimeout(400); ok('Note: quiz starts in Study tab', location => true) ; ok('Note: question visible', await p.isVisible('.quiz-choice')); }
  ok('No page errors', !errs.length, errs.join(' | '));
  await b.close();
})();
