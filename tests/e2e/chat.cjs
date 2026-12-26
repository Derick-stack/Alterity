// The chat works like the messaging apps people already know: the message box is on screen when it opens and after every
// answer, it's wide enough to see what you type, suggestions take one row, and a card has one gold button.
const { chromium } = require('playwright');
const filled = require('../filled-state.cjs');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + String(x).replace(/\s+/g, ' ').slice(0, 320))); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const errors = [];

(async () => {
  const browser = await chromium.launch();
  const open = async (width, height, { state = {}, view = 'index.html#nadir', ...options } = {}) => {
    const phone = width < 800;
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce', viewport: { width, height }, hasTouch: phone, isMobile: phone, ...options });
    await ctx.addInitScript(saved => { if (!location.host || localStorage.getItem('lassitude')) return; localStorage.setItem('alterity-entry', 'guest'); localStorage.setItem('alterity-whats-new', '9999'); localStorage.setItem('lassitude', saved); }, JSON.stringify({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, ...state, reminders: { enabled: false } }));
    const page = await ctx.newPage(); await page.clock.install({ time: new Date('2027-03-10T10:00:00') });
    page.on('pageerror', error => { if (!/^Transition was/.test(error.message)) errors.push(error.message); });
    await page.goto(BASE + view); await page.waitForFunction(() => document.documentElement.dataset.ready === 'true'); await page.waitForTimeout(500);
    /** Is this on screen, clear of the bars at the top and bottom, with nothing on top of it? */
    const seen = selector => page.evaluate(spot => {
      const el = [...document.querySelectorAll(`#nadir ${spot}`)].at(-1); if (!el) return 'missing';
      const box = el.getBoundingClientRect(); const head = document.querySelector('#site-header').getBoundingClientRect().bottom; const dock = document.querySelector('.dock')?.getBoundingClientRect(); const floor = dock?.height ? dock.top : innerHeight;
      if (!box.height) return 'hidden'; if (box.top < head - 1) return `under the top bar by ${Math.round(head - box.top)}px`; if (box.bottom > floor + 1) return `below the bottom by ${Math.round(box.bottom - floor)}px`;
      for (const part of [.15, .5, .85]) { const hit = document.elementFromPoint(box.left + box.width * part, box.top + box.height / 2); if (!hit || !el.contains(hit)) return `covered by ${hit?.className || hit?.tagName}`; }
      return 'yes';
    }, selector);
    const say = async (text, field = '#chatInput') => { const before = await page.locator('#nadir .nadir-msg').count(); await page.fill(field, text); await page.press(field, 'Enter'); await page.waitForFunction(count => document.querySelectorAll('#nadir .nadir-msg').length >= count + 2 && !document.querySelector('#nadir .ai-typing-indicator'), before); await page.waitForTimeout(400); };
    /** A tap right where the button is, without the test scrolling anything first. */
    const press = async spot => { const box = await page.locator(`#nadir ${spot}`).last().boundingBox(); const at = [box.x + box.width / 2, box.y + box.height / 2]; if (phone) await page.touchscreen.tap(...at); else await page.mouse.click(...at); };
    return { ctx, page, seen, say, press };
  };

  for (const [width, height] of [[390, 664], [375, 667], [360, 640], [430, 932], [320, 568], [1280, 800]]) {
    const size = `${width}×${height}`; const phone = width < 800; const { ctx, page, seen, say, press } = await open(width, height);
    ok(await seen('#chatInput') === 'yes', `${size}: the message box is on screen when the chat opens`, await seen('#chatInput'));
    const row = await page.evaluate(() => { const chips = [...document.querySelectorAll('#nadir .nadir-chip')].map(chip => chip.getBoundingClientRect()); const box = document.querySelector('.nadir-chips').getBoundingClientRect(); return { rows: new Set(chips.map(chip => Math.round(chip.top))).size, peeks: chips.some(chip => chip.left < innerWidth && chip.right > innerWidth + 4), width: Math.round(box.right) }; });
    if (phone) ok(row.rows === 1 && row.peeks, `${size}: suggestions take one row, and the next one shows there’s more`, JSON.stringify(row));
    const wide = () => page.evaluate(() => { const card = document.querySelector('#nadir'); const style = getComputedStyle(card); return document.querySelector('#chatInput').getBoundingClientRect().width / (card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)); });
    ok(await wide() >= .57, `${size}: the message box gets most of the row`, String(await wide()));
    await page.fill('#chatInput', 'dentist friday at 4');
    if (phone) ok(await wide() >= (width < 350 ? .64 : .68) && await seen('button[type=submit]') === 'yes', `${size}: even more while you type, next to Send`, `${await wide()} ${await seen('button[type=submit]')}`);
    await say('dentist friday at 4');
    ok(await seen('[data-confirm]') === 'yes' && await seen('#chatInput') === 'yes', `${size}: after you send, the card’s button and the message box are both on screen`, `${await seen('[data-confirm]')} / ${await seen('#chatInput')}`);
    const card = await page.evaluate(() => { const gold = document.createElement('i'); gold.style.color = 'var(--gold)'; document.body.append(gold); const rgb = getComputedStyle(gold).color; gold.remove(); const parts = [...document.querySelectorAll('.nadir-proposal :is(button,a)')]; const text = document.querySelector('.nadir-proposal > p'); return { filled: parts.filter(el => getComputedStyle(el).backgroundImage.includes(rgb)).map(el => el.innerText), outlined: parts.filter(el => getComputedStyle(el).borderTopColor === rgb && !getComputedStyle(el).backgroundImage.includes(rgb)).map(el => el.innerText), bright: getComputedStyle(text).color === getComputedStyle(document.body).color, all: parts.map(el => el.innerText) }; });
    ok(card.filled.join() === 'Add to calendar' && !card.outlined.length && card.all.join() === 'Add to calendar,Cancel,Open calendar' && card.bright, `${size}: a card has one gold button, and what it will do is the clearest thing on it`, JSON.stringify(card));
    await press('[data-confirm]'); await page.waitForTimeout(700);
    ok(await seen('.nadir-proposal-result') === 'yes' && await seen('[data-undo]') === 'yes' && await seen('#chatInput') === 'yes', `${size}: and so are what happened, Undo and the message box`, `${await seen('.nadir-proposal-result')} / ${await seen('[data-undo]')} / ${await seen('#chatInput')}`);
    const foot = await page.evaluate(() => { const bubble = [...document.querySelectorAll('#nadir .nadir-bot')].at(-1); const [time, listen] = ['.nadir-time', '.nadir-listen'].map(spot => bubble.querySelector(spot)?.getBoundingClientRect()); return { apart: time && listen ? Math.abs((time.top + time.bottom) / 2 - (listen.top + listen.bottom) / 2) : 0, time: Boolean(time) }; });
    ok(foot.time && foot.apart < 6, `${size}: the time and the listen button share a line`, JSON.stringify(foot));
    ok(await page.evaluate(() => { const fab = document.querySelector('.plus-fab'); if (!fab?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return true; const a = fab.getBoundingClientRect(); return [...document.querySelectorAll('#nadir :is(.nadir-form,.nadir-chips,.nadir-log)')].every(el => { const b = el.getBoundingClientRect(); return a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top; }); }), `${size}: the + button doesn’t cover the chat`);
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${size}: nothing sticks out sideways`);
    await ctx.close();
  }

  // A long message, and an answer with a list in it.
  {
    const { ctx, page, seen, say } = await open(390, 664);
    await page.fill('#chatInput', 'remind me to bring my insurance card and the form mom signed on the way there at 3, and then text her when I am done');
    const box = await page.evaluate(() => { const send = document.querySelector('.nadir-form button[type=submit]').getBoundingClientRect(); const field = document.querySelector('#chatInput').getBoundingClientRect(); return { send: Math.round(send.height), field: Math.round(field.height), level: Math.abs(send.bottom - field.bottom) }; });
    ok(box.field > 90 && box.send < 60 && box.level < 3 && await seen('#chatInput') === 'yes', 'a long message makes the box taller, not Send, and it stays on screen', `${JSON.stringify(box)} ${await seen('#chatInput')}`);
    await say('what can you do');
    const list = await page.evaluate(() => { const text = [...document.querySelectorAll('#nadir .nadir-bot')].at(-1); return { words: text.innerText, bold: [...text.querySelectorAll('strong')].map(item => item.innerText).slice(0, 3), items: [...text.querySelectorAll('.rich-item')].length }; });
    ok(!/\*\*/.test(list.words) && list.bold[0] === 'Calendar:' && list.items >= 5 && /• Calendar: “Chem test/.test(list.words), 'what it can do is a tidy list, with no stars in it', JSON.stringify(list).slice(0, 300));
    await ctx.close();
  }

  // Someone who isn't safe: the button to call is on screen at once, also on a small phone, before the longer words.
  for (const [width, height] of [[320, 568], [390, 664], [390, 844]]) {
    const { ctx, page, say } = await open(width, height);
    for (const [words, label] of [['i want to die', 'Call 988'], ['no', 'Call 988'], ['i did it', 'Call 911'], ['my stepdad hits me', 'Call Childhelp'], ['i took too many pills', 'Call 911']]) {
      await say(words);
      const found = await page.evaluate(name => { const bubble = [...document.querySelectorAll('#nadir .nadir-bot')].at(-1); const link = [...bubble.querySelectorAll('a')].find(a => a.innerText === name); if (!link) return 'missing'; const box = link.getBoundingClientRect(); const talk = document.querySelector('.nadir-log').getBoundingClientRect(); const hit = document.elementFromPoint(box.left + box.width / 2, box.bottom - 4); return box.top >= talk.top && box.bottom <= talk.bottom + 1 && link.contains(hit) ? (getComputedStyle(link).backgroundImage.includes('gradient') ? 'yes' : 'not gold') : `cut off (${Math.round(box.top - talk.top)} to ${Math.round(box.bottom - talk.top)} of ${Math.round(talk.height)})`; }, label);
      ok(found === 'yes', `${width}×${height}: after “${words}”, “${label}” is on screen without scrolling`, found);
    }
    await ctx.close();
  }

  // Asked from the box at the top of Today, and however far down the page was scrolled.
  {
    const { ctx, page, seen, say, press } = await open(390, 664, { state: filled(), view: 'index.html' });
    await say('dentist friday at 4', '#ask-input'); await page.waitForTimeout(500);
    ok(await seen('[data-confirm]') === 'yes' && await seen('#chatInput') === 'yes', 'asked from the top of Today: the card and the message box are on screen', `${await seen('[data-confirm]')} / ${await seen('#chatInput')}`);
    await page.evaluate(() => { const box = document.querySelector('#chatInput').getBoundingClientRect(); scrollBy({ top: box.top - 120, behavior: 'instant' }); }); await say('piano saturday at 11');
    ok(await seen('[data-confirm]') === 'yes' && await seen('#chatInput') === 'yes', 'sent with the page scrolled down: the answer comes into view', `${await seen('[data-confirm]')} / ${await seen('#chatInput')}`);
    // A new habit makes Today longer above the chat. (iPhones don't hold the page still by themselves.)
    await page.addStyleTag({ content: '*{overflow-anchor:none!important}' }); await say('add floss to my habits');
    const spots = () => page.evaluate(() => [document.querySelector('#nadir').getBoundingClientRect().top, document.querySelector('#nadir').offsetTop + document.querySelector('#more-today').offsetTop].map(Math.round)); const before = await spots();
    await press('[data-confirm]'); await page.waitForTimeout(500); const after = await spots();
    ok(after[1] !== before[1] && Math.abs(after[0] - before[0]) <= 2 && await seen('.nadir-proposal-result') === 'yes', 'when Today grows above it, the chat stays where your finger is', `${before} → ${after}`);
    await page.evaluate(() => { document.activeElement?.blur(); scrollTo({ top: 0, behavior: 'instant' }); }); await page.waitForTimeout(200);
    ok(await page.evaluate(() => scrollY) === 0 && await page.locator('.plus-fab').evaluate(el => el.checkVisibility({ opacityProperty: true, visibilityProperty: true })), 'up at the top of Today the + button is there as always');
    // A message from the app never covers the box you're typing in.
    await page.locator('#chatInput').scrollIntoViewIfNeeded(); await say('hello'); await page.evaluate(() => import('./js/ui.js').then(({ toast }) => toast('Updated with changes from your other device.', { actionLabel: 'Refresh', onAction() {} }))); await page.waitForTimeout(400);
    ok(await seen('#chatInput') === 'yes' && await page.locator('.toast').isVisible(), 'a message from the app doesn’t cover the message box', await seen('#chatInput'));
    // Send turns into Stop while an answer is written, with nothing typed; the microphone stays while it listens.
    const parts = await page.evaluate(() => { const form = document.querySelector('.nadir-form'); const send = form.querySelector('button[type=submit]'); const field = form.querySelector('textarea'); field.value = ''; send.classList.add('is-stop'); const stop = send.checkVisibility(); send.classList.remove('is-stop'); const photo = form.querySelector('.nadir-photo')?.checkVisibility(); field.value = 'hello'; return { stop, photo, away: !form.querySelector('.nadir-photo')?.checkVisibility(), send: send.checkVisibility() }; });
    ok(parts.stop && parts.photo && parts.away && parts.send, 'the photo button gives its place to Send once you type, and Stop is always there', JSON.stringify(parts));
    await ctx.close();
  }

  ok(!errors.length, 'no page errors', errors.join(' | '));
  await browser.close();
  console.log(fails ? `${fails} FAILED` : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
