// Meridian as an assistant: AI-proposed actions (checked, confirmed, logged), the editable study plan,
// follow-up buttons, Stop, interrupting, retry after a failure, style suggestions and "How personal". AI is mocked.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };
const day = offset => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SEED = { onboarding: { completed: true, skipped: true, startedAt: 1 }, goals: [{ id: 'g1', title: 'Learn electrical circuits', done: false, date: day(0), dueDate: '', target: 0, unit: '', log: [], steps: [] }] };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(({ me, seed }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ ...seed, accountSync: { migratedUserId: me.id } }));
    localStorage.setItem('alterity-folds', JSON.stringify({ 'home-more': 'open' }));
    if (!localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
  }, { me: ME, seed: SEED });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }));
  const calls = [];
  let reply = () => ({ body: 'Hello.' });
  await ctx.route('**/functions/v1/nadir-coach', async route => {
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push(body);
    const next = reply(body);
    if (next.wait) await new Promise(resolve => setTimeout(resolve, next.wait));
    try { await route.fulfill({ status: next.status || 200, contentType: next.status ? 'application/json' : 'text/plain; charset=utf-8', body: next.status ? '{"error":"x"}' : next.body }); } catch { /* Aborted by Stop. */ }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(BASE + 'index.html#nadir', { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-nadir-mode][data-mode="ai"]', { state: 'attached' });
  const ask = async text => { await page.fill('#chatInput', text); await page.click('[data-nadir-form] button[type="submit"]'); };
  const lastBot = () => page.locator('.nadir-bot').last();
  const settle = () => page.waitForFunction(() => document.querySelector('[data-nadir-form] button[type="submit"]').textContent === 'Send');

  // 1. Tools and context go with the message.
  await ask('hi');
  await settle();
  const sent = calls.at(-1);
  ok(Array.isArray(sent.tools) && sent.tools.includes('add_goal') && sent.tools.includes('study_plan'), 'allowed tools are sent', JSON.stringify(sent.tools));
  ok(/Today: \d{4}-\d{2}-\d{2}/.test(sent.context), 'today’s date goes along for real dates');

  // 2. A proposed goal: shown for review, saved only on confirm, then said to be saved.
  reply = () => ({ body: 'I’d save that as a goal.\nACTION: {"tool":"add_goal","args":{"title":"Run a 5k","due":"' + day(30) + '"}}\nNEXT: Add a running habit | Plan my first week' });
  await ask('I keep saying I’ll run a 5k someday, help me actually do it next month');
  await settle();
  ok(!(await lastBot().innerText()).includes('ACTION'), 'the ACTION line is never shown');
  ok(await lastBot().locator('.nadir-proposal').count() === 1 && /Run a 5k/.test(await lastBot().locator('.nadir-proposal').innerText()), 'the proposal card shows');
  ok(!(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).goals.some(goal => goal.title === 'Run a 5k'))), 'nothing saved before confirming');
  ok(await lastBot().locator('button.nadir-action:has-text("Add a running habit")').count() === 1, 'NEXT becomes tappable follow-ups');
  await lastBot().locator('[data-confirm]').click();
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).goals.some(goal => goal.title === 'Run a 5k')), 'saved after confirming');
  ok(/Saved “Run a 5k”/.test(await lastBot().innerText()), 'the reply says saved only after it is');

  // 3. A blocked action: refused and said plainly.
  reply = () => ({ body: 'Sure.\nACTION: {"tool":"delete_account","args":{}}' });
  await ask('Just get rid of everything I ever saved');
  await settle();
  ok(await lastBot().locator('[data-blocked]').count() === 1 && await lastBot().locator('.nadir-proposal').count() === 0, 'an unknown tool is blocked, no card');

  // 4. Editable study plan: untick one, change a title, save.
  reply = () => ({ body: 'Here’s a 3-day plan.\nACTION: ' + JSON.stringify({ tool: 'study_plan', args: { name: 'Physics test', sessions: [{ title: 'Kinematics', date: day(1), time: '16:00', minutes: 30 }, { title: 'Forces', date: day(2), time: '16:00', minutes: 30 }, { title: 'Practice test', date: day(3), time: '16:00', minutes: 45 }] } }) });
  await ask('Plan my physics studying for this week');
  await settle();
  const plan = lastBot().locator('[data-plan-edit] li');
  ok(await plan.count() === 3, 'three editable sessions');
  await plan.nth(1).locator('input[type=checkbox]').uncheck();
  await plan.nth(0).locator('input[type=text]').fill('Kinematics review');
  await lastBot().locator('[data-confirm]').click();
  const events = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).calendarEvents.map(event => event.title));
  ok(events.includes('Kinematics review') && events.includes('Practice test') && !events.includes('Forces'), 'edits are saved, unticked skipped', JSON.stringify(events));
  ok(/Saved 2 study sessions/.test(await lastBot().innerText()), 'says how many were saved');

  // 5. Follow-up edit: change the deadline.
  reply = () => ({ body: 'Moving it.\nACTION: {"tool":"update_goal","args":{"title":"Run a 5k","due":"' + day(40) + '"}}' });
  await ask('Change the deadline to later');
  await settle();
  await lastBot().locator('[data-confirm]').click();
  ok(await page.evaluate(d => JSON.parse(localStorage.getItem('lassitude')).goals.find(goal => goal.title === 'Run a 5k').dueDate === d, day(40)), 'a follow-up changes the deadline');

  // 6. Stop keeps what was written; nothing gets stuck.
  reply = () => ({ body: 'This is a long answer', wait: 2500 });
  await ask('Tell me about Newton');
  await page.waitForFunction(() => document.querySelector('[data-nadir-form] button[type="submit"]').textContent === 'Stop');
  await page.click('[data-nadir-form] button[type="submit"]');
  await settle();
  ok(/Stopped/.test(await lastBot().innerText()), 'Stop ends the reply and says so');

  // 7. Interrupting: a new question while one is being written replaces it.
  reply = body => (/first/.test(body.messages.at(-1).content) ? { body: 'First', wait: 2500 } : { body: 'Answer to the second' });
  await ask('first question');
  await page.waitForFunction(() => document.querySelector('[data-nadir-form] button[type="submit"]').textContent === 'Stop');
  await page.fill('#chatInput', 'second question');
  await page.press('#chatInput', 'Enter');
  await page.waitForFunction(() => /Answer to the second/.test(document.querySelector('[data-nadir-log]').innerText));
  ok(true, 'a new question while writing stops the old one and answers the new one');
  await settle();

  // 8. A failure keeps the question for a retry.
  reply = () => ({ status: 503 });
  await ask('Give me three ideas for my history project');
  await settle();
  ok(await lastBot().locator('button.nadir-action:has-text("Try again with AI")').count() === 1, 'AI failure: built-in reply plus Try again');
  ok(/Why: The AI service didn’t answer \(error 503: x\)/.test(await lastBot().innerText()), 'and says why', await lastBot().innerText());
  const before = calls.length;
  await ask('What’s 2 + 2');
  await settle();
  ok(/2 \+ 2 = 4/.test(await lastBot().innerText()) && calls.length === before, '2 + 2 is answered on the device, no AI call');
  // Tutor mode: an AI failure says so honestly instead of "sign in".
  await page.click('[data-tutor-toggle]');
  await ask('Teach me Newton’s second law');
  await settle();
  const tutorSays = await lastBot().innerText();
  ok(/couldn’t reach the AI/.test(tutorSays) && !/Sign in/.test(tutorSays) && /Why:/.test(tutorSays), 'tutor failure explains itself, no “sign in” when signed in', tutorSays);
  await page.click('[data-tutor-toggle]');

  // 9. Asking for shorter answers twice offers to make it the default.
  reply = () => ({ body: 'Shorter.' });
  await ask('make it shorter');
  await settle();
  await ask('too long, shorter please');
  await settle();
  ok(await lastBot().locator('[data-style-yes]').count() === 1, 'style suggestion offered after two asks');
  await lastBot().locator('[data-style-yes]').click();
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).appPrefs.aiStyle === 'short'), 'and saved only when accepted');

  // 10. Minimal personalization: no goals, no tools except open_page.
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('lassitude')); s.appPrefs.aiLevel = 'minimal'; localStorage.setItem('lassitude', JSON.stringify(s)); });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('[data-nadir-mode][data-mode="ai"]', { state: 'attached' });
  await ask('hi again');
  await settle();
  ok(!/electrical/i.test(calls.at(-1).context) && JSON.stringify(calls.at(-1).tools) === '["open_page"]', 'minimal: no goals sent, no change tools', calls.at(-1).context);

  // 11. Settings shows the action history.
  await page.goto(BASE + 'settings.html#chat', { waitUntil: 'networkidle' });
  const history = await page.locator('#ai-action-log').innerText();
  ok(/Done: Save “Run a 5k”/.test(history) && /Blocked/.test(history), 'Settings lists what was proposed, done and blocked', history.slice(0, 300));
  ok(await page.locator('#ai-level').inputValue() === 'minimal', 'How personal shows the saved level');
  ok(errors.length === 0, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
