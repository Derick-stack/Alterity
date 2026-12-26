import { captureErrors } from './report.js';
// GitHub Pages can't send frame-ancestors, so refuse to run inside another site's frame (clickjacking).
if (window.top !== window.self) {
  document.documentElement.style.display = 'none';
  try { window.top.location.replace(location.href); } catch { /* the framing site blocks navigation; stay hidden */ }
}
import { mountLock } from './app-lock.js';
import { loadAgain, mountShell } from './ui.js';
import { initHelp } from './pages/help.js';
import { showOnboardingIfNeeded } from './pages/onboarding.js';
import { startReminders } from './reminders.js';
import { initAuthHeader } from './auth-ui.js';
import { mountRunPill } from './run-pill.js';
import { pageBusy, showFresh } from './fresh.js';
import { onOtherTab } from './store.js';

captureErrors();
// Something was saved in another tab: this one shows it when you come back to it.
onOtherTab(() => showFresh('Updated with what you did in your other tab.'));
mountLock();
mountShell();
if (!['loginPage', 'accountPage'].includes(document.body.dataset.page)) mountRunPill();
void import('./extras.js').then(module => module.mountExtras());
initHelp();
void initAuthHeader();
// Each page loads only its own code (each HTML file preloads its own, so it arrives early).
const pages = {
  home: ['home', 'initHome'],
  focusPage: ['focus', 'initFocus'],
  calendarPage: ['calendar', 'initCalendar'],
  workoutsPage: ['workouts', 'initWorkouts'],
  habitsPage: ['habits', 'initHabits'],
  faithPage: ['faith', 'initFaith'],
  journalPage: ['journal', 'initJournal'],
  progressPage: ['progress', 'initProgress'],
  futurePage: ['future', 'initFuture'],
  startPage: ['start', 'initStart'],
  settingsPage: ['settings', 'initSettings'],
  loginPage: ['login', 'initLogin'],
  accountPage: ['account', 'initAccount']
};
const page = document.body.dataset.page;
const entry = pages[page];
void (entry ? import(`./pages/${entry[0]}.js`).then(module => module[entry[1]]()) : Promise.resolve()).finally(() => {
  dispatchEvent(new Event('alterity-ready')); // js/vt.js sends a form that was sent too early
}).then(() => {
  if (page && !['loginPage', 'accountPage'].includes(page)) {
    startReminders();
    // The welcome wizard only opens on Today and Start, so a shared link to another page opens straight to it.
    if (['home', 'startPage'].includes(page)) showOnboardingIfNeeded();
  }
});

// Ask the browser not to clear saved data under storage pressure. Chrome grants this to installed or
// often-used sites; others ignore it. Nothing is shown to the person.
if (navigator.storage?.persist && localStorage.getItem('lassitude')) {
  navigator.storage.persisted?.().then(already => { if (!already) void navigator.storage.persist().catch(() => {}); }).catch(() => {});
}

// Offline support and "install as app". Only on https or localhost, where browsers allow it.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  // This module loads after app.js, so the page may already have finished loading by now.
  const register = () => { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); };
  if (document.readyState === 'complete') register(); else addEventListener('load', register, { once: true });
  // When a new version takes over an already-open page, reload once so nobody keeps seeing the old one.
  if (navigator.serviceWorker.controller) {
    let reloading = false;
    // Never in the middle of a sentence, a timer or a workout: then it waits until that's done.
    const loadNew = () => { if (pageBusy()) window.setTimeout(loadNew, 4000); else loadAgain(); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; loadNew(); } });
  }
}
