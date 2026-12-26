import { $, $$, h, unfold } from '../ui.js';

const topics = [
  ['Today', 'Your Daily Three, today’s verse, habits, and Meridian, the coach you can type to.', 'index.html'],
  ['Start here', 'Your first week, step by step, and a guide to every page.', 'start.html'],
  ['Focus', 'Focus timer with a growing tree, quick notes with templates, and flashcards that come back right before you forget.', 'focus.html'],
  ['Calendar', 'Month, week and day views of events, planned workouts, habits and goal deadlines. Tap a day to see its list.', 'calendar.html'],
  ['Workouts', 'Your weekly plan, the workout coach, programs, routine builder, guided sessions, and the exercise library by muscle group.', 'workouts.html'],
  ['Habits', 'Daily, weekday and weekly habits with notes, your last 7 days and a 12-week heatmap.', 'habits.html'],
  ['Faith', 'Reading plans, prayer requests, scripture memory cards and traditional prayers.', 'faith.html'],
  ['Journal', 'One private place for reflections, gratitude, prayers and workout notes.', 'journal.html'],
  ['Progress', 'Your trends, year in review, water, and badges.', 'progress.html'],
  ['Goals', 'Goals with due dates, milestones, your year plan and a vision board.', 'future.html'],
  ['Settings', 'Profile, appearance, notifications, training, Meridian chat, data backup, account and legal.', 'settings.html'],
  ['Account', 'Sign in, sync across devices, change email or password, or delete your account.', 'account.html']
];

export function initHelp() {
  $('#help-trigger')?.addEventListener('click', openHelp);
}

function openHelp() {
  const dialog = h('dialog', { class: 'dialog help-dialog', 'aria-labelledby': 'help-title' });
  const search = h('input', { id: 'help-search', type: 'search', autocomplete: 'off', placeholder: 'Search pages and features' });
  const list = h('ul', { class: 'help-results' });
  const render = () => {
    const query = search.value.trim().toLowerCase();
    const matches = topics.filter(([title, description]) => `${title} ${description}`.toLowerCase().includes(query));
    list.replaceChildren(...(matches.length ? matches.map(([title, description, href]) => h('li', {}, h('a', { href }, h('strong', {}, title), h('span', {}, description)))) : [h('li', { class: 'empty' }, 'No matching help topics.') ]));
  };
  search.addEventListener('input', render);
  const tourButton = h('button', { type: 'button', class: 'ghost' }, 'Replay guided tour');
  const closeButton = h('button', { type: 'button', class: 'ghost' }, 'Close');
  closeButton.addEventListener('click', () => dialog.close());
  tourButton.addEventListener('click', () => { dialog.addEventListener('close', startTour, { once: true }); dialog.close(); });
  dialog.append(h('h2', { id: 'help-title' }, 'Help'), h('label', { for: 'help-search' }, 'Search help'), search, list, h('div', { class: 'dialog-actions' }, tourButton, closeButton));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  render();
  dialog.showModal();
  search.focus();
}

// What each area is for and the one thing to try there. Areas without an entry use their own intro line.
const TOUR_TEXT = {
  dashboard: 'Your day at a glance: your three focus areas, what is planned, and how far along you are.',
  'first-week': 'A short checklist for your first week. Tick things off as you go; it disappears once you are set up.',
  calendar: 'Tap a day to see everything on it. Workouts, habits, study and goal deadlines all show here.',
  'workout-plan': 'Your week of training. Tap a day to start that workout; weights you used last time are filled in.',
  workout: 'A quick idea for today, and a place to log any workout you did.',
  'guided-workout': 'The guided session: one exercise at a time, with rest timers between sets. Hold End session to stop early; what you logged is saved.',
  'workout-programs': 'Ready-made programs. Pick one and it fills in your weekly plan for you.',
  'routine-builder': 'Build your own routine: add exercises, sets and reps, then save it to a day.',
  'exercise-library': 'Every exercise by muscle group, with form cues. Add any of them to a routine.',
  'workout-history': 'Past sessions and your best sets, so you can see yourself getting stronger.',
  'habit-list': 'Your habits. Tap Yes, No or Skip, or swipe a habit right for Yes and left for Skip.',
  'habit-heatmap': 'Twelve weeks of one habit, darker for the days you did it.',
  pomodoro: 'Start a focus session. Your tree grows while you stay; leave the app and it can wither.',
  'focus-garden': 'Every focus session you finish grows a tree.',
  'focus-tasks': 'What you are working on. Each focus session is counted against a task.',
  devotional: 'Today’s verse and a short reflection.',
  'reading-plan': 'Pick a Bible reading plan and mark each day’s reading as you finish it.',
  'prayer-journal': 'Write a prayer or something you’re thankful for. Both go in your Journal.',
  'journal-write': 'Pick a kind, write a few words and save. Leaving halfway keeps what you typed.',
  'journal-list': 'Everything you’ve written, newest first, from every page.',
  'prayer-requests': 'Share a request with your partners or group, and see theirs.',
  'scripture-cards': 'Memory verses that come back right before you would forget them.',
  'worship-series': 'Seven-day series that pair a short reading and prayer with a guided workout, at the level that fits today.'
};

function tourText(target, label) {
  const key = target.dataset.tour;
  if (key && TOUR_TEXT[key]) return TOUR_TEXT[key];
  const intro = [...target.querySelectorAll('p')].find(p => !p.classList.contains('eyebrow') && p.textContent.trim().length > 20 && p.getClientRects().length);
  return intro ? intro.textContent.trim().replace(/\s+/g, ' ').slice(0, 180) : `Here is ${label}.`;
}

function startTour() {
  const tagged = $$('main [data-tour]').filter(target => target.getClientRects().length);
  const targets = tagged.length ? tagged : $$('.hero, main .card').filter(target => target.getClientRects().length);
  if (!targets.length) return;
  const root = document.documentElement;
  const spot = h('div', { class: 'tour-spot', 'aria-hidden': 'true' });
  const count = h('p', { class: 'eyebrow', 'aria-live': 'polite' });
  const title = h('h2', { id: 'tour-title' });
  const tip = h('p', { id: 'tour-tip' });
  const back = h('button', { type: 'button', class: 'ghost' }, 'Back');
  const next = h('button', { type: 'button' }, 'Next');
  const skip = h('button', { type: 'button', class: 'ghost' }, 'End tour');
  // Not a modal: the page stays visible and sharp. Only the area being explained is lit; the rest is dimmed.
  const card = h('section', { class: 'tour-card', role: 'dialog', 'aria-labelledby': 'tour-title', 'aria-describedby': 'tour-tip' },
    count, title, tip, h('div', { class: 'dialog-actions' }, skip, back, next));
  let index = 0;
  let target = null;
  const position = () => {
    if (!target) return;
    const box = target.getBoundingClientRect();
    const pad = 8;
    const top = Math.max(4, box.top - pad);
    const height = Math.min(innerHeight - top - 4, box.height + pad * 2);
    Object.assign(spot.style, { top: `${top}px`, left: `${Math.max(4, box.left - pad)}px`, width: `${Math.min(innerWidth - 8, box.width + pad * 2)}px`, height: `${Math.max(40, height)}px` });
    // Keep the explanation card on the half of the screen the lit area is not using.
    card.dataset.at = box.top > innerHeight * 0.5 ? 'top' : 'bottom';
  };
  const render = () => {
    target = targets[index];
    const heading = target.querySelector('h1, h2, h3');
    const label = heading?.textContent?.trim() || 'This area';
    count.textContent = `${index + 1} of ${targets.length}`;
    title.textContent = label;
    tip.textContent = tourText(target, label);
    back.hidden = index === 0;
    next.textContent = index === targets.length - 1 ? 'Done' : 'Next';
    unfold(target.querySelector('h2') || target);
    // Bring the area up under the header, so the card at the bottom never covers what it talks about.
    const headerHeight = document.getElementById('site-header')?.offsetHeight || 64;
    const offset = target.getBoundingClientRect().top - headerHeight - 16;
    scrollBy({ top: offset, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches || root.dataset.motion === 'reduce' ? 'auto' : 'smooth' });
    position();
  };
  const onMove = () => requestAnimationFrame(position);
  const close = () => {
    root.classList.remove('touring');
    removeEventListener('scroll', onMove);
    removeEventListener('resize', onMove);
    document.removeEventListener('keydown', onKey);
    spot.remove();
    card.remove();
  };
  const onKey = event => {
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowRight') next.click();
    else if (event.key === 'ArrowLeft' && index) back.click();
  };
  next.addEventListener('click', () => { if (index === targets.length - 1) { close(); return; } index += 1; render(); });
  back.addEventListener('click', () => { if (index) { index -= 1; render(); } });
  skip.addEventListener('click', close);
  addEventListener('scroll', onMove, { passive: true });
  addEventListener('resize', onMove);
  document.addEventListener('keydown', onKey);
  root.classList.add('touring');
  document.body.append(spot, card);
  render();
  next.focus({ preventScroll: true });
}
