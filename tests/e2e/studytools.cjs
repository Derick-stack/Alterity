// Study tools: upload notes (text here, PDFs and photos by AI), units and cheat sheets, the work checker
// with a photo, 1/3/7-day review, weak topics, today's plan and streak, grade calculator, timed tests,
// speaking practice and shared quizzes. AI and the database are mocked.
const { chromium } = require('playwright');
const { writeFileSync, mkdtempSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const dir = mkdtempSync(join(tmpdir(), 'tools-'));
const file = (name, body) => { const path = join(dir, name); writeFileSync(path, body); return path; };
const LESSON = { title: 'Stoichiometry', sheet: [{ label: 'Mole ratio', text: 'from the balanced equation' }], teach: [{ step: 'Balance first', why: 'ratios need it' }], example: { problem: '2H2 + O2', steps: [{ step: '2:1', why: 'coefficients' }], answer: '2 mol' } };
const GRADE = { verdict: 'incorrect', checked_solution: 'x = 6', lines: [{ line: '2x = 12', ok: true, note: '' }, { line: 'x = 7', ok: false, note: '12 / 2 is 6' }], wrong_step: 'Dividing 12 by 2', why: 'arithmetic slip', similar: { question: 'Solve 3x + 1 = 10', hint: 'subtract first' } };
const day = 864e5;
const tomorrow = require('../filled-state.cjs').day(1);
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();

async function setup(browser, extra = {}, { clock = false, noon = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const calls = [];
  await ctx.addInitScript(({ me, extra }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Chem', 'French'], accountSync: { migratedUserId: me.id }, ...extra }));
    localStorage.setItem('alterity-ai-cards-ok', '1');
    if (!localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
    // A stand-in microphone: "hears" whatever the test sets.
    window.SpeechRecognition = class { start() { setTimeout(() => { this.onresult?.({ results: [[{ transcript: window.heard || '' }]] }); this.onend?.(); }, 20); } };
  }, { me: ME, extra });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', route => {
    const url = route.request().url();
    calls.push({ url, body: route.request().postData() });
    if (url.includes('/rpc/share_quiz')) return route.fulfill({ status: 200, contentType: 'application/json', body: '"ABCDEF123456"' });
    if (url.includes('/rpc/open_shared_quiz')) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ title: 'Friend’s moles quiz', deck: 'Chem', mine: false, questions: [{ q: 'Moles in 36 g water?', choices: ['1', '2', '3', '4'], answer: 1, explain: '36/18', topic: 'moles', level: 'easy' }, { q: 'bad', choices: ['x'], answer: 0 }] }]) });
    return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
  });
  await ctx.route('**/functions/v1/nadir-coach', route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    const reply = body.task === 'extract' ? (body.kind === 'work' ? { title: '', text: '2x = 12\nx = 7' } : { title: 'Unit 3 study guide', text: '## Stoichiometry\nMole ratio: from the balanced equation' })
      : body.step === 'lesson' ? LESSON : body.step === 'grade' ? GRADE : { error: 'x' };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(reply) });
  });
  const page = await ctx.newPage();
  if (clock) await page.clock.install();
  // Today's plan only fits sessions into time left today, so pin the page to midday (late-night runs had no slot).
  if (noon) { const d = new Date(); d.setHours(12, 0, 0, 0); await page.clock.setFixedTime(d); }
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  return { ctx, page, calls, errors };
}
const open = async (page, hash = 'study') => { await page.goto(BASE + `focus.html#${hash}`, { waitUntil: 'networkidle' }); };
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
const fold = async (page, id) => { await page.locator(`#${id} > summary`).click(); };

(async () => {
  const browser = await chromium.launch();

  // 1. Upload notes and units
  let { ctx, page, calls, errors } = await setup(browser);
  await open(page, 'notes');
  await page.locator('#notebook-chips button', { hasText: 'Chem' }).click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#upload-notes')]);
  await chooser.setFiles(file('moles.txt', 'Mole: 6.022 x 10^23 particles\nMolar mass: grams per mole'));
  await page.waitForFunction(() => /Mole:/.test(document.querySelector('#paste-text')?.value || ''));
  ok(await page.inputValue('#paste-title-input') === 'moles', 'text file read on the device, title from the file name');
  ok(!calls.some(call => call.task === 'extract'), 'text files are never sent to AI');
  await page.fill('#paste-unit', 'Stoichiometry');
  await page.selectOption('.paste-dialog select', 'Chem');
  await page.click('.paste-dialog button[value=ok]');
  await page.waitForSelector('#note-unit');
  ok(await page.inputValue('#note-unit') === 'Stoichiometry', 'note saved with its unit');
  ok(/Chem › Stoichiometry/.test(await page.locator('#note-list').innerText()), 'note list shows class › unit');
  ok(await page.locator('.unit-chip', { hasText: 'Stoichiometry' }).count() === 1, 'unit chip appears under the class');
  await page.click('.note-back');
  await page.click('#paste-notes');
  await page.setInputFiles('#paste-file', file('guide.pdf', '%PDF-1.4 fake'));
  await page.waitForFunction(() => /Mole ratio/.test(document.querySelector('#paste-text')?.value || ''));
  const extract = calls.find(call => call.task === 'extract');
  ok(extract?.mime === 'application/pdf' && extract.kind === 'notes' && extract.data.length > 4, 'PDF sent to the AI reader with its type');
  ok(await page.inputValue('#paste-title-input') === 'Unit 3 study guide' && /Check the text/.test(await page.locator('.paste-upload').innerText()), 'read text shown for review before saving');
  await page.click('.paste-dialog button[value=cancel]');
  ok(errors.length === 0, 'no errors (notes)', errors.join('|'));
  await ctx.close();

  // 2. Units fold: cheat sheet saved as a note; work checker with a photo
  ({ ctx, page, calls, errors } = await setup(browser, { studyNotes: [{ id: 'n1', title: 'Moles', notebook: 'Chem', unit: 'Stoichiometry', body: 'Mole ratio: from the balanced equation\nMolar mass: g/mol', createdAt: 1, updatedAt: 1 }] }));
  await open(page);
  ok(await page.locator('#study-tools details[open]').count() === 0, 'study tools start folded');
  await fold(page, 'units');
  await page.click('[data-cheat-sheet="Stoichiometry"]');
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes.some(note => /Cheat sheet/.test(note.title)));
  const lessonCall = calls.find(call => call.step === 'lesson');
  ok(lessonCall?.topic === 'Stoichiometry' && /Molar mass/.test(lessonCall.notes), 'cheat sheet uses that unit’s notes');
  const sheet = (await state(page)).studyNotes.find(note => /Cheat sheet/.test(note.title));
  ok(sheet.unit === 'Stoichiometry' && sheet.notebook === 'Chem' && /Mole ratio: from the balanced equation/.test(sheet.body) && /Written by AI/.test(sheet.body), 'saved as a note in the unit, marked as AI-written');
  await page.fill('#tutor-topic', 'Stoichiometry');
  await page.selectOption('#tutor-class', 'Chem');
  ok(/Use my Stoichiometry notes/.test(await page.locator('#tutor .check-row').innerText()), 'tutor offers the unit’s notes when the topic is a unit');
  await page.locator('#work-checker > summary').click();
  await page.fill('#check-problem', 'Solve 2x + 5 = 17');
  await page.setInputFiles('#work-checker input[type=file]', file('work.jpg', 'fake jpeg'));
  await page.waitForFunction(() => /x = 7/.test(document.querySelector('#check-work').value));
  ok(calls.some(call => call.task === 'extract' && call.kind === 'work'), 'photo of handwritten work is typed out first, for you to check');
  await page.click('#work-checker button:has-text("Check my work")');
  await page.waitForSelector('.tutor-verdict');
  const checked = await page.locator('.tutor-session').innerText();
  ok(/work checker/i.test(checked) && /12 \/ 2 is 6/.test(checked) && /Where it went wrong: Dividing/.test(checked), 'work checker: line by line, the exact wrong step');
  ok(await page.locator('.tutor-steps').count() === 0, 'no lesson steps in the work checker');
  await page.click('.tutor-session button:has-text("Done")');
  ok(await page.isVisible('#tutor'), 'Done goes back to Study');
  ok(errors.length === 0, 'no errors (units, checker)', errors.join('|'));
  await ctx.close();

  // 3. Spaced review, weak topics, today's plan, streak
  const missed = { id: 'm1', deck: 'Chem', topic: 'Moles', question: 'Molar mass of CO2?', choices: ['28', '32', '44', '12'], answer: 2, explanations: ['', '', '', ''], misses: 3, stage: 0, lastMissed: Date.now() - 2 * day, due: 1 };
  ({ ctx, page, errors } = await setup(browser, { studyMissed: [missed], studyExams: { Chem: tomorrow }, studyDays: { [today]: 4 } }, { noon: true }));
  await open(page);
  ok(/1 due/.test(await page.locator('[data-review-missed]').innerText()) && /after 1, 3 and 7 days/.test(await page.locator('[data-review-when]').innerText()), 'missed questions show what’s due and the 1/3/7 schedule');
  ok(/Chem · \d+ min/.test(await page.locator('#today-plan .tool-sum').innerText()), 'today’s plan shows the class with a test tomorrow without opening it', await page.locator('#today-plan .tool-sum').innerText());
  await fold(page, 'today-plan');
  ok(/Studied 1 of the last 7 days/.test(await page.locator('[data-study-week]').innerText()), 'how much you studied this week, in plain words', await page.locator('[data-study-week]').innerText());
  ok(/1 missed question/.test(await page.locator('#today-plan').innerText()), 'plan lists missed questions due');
  await fold(page, 'weak-topics');
  ok(/Moles/.test(await page.locator('#weak-topics').innerText()) && /missed 3×/.test(await page.locator('#weak-topics').innerText()), 'weak topics list what you miss');
  await page.click('[data-review-missed]');
  ok(/Review 1 of 3/.test(await page.locator('.tutor-session').innerText()), 'review shows which of the three reviews this is');
  await page.locator('.quiz-choice', { hasText: '44' }).click();
  let saved = (await state(page)).studyMissed[0];
  const pageNow = await page.evaluate(() => Date.now());
  ok(saved.stage === 1 && Math.abs(saved.due - (pageNow + 3 * day)) < 24 * 3600e3, 'right on a due question: back in 3 days', JSON.stringify(saved));
  await page.click('.tutor-session button:has-text("Next")');
  ok(/moved on/.test(await page.locator('.tutor-session').innerText()), 'summary says what moved on');
  ok(errors.length === 0, 'no errors (review, plan)', errors.join('|'));
  await ctx.close();

  // 4. Grade calculator
  ({ ctx, page, errors } = await setup(browser));
  await open(page);
  await fold(page, 'grade-calculator');
  await page.selectOption('#grade-class', 'Chem');
  await page.fill('#grade-s-tests', '88, 92');
  await page.fill('#grade-s-quizzes', '95');
  await page.fill('#grade-s-homework', '100');
  ok(/92\.8% \(A−\)/.test(await page.locator('[data-grade-now]').innerText()), 'weighted grade with 55/35/10', await page.locator('[data-grade-now]').innerText());
  ok(/need 75 on your next test/.test(await page.locator('[data-grade-need]').innerText()), 'score needed on the next test for an A');
  await page.selectOption('#grade-target', '80');
  ok(/need 21 on your next test/.test(await page.locator('[data-grade-need]').innerText()), 'a B needs only 21 next time');
  await page.selectOption('#grade-target', '70');
  ok(/above 70/.test(await page.locator('[data-grade-need]').innerText()), 'goal can change');
  await page.reload({ waitUntil: 'networkidle' });
  await fold(page, 'grade-calculator');
  await page.selectOption('#grade-class', 'Chem');
  ok(await page.inputValue('#grade-s-tests') === '88, 92', 'scores are saved');
  ok(errors.length === 0, 'no errors (grades)', errors.join('|'));
  await ctx.close();

  // 5. Speaking practice
  ({ ctx, page, errors } = await setup(browser));
  await open(page);
  await fold(page, 'speaking');
  const phrase = await page.locator('.speak-target').innerText();
  await page.evaluate(text => { window.heard = text.toLowerCase().replace(/[?.!,]/g, ''); }, phrase);
  await page.click('[data-speak]');
  await page.waitForSelector('.speak-result');
  ok(/Great: 100%/.test(await page.locator('.speak-result').innerText()), 'saying the phrase right scores 100%', phrase);
  await page.evaluate(() => { window.heard = 'bonjour'; });
  await page.click('[data-speak]');
  await page.waitForFunction(() => !/100%/.test(document.querySelector('.speak-result')?.innerText || '100%'));
  ok(await page.locator('.speak-words .is-missed').count() > 0, 'words not heard are marked');
  ok(errors.length === 0, 'no errors (speaking)', errors.join('|'));
  await ctx.close();

  // 6. Timed test and sharing
  const questions = [0, 1, 2, 3].map(i => ({ id: `q${i}`, q: `Question ${i}`, choices: ['a', 'b', 'c', 'd'], answer: 0, explain: '', topic: 'moles', level: 'easy' }));
  ({ ctx, page, calls, errors } = await setup(browser, { studyTests: [{ id: 't1', title: 'Chem quiz', deck: 'Chem', difficulty: 'easy', source: 'cards', timer: 30, createdAt: 1, best: 0, mastered: false, attempts: 0, mistakes: {}, weak: {}, questions }] }, { clock: true }));
  await open(page);
  ok(/30s a question/.test(await page.locator('.mastery-item').innerText()), 'timed test labeled');
  await page.locator('.mastery-item button', { hasText: 'Start' }).click();
  ok(/2:00/.test(await page.locator('[data-test-clock]').innerText()), 'countdown: 4 questions × 30 s');
  await page.locator('.quiz-choice').first().click();
  await page.clock.runFor(121_000);
  await page.waitForSelector('.time-up');
  ok(/Time’s up/.test(await page.locator('.mastery-result').innerText()), 'time’s up: round ends, unanswered count as missed');
  await page.click('.mastery-result button:has-text("Back to Study")');
  await page.click('[data-share-test="t1"]');
  await page.click('dialog button:has-text("Share")');
  await page.waitForSelector('[data-share-code]');
  ok(await page.locator('[data-share-code]').innerText() === 'ABCDEF123456', 'share gives a code');
  const share = calls.find(call => /share_quiz/.test(call.url || ''));
  ok(share && !/me@example|"best"|attempts/.test(share.body) && /Question 0/.test(share.body), 'only the questions are shared: no scores or account details', share?.body?.slice(0, 120));
  await page.click('.share-dialog button:has-text("Done")');
  ok(errors.length === 0, 'no errors (timer, share)', errors.join('|'));
  await ctx.close();

  ({ ctx, page, calls, errors } = await setup(browser));
  await open(page, 'quiz=ABCDEF123456');
  await page.waitForSelector('.shared-quiz-dialog');
  ok(/Friend’s moles quiz/.test(await page.locator('.shared-quiz-dialog').innerText()) && /1 question/.test(await page.locator('.shared-quiz-dialog').innerText()), 'a shared link opens a preview (broken questions dropped)');
  await page.click('.shared-quiz-dialog button:has-text("Add to my tests")');
  const tests = (await state(page)).studyTests;
  ok(tests.length === 1 && tests[0].source === 'shared' && tests[0].questions.length === 1, 'added to your mastery tests as shared', JSON.stringify(tests[0]?.source));
  ok(/shared/.test(await page.locator('.mastery-item').innerText()) && await page.locator('[data-share-test]').count() === 0, 'a shared quiz is labeled and can’t be re-shared');
  await fold(page, 'shared-quizzes');
  await page.fill('#shared-code', 'abcdef123456');
  await page.click('#shared-quizzes button:has-text("Open")');
  await page.waitForSelector('.shared-quiz-dialog');
  await page.click('.shared-quiz-dialog button:has-text("Report this quiz")');
  await page.waitForFunction(() => !document.querySelector('.shared-quiz-dialog'));
  const report = calls.find(call => /content_reports/.test(call.url || ''));
  ok(report && /"kind":"quiz"/.test(report.body) && /ABCDEF123456/.test(report.body), 'a shared quiz can be reported', report?.body);
  ok(errors.length === 0, 'no errors (open shared)', errors.join('|'));
  await ctx.close();

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
