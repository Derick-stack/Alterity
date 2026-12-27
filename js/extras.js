// Small touches that make Alterity feel like yours: Private mode, app sounds, smart reminders,
// profiles, home layout, a greeting that follows your priorities, and milestone memories.
import { showReminder } from './reminders.js';
import { getDayKey, getState, personalHour, subscribe, update } from './store.js';
import { dropProfile, swapPersonal } from './device-data.js';
import { goTo, h, occupied, toast } from './ui.js';
import { leadFirst } from './lead.js';

/* ---------- Private mode: blur journals, prayers, notes and chats until tapped ---------- */
// Elements on any page that hold personal writing. Blurred while Private mode is on; tap one to peek.
const PRIVATE = ['[data-nadir-log]', '#journal-list', '#journal-text', '#prayer-request-list', '#reading-reflection', '#devotional-note', '#note-list', '.note-editor', '.future-letters', '#future-letter', '.shared-prayers', '.memory-list'];
export function applyPrivateMode(on = getState().appPrefs.privateMode) {
  document.documentElement.classList.toggle('private-mode', Boolean(on));
  if (!on) document.querySelectorAll('[data-private-peek]').forEach(element => element.removeAttribute('data-private-peek'));
}
export function setPrivateMode(on) {
  update(state => { state.appPrefs.privateMode = on; });
  applyPrivateMode(on);
  toast(on ? 'Private mode on. Personal writing is blurred; tap to peek.' : 'Private mode off');
}
function mountPrivateMode() {
  applyPrivateMode();
  subscribe(() => applyPrivateMode());
  document.addEventListener('click', event => {
    if (!document.documentElement.classList.contains('private-mode')) return;
    const box = event.target.closest(PRIVATE.join(','));
    if (box && !box.hasAttribute('data-private-peek')) { event.preventDefault(); event.stopPropagation(); box.setAttribute('data-private-peek', ''); setTimeout(() => box.removeAttribute('data-private-peek'), 20000); }
  }, true);
  // Shift + P (outside text fields) is a quick toggle on a computer.
  document.addEventListener('keydown', event => {
    if (event.key !== 'P' || !event.shiftKey || event.metaKey || event.ctrlKey || event.target.closest('input,textarea,select,[contenteditable]')) return;
    setPrivateMode(!getState().appPrefs.privateMode);
  });
}
export const PRIVATE_SELECTORS = PRIVATE;

export { playCue } from './sounds.js';

/* ---------- Smart reminders: nudges based on what's actually going on ---------- */
const FIRED = 'alterity-smart-fired';
const fired = () => { try { return JSON.parse(localStorage.getItem(FIRED)) || {}; } catch { return {}; } };
const markFired = id => { const today = getDayKey(); const all = Object.fromEntries(Object.entries(fired()).filter(([, day]) => day === today)); all[id] = today; try { localStorage.setItem(FIRED, JSON.stringify(all)); } catch { /* full */ } };
const dayKeyAhead = (days, from = new Date()) => { const date = new Date(from); date.setDate(date.getDate() + days); return getDayKey(date); };

/** What deserves a nudge right now. Each one fires at most once a day. */
export function smartNudges(state = getState(), now = new Date()) {
  const rules = state.appPrefs.smartReminders || {};
  const today = getDayKey(now);
  const minutes = Math.floor(personalHour(state, now) * 60);
  const [hour, minute] = (rules.time || '20:00').split(':').map(Number);
  const evening = minutes >= hour * 60 + minute;
  const nudges = [];
  if (rules.habits !== false && evening) {
    const log = state.habitLogs?.[today] || {};
    // Not in someone's first day, before they've checked off anything: they only just got here.
    const startedAt = Number(state.onboarding?.startedAt);
    const newcomer = Boolean(state.onboarding) && (!startedAt || now - startedAt < 864e5) && !Object.keys(state.habitLogs || {}).length;
    const open = newcomer ? [] : (state.habitDefinitions || []).filter(habit => !habit.archived && (habit.schedule?.type || 'daily') === 'daily' && !log[habit.id]);
    if (open.length) nudges.push({ id: 'habits', title: open.length === 1 ? `“${open[0].title}” is still open today` : `${open.length} habits are still open today`, body: 'A small version still counts.', url: 'habits.html' });
  }
  if (rules.tests !== false && now.getHours() >= 15) {
    const tomorrow = dayKeyAhead(1, now);
    Object.entries(state.studyExams || {}).filter(([, date]) => date === tomorrow).forEach(([name]) => nudges.push({ id: `test-${name}`, title: `${name} test tomorrow`, body: 'A 15-minute review tonight beats cramming in the morning.', url: 'focus.html#study' }));
  }
  if (rules.goals !== false && now.getHours() >= 9) {
    const soon = [today, dayKeyAhead(1, now), dayKeyAhead(2, now)];
    (state.goals || []).filter(goal => !goal.done && soon.includes(goal.dueDate)).forEach(goal => {
      const left = (goal.steps || []).filter(step => !step.done).length;
      nudges.push({ id: `goal-${goal.id}`, title: goal.dueDate === today ? `“${goal.title}” is due today` : `“${goal.title}” is due ${goal.dueDate === soon[1] ? 'tomorrow' : 'in 2 days'}`, body: left ? `${left} step${left === 1 ? '' : 's'} left. Which one is next?` : 'Mark it done when it is.', url: 'future.html' });
    });
  }
  const done = fired();
  return nudges.filter(nudge => done[nudge.id] !== today);
}
function checkNudges() {
  const [nudge] = smartNudges();
  // Not on top of what you're typing or about to tap: it tries again in a minute.
  if (!nudge || (!document.hidden && occupied())) return;
  markFired(nudge.id);
  if (document.hidden) { void showReminder({ title: nudge.title, body: nudge.body, url: nudge.url, tag: `alterity-${nudge.id}` }); return; }
  toast(`${nudge.title}. ${nudge.body}`, { duration: 9000, passing: true, actionLabel: 'Open', onAction: () => goTo(nudge.url) });
}

/* ---------- Profiles: separate spaces (school, personal…) on this device ---------- */
const PROFILES = 'alterity-profiles';
const DATA = 'lassitude';
export function profiles() {
  try { const saved = JSON.parse(localStorage.getItem(PROFILES)); if (saved?.list?.length) return saved; } catch { /* default below */ }
  return { active: 'main', list: [{ id: 'main', name: 'Personal' }] };
}
const saveProfiles = value => localStorage.setItem(PROFILES, JSON.stringify(value));
export const activeProfile = () => { const all = profiles(); return all.list.find(item => item.id === all.active) || all.list[0]; };
export const signedIn = () => Object.keys(localStorage).some(key => /^sb-.*-auth-token$/.test(key));
/** Saves the open profile's data away, loads the other one, and reloads the page. */
export function switchProfile(id) {
  const all = profiles();
  if (id === all.active || !all.list.some(item => item.id === id)) return false;
  if (signedIn()) { toast('Sign out first: your account syncs one profile.'); return false; }
  localStorage.setItem(`${DATA}@${all.active}`, localStorage.getItem(DATA) || '{}');
  // Chats with Meridian, a timer or workout in progress and half-typed words stay with the person they belong to.
  swapPersonal(all.active, id);
  const next = all.list.find(item => item.id === id);
  const stored = localStorage.getItem(`${DATA}@${id}`);
  localStorage.setItem(DATA, stored || JSON.stringify({ name: '', onboarding: { completed: true, skipped: true, startedAt: Date.now() } }));
  localStorage.removeItem(`${DATA}@${id}`);
  saveProfiles({ ...all, active: id });
  sessionStorage.setItem('alterity-profile-switched', next.name);
  location.reload();
  return true;
}
export function addProfile(name) {
  const clean = String(name).trim().slice(0, 30);
  const all = profiles();
  if (!clean || all.list.length >= 5 || all.list.some(item => item.name.toLowerCase() === clean.toLowerCase())) return null;
  const id = `p${Date.now().toString(36)}`;
  saveProfiles({ ...all, list: [...all.list, { id, name: clean }] });
  return id;
}
export function renameProfile(id, name) {
  const clean = String(name).trim().slice(0, 30);
  const all = profiles();
  if (!clean) return;
  saveProfiles({ ...all, list: all.list.map(item => item.id === id ? { ...item, name: clean } : item) });
}
export function deleteProfile(id) {
  const all = profiles();
  if (id === all.active || id === 'main') return false;
  dropProfile(id);
  saveProfiles({ ...all, list: all.list.filter(item => item.id !== id) });
  return true;
}

/* ---------- Home: greeting by priorities, layout, milestone memories ---------- */
const LABELS = { faith: 'faith', fitness: 'fitness', focus: 'focus', habits: 'habits', study: 'study' };
/** One line under the greeting, chosen from what you said matters most and what today holds. */
export function greetingLine(state = getState(), now = new Date()) {
  const today = getDayKey(now);
  const hour = personalHour(state, now);
  // The same thing the gold button on Today points at: what fits the time of day comes first.
  const picks = [...new Set([...leadFirst(state.dailyPicks || [], hour), ...(state.profileGoals || [])])];
  const soonTest = Object.entries(state.studyExams || {}).filter(([, date]) => date >= today).sort((a, b) => a[1].localeCompare(b[1]))[0];
  const days = soonTest ? Math.round((new Date(`${soonTest[1]}T12:00`) - new Date(`${today}T12:00`)) / 864e5) : null;
  for (const pick of picks) {
    if ((pick === 'study' || pick === 'focus') && soonTest && days <= 7) return days === 0 ? `${soonTest[0]} test today. You’ve got this.` : `${soonTest[0]} test in ${days} day${days === 1 ? '' : 's'}. Review a little.`;
    if (pick === 'faith' && !state.devotionalRead?.[today]) return hour < 12 ? 'Start with today’s devotional.' : 'Today’s devotional is still open.';
    if (pick === 'fitness') { const trained = (state.workoutLogs || []).some(log => log.date === today); if (!trained) return hour < 17 ? 'Move today: even 10 minutes counts.' : 'A 10-minute walk still counts today.'; }
    if (pick === 'focus' && !(state.focusSessions || []).some(item => item.type === 'focus' && item.date === today)) return 'One 25-minute focus block today.';
    if (pick === 'habits') { const log = state.habitLogs?.[today] || {}; const open = (state.habitDefinitions || []).filter(habit => !habit.archived && !log[habit.id]).length; if (open) return `${open} habit${open === 1 ? '' : 's'} left. Start with the easiest.`; }
  }
  const named = picks.map(pick => LABELS[pick]).filter(Boolean);
  return named.length ? `Nicely done today on ${named.slice(0, 3).join(', ')}.` : '';
}

// Home cards that can be moved. "top" ones show above the "More for today" fold.
export const HOME_CARDS = [
  { id: 'today', label: 'Your Daily Three', selector: '#today', top: true },
  { id: 'habits', label: 'Your habits', selector: '.home-habits', top: true },
  { id: 'nadir', label: 'Meridian coach', selector: '#nadir' },
  { id: 'devotional', label: 'Today’s devotional', selector: '#devotional' },
  { id: 'workout', label: 'Workout idea', selector: '#workout' },
  { id: 'motivation', label: 'Motivation', selector: '[data-section=motivation]' },
  { id: 'challenge', label: 'Daily challenge', selector: '[data-section=challenge]' },
  { id: 'music', label: 'Music', selector: '[data-section=music]' }
];
export function homeLayout(state = getState()) {
  const order = state.appPrefs.homeOrder || [];
  const sorted = [...HOME_CARDS].sort((a, b) => {
    const ia = order.indexOf(a.id); const ib = order.indexOf(b.id);
    return (ia < 0 ? 100 + HOME_CARDS.indexOf(a) : ia) - (ib < 0 ? 100 + HOME_CARDS.indexOf(b) : ib);
  });
  const pinned = state.appPrefs.homePinned || [];
  return sorted.map(card => ({ ...card, shown: card.top || pinned.includes(card.id) }));
}
export function applyHomeLayout() {
  const fold = document.getElementById('more-today');
  const grid = fold?.querySelector('.grid');
  if (!fold || !grid) return;
  const prefs = getState().appPrefs;
  // The page's own order is the default; only rearrange when you've customised it.
  if (!prefs.homeOrder?.length && !prefs.homePinned?.length) return;
  const layout = homeLayout();
  const shown = layout.filter(card => card.shown).map(card => ({ card, element: document.querySelector(card.selector) })).filter(item => item.element);
  // Start where the first of them sits now, then place each one after the last.
  const first = shown.map(item => item.element).filter(element => !fold.contains(element)).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
  let after = null;
  shown.forEach(({ card, element }) => {
    if (!after) (first && first !== element ? first.before(element) : fold.before(element));
    else after.after(element);
    element.classList.toggle('is-pinned', !card.top);
    after = element;
  });
  layout.filter(card => !card.shown).forEach(card => { const element = document.querySelector(card.selector); if (element) { grid.append(element); element.classList.remove('is-pinned'); } });
}

/** "On this day" memories: goals finished, milestones and first steps from 1 week, 1 month, 3 months or a year ago. */
export function milestoneMemories(state = getState(), now = new Date()) {
  const ago = days => { const date = new Date(now); date.setDate(date.getDate() - days); return getDayKey(date); };
  const spans = [[365, 'A year ago today'], [90, 'Three months ago today'], [30, 'A month ago today'], [7, 'A week ago today']];
  const events = [
    ...(state.goals || []).filter(goal => goal.done && goal.doneAt).map(goal => ({ date: goal.doneAt, text: `you finished “${goal.title}”.` })),
    ...(state.miles || []).filter(mile => mile.date).map(mile => ({ date: mile.date, text: `${String(mile.title).replace(/^Achieved: /, 'you achieved ')}.`.replace(/^([A-Z])/, letter => letter.toLowerCase()) })),
    ...(() => { const first = [...(state.workoutLogs || [])].filter(log => log.date).sort((a, b) => a.date.localeCompare(b.date))[0]; return first ? [{ date: first.date, text: `you logged your first workout (${first.title}).` }] : []; })(),
    ...(() => { const days = Object.keys(state.habitLogs || {}).filter(day => Object.values(state.habitLogs[day] || {}).some(entry => entry?.status === 'yes')).sort(); return days.length ? [{ date: days[0], text: 'you checked off your first habit.' }] : []; })()
  ];
  const found = [];
  spans.forEach(([days, lead]) => events.filter(event => event.date === ago(days)).forEach(event => found.push({ lead, text: event.text, days })));
  return found.slice(0, 2);
}
function renderMemories() {
  const hero = document.querySelector('.hero-dashboard');
  if (!hero) return;
  document.getElementById('memory-card')?.remove();
  const memories = milestoneMemories();
  if (!memories.length || localStorage.getItem('alterity-memory-seen') === getDayKey()) return;
  const close = h('button', { type: 'button', class: 'link-btn', 'aria-label': 'Dismiss memory' }, 'Dismiss');
  const card = h('section', { class: 'card memory-card', id: 'memory-card', 'aria-label': 'A memory' }, h('p', { class: 'eyebrow' }, '✦ A memory'), ...memories.map(memory => h('p', {}, `${memory.lead}, ${memory.text}`)), h('p', { class: 'field-note' }, 'Look how far you’ve come.'), close);
  close.addEventListener('click', () => { localStorage.setItem('alterity-memory-seen', getDayKey()); card.remove(); });
  document.getElementById('today')?.after(card);
}

export function mountHomeExtras() {
  const line = h('p', { class: 'greet-line', id: 'greet-line' });
  document.getElementById('greet')?.after(line);
  const render = () => { const text = greetingLine(); line.textContent = text; line.hidden = !text; };
  render();
  subscribe(render);
  applyHomeLayout();
  renderMemories();
  renderWhatsNew();
}

/** Every page: Private mode, smart reminders, and a note after switching profiles. */
// Older or low-memory phones get solid panels instead of glass blur, which can stutter there.
export function liteGlass(nav = navigator) {
  return (Number(nav.deviceMemory) > 0 && Number(nav.deviceMemory) <= 2) || (Number(nav.hardwareConcurrency) > 0 && Number(nav.hardwareConcurrency) <= 2);
}

/* ---------- What's new: a short note after an update, once ---------- */
export const WHATS_NEW = {
  version: '2026-12-27.4',
  items: [
    'Meridian and the workout coach take any answer: “confirm”, “nvm”, “wrong day”, “did you add it?”. A card you leave waiting is still there when you come back, and Meridian now fits your phone’s screen.',
    'Clear your head: on Today, type everything on your mind, one thing per line, and Alterity puts each one on your calendar or your to-do list.',
    'Things move the way you’d expect: lists glide when you sort, move or remove something, Undo puts it back in its place, and calendar months slide.',
    'Today is calmer, and Workouts fits on far less scrolling. Tap Show on a tool to open it. Pasted plans know more exercise names too. New in your Journal: one line a day.',
    'No account needed: your Journal, reminders and everything else work without one. Account now says what one adds.',
    'Not safe, or worried about a friend? Tell Meridian. It answers right away with people who can help, with the AI on or off.'
  ]
};
function renderWhatsNew() {
  const state = getState();
  const seen = localStorage.getItem('alterity-whats-new');
  // Brand-new people don't need a changelog: remember the version quietly.
  const newcomer = !state.onboarding?.startedAt || Date.now() - Number(state.onboarding.startedAt) < 864e5;
  if (seen === WHATS_NEW.version) return;
  if (newcomer) { localStorage.setItem('alterity-whats-new', WHATS_NEW.version); return; }
  // One line until you ask: the news shouldn't stand between you and your day.
  const close = h('button', { type: 'button', class: 'ghost small-btn', 'data-whats-new-close': '' }, 'Got it');
  const list = h('ul', { id: 'whats-new-list', hidden: '' }, ...WHATS_NEW.items.map(item => h('li', {}, item)));
  const see = h('button', { type: 'button', class: 'ghost small-btn', 'aria-expanded': 'false', 'aria-controls': 'whats-new-list' }, 'See');
  see.addEventListener('click', () => { list.hidden = !list.hidden; see.setAttribute('aria-expanded', String(!list.hidden)); see.textContent = list.hidden ? 'See' : 'Hide'; });
  const card = h('section', { class: 'card whats-new', id: 'whats-new', 'aria-labelledby': 'whats-new-title' }, h('div', { class: 'whats-new-line' }, h('h2', { id: 'whats-new-title' }, '✦ What’s new'), see, close), list);
  close.addEventListener('click', () => { localStorage.setItem('alterity-whats-new', WHATS_NEW.version); card.remove(); });
  // After what you came for: your three and your habits.
  (document.getElementById('memory-card') || document.querySelector('.home-habits') || document.getElementById('today'))?.after(card);
}

export function mountExtras() {
  if (liteGlass()) document.documentElement.classList.add('lite-glass');
  mountPrivateMode();
  const switched = sessionStorage.getItem('alterity-profile-switched');
  if (switched) { sessionStorage.removeItem('alterity-profile-switched'); setTimeout(() => toast(`Switched to ${switched}`), 300); }
  if (['loginPage', 'accountPage'].includes(document.body.dataset.page)) return;
  void import('./push.js').then(module => module.keepPushStatus()).catch(() => {});
  setTimeout(checkNudges, 4000);
  setInterval(checkNudges, 60_000);
}
