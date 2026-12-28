// Tutor: cheat sheet → teach → try it (hint, graded work, similar problem) → quiz rounds with a
// score kept by the app → review misses; saved misses clear after two right in a row. AI is mocked.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const QUIZ = [
  { question: 'Moles in 36 g of water?', choices: ['1', '2', '3', '4'], answer: 1, explanations: ['Off by 2x', '36 / 18 = 2', 'Too many', 'Too many'] },
  { question: 'Molar mass of CO2?', choices: ['28 g/mol', '32 g/mol', '44 g/mol', '12 g/mol'], answer: 2, explanations: ['That is CO', 'That is O2', '12 + 2(16) = 44', 'Carbon alone'] }
];
const REPLIES = {
  lesson: { title: 'Moles', sheet: [{ label: 'Mole', text: '6.022 x 10^23 particles' }, { label: 'Molar mass', text: 'grams per mole' }], teach: [{ step: 'Find the molar mass', why: 'It converts grams to moles' }], example: { problem: '18 g of water', steps: [{ step: '18 / 18 = 1', why: 'Water is 18 g/mol' }], answer: '1 mol' } },
  practice: { problems: [{ question: 'Moles in 9 g of water?', hint: 'Divide by 18' }] },
  grade: { verdict: 'incorrect', checked_solution: '9 / 18 = 0.5 mol', lines: [{ line: '9 x 18 = 162', ok: false, note: 'Divide, don’t multiply' }], wrong_step: 'Multiplying by the molar mass', why: 'Grams ÷ (g/mol) gives mol', similar: { question: 'Moles in 27 g of water?', hint: 'Same idea' } },
  quiz: { questions: QUIZ },
  simpler: { explanation: 'A mole is a counting word.', analogy: 'A mole is like a dozen eggs, just way bigger.', search: 'what is a mole chemistry' }
};

async function setup(browser, { signedIn = true, locked = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const calls = [];
  await ctx.addInitScript(({ me, signedIn, locked }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Chem'], studyNotes: [{ id: 'n1', title: 'Moles', notebook: 'Chem', body: 'Mole: 6.022 x 10^23 particles\nMolar mass: grams per mole', createdAt: 1, updatedAt: 1 }], appPrefs: { noAI: locked }, accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    localStorage.setItem('alterity-ai-cards-ok', '1');
    localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' }));
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
  }, { me: ME, signedIn, locked });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ctx.route('**/functions/v1/nadir-coach', route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body.messages ? { reply: body.mode === 'tutor' ? 'Tutor reply' : 'Coach reply' } : REPLIES[body.step] || { error: 'x' }) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await page.goto(BASE + 'focus.html', { waitUntil: 'networkidle' });
  await page.click('#ftab-study');
  return { ctx, page, calls, errors };
}
const missed = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyMissed);
async function pick(page, right) {
  const question = await page.locator('.tutor-question').innerText();
  const item = QUIZ.find(entry => entry.question === question) || (await missed(page)).find(entry => entry.question === question);
  const target = item.choices[item.answer];
  const buttons = page.locator('.tutor-session .quiz-choice');
  for (let i = 0; i < 4; i += 1) if (((await buttons.nth(i).locator('span').innerText()) === target) === right) { await buttons.nth(i).click(); return; }
}

(async () => {
  const browser = await chromium.launch();
  let { ctx, page, calls, errors } = await setup(browser);
  ok(await page.isVisible('#tutor'), 'Tutor card on the Study tab');
  await page.selectOption('#tutor-class', 'Chem');
  await page.fill('#tutor-topic', 'Moles');
  await page.check('#tutor-notes');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-table');
  ok(/Mole/.test(await page.locator('.tutor-table').innerText()) && await page.locator('.tutor-steps li.is-current').innerText() === 'Cheat sheet', '1. cheat sheet as a table, step 1 highlighted');
  ok(calls[0].task === 'tutor' && calls[0].step === 'lesson' && calls[0].subject === 'Chem' && /Molar mass/.test(calls[0].notes || ''), 'sends class, topic and (when ticked) that class’s notes', JSON.stringify(calls[0]));
  await page.click('button:has-text("Teach me")');
  ok(/why/i.test(await page.locator('.tutor-session').innerText()) && /Answer: 1 mol/.test(await page.locator('.tutor-example').innerText()), '2. teach: steps with the why, plus a worked example');
  await page.click('button:has-text("I still don’t get it")');
  await page.waitForSelector('.tutor-analogy');
  const links = await page.locator('.tutor-stuck a').evaluateAll(list => list.map(a => a.href));
  ok(/dozen eggs/.test(await page.locator('.tutor-analogy').innerText()) && links.length === 2 && links.every(href => /youtube\.com\/results\?search_query=|khanacademy\.org\/search\?/.test(href)), 'stuck: simpler way, analogy, and only search links (no made-up videos)', JSON.stringify(links));
  await page.click('.tutor-stuck button:has-text("Got it")');
  await page.click('button:has-text("Try it")');
  await page.waitForSelector('.tutor-problem');
  ok(await page.locator('.tutor-hint').isHidden(), '3. try it: hint hidden until asked');
  await page.click('button:has-text("Show hint")');
  ok(await page.locator('.tutor-hint').isVisible(), 'hint shows on tap');
  await page.fill('#tutor-work', '9 x 18 = 162');
  await page.click('button:has-text("Check my work")');
  await page.waitForSelector('.tutor-verdict');
  const graded = await page.locator('.tutor-session').innerText();
  ok(/Not yet/.test(graded) && /Divide, don’t multiply/.test(graded) && /Where it went wrong: Multiplying/.test(graded), 'grade: line-by-line notes and the exact step that went wrong');
  ok(await page.locator('.tutor-solution').evaluate(el => !el.open), 'full solution tucked away until asked');
  ok(/Calculator check[\s\S]*✓ Line 1: 9 x 18 = 162/.test(graded), 'calculator check re-does the arithmetic exactly', graded);
  await page.click('button:has-text("Try a similar one")');
  ok(/27 g/.test(await page.locator('.tutor-problem').innerText()), 'similar problem offered next');
  await page.click('text=Skip to the quiz');
  await page.waitForSelector('.tutor-question');
  ok(/Question 1 of 2/.test(await page.locator('.tutor-progress').innerText()) && /Score 0\/0/.test(await page.locator('[data-tutor-score]').innerText()), '4. quiz: one question at a time with progress and score');
  await pick(page, true);
  ok(/Score 1\/1 \(100%\)/.test(await page.locator('[data-tutor-score]').innerText()), 'score counted by the app');
  ok(await page.locator('.tutor-explain li').count() === 4, 'every answer explained, right or wrong');
  await page.click('.tutor-session button:has-text("Next")');
  await pick(page, false);
  ok(/Score 1\/2 \(50%\)/.test(await page.locator('[data-tutor-score]').innerText()), 'miss counted');
  ok((await missed(page)).length === 1, 'missed question saved to your data (synced when signed in)');
  ok(await page.locator('a:has-text("Search for a video")').count() === 1, 'a miss offers a video search');
  await page.click('.tutor-session button:has-text("Next")');
  ok(/Round score: 1 of 2/.test(await page.locator('.tutor-session h2').innerText()), 'round score at the end');
  await page.click('button:has-text("Review what I missed (1)")');
  ok(await page.locator('.tutor-steps li.is-current').innerText() === 'Review', '5. review step');
  await pick(page, true);
  await page.click('.tutor-session button:has-text("Next")');
  let saved = await missed(page);
  ok(saved.length === 1 && saved[0].stage === 0 && saved[0].due > Date.now() + 864e5 - 60e3, 'right right after missing is practice: still back tomorrow', JSON.stringify(saved));
  await page.click('button:has-text("Back to Study")');
  ok(/1 missed question saved/.test(await page.locator('#tutor').innerText()) && /Practice missed/.test(await page.locator('[data-review-missed]').innerText()), 'Study shows saved misses; none due yet');
  ok(calls.filter(call => call.step === 'practice').length === 1, 'practice problems were fetched ahead (once) while you read the lesson');
  ok(calls.filter(call => call.step === 'quiz').length === 2, 'the next quiz round is fetched ahead while you answer the last question');
  const aiCalls = calls.length;
  // A day later it's due: right moves it to 3 days, then 7, then it clears.
  for (const [days, expected] of [[1, 'stage 1'], [4, 'stage 2'], [11, 'cleared']]) {
    await page.evaluate(() => { const data = JSON.parse(localStorage.getItem('lassitude')); data.studyMissed.forEach(item => { item.due = Date.now() - 1000; }); localStorage.setItem('lassitude', JSON.stringify(data)); });
    await page.reload({ waitUntil: 'networkidle' });
    await page.click('#ftab-study');
    await page.waitForSelector('[data-review-missed]:has-text("due")');
    await page.click('[data-review-missed]');
    await page.waitForSelector('.tutor-session .tutor-question');
    await pick(page, true);
    await page.click('.tutor-session button:has-text("Next")');
    saved = await missed(page);
    ok(expected === 'cleared' ? saved.length === 0 && /cleared for good/.test(await page.locator('.tutor-session').innerText()) : saved[0]?.stage === Number(expected.slice(-1)), `review after ${days} days: ${expected}`, JSON.stringify(saved));
    await page.click('button:has-text("Back to Study")');
  }
  ok(calls.length === aiCalls, 'no AI calls for review');
  ok(errors.length === 0, 'no errors', errors.join('|'));
  await ctx.close();

  ({ ctx, page, errors } = await setup(browser, { signedIn: false }));
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-session [role=alert]');
  ok(/Sign in to use the tutor/.test(await page.locator('.tutor-session').innerText()), 'guests are asked to sign in');
  await ctx.close();
  ({ ctx, page, errors } = await setup(browser, { locked: true }));
  await page.fill('#tutor-topic', 'Moles');
  await page.click('#tutor button:has-text("Start session")');
  await page.waitForSelector('.tutor-session [role=alert]');
  ok(/Family controls/.test(await page.locator('.tutor-session').innerText()), 'family controls block the tutor');
  await ctx.close();
  // Tutor mode in the Meridian chat on Home.
  ({ ctx, page, calls, errors } = await setup(browser));
  await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  const toggle = page.locator('[data-tutor-toggle]');
  ok(await toggle.getAttribute('aria-pressed') === 'false', 'chat starts in coach mode');
  await toggle.click();
  ok(await toggle.getAttribute('aria-pressed') === 'true' && /Quiz me/.test(await page.locator('[data-nadir-chips]').innerText()), 'tutor mode on: study suggestions');
  ok(/paste a problem/.test(await page.locator('#chatInput').getAttribute('placeholder')), 'tutor mode placeholder');
  await page.fill('#chatInput', 'Teach me stoichiometry');
  await page.click('.nadir-form button[type=submit]');
  await page.waitForFunction(() => /Tutor reply/.test(document.querySelector('[data-nadir-log]').innerText));
  const sent = calls.filter(call => call.messages).at(-1);
  ok(sent?.mode === 'tutor' && !('context' in sent), 'tutor chat sends mode and no progress data', JSON.stringify(sent));
  await page.reload({ waitUntil: 'networkidle' });
  ok(await page.locator('[data-tutor-toggle]').getAttribute('aria-pressed') === 'true', 'tutor mode is remembered');
  await page.locator('[data-tutor-toggle]').click();
  await page.fill('#chatInput', 'Plan my day');
  await page.click('.nadir-form button[type=submit]');
  await page.waitForFunction(() => /Coach reply/.test(document.querySelector('[data-nadir-log]').innerText));
  ok('context' in calls.filter(call => call.messages).at(-1) && !calls.filter(call => call.messages).at(-1).mode, 'coach mode sends progress as before');
  const size = await page.locator('[data-tutor-toggle]').boundingBox();
  ok(size.height >= 32, 'toggle is a usable tap target', JSON.stringify(size));
  ok(errors.length === 0, 'no errors in chat', errors.join('|'));
  await ctx.close();
  ({ ctx, page, errors } = await setup(browser, { signedIn: false }));
  await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
  await page.click('[data-tutor-toggle]');
  await page.fill('#chatInput', 'Quiz me on moles');
  await page.click('.nadir-form button[type=submit]');
  await page.waitForFunction(() => /needs AI replies/.test(document.querySelector('[data-nadir-log]').innerText));
  ok(true, 'guests in tutor mode are told it needs AI');
  await ctx.close();
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
