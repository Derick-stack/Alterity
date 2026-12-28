// Small movements: numbers roll, highlights slide, lists glide, cards unfold, months slide, Undo puts things back. None of it blocks a tap.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const seed = { name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 }, focusTasks: ['One', 'Two', 'Three', 'Four'].map((title, i) => ({ id: `t${i}`, title, done: false, createdAt: 1 })), workoutRoutines: ['Push', 'Pull', 'Legs'].map((title, i) => ({ id: `r${i}`, title, days: [i + 1], active: true, exercises: ['barbell-bench-press', 'push-up', 'plank'].map(id => ({ id, name: `${title} ${id}`, sets: 3, reps: 10, unit: 'reps', weight: 0, rest: 90 })) })) };
(async () => {
  const b = await chromium.launch(); const errors = [];
  const open = async (path, options = {}, dir = '') => {
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 1200, height: 900 }, ...options });
    await ctx.addInitScript(([s, dir]) => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify({ ...s, appPrefs: { mode: 'dark' } })); if (dir) document.addEventListener('DOMContentLoaded', () => { document.documentElement.dir = dir; }); }, [seed, dir]);
    const p = await ctx.newPage(); p.on('pageerror', e => { if (!/Transition was/.test(e.message)) errors.push(e.message); });
    await p.goto(BASE + path, { waitUntil: 'networkidle' }); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true'); await p.waitForTimeout(400); return p;
  };
  // What moves right after `act`, read on the next frame: [selector's animations' first keyframes].
  const moves = (p, act, watch) => p.evaluate(async ([act, watch]) => { new Function(act)(); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); return [...document.querySelectorAll(watch)].flatMap(el => el.getAnimations().filter(a => !a.animationName && !a.transitionProperty).map(a => JSON.stringify(a.effect.getKeyframes()[0]))); }, [act, watch]);

  let p = await open('focus.html#tasks');
  await p.evaluate(() => { const tab = [...document.querySelectorAll('[data-ftab]')].find(t => document.querySelector('#focus-task-list').closest('[role=tabpanel],section')?.id && false); void tab; document.querySelector('#focus-task-list').scrollIntoView({ block: 'center', behavior: 'instant' }); });
  const tasks = () => p.evaluate(() => [...document.querySelectorAll('#focus-task-list .task-title')].map(t => t.textContent).join());
  let m = await moves(p, "document.querySelector('#focus-task-list li:nth-child(2) .x').click()", '#focus-task-list, #focus-task-list li');
  ok(m.some(k => /"height"/.test(k)) && m.filter(k => /translate/.test(k)).length === 2, 'removing a task closes its space and the ones below glide up', m.join(' '));
  ok(await tasks() === 'One,Three,Four', 'the task is gone at once');
  m = await moves(p, "[...document.querySelectorAll('.toast-action')].at(-1).click()", '#focus-task-list, #focus-task-list li');
  ok(await tasks() === 'One,Two,Three,Four' && m.some(k => /scale/.test(k)), 'Undo opens the space again, in the same place', `${await tasks()} ${m}`);
  m = await moves(p, "document.querySelector('#focus-task-list li input').click()", '#focus-task-list li');
  ok(await tasks() === 'Two,Three,Four,One' && m.filter(k => /translate/.test(k)).length === 4, 'a finished task glides to the end of the list', m.join(' '));
  await p.evaluate(() => { document.querySelector('#focus-task-list li .x').click(); document.querySelector('#focus-task-list li .x').click(); });
  ok(await tasks() === 'Four,One', 'two quick taps while things move both count', await tasks());

  p = await open('workouts.html');
  await p.evaluate(() => { const s = document.querySelector('#routine-select, #saved-routine, select[id*=routine]'); s.value = 'r1'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await p.waitForTimeout(300);
  await p.evaluate(() => { for (let el = document.querySelector('#routine-exercises'); el && el !== document.body; el = el.parentElement) { if (el.tagName === 'DETAILS') el.open = true; if (getComputedStyle(el).display === 'none') { el.hidden = false; el.style.setProperty('display', 'block', 'important'); } } });
  const names = () => p.evaluate(() => [...document.querySelectorAll('#routine-exercises strong')].map(t => t.textContent).join());
  const first = await names();
  m = await moves(p, "document.querySelector('#routine-exercises [aria-label^=Move][aria-label$=down]').click()", '#routine-exercises li');
  ok(m.filter(k => /translate/.test(k)).length === 2 && await names() !== first, 'Move down: the two exercises trade places, without dragging', m.join(' '));
  await p.evaluate(() => document.querySelector('#routine-exercises [aria-label^=Move][aria-label$=up]:not([disabled])').click());
  await p.evaluate(() => document.querySelector('#routine-exercises li:nth-child(2) .x').click()); await p.locator('.toast-action').last().click();
  ok(await names() === first, 'a removed exercise can be undone, back in its place', await names());
  const undoStays = await p.evaluate(async () => { const { toast } = await import('./js/ui.js'); toast('Gone', { actionLabel: 'Undo', duration: 1000, onAction() {} }); await new Promise(r => setTimeout(r, 5500)); return [...document.querySelectorAll('.toast')].some(t => /Gone/.test(t.textContent)); });
  ok(undoStays, 'Undo stays for 6 seconds');
  const order = () => p.evaluate(() => JSON.parse(localStorage.getItem('lassitude')).workoutRoutines.map(r => r.id).join());
  await p.evaluate(() => [...document.querySelectorAll('#routine-form button, #routine-builder button, button')].find(x => x.textContent.trim() === 'Delete' && x.closest('section')?.querySelector('#routine-exercises')).click()); await p.waitForTimeout(200);
  const without = await order(); await p.locator('.toast-action').last().click(); await p.waitForTimeout(200);
  ok(without === 'r0,r2' && await order() === 'r0,r1,r2', 'an undone routine is back in its own place', `${without} ${await order()}`);

  for (const [dir, side] of [['', 28], ['rtl', -28]]) {
    p = await open('calendar.html', {}, dir);
    const next = await moves(p, "document.querySelector('#calendar-next').click()", '#calendar-grid'); const back = await moves(p, "document.querySelector('#calendar-prev').click()", '#calendar-grid');
    ok(next.join().includes(`translateX(${side}px)`) && back.join().includes(`translateX(${-side}px)`), `calendar: next and back slide in from opposite sides${dir ? ', turned round right-to-left' : ''}`, `${next} ${back}`);
  }
  p = await open('calendar.html');
  const pills = await p.evaluate(async () => { const row = document.querySelector('.calendar-view-switch'); const buttons = [...row.querySelectorAll('button')]; const other = buttons.find(x => x.getAttribute('aria-pressed') !== 'true'); other.click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const flying = row.querySelectorAll('.choice-pill').length; buttons.find(x => x !== other).click(); for (let i = 0; i < 40; i += 1) { await new Promise(r => setTimeout(r, 100)); if (i > 3 && !row.querySelector('.choice-pill')) break; } return { flying, left: row.querySelectorAll('.choice-pill').length, on: buttons.filter(x => x.getAttribute('aria-pressed') === 'true').length, last: buttons.find(x => x !== other).getAttribute('aria-pressed') }; });
  ok(pills.flying === 1 && !pills.left && pills.on === 1 && pills.last === 'true', 'one highlight slides between Month, Week and Day, and a second tap turns it round', JSON.stringify(pills));

  p = await open('progress.html');
  const roll = await p.evaluate(async () => { const el = document.querySelector('[data-stat="xp"], [data-stat]'); const was = el.textContent; const still = el.classList.contains('is-rolling'); el.textContent = '120'; const until = async t => { const end = Date.now() + 4000; while (!t() && Date.now() < end) await new Promise(r => setTimeout(r, 15)); }; await until(() => Number(getComputedStyle(el).getPropertyValue('--roll')) > 0); const mid = Number(getComputedStyle(el).getPropertyValue('--roll')); const during = el.classList.contains('is-rolling'); await until(() => !el.classList.contains('is-rolling')); return { was, still, mid, during, text: el.textContent, after: el.classList.contains('is-rolling') }; });
  ok(!roll.still && roll.during && roll.mid > 0 && roll.mid <= 120 && roll.text === '120' && !roll.after, 'a number rolls when it changes, and only then', JSON.stringify(roll));
  // Slowed down eight times, so a busy computer still sees it halfway.
  await p.addStyleTag({ content: '#levels::details-content{transition-duration:2s!important}' });
  const fold = await p.evaluate(async () => {
    const d = document.querySelector('#levels'); d.querySelector('summary').click(); const frame = () => new Promise(r => requestAnimationFrame(r)); const rest = async () => { const end = Date.now() + 2600; let n = 0; while (Date.now() < end || n < 10) { await frame(); n += 1; } };
    d.open = true; await rest(); const full = d.offsetHeight; d.open = false; await rest(); const shut = d.offsetHeight;
    const between = () => d.offsetHeight > shut + 4 && d.offsetHeight < full - 4;
    d.open = true; let grew = false; for (let i = 0; i < 60 && !grew; i += 1) { await frame(); grew = between(); }
    d.open = false; const seen = []; for (let i = 0; i < 40; i += 1) { seen.push(d.offsetHeight); await frame(); } await rest();
    return { shut, full, grew, seen: seen.slice(0, 6), end: d.offsetHeight };
  });
  ok(fold.full > fold.shut && fold.grew && fold.seen[0] > fold.shut && !fold.seen.includes(fold.full) && fold.end === fold.shut, 'a folding card grows into its details, and a second tap turns it round halfway', JSON.stringify(fold));

  p = await open('index.html');
  const button = p.locator('.today-go:not(.quiet)'); const box = await button.boundingBox();
  await p.mouse.move(box.x + box.width + 30, box.y + box.height + 20); await p.waitForTimeout(350);
  const lean = await button.evaluate(el => el.style.translate.split(' ').map(parseFloat)); const size = Math.hypot(...lean.map(n => n || 0));
  ok(size > 1 && size <= 6.2, 'the main button leans toward the mouse, 6 px at most', String(lean));
  await p.mouse.move(5, 5); await p.waitForTimeout(50); ok(await button.evaluate(el => el.style.translate === ''), 'and goes back');
  const card = await p.locator('.today-card').boundingBox(); await p.mouse.move(card.x + 60, card.y + 60); await p.waitForFunction(() => getComputedStyle(document.querySelector('.spotlight')).opacity === '1', null, { timeout: 5000 }).catch(() => {});
  ok(await p.evaluate(() => { const s = document.querySelectorAll('.spotlight'); return s.length === 1 && getComputedStyle(s[0]).opacity === '1' && getComputedStyle(s[0]).pointerEvents === 'none'; }), 'one soft glow follows the mouse on Today');
  await p.evaluate(() => { document.documentElement.dataset.mode = 'light'; }); ok(await p.evaluate(() => getComputedStyle(document.querySelector('.spotlight')).display === 'none'), 'not in light mode');

  p = await open('index.html', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  ok(!await p.locator('.spotlight').count(), 'no glow on a phone');
  const cross = await p.evaluate(async () => { const more = document.querySelector('.tab-link[aria-controls=main-nav]'); const path = more.querySelector('path'); const d = () => getComputedStyle(path).d; const shut = d(); more.click(); for (let i = 0; i < 100 && !/L 18 6/.test(d()); i += 1) await new Promise(r => setTimeout(r, 30)); return { shut, open: d() }; });
  ok(/L 18 6/.test(cross.open) && !/L 18 6/.test(cross.shut), 'More turns into a cross while the menu is open', JSON.stringify(cross));

  p = await open('focus.html', { reducedMotion: 'reduce' });
  m = await moves(p, "document.querySelector('#focus-task-list li:nth-child(2) .x').click()", '#focus-task-list, #focus-task-list li');
  ok(!m.length && await p.evaluate(() => document.querySelectorAll('#focus-task-list li').length === 3), 'with reduced motion nothing moves, and it all still works', m.join());
  // Charts draw once, when you get to them. A tick draws when you tick. The microphone and a long wait show they're busy.
  p = await open('focus.html');
  await p.addInitScript(() => { window.drew = []; const real = Element.prototype.animate; Element.prototype.animate = function (...a) { if (this.matches('.week-bar, .chart-bar, .chart-line')) window.drew.push(this.getAttribute('class')); return real.apply(this, a); }; });
  await p.reload({ waitUntil: 'networkidle' }); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await p.evaluate(async () => { for (let el = document.querySelector('#focus-chart'); el && el !== document.body; el = el.parentElement) { if (el.tagName === 'DETAILS') el.open = true; if (getComputedStyle(el).display === 'none') { el.hidden = false; el.style.setProperty('display', 'block', 'important'); } } document.querySelector('#focus-chart').style.setProperty('display', 'grid', 'important'); document.body.append(document.createElement('i')); document.querySelector('#focus-chart').scrollIntoView({ block: 'center', behavior: 'instant' }); });
  await p.waitForFunction(() => window.drew.length === 7, null, { timeout: 4000 }).catch(() => {});
  const bars = await p.evaluate(async () => { const first = window.drew.length; const chart = document.querySelector('#focus-chart'); chart.replaceChildren(...[...chart.children].map(x => x.cloneNode(true))); await new Promise(r => setTimeout(r, 500)); return [first, window.drew.length]; });
  ok(bars.join() === '7,7', 'the week’s bars grow the first time you see them, and only then', bars.join());
  const tick = await p.evaluate(async () => { const box = document.querySelector('#focus-task-list input[type=checkbox]') || document.querySelector('input[type=checkbox]:not(.switch)'); const made = box.cloneNode(); made.checked = false; document.querySelector('main').append(made); const before = getComputedStyle(made, '::after').animationName; made.click(); return [before, made.classList.contains('just-ticked'), getComputedStyle(made, '::after').animationName]; });
  ok(tick[0] === 'none' && tick[1] && tick[2] === 'tick-draw', 'a tick draws itself when you tick a box', tick.join());
  const busy = await p.evaluate(() => { const mic = document.createElement('button'); mic.className = 'nadir-mic'; mic.setAttribute('aria-pressed', 'true'); const wait = document.createElement('div'); wait.className = 'ai-typing-indicator'; document.querySelector('main').append(mic, wait); const out = [getComputedStyle(mic).animationName, getComputedStyle(wait, '::after').animationName]; mic.setAttribute('aria-pressed', 'false'); out.push(getComputedStyle(mic).animationName); mic.remove(); wait.remove(); return out.join(); });
  ok(busy === 'mic-listens,still-thinking,none', 'the microphone breathes while it listens, and a long wait says “Still thinking”', busy);
  // On a Sunday evening the weekly note shows on Today, with room under it.
  { const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 } }); await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, seed);
    const page = await ctx.newPage(); await page.clock.install({ time: new Date(2026, 11, 27, 18, 0) }); await page.goto(BASE + 'index.html', { waitUntil: 'networkidle' });
    const gap = await page.evaluate(() => { const note = document.querySelector('#weekly-note'); let next = note.nextElementSibling; while (next && !next.checkVisibility()) next = next.nextElementSibling; return note.checkVisibility() ? next.getBoundingClientRect().top - note.getBoundingClientRect().bottom : -1; });
    ok(gap >= 8, 'the weekly note doesn’t touch the card below it', String(gap)); await ctx.close(); }
  ok(!errors.length, 'no page errors', errors.join(' | '));
  await b.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
