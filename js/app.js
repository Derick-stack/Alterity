import { captureErrors } from './report.js';
import { mountShell } from './ui.js';
import { initHelp } from './pages/help.js';
import { showOnboardingIfNeeded, startReminderScheduler } from './pages/onboarding.js';
import { initAuthHeader } from './auth-ui.js';

captureErrors();
mountShell();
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
  progressPage: ['progress', 'initProgress'],
  futurePage: ['future', 'initFuture'],
  startPage: ['start', 'initStart'],
  settingsPage: ['settings', 'initSettings'],
  loginPage: ['login', 'initLogin'],
  accountPage: ['account', 'initAccount']
};
const page = document.body.dataset.page;
const entry = pages[page];
void (entry ? import(`./pages/${entry[0]}.js`).then(module => module[entry[1]]()) : Promise.resolve()).then(() => {
  if (page && !['loginPage', 'accountPage'].includes(page)) {
    startReminderScheduler();
    showOnboardingIfNeeded();
  }
});

// Ask the browser not to clear saved data under storage pressure. Chrome grants this to installed or
// often-used sites; others ignore it. Nothing is shown to the person.
if (navigator.storage?.persist && localStorage.getItem('lassitude')) {
  navigator.storage.persisted?.().then(already => { if (!already) void navigator.storage.persist().catch(() => {}); }).catch(() => {});
}

// Offline support and "install as app". Only on https or localhost, where browsers allow it.
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {}); });
  // When a new version takes over an already-open page, reload once so nobody keeps seeing the old one.
  if (navigator.serviceWorker.controller) {
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloaded) { reloaded = true; location.reload(); } });
  }
}
