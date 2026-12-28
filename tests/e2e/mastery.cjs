// Mastery tests: a test from flashcards, retest only the misses, a full retake for a 100, the
// "why did I miss this?" chips, video search links, and AI questions / AI note clean-up (mocked).
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const note = { id: 'n1', title: 'Cells', notebook: 'Biology', createdAt: 1, updatedAt: 1, body: 'Mitochondria: makes energy (ATP)\nNucleus: holds DNA\nRibosome: builds proteins\nCell wall: supports plant cells\nChloroplast: does photosynthesis\nVacuole: stores water\nGolgi body: packages proteins' };

async function setup(browser, { signedIn = false, quiz = null, edited = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const calls = [];
  await ctx.addInitScript(({ note, me, signedIn }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Biology'], studyNotes: [note], accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    localStorage.setItem('alterity-ai-cards-ok', '1');
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
  }, { note, me: ME, signedIn });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ctx.route('**/functions/v1/nadir-coach', route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    const reply = body.task === 'quiz' ? { questions: quiz } : body.task === 'notes' ? { text: edited } : { error: 'x' };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, calls, errors };
}

// Answer the current question right or wrong by reading the saved test.
async function answer(page, right) {
  const prompt = await page.locator('.mastery-run .flash-front').innerText();
  const tests = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyTests);
  const question = tests[0].questions.find(item => item.q === prompt);
  const target = question.choices[question.answer];
  const buttons = page.locator('.mastery-run .quiz-choice');
  for (let i = 0; i < 4; i += 1) {
    const text = await buttons.nth(i).locator('span').innerText();
    if ((text === target) === right) { await buttons.nth(i).click(); return; }
  }
}

(async () => {
  const browser = await chromium.launch();

  // 1. Guest: a test from flashcards, miss two, retest only those, then the full test for a 100.
  {
    const { ctx, page, errors } = await setup(browser);
    await page.goto(BASE + 'focus.html#study', { waitUntil: 'networkidle' });
    const section = page.locator('#mastery');
    ok(await section.isVisible(), 'Study shows Mastery tests');
    await section.getByRole('button', { name: 'New mastery test' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What to test').selectOption('class:Biology');
    await dialog.getByLabel('Length').selectOption('5');
    ok(await dialog.getByRole('button', { name: /Write with AI/ }).count() === 1, 'AI option is offered');
    await dialog.getByRole('button', { name: 'Use my flashcards' }).click();
    await page.waitForSelector('.mastery-run');
    ok(/Full test · question 1 of 5/.test(await page.locator('.session-top').innerText()), 'full test starts with every question');
    for (let i = 0; i < 5; i += 1) {
      await answer(page, i >= 2);
      if (i === 0) {
        ok(await page.locator('.why-missed').isVisible(), 'a miss asks why');
        await page.locator('.why-missed').getByRole('button', { name: 'Misread the question' }).click();
        const video = await page.getByRole('link', { name: /Find a video/ }).getAttribute('href');
        ok(/youtube\.com\/results\?search_query=.*Biology/.test(video), 'a miss offers a video search', video);
      }
      await page.locator('.mastery-run .start-btn').click();
    }
    ok(/3 of 5 right \(60%\)/.test(await page.locator('.mastery-result').innerText()), 'score after the full test', await page.locator('.mastery-result').innerText());
    await page.getByRole('button', { name: 'Retest the 2 I missed' }).click();
    ok(/Retest round 2 · question 1 of 2/.test(await page.locator('.session-top').innerText()), 'retest has only the misses');
    await answer(page, false); await page.locator('.mastery-run .start-btn').click();
    await answer(page, true); await page.locator('.mastery-run .start-btn').click();
    await page.getByRole('button', { name: 'Retest the 1 I missed' }).click();
    await answer(page, true); await page.locator('.mastery-run .start-btn').click();
    ok(/Every miss fixed/.test(await page.locator('.mastery-result').innerText()), 'rounds continue until every miss is fixed');
    await page.getByRole('button', { name: 'Take the full test for a 100' }).click();
    for (let i = 0; i < 5; i += 1) { await answer(page, true); await page.locator('.mastery-run .start-btn').click(); }
    ok(/100% · Mastered/.test(await page.locator('.mastery-result').innerText()), 'a perfect full test masters it');
    const [test] = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyTests);
    ok(test.mastered && test.best === 100 && test.mistakes.misread === 1, 'saved: mastered, best 100, one misread', JSON.stringify({ m: test.mastered, b: test.best, x: test.mistakes }));
    await page.getByRole('button', { name: 'Back to Study' }).click();
    ok(/Mastered: 100%/.test(await page.locator('#mastery').innerText()), 'the list shows it mastered');
    ok(/Mistake radar/.test(await page.locator('#mastery').innerText()), 'mistake radar appears once misses are tagged');
    ok(errors.length === 0, 'no page errors (mastery)', errors.join(' | '));
    await ctx.close();
  }

  // 2. Signed in: AI writes the questions at the chosen difficulty; AI tidies a note with undo.
  {
    const quiz = [
      { q: 'Which organelle makes ATP?', choices: ['Nucleus', 'Mitochondria', 'Ribosome', 'Cell wall'], answer: 1, explain: 'Mitochondria make energy.', topic: 'mitochondria', level: 'hard' },
      { q: 'What holds DNA?', choices: ['Nucleus', 'Chloroplast', 'Ribosome', 'Cell wall'], answer: 0, explain: '', topic: 'nucleus', level: 'hard' }
    ];
    const { ctx, page, calls, errors } = await setup(browser, { signedIn: true, quiz, edited: '## Cells\n- Mitochondria: makes energy (ATP)' });
    await page.goto(BASE + 'focus.html#study', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'New mastery test' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('What to test').selectOption('note:n1');
    await dialog.getByLabel('Difficulty').selectOption('hard');
    await dialog.getByRole('button', { name: /Write with AI/ }).click();
    await page.waitForSelector('.mastery-run');
    const sent = calls.find(call => call.task === 'quiz');
    ok(sent?.difficulty === 'hard' && /Mitochondria/.test(sent.text) && sent.count === 10, 'AI gets the note, difficulty and length', JSON.stringify(sent));
    ok(/Biology · Hard/i.test(await page.locator('.flash-label').innerText()), 'question shows its class and level');
    await page.getByRole('button', { name: 'End test' }).click();
    await page.goto(BASE + 'focus.html#notes', { waitUntil: 'networkidle' });
    await page.locator('.note-item').first().click();
    await page.locator('[data-note-ai]').click();
    await page.locator('[data-tool="organize"]').click();
    const preview = page.locator('.note-ai-preview');
    await preview.waitFor();
    ok((await preview.inputValue()).startsWith('## Cells'), 'AI version is shown before anything changes');
    ok(calls.some(call => call.task === 'notes' && call.action === 'organize'), 'organize request sent');
    await page.getByRole('button', { name: 'Replace my note' }).click();
    await page.waitForTimeout(200);
    ok((await page.locator('.note-body').first().inputValue()).startsWith('## Cells'), 'note replaced');
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.waitForTimeout(200);
    ok((await page.locator('.note-body').first().inputValue()).startsWith('Mitochondria: makes energy'), 'Undo restores the original');
    ok(errors.length === 0, 'no page errors (AI)', errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
