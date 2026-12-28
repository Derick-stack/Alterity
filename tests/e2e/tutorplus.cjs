// Tutor upgrades: teach-back, confidence check, mistake labels, no-hints mode, adapting difficulty,
// mixed quizzes, Daily 10, the chat's memory, streaming, math, calculator, 👎 and real videos. AI is mocked.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const QUIZ = [
  { question: 'Moles in 36 g of water?', choices: ['1', '2', '3', '4'], answer: 1, explanations: ['Off by 2x', '36 / 18 = 2', 'Too many', 'Too many'] },
  { question: 'Molar mass of CO2?', choices: ['28 g/mol', '32 g/mol', '44 g/mol', '12 g/mol'], answer: 2, explanations: ['That is CO', 'That is O2', '12 + 2(16) = 44', 'Carbon alone'] }
];
const REPLIES = {
  lesson: { title: 'Moles', sheet: [{ label: 'Mole', text: '$6.022 \\times 10^{23}$ particles' }], teach: [{ step: 'Find the molar mass', why: 'It converts grams to moles' }], example: { problem: '18 g of water', steps: [{ step: '18 / 18 = 1', why: 'Water is 18 g/mol' }], answer: '1 mol' } },
  practice: { problems: [{ question: 'Moles in 9 g of water?', hint: 'Divide by 18' }] },
  grade: { verdict: 'correct', checked_solution: '0.5 mol', lines: [{ line: '9 / 18 = 0.5', ok: true, note: 'Right' }], wrong_step: '', why: '', similar: { question: 'Moles in 27 g?', hint: '' } },
  quiz: { questions: QUIZ },
  teachback: { right: ['A mole is a count of particles'], wrong: [{ said: 'a mole weighs 1 gram', fix: 'A mole of a substance weighs its molar mass in grams' }], missing: ['Avogadro’s number'], followup: 'How many grams is 2 mol of water?' },
  simpler: { explanation: 'A mole is a counting word.', analogy: 'Like a dozen.', search: 'what is a mole chemistry' }
};
const SEED = {
  onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Chem'],
  studyNotes: [
    { id: 'n1', title: 'Moles', notebook: 'Chem', unit: 'Moles', body: 'Mole: 6.022 x 10^23 particles\n\nMolar mass: grams per mole of a substance', createdAt: 1, updatedAt: 1 },
    { id: 'n2', title: 'Gas laws', notebook: 'Chem', unit: 'Gases', body: 'PV = nRT\n\nBoyle: pressure and volume are inverse', createdAt: 1, updatedAt: 1 },
    { id: 'n3', title: 'Cells', notebook: 'General', body: 'Mitochondria: makes energy\nNucleus: holds DNA\nRibosome: makes proteins\nMembrane: controls what enters', createdAt: 1, updatedAt: 1 }
  ]
};

async function setup(browser, { signedIn = true, seed = SEED, chat = null } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const calls = [];
  const inserts = [];
  await ctx.addInitScript(({ me, signedIn, seed }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ ...seed, accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    localStorage.setItem('alterity-ai-cards-ok', '1');
    localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' }));
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
  }, { me: ME, signedIn, seed });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => {
    if (r.request().method() === 'POST' && /ai_feedback/.test(r.request().url())) inserts.push(JSON.parse(r.request().postData() || '{}'));
    return r.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
  });
  await ctx.route('**/functions/v1/nadir-coach', route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    if (body.messages) return chat ? chat(route, body) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ reply: 'Tutor reply' }) });
    if (body.task === 'videos') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ videos: [{ id: 'abcdefghijk', title: 'Moles in 5 minutes', channel: 'Chem Class' }] }) });
    const round = calls.filter(call => call.step === 'quiz').length;
    const reply = body.step === 'quiz' && round > 1 ? { questions: QUIZ.map(item => ({ ...item, question: `${item.question} (round ${round})` })) } : REPLIES[body.step];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply || { error: 'x' }) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, calls, inserts, errors };
}
const study = async page => { await page.goto(BASE + 'focus.html', { waitUntil: 'networkidle' }); await page.click('#ftab-study'); };
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
async function pick(page, right) {
  const question = await page.locator('.tutor-question').innerText();
  const item = QUIZ.find(entry => question.replace(/ \(round \d+\)$/, '') === entry.question) || (await saved(page)).studyMissed.find(entry => entry.question === question);
  const target = item.choices[item.answer];
  const buttons = page.locator('.tutor-session .quiz-choice');
  for (let i = 0; i < 4; i += 1) if (((await buttons.nth(i).locator('span').first().innerText()) === target) === right) { await buttons.nth(i).click(); return; }
}

(async () => {
  const browser = await chromium.launch();

  // ---- Teach-back from the Tutor card ----
  let { ctx, page, calls, errors } = await setup(browser);
  await study(page);
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor [data-teach-back]');
  await page.waitForSelector('#teachback-text');
  ok(calls.length === 0, 'teach-back starts with the student explaining: no AI call yet');
  await page.fill('#teachback-text', 'A mole is a count of particles and a mole weighs 1 gram.');
  await page.click('button:has-text("Check my explanation")');
  await page.waitForSelector('[data-followup]');
  const tb = await page.locator('.tutor-session').innerText();
  ok(calls[0].step === 'teachback' && /weighs 1 gram/.test(calls[0].explanation), 'sends the explanation as a teach-back step', JSON.stringify(calls[0]));
  ok(/What you got right[\s\S]*count of particles/.test(tb) && /What was off[\s\S]*molar mass in grams/.test(tb) && /left out[\s\S]*Avogadro/i.test(tb), 'shows right, wrong (with the fix) and missing', tb);
  await page.fill('#followup-answer', '2 x 18 = 36 g');
  await page.click('button:has-text("Check my answer")');
  await page.waitForSelector('.tutor-verdict');
  ok(calls.at(-1).step === 'grade' && /2 mol of water/.test(calls.at(-1).question), 'the follow-up answer is graded');
  ok(/Calculator check[\s\S]*✓ Line 1: 2 x 18 = 36/.test(await page.locator('.tutor-session').innerText()), 'calculator check on the follow-up');
  ok(errors.length === 0, 'no errors (teach-back)', errors.join('|'));
  await ctx.close();

  // ---- Lesson: math is typeset; Teach step offers teach-back ----
  ({ ctx, page, calls, errors } = await setup(browser));
  await study(page);
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  await page.waitForSelector('.tutor-table .katex', { timeout: 5000 }).catch(() => {});
  ok(await page.locator('.tutor-table .katex').count() >= 1, 'LaTeX in the cheat sheet is typeset (KaTeX, served from this site)');
  ok(await page.locator('.tutor-table .katex-mathml').count() >= 1, 'math also has MathML for screen readers');
  await page.click('button:has-text("Teach me")');
  ok(await page.locator('.tutor-session [data-teach-back]').count() === 1, 'Teach step has “Teach it back”');
  ok(errors.length === 0, 'no errors (lesson)', errors.join('|'));
  await ctx.close();

  // ---- Leaving mid-lesson: it's still there, without asking the AI again ----
  ({ ctx, page, calls, errors } = await setup(browser));
  await study(page);
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  await page.click('button:has-text("Teach me")'); await page.waitForTimeout(150);
  await study(page);
  const again = page.locator('[data-continue]');
  ok(await again.count() === 1 && /Moles/.test(await again.innerText()) && /Teach/.test(await again.innerText()), 'a lesson you left can be continued', await again.count() ? await again.innerText() : 'nothing');
  const written = calls.filter(call => call.step === 'lesson').length;
  await again.getByRole('button', { name: 'Continue' }).click(); await page.waitForTimeout(400);
  ok(await page.locator('[data-tutor-step="Teach"]').count() === 1 && /Find the molar mass/.test(await page.locator('.tutor-session').innerText()) && calls.filter(call => call.step === 'lesson').length === written, 'at the same step, without writing it again', await page.locator('.tutor-session').innerText());
  await page.click('button:has-text("Try it")'); await page.waitForSelector('#tutor-work');
  await page.fill('#tutor-work', '9 / 18 = 0.5');
  await study(page);
  await again.getByRole('button', { name: 'Continue' }).click(); await page.waitForSelector('#tutor-work');
  ok(await page.inputValue('#tutor-work') === '9 / 18 = 0.5', 'your half-written work is still there', await page.inputValue('#tutor-work'));
  await page.click('button:has-text("Skip to the quiz")'); await page.waitForSelector('.tutor-question');
  await pick(page, true); await page.waitForTimeout(150);
  await page.click('button:has-text("Next")'); await page.waitForTimeout(150);
  const asked = await page.locator('.tutor-question').innerText();
  await study(page);
  ok(/question 2 of 2/i.test(await again.innerText()), 'and so is the quiz', await again.innerText());
  await again.getByRole('button', { name: 'Continue' }).click(); await page.waitForSelector('.tutor-question');
  ok(await page.locator('.tutor-question').innerText() === asked, 'on the question you were on', await page.locator('.tutor-question').innerText());
  await page.click('button:has-text("End session")'); await page.waitForTimeout(200);
  ok(!(await again.count()), '“End session” ends it');
  ok(errors.length === 0, 'no errors (continuing)', errors.join('|'));
  await ctx.close();

  // ---- Confidence check, mistake labels, adapting ----
  ({ ctx, page, calls, errors } = await setup(browser));
  await study(page);
  await page.click('#tutor-options summary');
  await page.check('#tutor-confidence');
  ok((await saved(page)).studyPrefs.confidence === true, 'confidence option is saved');
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  await page.click('button:has-text("Teach me")');
  await page.click('button:has-text("Try it")');
  await page.waitForSelector('#tutor-work');
  await page.click('text=Skip to the quiz');
  await page.waitForSelector('[data-confidence]');
  ok(await page.locator('.tutor-session .quiz-choice[disabled]').count() === 4, 'choices wait until you say how sure you are');
  await page.click('[data-confidence] button:has-text("Sure")');
  await pick(page, false);
  ok(await page.locator('[data-sure-wrong]').count() === 1, 'sure but wrong is called out');
  let data = await saved(page);
  ok(data.studyMissed[0]?.sureWrong === true, 'and flagged on the saved miss', JSON.stringify(data.studyMissed));
  await page.click('[data-miss-why] button:has-text("Careless")');
  data = await saved(page);
  ok(data.studyMissed[0].reasons.careless === 1, 'mistake label saved (careless)', JSON.stringify(data.studyMissed[0].reasons));
  ok(await page.locator('[data-miss-why] button[disabled]').count() === 3, 'one label per miss');
  await page.click('.tutor-session button:has-text("Next")');
  await page.click('[data-confidence] button:has-text("Guessing")');
  await pick(page, false);
  ok(await page.locator('.tutor-session [data-level="easier"]').count() === 1, 'two misses in a row: it says it will go easier');
  await page.click('.tutor-session button:has-text("Next")');
  ok(await page.locator('[data-level="easier"]').count() === 1, 'round end says the next round is easier');
  await page.click('button:has-text("Another round")');
  await page.waitForSelector('[data-confidence]');
  const rounds = calls.filter(call => call.step === 'quiz');
  ok(rounds.at(-1).level === 'easier', 'the next round is asked for at an easier level (a round fetched ahead at the old level is dropped)', JSON.stringify(rounds.map(call => call.level)));
  await page.click('[data-confidence] button:has-text("Guessing")');
  await pick(page, true);
  ok(await page.locator('[data-guessed]').count() === 1, 'right but guessing: saved for review anyway');
  data = await saved(page);
  ok(data.studyMissed.some(item => item.guessed), 'guessed question saved', JSON.stringify(data.studyMissed.map(item => item.guessed)));
  await page.click('.tutor-session button:has-text("End session")');
  ok(/Why you missed: careless 1/.test(await page.locator('#tutor').innerText()) && /1 sure-but-wrong/.test(await page.locator('#tutor').innerText()), 'Tutor card sums up the labels and sure-but-wrong', await page.locator('#tutor').innerText());
  ok(errors.length === 0, 'no errors (confidence)', errors.join('|'));
  await ctx.close();

  // ---- No-hints mode ----
  ({ ctx, page, calls, errors } = await setup(browser));
  await study(page);
  await page.click('#tutor-options summary');
  await page.check('#tutor-nohints');
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  await page.click('button:has-text("Teach me")');
  await page.click('button:has-text("Try it")');
  await page.waitForSelector('#tutor-work');
  ok(await page.locator('button:has-text("Show hint")').count() === 0 && await page.locator('.tutor-session button:has-text("I still don’t get it")').count() === 0 && await page.locator('[data-no-hints]').count() === 1, 'no-hints: no hint or help buttons on practice');
  await page.click('text=Skip to the quiz');
  await page.waitForSelector('.tutor-question');
  await pick(page, false);
  ok(await page.locator('a:has-text("Search for a video")').count() === 0, 'no-hints: no video link during the quiz');
  ok(errors.length === 0, 'no errors (no hints)', errors.join('|'));
  await ctx.close();

  // ---- Mixed quiz and Daily 10 ----
  const now = Date.now();
  const seeded = {
    ...SEED,
    studyMissed: [
      { id: 'm1', deck: 'Chem', topic: 'Moles', question: 'Avogadro’s number?', choices: ['6.022e23', '3.14', '9.8', '1'], answer: 0, explanations: ['', '', '', ''], misses: 1, stage: 0, lastMissed: now - 2 * 864e5, due: now - 1000 },
      { id: 'm2', deck: 'Chem', topic: 'Gases', question: 'Units of R?', choices: ['L atm / mol K', 'g', 'm/s', 'J'], answer: 0, explanations: ['', '', '', ''], misses: 2, stage: 0, lastMissed: now - 2 * 864e5, due: now - 1000, sureWrong: true }
    ]
  };
  ({ ctx, page, calls, errors } = await setup(browser, { seed: seeded }));
  await study(page);
  await page.evaluate(() => { document.querySelector('#units').open = true; });
  ok(await page.locator('[data-mixed-quiz="Chem"]').count() === 1, 'a class with 2+ units offers a mixed quiz');
  await page.click('[data-mixed-quiz="Chem"]');
  await page.waitForSelector('.tutor-question');
  ok(calls[0].step === 'quiz' && calls[0].mixed === true && /Moles/.test(calls[0].topic) && /Gases/.test(calls[0].topic), 'mixed quiz goes straight to the quiz, mixing every unit', JSON.stringify(calls[0]));
  ok(/mixed quiz/i.test(await page.locator('.tutor-session .eyebrow').innerText()), 'labelled as a mixed quiz');
  await page.click('.tutor-session button:has-text("End session")');
  const before = calls.length;
  await page.click('[data-daily-ten]');
  await page.waitForSelector('.tutor-question');
  ok(calls.length === before, 'Daily 10 needs no AI');
  ok(/Daily 10/i.test(await page.locator('.tutor-session .eyebrow').innerText()), 'Daily 10 session');
  ok(await page.locator('.tutor-question').innerText() === 'Units of R?', 'sure-but-wrong misses come first');
  const total = Number((await page.locator('.tutor-progress span').first().innerText()).match(/of (\d+)/)?.[1]);
  ok(total >= 3 && total <= 10, 'up to 10 questions, from misses and flashcards', String(total));
  ok(errors.length === 0, 'no errors (mixed, daily)', errors.join('|'));
  await ctx.close();
  // The builder itself, in the page: misses first, flashcards as multiple choice with 4 different choices.
  ({ ctx, page, errors } = await setup(browser, { seed: seeded }));
  await study(page);
  const built = await page.evaluate(async () => { const tools = await import('./js/study-tools.js'); return tools.dailyTen(); });
  ok(built[0].question === 'Units of R?' && built[1].question === 'Avogadro’s number?', 'Daily 10: due misses first, sure-but-wrong at the top', JSON.stringify(built.map(item => item.question)));
  ok(built.slice(2).every(item => item.choices.length === 4 && new Set(item.choices).size === 4 && item.from === 'flashcards'), 'then flashcards as 4-choice questions', JSON.stringify(built.slice(2)));
  await ctx.close();

  // ---- Stuck dialog: real videos when the site has a YouTube key ----
  ({ ctx, page, calls, errors } = await setup(browser));
  await study(page);
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  await page.click('button:has-text("Teach me")');
  await page.click('button:has-text("I still don’t get it")');
  await page.waitForSelector('.tutor-stuck [data-videos]');
  const video = await page.locator('.tutor-stuck [data-videos] a').first();
  ok(await video.getAttribute('href') === 'https://www.youtube.com/watch?v=abcdefghijk' && await video.getAttribute('rel') === 'noopener noreferrer', 'real video links (from the YouTube search) open safely in a new tab');
  ok(calls.some(call => call.task === 'videos' && /mole/.test(call.query)), 'video search uses the suggested phrase');
  ok(errors.length === 0, 'no errors (videos)', errors.join('|'));
  await ctx.close();

  // ---- Chat: streaming, math, calculator, memory, notes search, date, 👎, photo button ----
  let inserts;
  const stream = (route, body) => route.fulfill({ status: 200, contentType: 'text/plain; charset=utf-8', body: body.mode === 'tutor' ? 'Use $n = \\frac{m}{M}$: [[calc: 36 / 18]] mol.\nREMEMBER: Chem test on moles next Friday' : 'Coach reply' });
  ({ ctx, page, calls, inserts, errors } = await setup(browser, { chat: stream, seed: { ...SEED, studyExams: { Chem: '2099-01-09' } } }));
  await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  ok(/flyer/.test(await page.locator('[data-chat-photo]').getAttribute('aria-label')), 'outside Tutor mode the photo button types up a flyer or label, not schoolwork');
  await page.click('[data-tutor-toggle]');
  ok(await page.locator('[data-chat-photo]').isVisible(), 'photo button shows in tutor mode');
  await page.fill('#chatInput', 'How do I find moles from molar mass?');
  await page.click('.nadir-form button[type=submit]');
  await page.waitForSelector('[data-forget]');
  const sent = calls.filter(call => call.messages).at(-1);
  ok(sent.stream === true && sent.mode === 'tutor', 'asks for a streamed reply');
  ok(/Now: /.test(sent.study) && /Chem in \d+ days \(2099-01-09\)/.test(sent.study), 'sends today’s date and test dates', sent.study);
  ok(/Molar mass/.test(sent.notes) && !/Mitochondria/.test(sent.notes), 'sends only the matching note passages', sent.notes);
  const bubble = page.locator('.nadir-bot').last();
  await page.waitForSelector('.nadir-bot .katex', { timeout: 5000 }).catch(() => {});
  const text = await bubble.innerText();
  ok(/ 2 mol/.test(text) && !/calc/.test(text), 'calculator placeholder filled with the exact result', text);
  ok(await bubble.locator('.katex').count() === 1, 'math typeset in the chat');
  ok(!/REMEMBER/.test(text) && /will remember: Chem test on moles next Friday/.test(text), 'REMEMBER line becomes a saved fact', text);
  ok((await saved(page)).studyMemory[0]?.text === 'Chem test on moles next Friday', 'fact saved to your data');
  await page.fill('#chatInput', 'next one');
  await page.click('.nadir-form button[type=submit]');
  await page.waitForFunction(() => document.querySelectorAll('[data-forget]').length === 2);
  ok(/Chem test on moles next Friday/.test(calls.filter(call => call.messages).at(-1).study), 'remembered facts go with later tutor chats');
  await page.locator('[data-bad-answer]').last().click();
  await page.waitForFunction(() => /Saved/.test(document.querySelectorAll('[data-bad-answer]')[document.querySelectorAll('[data-bad-answer]').length - 1].textContent));
  await page.waitForTimeout(300);
  ok(inserts.length === 1 && inserts[0].kind === 'tutor' && /next one/.test(inserts[0].question), '👎 saves the question and answer to your account', JSON.stringify(inserts));
  ok(JSON.parse(await page.evaluate(() => localStorage.getItem('alterity-ai-feedback'))).length === 1, '👎 also kept on this device');
  await page.locator('[data-forget]').first().click();
  ok((await saved(page)).studyMemory.length === 0, 'Undo forgets the fact');
  await page.goto(BASE + 'focus.html', { waitUntil: 'networkidle' });
  await page.click('#ftab-study');
  ok(/Nothing yet/.test(await page.locator('#tutor-memory').textContent()), 'memory list in Study tools');
  ok(errors.length === 0, 'no errors (chat)', errors.join('|'));
  await ctx.close();

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
