// The same pages at times people really open them: early, late, Sunday evening, month and year ends. New and used.
// Some things only show at certain hours, so a run at noon never sees them.
const { chromium } = require('playwright');
let fails = 0; const ok = (c, m, x = '') => { console.log((c ? 'PASS ' : 'FAIL ') + m + (c ? '' : ' — ' + x)); if (!c) fails++; };
const BASE = 'http://localhost:8765/';
const TIMES = { 'Monday 6:45 am': [2026, 11, 28, 6, 45], 'Wednesday noon': [2026, 11, 30, 12, 0], 'Sunday 6 pm': [2027, 0, 3, 18, 0], 'Saturday 11:58 pm': [2027, 0, 9, 23, 58], 'New Year’s Eve, 9 pm': [2026, 11, 31, 21, 0], 'New Year’s Day, 12:05 am': [2027, 0, 1, 0, 5], 'the last day of February': [2027, 1, 28, 8, 0], 'the night the clocks change': [2027, 2, 14, 1, 30] };
const PAGES = ['index.html', 'workouts.html', 'habits.html', 'calendar.html', 'journal.html', 'progress.html', 'faith.html', 'focus.html', 'future.html'];
const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const base = at => ({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: at.getTime() - 20 * 864e5 } });
const used = at => { const day = n => key(new Date(at.getFullYear(), at.getMonth(), at.getDate() + n)); return { ...base(at), xp: 340, tomorrowPlan: { date: day(0), text: 'Finish essay' }, focusTasks: [{ id: 't1', title: 'Essay', done: false, createdAt: 1 }], goals: [{ id: 'g1', title: 'Read 12 books', done: false, dueDate: day(40), steps: [] }], journal: [{ id: 'j1', date: day(-1), at: at.getTime() - 864e5, text: 'Good day', type: 'evening' }], calendarEvents: [{ id: 'e1', title: 'Practice', date: day(-7), time: '17:00', type: 'workout', recurrence: 'weekly' }, { id: 'e2', title: 'Dentist', date: day(1), time: '15:00', type: 'other' }], workoutRoutines: [{ id: 'r1', title: 'Push', days: [at.getDay()], active: true, exercises: [{ id: 'push-up', name: 'Push-up', sets: 3, reps: 10, unit: 'reps', weight: 0, rest: 60 }] }] }; };
(async () => {
  const b = await chromium.launch();
  for (const [when, parts] of Object.entries(TIMES)) for (const [who, state] of [['new', base], ['used', used]]) {
    const at = new Date(...parts); const wrong = [];
    const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, state(at));
    const p = await ctx.newPage(); await p.clock.install({ time: at }); let page = '';
    p.on('pageerror', e => { if (!/Transition was/.test(e.message)) wrong.push(`${page}: ${e.message}`); });
    for (page of PAGES) {
      await p.goto(BASE + page, { waitUntil: 'load' }); await p.waitForFunction(() => document.documentElement.dataset.ready === 'true', null, { timeout: 8000 }).catch(() => wrong.push(`${page}: never ready`)); await p.waitForTimeout(150);
      const found = await p.evaluate(() => {
        const out = []; const text = document.body.innerText;
        const odd = text.match(/.{0,25}(?:\b(?:undefined|NaN)\b|Invalid Date|\[object).{0,15}/); if (odd) out.push(`says “${odd[0].trim()}”`);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (walker.nextNode()) if (/^\s*null\s*$/.test(walker.currentNode.textContent)) out.push('a stray “null”');
        if (document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways');
        const cards = [...document.querySelectorAll('main .card')].filter(x => x.checkVisibility()).map(x => [x, x.getBoundingClientRect()]);
        cards.forEach(([a, x]) => cards.forEach(([c, y]) => { if (a !== c && !a.contains(c) && !c.contains(a) && y.top - x.bottom > -1 && y.top - x.bottom < 4 && Math.min(x.right, y.right) - Math.max(x.left, y.left) > 12) out.push(`“${a.innerText.trim().slice(0, 20)}” touches “${c.innerText.trim().slice(0, 20)}”`); }));
        return out;
      });
      wrong.push(...found.map(x => `${page}: ${x}`));
    }
    ok(!wrong.length, `${when}, ${who === 'new' ? 'someone new' : 'someone who uses it'}: every page is in order`, wrong.join(' | ')); await ctx.close();
  }
  // Shorter and calmer: the tools on Workouts fit about two screens, and Today asks one thing at a time.
  const ctx = await b.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); const at = new Date(2026, 11, 30, 19, 0);
  await ctx.addInitScript(s => { if (!localStorage.getItem('lassitude')) localStorage.setItem('lassitude', JSON.stringify(s)); }, base(at)); const p = await ctx.newPage(); await p.clock.install({ time: at });
  await p.goto(BASE + 'workouts.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
  const tall = await p.evaluate(() => document.documentElement.scrollHeight / innerHeight); ok(tall < 3.2, 'Workouts is about three screens with its tools folded (it was almost five)', tall.toFixed(1));
  await p.click('#plan a[href="#goal-plan"]'); ok(await p.locator('#build-strength').isVisible(), '“Make me a plan” opens the form for one');
  await p.goto(BASE + 'index.html', { waitUntil: 'networkidle' }); await p.waitForTimeout(300);
  const home = await p.evaluate(() => ({ tall: document.documentElement.scrollHeight / innerHeight, full: [...document.querySelectorAll('.today-item small')].filter(x => x.checkVisibility()).length, later: Boolean(document.querySelector('#tomorrow-plan')) }));
  ok(home.tall < 2.7 && home.full === 1 && !home.later, 'Today explains what’s next, and asks one question in the evening', JSON.stringify(home));
  await p.getByRole('button', { name: 'Plan tomorrow' }).click(); ok(await p.locator('#tomorrow-plan').isVisible(), 'tomorrow is one tap away');
  await b.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
