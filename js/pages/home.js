import { clearHabitLog, completeChallenge, exportData, getDayKey, getState, logHabit, markDevotionalRead, personalHour, recordWorkout, subscribe } from '../store.js';
import { isScheduled, parseHabitDate } from '../habit-utils.js';
import { EQUIPMENT_LABELS } from '../fitness.js';
import { $, $$, h, saved, toast } from '../ui.js';
import { activeDayCount, activeDays, isRestDay } from '../streak.js';
import { plusMenu } from '../interactions.js';
import { STARTERS } from '../meridian-starters.js';
import { announceWorkout } from '../workout-habit.js';
import { celebrate } from '../milestones.js';
import { mountToday } from '../today.js';
import { tick } from '../haptics.js';
import { mountClearHead } from '../clear-head.js';
import { mountPartners } from '../partners.js';
import { mountWeeklyNote } from '../weekly-note.js';
import { mountGroups } from '../groups.js';

const verses = [
  ['Trust in the LORD with all thine heart; and lean not unto thine own understanding.', 'Proverbs 3:5'],
  ['I can do all things through Christ which strengtheneth me.', 'Philippians 4:13'],
  ['Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee.', 'Joshua 1:9'],
  ['Let us not be weary in well doing: for in due season we shall reap, if we faint not.', 'Galatians 6:9'],
  ['They that wait upon the LORD shall renew their strength; they shall run, and not be weary.', 'Isaiah 40:31'],
  ['What time I am afraid, I will trust in thee.', 'Psalm 56:3']
];
const quotes = ['Discipline beats motivation.', 'Small steps, repeated daily, change everything.', 'Rest is part of the work.', 'Show up first. Feel ready later.', 'Progress, not perfection.', 'Consistency creates greatness.'];
// [name, detail, what it needs]: ideas are filtered by the equipment set in Settings.
const workouts = [
  ['Push-ups', '3 sets of 10 · chest, triceps · no equipment (knees down is fine)', 'none'], ['Bodyweight squats', '3 sets of 15 · legs · no equipment', 'none'],
  ['Plank', '3 × 30 seconds · core · no equipment', 'none'], ['Walking lunges', '3 sets of 10 per leg · legs · no equipment', 'none'],
  ['Shoulder taps', '3 sets of 20 · shoulders, core · no equipment', 'none'], ['Brisk walk', '20 minutes · full body · outdoors', 'none'],
  ['Goblet squats', '3 sets of 12 · legs · one dumbbell', 'dumbbells'], ['Dumbbell rows', '3 sets of 10 per arm · back · one dumbbell', 'dumbbells'],
  ['Dumbbell shoulder press', '3 sets of 10 · shoulders · pair of dumbbells', 'dumbbells'],
  ['Leg press', '3 sets of 12 · legs · machine', 'gym'], ['Lat pulldown', '3 sets of 10 · back · cable machine', 'gym'], ['Rowing machine', '10 minutes easy pace · full body', 'gym']
];
const EQUIPMENT_ALLOWS = { bodyweight: ['none'], dumbbells: ['none', 'dumbbells'], gym: ['none', 'dumbbells', 'gym'] };
const challenges = ['Work with no distractions for one hour', 'Pray or reflect for 10 minutes', 'Stretch for 15 minutes', 'Walk 20 minutes without your phone', 'Write down three things you’re grateful for', 'Drink 8 glasses of water', 'Call someone you haven’t spoken to in a while', 'Plan tomorrow’s top three tasks'];
// Guests keep everything in localStorage, which a cleared browser or a new phone wipes out.
// Once there are a few days of real progress, nudge toward a backup or an account, at most every two weeks.
export const BACKUP_AT_KEY = 'lassitude-backup-at';
const BACKUP_SNOOZE_KEY = 'lassitude-backup-snooze';
// iPhone and iPad Safari erase a website's saved data after about 7 days without a visit, unless
// the site was added to the Home Screen. There a guest can lose everything, so warn from day one.
export function storageAtRisk(nav = navigator, media = matchMedia) {
  const ios = /iphone|ipad|ipod/i.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  const installed = nav.standalone === true || media('(display-mode: standalone)').matches;
  return ios && !installed;
}
// One line on Today; opening it says why and offers each way out. It used to fill the first screen.
function renderBackupNudge() {
  const nudge = $('#backup-nudge');
  if (!nudge) return;
  const days = activeDayCount();
  const backedUp = Number(localStorage.getItem(BACKUP_AT_KEY)) || 0;
  const snoozed = Number(localStorage.getItem(BACKUP_SNOOZE_KEY)) || 0;
  const risky = storageAtRisk();
  $('[data-backup-title]', nudge).textContent = risky ? (days >= 3 ? `Keep your ${days} days of progress safe` : 'Keep your progress safe') : 'Your progress is only in this browser';
  $('[data-backup-why]', nudge).textContent = risky
    ? 'Safari can erase this site’s data after 7 days without a visit. To stop that, tap Share, then Add to Home Screen. Or sign in, or save a backup file you can restore from Settings.'
    : 'Clearing this browser or switching phones erases it. Sign in to keep it everywhere, or save a backup file you can restore from Settings.';
  nudge.hidden = Date.now() < snoozed || (risky ? !days || Date.now() - backedUp < 7 * 864e5 : days < 3 || Date.now() - backedUp < 30 * 864e5);
}
const todayPick = values => values[Math.floor(Date.now() / 864e5) % values.length];

// A first-week path: the next small step, so day 2 has something to aim at.
const FIRST_WEEK = [
  ['devotionalRead', 'Read today’s devotional', '#devotional'],
  ['habitAdded', 'Add a habit of your own', 'habits.html'],
  ['focusSession', 'Finish one focus session', 'focus.html'],
  ['workoutLogged', 'Log a workout', '#workout'],
  ['journalWritten', 'Write a short reflection', 'journal.html'],
  ['calendarEvent', 'Add one thing to your calendar', 'calendar.html']
];
function renderFirstWeek(profile) {
  const line = $('#first-day');
  const done = FIRST_WEEK.filter(([key]) => profile.firstWeek[key]).length;
  const next = FIRST_WEEK.find(([key]) => !profile.firstWeek[key]);
  const parts = [];
  if (next) parts.push(h('span', {}, `First week: ${done} of ${FIRST_WEEK.length} done. Next: `), h('a', { href: next[2] }, next[1]), '. ');
  line.replaceChildren(...parts);
  line.hidden = !parts.length;
}

export function initHome() {
  // Plus menu: quick add from Today without hunting for the right page.
  // Pages you've switched off aren't offered here either.
  const off = page => getState().hiddenSections.includes(page);
  plusMenu([['💬 Ask Meridian', '#nadir'], ['✓ Check in a habit', 'habits.html'], ['📓 Write in your journal', 'journal.html'], ['✎ New note', 'focus.html#notes'], ...(off('calendar') ? [] : [['📅 Add an event', 'calendar.html#quick-add']]), ...(off('workouts') ? [] : [['🏋 Log a workout', 'workouts.html#plan']])]);
  mountToday();
  mountClearHead();
  const glance = () => import('../glance.js').then(module => module.openGlance());
  document.querySelector('[data-glance]')?.addEventListener('click', glance);
  if (location.hash === '#glance') glance();
  window.addEventListener('hashchange', () => { if (location.hash === '#glance') { glance(); history.replaceState(null, '', location.pathname + location.search); } });
  // "Ask Meridian" (the + menu, the menu drawer, or a #nadir link) opens the fold and puts the cursor in the chat.
  const openChat = () => {
    if (location.hash !== '#nadir') return;
    const fold = $('#more-today');
    if (fold) fold.open = true;
    // Not if you've already started typing somewhere: your words would end up in the wrong box.
    setTimeout(() => { if (document.activeElement?.matches('input, textarea, select')) return; $('#nadir')?.scrollIntoView({ block: 'start' }); $('#nadir textarea')?.focus({ preventScroll: true }); }, 60);
  };
  openChat();
  addEventListener('hashchange', openChat);
  document.addEventListener('click', event => { if (event.target.closest('a[href="#nadir"]') && location.hash === '#nadir') setTimeout(openChat, 0); });
  // The greeting line and the note about an update sit above other things: the page shows once they're in (see boot.js).
  const extras = import('../extras.js').then(module => module.mountHomeExtras()).catch(() => {});
  mountPartners();
  mountWeeklyNote();
  mountGroups();
  const goalLabels = { faith: 'Faith', fitness: 'Fitness', focus: 'Focus', habits: 'Habits' };
  const renderProfile = () => {
    const profile = getState();
    const hour = personalHour(profile);
    const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('#greet').textContent = profile.name ? `${hello}, ${profile.name}` : hello;
    renderFirstWeek(profile);
    $('#comeback').hidden = !emptyYesterday(profile);
    if ($('#dashboard-priorities')) $('#dashboard-priorities').textContent = profile.profileGoals.length ? `Your priorities: ${profile.profileGoals.map(goal => goalLabels[goal] || goal).join(' · ')}` : 'Choose a small action and build from there.';
    $('#workoutPersonalization').textContent = `${profile.workoutExperience} level · ${profile.workoutDays} training days per week · ${EQUIPMENT_LABELS[profile.workoutPrefs.equipment].toLowerCase()}`;
  };
  renderProfile();
  subscribe(renderProfile);
  renderBackupNudge();
  subscribe(renderBackupNudge);
  $('[data-quick-backup]').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' }));
    const link = h('a', { href: url, download: `alterity-backup-${getDayKey()}.json` });
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    localStorage.setItem(BACKUP_AT_KEY, String(Date.now()));
    saved('Backup saved. Restore it any time from Settings › Data.');
    renderBackupNudge(); // backed up: the line goes away for a week
  });
  $('[data-dismiss-backup]').addEventListener('click', () => {
    localStorage.setItem(BACKUP_SNOOZE_KEY, String(Date.now() + (storageAtRisk() ? 3 : 14) * 864e5));
    renderBackupNudge();
  });
  let verseIndex = Math.floor(Date.now() / 864e5) % verses.length;
  const renderVerse = () => { $('#verse').textContent = verses[verseIndex][0]; $('#verseRef').textContent = verses[verseIndex][1]; };
  renderVerse();
  $('#newVerse').addEventListener('click', () => { verseIndex = (verseIndex + 1) % verses.length; renderVerse(); });
  const devotionalButton = $('#devotional-read');
  const renderDevotional = () => {
    const read = Boolean(getState().devotionalRead[getDayKey()]);
    devotionalButton.disabled = read;
    devotionalButton.textContent = read ? 'Completed today' : 'Mark devotional complete';
    $('#devotional-status').textContent = read ? 'Reading saved for today.' : '';
  };
  devotionalButton.addEventListener('click', () => { markDevotionalRead(); renderDevotional(); toast('Devotional reading saved.'); });
  renderDevotional();
  let quoteIndex = 0;
  const renderQuote = () => { $('#quote').textContent = quotes[(Math.floor(Date.now() / 864e5) + quoteIndex) % quotes.length]; };
  renderQuote();
  $('#newQuote').addEventListener('click', () => { quoteIndex += 1; renderQuote(); });
  let workoutIndex = 0;
  const renderWorkout = () => {
    const allowed = EQUIPMENT_ALLOWS[getState().workoutPrefs.equipment] || EQUIPMENT_ALLOWS.gym;
    const options = workouts.filter(([, , needs]) => allowed.includes(needs));
    const item = options[(Math.floor(Date.now() / 864e5) + workoutIndex) % options.length];
    $('#workoutName').textContent = item[0];
    $('#workoutNote').textContent = item[1];
  };
  renderWorkout();
  $('#newWorkout').addEventListener('click', () => { workoutIndex += 1; renderWorkout(); });
  $('#workoutLogForm').addEventListener('submit', event => {
    event.preventDefault();
    const minutes = Number.parseInt($('#workoutMinutes').value, 10);
    if (!minutes || minutes < 1) return;
    const when = new Date();
    when.setDate(when.getDate() - Number($('#workoutWhen').value || 0));
    const date = getDayKey(when);
    recordWorkout($('#workoutName').textContent, minutes, date);
    const yesterday = date !== getDayKey();
    $('#workout-log-status').textContent = yesterday ? 'Workout logged for yesterday.' : 'Workout logged.';
    $('#workoutMinutes').value = '';
    $('#workoutWhen').value = '0';
    announceWorkout(yesterday ? `${minutes}-minute workout logged for yesterday.` : `${minutes}-minute workout logged.`, date);
  });

  const challengeButton = $('#chalBtn');
  $('#chal').textContent = todayPick(challenges);
  const renderChallenge = () => {
    const done = Boolean(getState().chal[getDayKey()]);
    challengeButton.disabled = done;
    challengeButton.textContent = done ? 'Completed' : 'Mark complete';
    $('#chalStatus').textContent = done ? 'Nice work. Come back tomorrow for a new one.' : '';
  };
  renderChallenge();
  challengeButton.addEventListener('click', () => {
    if (completeChallenge()) toast('Challenge completed.');
    renderChallenge();
  });


  const moreList = $('[data-more-list]');
  if (moreList) {
    const hidden = getState().hiddenSections;
    moreList.textContent = ['coach', ['faith', 'devotional'], ['workouts', 'workout idea'], ['challenge', 'challenge'], ['motivation', 'quote']]
      .filter(item => !Array.isArray(item) || !hidden.includes(item[0])).map(item => (Array.isArray(item) ? item[1] : item)).join(', ');
  }
  const meridian = lazyMeridian($('#nadir'));
  mountAskBox(meridian);
  renderRing();
  subscribe(renderRing);
  return extras;
}

function todaysHabits(state) {
  const today = getDayKey();
  const date = parseHabitDate(today);
  const logs = state.habitLogs[today] || {};
  return state.habitDefinitions.filter(habit => !habit.archived && (isScheduled(habit, date, state.habitLogs) || logs[habit.id]))
    .sort((a, b) => a.order - b.order).map(habit => ({ habit, done: logs[habit.id]?.status === 'yes' }));
}

// True when yesterday had nothing at all in it (and wasn't your rest day), after an earlier start, and today
// hasn't begun either. One thing done is a day that counts, so it never says this after a partly done day.
function emptyYesterday(state) {
  const days = activeDays(state);
  const date = new Date(); date.setDate(date.getDate() - 1);
  const yesterday = getDayKey(date);
  return !days.has(yesterday) && !days.has(getDayKey()) && !isRestDay(state, date) && [...days].some(day => day < yesterday);
}

function renderQuickHabits(items) {
  const box = $('#quick-habits');
  if (!box) return;
  if (!items.length) { box.replaceChildren(h('a', { href: 'habits.html', class: 'quick-habit-link' }, 'Add a habit')); return; }
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.habit : '';
  const buttons = items.map(({ habit, done }) => {
    const button = h('button', { type: 'button', class: 'quick-habit', 'data-haptic': '', 'data-habit': habit.id, 'aria-pressed': String(done) }, h('span', { 'aria-hidden': 'true' }, done ? '✓' : '○'), ` ${habit.title}`);
    button.addEventListener('click', () => { if (done) clearHabitLog(habit.id); else { tick(); logHabit(habit.id, 'yes'); celebrate(habit.id); } });
    return button;
  });
  const remaining = items.filter(item => !item.done);
  // Done? Then it says so. A button that can't be pressed only makes you wonder why.
  const all = remaining.length ? h('button', { type: 'button', class: 'ghost quick-habit-all', 'data-haptic': '', 'data-habit': '__all' }, 'Mark all done') : h('span', { class: 'quick-habit-done', role: 'status' }, '✓ All done today');
  if (remaining.length) all.addEventListener('click', () => { remaining.forEach(({ habit }) => logHabit(habit.id, 'yes')); toast('All of today’s habits are checked off.'); });
  box.replaceChildren(h('p', { class: 'quick-habits-title' }, 'Check off today'), h('div', { class: 'quick-habit-list' }, buttons, all));
  // Re-rendering replaces the buttons; keep keyboard focus where it was.
  if (focused) (box.querySelector(`[data-habit="${CSS.escape(focused)}"]`) || buttons.at(-1))?.focus();
}

function renderRing() {
  const state = getState();
  const items = todaysHabits(state);
  renderQuickHabits(items);
  const count = items.filter(item => item.done).length;
  const total = Math.max(1, items.length);
  const percent = Math.round(count / total * 100);
  const ring = $('[data-today-ring]');
  if (!ring) return;
  ring.style.setProperty('--ring-progress', `${percent}%`);
  ring.setAttribute('aria-valuenow', String(percent));
  $('[data-ring-label]').textContent = `${count} of ${items.length} habits`;
  $('[data-ring-percent]').textContent = `${percent}%`;
}


// "Ask Meridian" at the top of Today: type one sentence and it goes straight into the chat (which opens
// and scrolls into view), so nobody has to find the coach three screens down.
/**
 * Meridian is the biggest part of the app: Today shows first, and it starts loading right after. Anything asked
 * before it has arrived waits for it, then goes through.
 */
function lazyMeridian(root) {
  if (!root) return null;
  // Sent in the moment before it's here: held, then sent the usual way once it is, so nothing typed is lost.
  const form = $('[data-nadir-form]', root);
  let held = false;
  const hold = event => { event.preventDefault(); event.stopImmediatePropagation(); held = true; };
  form?.addEventListener('submit', hold, true);
  let ready = null;
  const load = () => (ready ??= import('../nadir.js').then(module => {
    const chat = module.mountNadir(root);
    form?.removeEventListener('submit', hold, true);
    root.dataset.ready = '';
    if (held) form.requestSubmit();
    return chat;
  }));
  void load();
  return { send: text => load().then(chat => chat?.send(text)), ask: starter => load().then(chat => chat?.ask(starter)) };
}

function mountAskBox(meridian) {
  const form = $('[data-ask-form]');
  if (!form || !meridian) return;
  const input = $('#ask-input');
  // On a small phone it's one line; its buttons come up when you tap in, and stay (style-luxury.css).
  input.addEventListener('focus', () => $('#ask-meridian').classList.add('is-open'));
  const open = () => {
    const fold = $('#more-today');
    if (fold) fold.open = true;
    requestAnimationFrame(() => $('#nadir')?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    input.value = '';
    open();
    void meridian.send(text);
  });
  $('[data-ask-chips]').replaceChildren(...STARTERS.slice(0, 6).map(starter => {
    const chip = h('button', { type: 'button', class: 'nadir-chip' }, starter.label);
    chip.addEventListener('click', () => {
      if (starter.fill) { input.value = starter.fill; input.focus(); input.setSelectionRange(input.value.length, input.value.length); return; }
      open();
      meridian.ask(starter);
    });
    return chip;
  }));
}
