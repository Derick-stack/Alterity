// The first five minutes: a new visitor is told what Alterity is before being asked for anything, every setup
// screen opens at its top, and the one question ("pick three") decides what Today asks for and what's hidden.
const { chromium, devices } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 260))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const SMALL = { width: 375, height: 553 }; // iPhone SE in Safari, with its bars showing
const PHONE = { width: 390, height: 664 }; // iPhone 13 in Safari

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const visitor = async (viewport = PHONE, state = null) => {
    const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport, serviceWorkers: 'block' });
    await ctx.route('**/auth/v1/**', route => route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }));
    if (state) await ctx.addInitScript(s => { localStorage.setItem('alterity-entry', 'guest'); if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', s); }, JSON.stringify(state));
    const page = await ctx.newPage();
    page.on('pageerror', error => { if (!/^Transition was aborted because of invalid state/.test(error.message)) errors.push(error.message); }); // Chromium cancelling its own page transition under load isn't a site error
    return { ctx, page };
  };
  const box = (page, selector) => page.locator(selector).first().boundingBox();
  const data = page => page.evaluate(() => JSON.parse(localStorage.getItem('lassitude')));
  // Where the setup screen opened: its title has to be there to read, and no field may pop the keyboard up.
  const setup = page => page.evaluate(() => {
    const dialog = document.querySelector('#onboarding-dialog'); const title = dialog.querySelector('h2').getBoundingClientRect(); const frame = dialog.getBoundingClientRect();
    return { scrolled: Math.round(dialog.scrollTop), title: title.top >= frame.top - 1 && title.bottom <= innerHeight, typing: document.activeElement.matches('input:not([type=checkbox]):not([type=radio]), select, textarea'), text: dialog.innerText };
  });
  const pick = (page, name) => page.locator('#onboarding-dialog label', { has: page.locator(`input[name="daily-area"][value="${name}"]`) });
  const picks = page => page.$$eval('input[name="daily-area"]:checked', inputs => inputs.map(input => input.value).join());
  const next = page => page.locator('#onboarding-dialog button[type=submit]');

  // ---- What is this? ----
  for (const [size, name] of [[PHONE, 'a phone'], [SMALL, 'a small phone']]) {
    const { ctx, page } = await visitor(size);
    await page.goto(BASE + 'index.html'); await page.waitForSelector('.first-choice'); await page.waitForTimeout(700);
    const card = page.locator('.first-choice');
    ok(/one small thing/i.test(await card.innerText()), `on ${name}, the first screen says what Alterity is`, await card.innerText());
    ok(await card.getByRole('img', { name: /Daily Three/ }).count() === 1, 'and shows it');
    const guest = await box(page, '[data-choose=guest]');
    ok(guest.y + guest.height <= size.height, 'with all three choices on the first screen', `${Math.round(guest.y + guest.height)} of ${size.height}`);
    await ctx.close();
  }

  // ---- Only what you picked ----
  {
    const { ctx, page } = await visitor(SMALL);
    await page.goto(BASE + 'index.html'); await page.click('[data-choose=guest]'); await page.waitForSelector('#onboarding-dialog[open]'); await page.waitForTimeout(700);
    const first = await setup(page);
    ok(first.scrolled === 0 && first.title && !first.typing, 'setup opens at the top', JSON.stringify({ ...first, text: '' }));
    ok(await page.locator('input[name="daily-area"]').count() === 5 && !(await picks(page)) && !(await page.locator('input[name="wizard-goal"], input[name="wizard-track"]').count()), 'one question: five things to pick from, none picked for you', await picks(page));
    await next(page).click(); await page.waitForTimeout(200);
    ok(/Pick three/i.test(await page.locator('#onboarding-dialog [role=alert]').innerText()) && /Step 1/i.test((await setup(page)).text), 'it waits until you pick three');
    for (const area of ['focus', 'habits', 'study']) await pick(page, area).click();
    ok(await picks(page) === 'focus,study,habits', 'three taps pick three', await picks(page));
    await pick(page, 'faith').click();
    ok(await picks(page) === 'focus,study,habits' && /three/i.test(await page.locator('#onboarding-dialog [data-pick-status]').innerText()), 'a fourth is turned down, and says why', await page.locator('#onboarding-dialog [data-pick-status]').innerText());
    await next(page).click(); await page.waitForTimeout(500);
    const second = await setup(page);
    ok(/Step 2/i.test(second.text) && second.scrolled === 0 && second.title && !second.typing, 'the second screen opens at the top too', JSON.stringify({ ...second, text: '' }));
    ok(!/scripture|prayer/i.test(second.text) && !/^Workout$/m.test(second.text), 'and doesn’t suggest habits for what you left out', second.text);
    await next(page).click(); await page.waitForTimeout(500);
    const third = await setup(page);
    ok(/Step 3/i.test(third.text) && third.scrolled === 0 && third.title && !third.typing, 'and the third', JSON.stringify({ ...third, text: '' }));
    ok(!(await page.locator('#wizard-experience, #wizard-days, #wizard-equipment').count()) && await page.locator('#wizard-reminders').count() === 1, 'which skips the training questions');
    await next(page).click(); await page.waitForTimeout(700);
    ok(await page.locator('.today-item').evaluateAll(items => items.map(item => item.dataset.area).sort().join()) === 'focus,habits,study', 'Today asks for exactly those three', await page.locator('.today-item').evaluateAll(items => items.map(item => item.dataset.area).join()));
    await page.reload(); await page.waitForTimeout(800);
    ok(await page.locator('.tabbar a').evaluateAll(links => links.map(link => link.textContent).join()) === 'Today,Focus,Study,Habits', 'so does the tab bar', await page.locator('.tabbar a').evaluateAll(links => links.map(link => link.textContent).join()));
    const menu = await page.locator('#main-nav a').evaluateAll(links => links.map(link => link.textContent));
    ok(!menu.includes('Faith') && !menu.includes('Workouts') && menu.includes('Habits'), 'and the menu leaves out the pages you don’t need', menu.join());
    await page.evaluate(() => { document.querySelector('#more-today').open = true; });
    ok(!(await page.locator('#devotional').isVisible()) && !(await page.locator('#workout').isVisible()), 'and Today has no devotional or workout card');
    await page.locator('.quick-habit').first().click(); await page.waitForTimeout(300);
    ok(await page.locator('.today-item[data-area=habits]').evaluate(item => item.classList.contains('is-done')), 'checking any habit finishes Habits for the day');
    // Changed your mind? Picking it in Settings brings the page back.
    await page.goto(BASE + 'settings.html#profile'); await page.waitForTimeout(700);
    const choice = area => page.locator('#track-options label', { has: page.locator(`input[value="${area}"]`) });
    await choice('study').click(); await page.waitForTimeout(200);
    ok((await data(page)).dailyPicks.join() === 'focus,study,habits' && /one more/i.test(await page.locator('#panel-profile [data-pick-status]').innerText()), 'Settings waits for a full three before changing anything', await page.locator('#panel-profile [data-pick-status]').innerText());
    await choice('faith').click(); await page.waitForTimeout(200);
    const changed = await data(page);
    ok([...changed.dailyPicks].sort().join() === 'faith,focus,habits' && !changed.hiddenSections.includes('faith') && changed.hiddenSections.includes('workouts'), 'and brings Faith back when you pick it', JSON.stringify([changed.dailyPicks, changed.hiddenSections]));
    await ctx.close();
  }
  { // The classic three: training questions stay, nothing is hidden.
    const { ctx, page } = await visitor();
    await page.goto(BASE + 'index.html'); await page.click('[data-choose=guest]'); await page.waitForSelector('#onboarding-dialog[open]'); await page.waitForTimeout(500);
    for (const area of ['faith', 'fitness', 'focus']) await pick(page, area).click();
    await next(page).click(); await page.waitForTimeout(300); await next(page).click(); await page.waitForTimeout(300);
    ok(await page.locator('#wizard-equipment').count() === 1, 'picking Fitness asks how you train');
    await next(page).click(); await page.waitForTimeout(500);
    const state = await data(page);
    ok(state.dailyPicks.join() === 'faith,fitness,focus' && !state.hiddenSections.length && state.profileGoals.join() === 'faith,fitness,focus', 'and hides nothing', JSON.stringify([state.dailyPicks, state.hiddenSections, state.profileGoals]));
    await ctx.close();
  }
  { // Looking around first is fine.
    const { ctx, page } = await visitor();
    await page.goto(BASE + 'index.html'); await page.click('[data-choose=guest]'); await page.waitForSelector('#onboarding-dialog[open]'); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Just look around' }).click(); await page.waitForTimeout(500);
    const state = await data(page);
    ok(state.onboarding.completed && state.dailyPicks.length === 3 && !state.hiddenSections.length, '“Just look around” still works', JSON.stringify(state.dailyPicks));
    await ctx.close();
  }
  { // Hiding a page by hand still never leaves Today asking for it.
    const { ctx, page } = await visitor(PHONE, { onboarding: { completed: true, skipped: true, startedAt: 1 } });
    await page.goto(BASE + 'settings.html#profile'); await page.waitForTimeout(700);
    await page.locator('#section-workouts').click(); await page.waitForTimeout(200);
    const state = await data(page);
    ok(state.hiddenSections.includes('workouts') && !state.dailyPicks.includes('fitness') && new Set(state.dailyPicks).size === 3, 'hiding Workouts swaps Fitness out of your three', JSON.stringify(state.dailyPicks));
    await ctx.close();
  }
  // ---- Start here: one place to add events, and a guide that matches the app ----
  {
    const { ctx, page } = await visitor(PHONE, { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
    await page.goto(BASE + 'start.html'); await page.waitForTimeout(700);
    ok(!(await page.locator('main form').count()), 'Start here has no second event form');
    const guide = await page.locator('#guide').innerText();
    ok(/closed/i.test(await page.locator('#guide-faq').innerText()) && /phone calendar/i.test(await page.locator('#guide-faq').innerHTML()), 'the guide says how to be reminded with the app closed');
    ok(!/streak freeze|momentum|V-taper|Future page/i.test(guide), 'and mentions nothing that’s gone', guide.match(/.{30}(streak freeze|momentum|V-taper|Future page).{30}/i)?.[0]);
    await page.getByRole('link', { name: 'Add a calendar event' }).click(); await page.waitForURL(/calendar\.html/); await page.waitForTimeout(700);
    const quick = await box(page, '#quick-add input, input#quick-add');
    ok(quick && quick.y > 0 && quick.y < 664, '“Add a calendar event” goes straight to adding one', JSON.stringify(quick));
    await ctx.close();
  }
  // ---- What's new ----
  {
    const { ctx, page } = await visitor(PHONE, { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
    await page.goto(BASE + 'index.html'); await page.waitForTimeout(900);
    await page.evaluate(() => { document.querySelector('#more-today')?.setAttribute('open', ''); });
    const news = page.locator('#whats-new'); await news.waitFor({ timeout: 8000 }).catch(() => {});
    ok(await news.count() === 1 && (await news.boundingBox()).height < 90 && !(await news.locator('li').first().isVisible()), 'the news is one line until you ask', JSON.stringify(await news.boundingBox()));
    await news.getByRole('button', { name: 'See' }).click();
    ok(await news.count() === 1 && await news.locator('li').count() <= 6 && /timer|workout/i.test(await news.innerText()) && /Journal/.test(await news.innerText()) && /remind/i.test(await news.innerText()), 'people who already use it are told what changed, briefly', await news.count() ? await news.innerText() : 'missing');
    await ctx.close();
  }
  // ---- Every setup screen fits every phone, buttons and all ----
  for (const width of [390, 375, 360, 320]) {
    const { ctx, page } = await visitor({ width, height: 780 });
    await page.goto(BASE + 'index.html'); await page.click('[data-choose=guest]'); await page.waitForSelector('#onboarding-dialog[open]');
    for (const name of ['faith', 'fitness', 'study']) await pick(page, name).click();
    const wide = [];
    for (let screen = 1; screen <= 3; screen += 1) {
      const fit = await page.evaluate(() => { const dialog = document.querySelector('#onboarding-dialog'); const edge = dialog.getBoundingClientRect().right; return { over: dialog.scrollWidth - dialog.clientWidth, cut: [...dialog.querySelectorAll('button, select, input, .choice')].filter(item => item.checkVisibility() && item.getBoundingClientRect().right > edge - 8).map(item => item.innerText.trim() || item.id) }; });
      if (fit.over > 1 || fit.cut.length) wide.push(`screen ${screen}: ${fit.over} px too wide (${fit.cut.join(', ')})`);
      if (screen < 3) { await next(page).click(); await page.waitForTimeout(350); }
    }
    ok(!wide.length, `setup fits a phone ${width} px wide, nothing cut off`, wide.join(' | '));
    await ctx.close();
  }

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
