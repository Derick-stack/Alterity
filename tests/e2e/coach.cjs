const { chromium } = require('playwright');
const ok = (l, c, e = '') => console.log(`${c ? 'PASS' : 'FAIL'} ${l}${e ? ' — ' + String(e).slice(0, 240) : ''}`);
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ onboarding: { completed: true, skipped: true, startedAt: 1 } })); });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(e.message); }); // Chromium cancelling its own page transition under load isn't a site error
  await p.goto('http://localhost:8765/workouts.html'); await p.waitForTimeout(900);
  const plan = 'Monday - Push\nChest:\nBench press 3x10\nTriceps:\nSkull crushers 3x12\nAbs:\nHanging leg raises 3x12\nCrunches 3x20\nThursday - Pull\nBack\nPull ups 3x8\nBiceps\nDB curls 3x12';
  await p.fill('#coach-input', plan); await p.click('#coach-form button[type=submit]'); await p.waitForTimeout(800);
  const log = await p.textContent('#coach-log').catch(() => p.textContent('body'));
  ok('Coach: no fake "Abs" exercise', !/\bAbs ·|Abs 3/.test(log), log.slice(-400));
  const equip = p.locator('#coach-log button', { hasText: 'Save to my week' }).last();
  await equip.click(); await p.waitForTimeout(400);
  const preview = await p.textContent('dialog[open]');
  ok('Preview: two workouts on two days', /2 different workouts on 2 days/.test(preview), preview.slice(0, 200));
  ok('Preview: section headings shown', /Chest/.test(preview) && /Triceps/.test(preview) && /Abs/.test(preview) && /Biceps/.test(preview));
  const nums = await p.$$eval('dialog[open] ol', ols => ols.map(ol => [...ol.children].filter(li => !li.classList.contains('plan-part')).map(li => li.getBoundingClientRect().height > 0).length));
  ok('Preview: exercise counts per day', nums.join() === '4,2', nums.join());
  
  await p.click('dialog[open] button[value=confirm]'); await p.waitForTimeout(400);
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  const push = st.workoutRoutines.find(r => r.title === 'Push');
  ok('Saved: Push on Monday keeps sections', push && push.days.join() === '1' && push.exercises.map(e => e.section).join() === 'Chest,Triceps,Abs,Abs', push && push.exercises.map(e => e.section).join());
  ok('No page errors', !errs.length, errs.join(' | '));

  // ---- What people say to it ("save it", "start my workout", "my back hurts"), on a phone ----
  const PLAN = 'Monday - Push\nBench press 3x10\nOverhead press 3x8\nThursday - Pull\nPull ups 3x8\nDB curls 3x12';
  const today = new Date().getDay();
  const mine = [{ id: 'r1', title: 'Push', days: [today], active: true, exercises: [{ id: 'barbell-bench-press', name: 'Bench press', sets: 3, reps: 10, unit: 'reps', weight: 0, rest: 90 }] }, { id: 'r2', title: 'Pull', days: [(today + 2) % 7], active: true, exercises: [{ id: 'lat-pulldown', name: 'Lat pulldown', sets: 3, reps: 10, unit: 'reps', weight: 0, rest: 90 }] }];
  async function talk(name, routines, steps) {
    const phone = await b.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
    await phone.addInitScript(r => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutRoutines: r })); }, routines);
    const page = await phone.newPage(); page.on('pageerror', e => { if (!/^Transition was aborted because of invalid state/.test(e.message)) errs.push(`${name}: ${e.message}`); });
    const open = async () => { await page.goto('http://localhost:8765/workouts.html'); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true'); await page.waitForTimeout(200); };
    await open();
    const last = () => page.evaluate(() => [...document.querySelectorAll('#coach-log .coach-msg')].at(-1).innerText.replace(/\s+/g, ' ').trim());
    const say = async text => {
      const before = await page.locator('#coach-log .coach-msg').count();
      await page.fill('#coach-input', text); await page.click('#coach-form button[type=submit]');
      await page.waitForFunction(n => (document.querySelectorAll('#coach-log .coach-msg').length >= n + 2 && !document.querySelector('#coach-log .ai-typing-indicator')) || document.querySelector('dialog[open]') || !document.querySelector('#active-workout').hidden, before, { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(120); return last();
    };
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
    const dialog = value => page.click(`dialog[open] button[value=${value}]`).then(() => page.waitForTimeout(300));
    const training = () => page.evaluate(() => !document.querySelector('#active-workout').hidden && document.querySelector('#session-title').textContent);
    await steps({ page, say, last, state, dialog, training, open });
    await phone.close();
  }
  const HELPLESS = /^I can show today’s workout/;

  // A plan it read is saved with words, the same way as with its button.
  for (const yes of ['save it', 'confirm', 'yes', 'looks good', 'yess save it to my week']) await talk(yes, [], async ({ page, say, dialog, state, last }) => {
    const read = await say(PLAN);
    ok(`Plan: “${yes}” is offered as an answer`, /tap “Save to my week” or say “yes”/.test(read), read.slice(0, 200));
    await say(yes);
    ok(`Plan: “${yes}” opens the last check`, await page.locator('dialog[open]').count() === 1 && /Equip your plan/.test(await page.textContent('dialog[open]')), await last());
    if (!await page.locator('dialog[open]').count()) return;
    await dialog('confirm');
    ok(`Plan: “${yes}” saves it`, (await state()).workoutRoutines.map(r => r.title).join() === 'Push,Pull' && /Equipped/.test(await last()), await last());
    const again = await say('confirm');
    ok(`Plan: “confirm” once more says it’s done`, /already|in your week/i.test(again) && !HELPLESS.test(again), again);
  });
  await talk('no', [], async ({ page, say, dialog, state, last }) => {
    await say(PLAN);
    const no = await say('no');
    ok('Plan: “no” leaves the week alone, in words', /stays as it is/.test(no) && !(await state()).workoutRoutines?.length, no);
    await say('actually yes');
    ok('Plan: “actually yes” still works', await page.locator('dialog[open]').count() === 1, await last());
    if (await page.locator('dialog[open]').count()) await dialog('cancel');
    ok('Plan: saying no in the last check gets an answer too', /nothing changed/i.test(await last()), await last());
    const did = await say('did you save it?');
    ok('Plan: “did you save it?” is answered honestly', /not yet/i.test(did), did);
    const how = await say('how do i save it');
    ok('Plan: “how do I save it” names the button', /Save to my week/.test(how) && !HELPLESS.test(how), how);
    const wrong = await say('wrong day');
    ok('Plan: “wrong day” puts your plan back in the box', /back in the box/i.test(wrong) && /Bench press 3x10/.test(await page.inputValue('#coach-input')), wrong);
    for (const words of ['no, friday', 'make it 5 sets', 'its friday not thursday']) { const got = await say(words); ok(`Plan: so does “${words}”`, /back in the box/i.test(got) && /Bench press 3x10/.test(await page.inputValue('#coach-input')), got); }
  });
  await talk('undo', mine, async ({ page, say, dialog, state, last }) => {
    await say(PLAN); await say('yes'); await dialog('confirm');
    const active = async () => (await state()).workoutRoutines.filter(r => r.active).map(r => r.id.startsWith('routine-')).join();
    ok('Undo: the new plan takes the place of the old one', await active() === 'true,true', await active());
    const back = await say('undo');
    ok('Undo: “undo” puts the old plan back', /back to how it was/.test(back) && (await state()).workoutRoutines.map(r => r.id).join() === 'r1,r2' && await active() === 'false,false', back);
    await say('yes');
    ok('Undo: and “yes” after that asks again', await page.locator('dialog[open]').count() === 1, await last());
    await dialog('confirm'); await page.locator('.toast-action', { hasText: 'Undo' }).last().click(); await page.waitForTimeout(200);
    ok('Undo: the button on the message does the same', (await state()).workoutRoutines.map(r => r.id).join() === 'r1,r2' && /back to how it was/.test(await last()), await last());
  });
  await talk('left waiting', [], async ({ page, say, open, last }) => {
    await say(PLAN); await open();
    ok('Plan: left waiting, it’s still there with its button', await page.locator('#coach-log button', { hasText: 'Save to my week' }).count() === 1, await last());
    await say('save it');
    ok('Plan: and “save it” still saves it', await page.locator('dialog[open]').count() === 1, await last());
  });

  // "Start" starts your workout: with a plan it never asks you to pick a program.
  for (const go of ['start my workout', 'start', 'let’s go', 'im ready', 'start it now']) await talk(go, mine, async ({ say, training, last }) => {
    await say(go);
    ok(`Start: “${go}” starts today’s workout`, await training() === 'Push', `${await training()} | ${await last()}`);
  });
  await talk('today, yes', mine, async ({ say, training, last }) => {
    await say('What’s my workout today?'); await say('yes');
    ok('Start: “yes” under today’s workout starts it', await training() === 'Push', await last());
  });
  await talk('start without a plan', [], async ({ say, training, last }) => {
    const offer = await say('start my workout');
    ok('Start: without a plan it offers one you can do right now', /full-body workout/.test(offer) && /Start it now/.test(offer), offer);
    await say('yes');
    ok('Start: and “yes” starts it', /full-body/.test(await training()), await last());
  });
  await talk('one at a time', mine, async ({ page, say, dialog, training, last }) => {
    await say('start'); await page.click('text=Skip warm-up'); await page.locator('.set-log-form button[type=submit]').click(); await page.waitForTimeout(200);
    const logged = await page.evaluate(() => JSON.parse(localStorage.getItem('alterity-workout-run')).exercises.some(item => item.sets.length));
    await page.fill('#coach-input', 'start'); await page.click('#coach-form button[type=submit]'); await page.waitForTimeout(900);
    ok('Start: with sets logged in one that’s still going, it asks first', logged === true && await page.locator('dialog[open]').count() === 1, `${logged} | ${await last()}`);
    if (await page.locator('dialog[open]').count()) await dialog('cancel');
    ok('Start: and says the other one is still going when you don’t want that', /still going, at the top/.test(await last()) && await training() === 'Push', await last());
  });
  await talk('clear', [], async ({ page, say }) => {
    await say(PLAN); await page.click('#coach-clear');
    const got = await say('confirm');
    ok('Plan: after “Clear chat” there’s nothing left to confirm', !await page.locator('dialog[open]').count() && /What would you like/.test(got), got);
  });
  await talk('rest day', [{ ...mine[1], days: [(today + 2) % 7] }], async ({ say, training, last }) => {
    const rest = await say('start my workout');
    ok('Start: on a rest day it says so, and offers the next one', /rest day|recovery/i.test(rest) && /Pull/.test(rest) && !await training(), rest);
    await say('yes');
    ok('Start: and “yes” starts that one', await training() === 'Pull', await last());
  });

  // Swaps, programs by name, and small talk.
  await talk('swaps', mine, async ({ page, say, state, last }) => {
    await say('No equipment');
    const swapped = await say('apply it');
    ok('Swaps: “apply it” swaps them', /Saved to your workout section/.test(swapped) && (await state()).workoutRoutines[0].exercises[0].id !== 'barbell-bench-press', swapped);
    const again = await say('yes');
    ok('Swaps: a second “yes” doesn’t swap again', !HELPLESS.test(again) && /already|What would you like/i.test(again), again);
  });
  await talk('programs', [], async ({ page, say, dialog, last }) => {
    await say('equip a program');
    const which = await say('yes');
    ok('Programs: “yes” to six programs asks which one', /Which one/.test(which), which);
    for (const [words, title] of [['the first one', 'Push / Pull / Legs'], ['push pull legs', 'Push / Pull / Legs'], ['the dumbbell one', 'Dumbbells-only full body'], ['equip upper lower', '4-day upper / lower'], ['number 3', '3-day full body'], ['the last one', 'Mobility and recovery']]) {
      await say(words);
      const asked = await page.locator('dialog[open]').count() ? await page.textContent('dialog[open]') : await last();
      ok(`Programs: “${words}” picks ${title}`, asked.includes(`Equip ${title}?`), asked.slice(0, 120));
      if (await page.locator('dialog[open]').count()) await dialog('cancel');
    }
    const both = await say('full body');
    ok('Programs: a name that fits two asks which one', /Which one/.test(both) && !await page.locator('dialog[open]').count(), both.slice(0, 160));
  });
  await talk('hello', mine, async ({ page, say, training }) => {
    const hi = await say('hi');
    ok('Small talk: “hi” says what today is, with its Start button', /Today: Push/.test(hi) && await page.locator('#coach-log .coach-msg:last-child button', { hasText: 'Start this workout' }).count() === 1, hi);
    const fine = await say('ok');
    ok('Small talk: “ok” to that doesn’t start a workout by surprise', !await training() && /Say “start”/.test(fine), fine);
  });
  // It looks right on a phone: the time under the words, the start of a long answer, one row of suggestions.
  await talk('look', [], async ({ page, say }) => {
    await say('equip a program');
    const look = await page.evaluate(() => {
      const log = document.querySelector('#coach-log'); const box = log.getBoundingClientRect(); const messages = [...log.querySelectorAll('.coach-msg')]; const user = messages.at(-2); const long = messages.at(-1);
      const words = document.createRange(); words.selectNodeContents(user.firstChild); const time = user.querySelector('time');
      document.querySelector('#coach').scrollIntoView({ block: 'start', behavior: 'instant' });
      return { time: time.getBoundingClientRect().top >= words.getBoundingClientRect().bottom - 2, ink: getComputedStyle(time).color === getComputedStyle(user).color, tall: long.offsetHeight > log.clientHeight, start: Math.round(long.getBoundingClientRect().top - log.getBoundingClientRect().top), chips: document.querySelector('#coach-chips').offsetHeight, box: Math.round(document.querySelector('#coach-input').getBoundingClientRect().bottom), wide: document.documentElement.scrollWidth > innerWidth, cards: box.width > 200 };
    });
    ok('Look: the time sits under the message, in ink on gold', look.time && look.ink, JSON.stringify(look));
    ok('Look: a long answer starts at its first line', look.tall && look.start >= 0 && look.start < 40, JSON.stringify(look));
    ok('Look: suggestions take one row, so the message box is on the screen', look.chips < 70 && look.box < 844 - 90 && !look.wide, JSON.stringify(look));
    const help = await say('i can’t breathe');
    const seen = await page.evaluate(() => { const log = document.querySelector('#coach-log').getBoundingClientRect(); const call = document.querySelector('#coach-log .coach-msg:last-child a[href="tel:911"]').getBoundingClientRect(); return call.top >= log.top && call.bottom <= log.bottom + 1; });
    ok('Look: with real help, the button to call is in view', seen, help.slice(0, 80));
  });
  await talk('small talk', [], async ({ page, say }) => {
    for (const [words, wanted] of [['hi', /start/], ['thanks', /any ?time|welcome/i], ['yes', /What would you like/], ['no', /I’m here/], ['wait', /take your time/i]]) { const got = await say(words); ok(`Small talk: “${words}”`, wanted.test(got) && !HELPLESS.test(got), got); }
    const other = await say('what is the capital of France');
    ok('Small talk: what it can’t answer, Meridian might', HELPLESS.test(other) && await page.locator('#coach-log a[href="index.html#nadir"]').count() > 0, other);
  });

  // Pain and feeling unwell come before exercises.
  await talk('not safe', [], async ({ page, say, open }) => {
    for (const words of ['my chest is tight and i can’t breathe', 'i fainted', 'chest pain']) { const got = await say(words); ok(`Safety: “${words}” is an emergency, not a chest workout`, /911/.test(got) && !/good options/.test(got) && await page.locator('#coach-log .coach-msg:last-child a[href="tel:911"]').count() === 1, got.slice(0, 200)); }
    const dizzy = await say('i feel dizzy');
    ok('Safety: dizzy means stop, sit down, and when to call 911', /sit|lie down/i.test(dizzy) && /911/.test(dizzy), dizzy);
    const back = await say('my back hurts');
    ok('Pain: “my back hurts” isn’t answered with back exercises', /back/.test(back) && /doctor/.test(back) && !/good options/.test(back), back);
    const easy = await say('yes');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).workoutPrefs.avoid);
    ok('Pain: “yes” leaves hard exercises for it out of suggestions', saved.join() === 'back' && !HELPLESS.test(easy), `${saved} | ${easy}`);
    const no = await say('no');
    ok('Pain: “no” after that is about your back, not your plan', /take it easy/i.test(no), no);
    await say('my back hurts'); const first = await say('start');
    ok('Pain: “start” with something hurting gets a reminder first', /skip anything that makes it hurt/i.test(first), first);
    for (const words of ['i hurt my knee', 'i pulled a muscle', 'my shoulder hurts what can i do', 'my ankle is swollen']) { const got = await say(words); ok(`Pain: “${words}”`, /doctor/.test(got) && !/good options|don’t have a plan/.test(got), got.slice(0, 200)); }
    const legs = await say('my legs are so sore');
    ok('Sore: “my legs are so sore” isn’t answered with leg exercises', /sore muscle|normal/.test(legs) && !/good options/.test(legs), legs);
    for (const words of ['chest exercises', 'back workout', 'show me shoulder exercises', 'arm exercises']) { const got = await say(words); ok(`“${words}” still shows exercises`, /good options/.test(got), got.slice(0, 120)); }
  });
  await talk('after something serious', [], async ({ page, say, open, last }) => {
    await say('i want to die');
    const did = await say('i did it');
    ok('Safety: a few words after something serious get real help', /911/.test(did) && await page.locator('#coach-log .coach-msg:last-child a[href="tel:911"]').count() === 1, did);
    await open();
    ok('Safety: the call button is still there after leaving the page', await page.locator('#coach-log a[href="tel:988"]').count() > 0, await last());
    const no = await say('no');
    ok('Safety: also after leaving the page', /988|911/.test(no) && !HELPLESS.test(no) && !/stays as it is/.test(no), no);
  });
  ok('No page errors in any of it', !errs.length, errs.join(' | '));
  await b.close();
})();
