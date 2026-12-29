// Paste messy notes, tap "Organize it for me", and they come back in order: whole, checked and undoable.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8765/';
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {} };
const MESSY = 'mitosis has 4 phases prophase metaphase anaphase telophase\ncells discovered 1665 robert hooke\nmitosis: one cell becomes two\nnucleus holds dna';
const NEAT = '# Cells\n\n## Basics\n- Discovered in 1665 by Robert Hooke\n- Nucleus: holds DNA\n\n## Mitosis\n- Mitosis: one cell becomes two\n- 4 phases: prophase, metaphase, anaphase, telophase';

async function setup(browser, { signedIn = true, consent = true, answer = () => ({ text: NEAT }), notes = [] } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
  const sent = [];
  await ctx.addInitScript(({ me, signedIn, consent, notes }) => {
    if (!location.host) return;
    localStorage.setItem('alterity-whats-new', '9999');
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, studyNotebooks: ['General', 'Bio'], studyNotes: notes, accountSync: { migratedUserId: me.id } }));
    if (consent) localStorage.setItem('alterity-ai-cards-ok', '1');
    if (signedIn) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 864000, expires_at: Math.floor(Date.now() / 1000) + 864000, refresh_token: 'r', user: me }));
  }, { me: ME, signedIn, consent, notes });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ctx.route('**/functions/v1/nadir-coach', async route => {
    const body = JSON.parse(route.request().postData() || '{}'); sent.push(body);
    const { status = 200, ...reply } = await answer(body, sent.length);
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(reply) });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); });
  await page.clock.install();
  await page.goto(BASE + 'focus.html#notes', { waitUntil: 'networkidle' });
  return { ctx, page, sent, errors };
}
const note = page => page.locator('.paste-dialog [data-paste-organize] ~ .field-note');
const settled = page => page.waitForFunction(() => !document.querySelector('[data-paste-organize]').disabled);

(async () => {
  const browser = await chromium.launch();
  { // Paste, tap, done.
    const { ctx, page, sent, errors } = await setup(browser, { consent: false });
    await page.click('#paste-notes');
    await page.click('[data-paste-organize]');
    ok(/Paste or write/.test(await note(page).innerText()) && !sent.length, 'nothing pasted yet: it says so');
    await page.fill('#paste-text', MESSY);
    await page.click('[data-paste-organize]');
    const ask = page.locator('dialog[open]', { hasText: 'Send this to an AI company?' });
    await ask.waitFor();
    ok(!sent.length, 'it asks before anything is sent');
    await ask.getByRole('button', { name: 'No thanks' }).click();
    ok(!sent.length && await page.inputValue('#paste-text') === MESSY, 'no thanks: nothing sent, notes as they were');
    await page.click('[data-paste-organize]');
    await ask.getByRole('button', { name: 'Allow' }).click();
    await page.waitForFunction(() => document.querySelector('#paste-text').value.startsWith('# Cells'));
    ok(sent.length === 1 && sent[0].task === 'notes' && sent[0].action === 'organize' && sent[0].text === MESSY, 'the pasted notes are organized', JSON.stringify(sent));
    ok(/Read it over/.test(await note(page).innerText()), 'it says to read it over', await note(page).innerText());
    const overflow = await page.evaluate(() => { const d = document.querySelector('.paste-dialog'); return d.scrollWidth - d.clientWidth; });
    ok(overflow <= 0, 'fits a phone', String(overflow));
    if (process.env.SHOTS) { await page.locator('[data-paste-organize]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/organize.png` }); }
    await page.click('[data-paste-undo]');
    ok(await page.inputValue('#paste-text') === MESSY && await page.locator('[data-paste-undo]').isHidden(), 'Put mine back restores the original');
    await page.click('[data-paste-organize]');
    await page.waitForFunction(() => document.querySelector('#paste-text').value.startsWith('# Cells'));
    await page.click('.paste-dialog button[value=ok]');
    await page.waitForSelector('.note-body');
    ok(await page.locator('.note-body').first().inputValue() === NEAT, 'saving keeps the organized version');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes[0]);
    ok(saved.title === 'Cells', 'the title comes from the notes', saved.title);
    ok(!errors.length, 'no page errors', errors.join(' | '));
    await ctx.close();
  }
  { // Long notes: every part is sent, busy is retried, a failure changes nothing.
    const long = Array.from({ length: 170 }, (_, i) => `Fact ${i}: thing ${i} happened in ${1500 + i} because of reason number ${i}, says the book.`).join('\n').slice(0, 14000);
    let mode = 'busy-once';
    const { ctx, page, sent, errors } = await setup(browser, { answer: (body, count) => (mode === 'busy-once' && count === 2 ? { status: 429, error: 'Busy' } : mode === 'fail' ? { status: 502, error: 'x' } : { text: body.text }) });
    await page.click('#paste-notes');
    await page.fill('#paste-text', long);
    await page.click('[data-paste-organize]');
    await page.waitForFunction(() => /busy\. Trying again/.test(document.querySelector('.paste-dialog').innerText));
    ok(await page.locator('.paste-dialog button[value=ok]').isDisabled(), 'can’t save halfway through');
    await page.clock.fastForward(16000);
    await settled(page);
    ok(sent.length === 3 && sent.every(call => call.text.length <= 12000), 'a long note goes in parts, and a busy part is tried again', sent.map(call => call.text.length).join());
    const result = await page.inputValue('#paste-text');
    ok(result.replace(/\s/g, '') === long.replace(/\s/g, ''), 'nothing is cut off', `${result.length} of ${long.length}`);
    mode = 'fail'; sent.length = 0;
    await page.fill('#paste-text', long);
    await page.click('[data-paste-organize]');
    await settled(page);
    ok(await page.inputValue('#paste-text') === long && /unchanged/.test(await note(page).innerText()), 'if AI fails, the notes stay as they were');
    ok(!errors.length, 'no page errors (long notes)', errors.join(' | '));
    await ctx.close();
  }
  { // A lost number is pointed out; closing the box early is safe; signed out says so.
    let release;
    const { ctx, page, errors } = await setup(browser, { answer: async (body, count) => { if (count === 2) await new Promise(r => { release = r; }); return { text: NEAT.replace('in 1665 ', '') }; } });
    await page.click('#paste-notes');
    await page.fill('#paste-text', MESSY);
    await page.click('[data-paste-organize]');
    await settled(page);
    ok(/1665/.test(await note(page).innerText()), 'a number that went missing is pointed out', await note(page).innerText());
    await page.click('[data-paste-organize]');
    await page.waitForTimeout(200);
    await page.locator('.paste-dialog button[value=cancel]').click();
    release?.();
    await page.waitForTimeout(300);
    ok(await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).studyNotes.length) === 0 && !errors.length, 'closing while it works saves nothing and breaks nothing', errors.join(' | '));
    await ctx.close();
    const out = await setup(browser, { signedIn: false });
    await out.page.click('#paste-notes');
    await out.page.fill('#paste-text', MESSY);
    await out.page.click('[data-paste-organize]');
    await settled(out.page);
    ok(/Sign in/.test(await note(out.page).innerText()) && !out.sent.length && await out.page.inputValue('#paste-text') === MESSY, 'signed out: it says to sign in');
    await out.ctx.close();
  }
  { // The ✨ AI menu on a saved note: a long note is read whole, and "add below" never cuts anything off.
    const body = Array.from({ length: 150 }, (_, i) => `Line ${i} has the fact ${2000 + i} in it, which matters for the test on Friday, so learn it well.`).join('\n').slice(0, 13000);
    const { ctx, page, sent } = await setup(browser, { answer: b => ({ text: b.text }), notes: [{ id: 'n1', title: 'Long', body, notebook: 'Bio', createdAt: 1, updatedAt: 1 }] });
    await page.locator('.note-item').first().click();
    await page.click('[data-note-ai]');
    await page.click('[data-tool="organize"]');
    await page.locator('.note-ai-preview').waitFor();
    ok(sent.length === 2 && (await page.inputValue('.note-ai-preview')).replace(/\s/g, '') === body.replace(/\s/g, ''), 'the AI menu reads a long note whole too');
    await page.getByRole('button', { name: 'Add below my note' }).click();
    ok(await page.locator('.note-tools-dialog').isVisible() && /too long for one note/.test(await page.locator('.note-tools-dialog').innerText()), 'too long to add below: it says so instead of cutting it off');
    await page.getByRole('button', { name: 'Replace my note' }).click();
    ok((await page.locator('.note-body').first().inputValue()).length >= body.length - 5, 'replacing keeps the whole note');
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
