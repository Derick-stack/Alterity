// "Plan for my goal" on Workouts: a built-in plan for guests, an AI plan when signed in (mocked)
// with made-up exercises dropped, and "Use this plan" equipping it into the weekly plan.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const ME = { id: '00000000-0000-4000-8000-000000000001', email: 'me@example.com', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: { provider: 'email' } };

async function setup(browser, { signedIn = false, plan = null, buildProfile = undefined } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  const calls = [];
  await ctx.addInitScript(({ me, signedIn, buildProfile }) => {
    if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutPrefs: { equipment: 'dumbbells' }, buildProfile, accountSync: signedIn ? { migratedUserId: me.id } : {} }));
    if (signedIn && !localStorage.getItem('sb-tkibyqkudkttsuruasyd-auth-token')) localStorage.setItem('sb-tkibyqkudkttsuruasyd-auth-token', JSON.stringify({ access_token: 't', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: me })); if (!localStorage.getItem('alterity-ai-ok')) localStorage.setItem('alterity-ai-ok', JSON.stringify({ user: me.id, ok: true }));
  }, { me: ME, signedIn, buildProfile });
  await ctx.route('**/auth/v1/user**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ME) }));
  await ctx.route('**/rest/v1/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
  await ctx.route('**/functions/v1/nadir-coach', route => { calls.push(JSON.parse(route.request().postData() || '{}')); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(plan) }); });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errors.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  page.on('dialog', d => d.accept());
  return { ctx, page, calls, errors };
}

(async () => {
  const browser = await chromium.launch();

  // 1. Guest: training for a sport, 4 days, built on the device, then equipped.
  {
    const { ctx, page, calls, errors } = await setup(browser);
    await page.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' }); await page.evaluate(() => document.querySelector('#goal-plan').unfold?.());
    const card = page.locator('#goal-plan');
    ok(await card.isVisible(), 'Workouts shows Plan for my goal');
    const goals = await card.locator('.build-option strong').allInnerTexts();
    ok(goals.slice(0, 2).join() === 'Get stronger,Play a sport' && await card.locator('#build-strength').isChecked(), 'goals start with what you can do: strength, then a sport', goals.join());
    ok(!/v-taper|hourglass|toned|waist|hips|slim|physique|body shape|the build|your frame|genetic/i.test(await card.innerText()), 'and none is about how a body looks', await card.innerText());
    ok(!(await card.locator('#plan-sport').isVisible()), 'no sport question until you pick one');
    ok(!(await card.locator('#plan-height').isVisible()), 'height and weight wait until you ask for them');
    await card.getByText('Add height and weight').click();
    await page.setViewportSize({ width: 360, height: 800 });
    const cut = await card.locator('#plan-height, #plan-weight').evaluateAll(boxes => boxes.filter(box => { const ruler = document.createElement('canvas').getContext('2d'); const style = getComputedStyle(box); ruler.font = style.font; return ruler.measureText(box.placeholder).width > box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight); }).map(box => box.placeholder));
    ok(!cut.length, 'the examples in the boxes fit on a phone', cut.join(' | '));
    await page.setViewportSize({ width: 1280, height: 800 });
    await card.locator('label[for="build-sport"]').click();
    await card.locator('#plan-sport').selectOption('soccer');
    await card.getByLabel('Height (optional)').fill('5\'5"');
    await card.getByLabel('Weight (optional)').fill('130 lb');
    await card.getByLabel('Days a week').selectOption('4');
    await card.getByRole('button', { name: 'Build my plan' }).click();
    const result = card.locator('[data-plan-result]');
    await result.locator('h3').waitFor();
    ok(/Soccer plan · 4 days/.test(await result.locator('h3').innerText()), 'plan title matches the goal', await result.locator('h3').innerText());
    ok(await result.locator('.planner-day').count() === 4, 'four training days');
    ok(/hamstrings and quadriceps/.test(await result.innerText()), 'summary names the muscles the sport uses most', await result.innerText());
    ok(/what you can do/.test(await result.innerText()) && !/proportion|genetic|shape/i.test(await result.innerText()), 'the notes are about what you can do, not looks', await result.innerText());
    ok(!calls.length, 'guests never call the AI');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).buildProfile);
    ok(saved.build === 'sport' && saved.sport === 'soccer' && saved.days === 4 && saved.height === '5\'5"', 'answers are remembered', JSON.stringify(saved));
    await result.getByRole('button', { name: 'Use this plan' }).click();
    await page.waitForTimeout(400);
    const confirm = page.getByRole('dialog');
    if (await confirm.count()) { const yes = confirm.getByRole('button').last(); await yes.click(); await page.waitForTimeout(300); }
    const routines = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).workoutRoutines);
    ok(routines.length === 4 && routines.every(routine => routine.exercises.length >= 3), 'Use this plan equips four routines', JSON.stringify(routines.map(r => [r.title, r.exercises.length])));
    ok(routines.some(routine => routine.exercises.some(item => /focus for your goal/.test(item.notes))), 'exercise notes say why');
    ok(errors.length === 0, 'no page errors (guest planner)', errors.join(' | '));
    await ctx.close();
  }

  // 2. Signed in: the AI writes it; an exercise that isn't in the library is dropped.
  {
    const plan = { title: 'Upper-body builder', summary: 'Lats and delts first.', notes: ['Sleep 8 hours.'], days: [
      { title: 'Upper', exercises: [{ id: 'one-arm-db-row', sets: 4, reps: 10, unit: 'reps', rest: 90, why: 'Lats.' }, { id: 'made-up-move', sets: 3, reps: 10, unit: 'reps', rest: 60, why: '?' }, { id: 'seated-db-press', sets: 3, reps: 10, unit: 'reps', rest: 90, why: 'Delts.' }] },
      { title: 'Lower', exercises: [{ id: 'goblet-squat', sets: 3, reps: 10, unit: 'reps', rest: 90, why: 'Legs.' }, { id: 'romanian-deadlift', sets: 3, reps: 10, unit: 'reps', rest: 90, why: 'Hamstrings.' }] }
    ] };
    // Someone who picked “V-taper” before: it opens on the same training under its new name.
    const { ctx, page, calls, errors } = await setup(browser, { signedIn: true, plan, buildProfile: { build: 'v-taper', age: '18-29', height: '', weight: '', days: 3, minutes: 45 } });
    await page.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' }); await page.evaluate(() => document.querySelector('#goal-plan').unfold?.());
    const card = page.locator('#goal-plan');
    await card.getByText('Add height and weight').click();
    await card.getByLabel('Weight (optional)').fill('150 lb');
    await card.getByRole('button', { name: 'Build my plan' }).click();
    await card.locator('[data-plan-result] h3').waitFor();
    const sent = calls.find(call => call.task === 'plan');
    ok(await card.locator('#build-upper').isChecked(), 'an older choice carries over');
    ok(/Upper-body/.test(sent?.profile) && !/taper|waist/i.test(sent.profile) && /150 lb/.test(sent.profile) && /goblet-squat \| Quadriceps \| Kettlebell/.test(sent.catalog), 'AI gets the goal, the answers and the equipment-filtered exercise list', JSON.stringify(sent).slice(0, 200));
    ok(!/barbell-bench-press/.test(sent.catalog), 'barbell moves are left out for a dumbbells-only person');
    ok(/Upper-body builder/.test(await card.innerText()) && /Written by the coach AI/.test(await card.innerText()), 'AI plan is shown and labeled');
    ok(!/made-up-move/.test(await card.locator('[data-plan-result]').innerText()), 'exercises not in the library are dropped');
    ok(errors.length === 0, 'no page errors (AI planner)', errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
