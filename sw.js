// Offline support. Network first, so a fresh deploy is picked up on the next
// load; the cache is used when the network fails or takes over 3.5s, and serves images first. Bump VERSION when the
// file list below changes.
const VERSION = 'lassitude-v57';
const PUSHED = 'alterity-pushed'; // see notePushed
const PRECACHE = [
  './',
  '404.html',
  'account.html',
  'calendar.html',
  'faith.html',
  'focus.html',
  'future.html',
  'habits.html',
  'index.html',
  'journal.html',
  'licenses.html',
  'login.html',
  'privacy.html',
  'progress.html',
  'settings.html',
  'start.html',
  'terms.html',
  'workouts.html',
  'icons/icon-192.png',
  'icons/icon.svg',
  'manifest.webmanifest',
  'style-luxury.css',
  'data/exercises.json',
  'data/reading-plan.json',
  'data/worship-series.json',
  'fonts/inter-latin-ext-wght-normal.woff2',
  'fonts/inter-latin-wght-normal.woff2',
  'js/app.js',
  'js/push.js',
  'js/crisis.js',
  'js/quick-event.js',
  'js/meridian-answers.js', 'js/meridian-logs.js', 'js/meridian-plan.js', 'js/languages.js', 'js/meridian-talk.js', 'js/meridian-everyday.js', 'js/meridian-math.js', 'js/meridian-lifts.js', 'js/meridian-change.js', 'js/calendar-feed.js', 'js/weather.js', 'js/chats.js', 'js/device-data.js', 'js/safety.js', 'js/fresh.js', 'js/speak.js', 'js/meridian-first.js', 'js/verses.js', 'js/brain-dump.js', 'js/clear-head.js', 'js/sleep.js', 'js/day-percent.js', 'js/one-line.js', 'js/year-word.js', 'js/glance.js',
  'js/reminders.js',
  'js/today.js',
  'js/partners.js',
  'js/bible-plans.js',
  'js/weekly-note.js',
  'js/social.js',
  'js/ai-consent.js',
  'js/clean-words.js',
  'js/groups.js',
  'js/shared-prayers.js',
  'js/mastery.js',
  'js/tutor.js', 'js/study-files.js', 'js/study-tools.js', 'js/calc.js', 'js/rich-text.js', 'js/tutor-context.js',
  'js/momentum.js',
  'js/study-plan.js',
  'js/vision.js', 'js/goals.js', 'js/year-review.js', 'js/brand.js',
  'js/build-planner.js',
  'js/report.js',
  'js/daily-three.js',
  'js/lead.js',
  'js/charts.js',
  'js/auth-ui.js',
  'js/plain-errors.js',
  'js/auth.js',
  'js/calendar-utils.js',
  'js/card-maker.js',
  'js/config.js',
  'js/fitness.js',
  'js/habit-utils.js',
  'js/mesh.js',
  'js/milestones.js',
  'js/motion.js',
  'js/nadir.js',
  'js/meridian-starters.js',
  'js/study-cards.js',
  'js/action-log.js',
  'js/pages/account.js',
  'js/pages/calendar.js',
  'js/pages/faith.js',
  'js/pages/focus.js',
  'js/pages/future.js',
  'js/pages/habits.js',
  'js/pages/help.js',
  'js/pages/home.js',
  'js/pages/journal.js',
  'js/pages/login.js',
  'js/pages/onboarding.js',
  'js/pages/progress.js',
  'js/pages/settings.js',
  'js/pages/start.js',
  'js/pages/workouts.js',
  'js/store.js',
  'js/study.js',
  'js/note-parts.js',
  'js/sync.js',
  'js/boot.js',
  'js/dock.js', 'js/interactions.js', 'js/haptics.js', 'js/skill-tree.js', 'js/streak.js', 'js/levels.js', 'js/in-progress.js', 'js/run-pill.js', 'js/pick-three.js', 'js/drafts.js', 'js/places.js', 'js/phone-calendar.js', 'js/workout-card.js', 'js/commands.js', 'js/meridian-actions.js', 'js/extras.js', 'js/app-lock.js', 'js/bible-reader.js', 'js/cardio.js', 'js/joints.js', 'js/sounds.js', 'js/export-text.js', 'js/vt.js', 'js/gate.js',
  'js/ui.js',
  'js/vendor/supabase-2.57.0.js',
  'js/workout-coach.js',
  'js/workout-habit.js',
  'js/workout-plan.js',
  'js/worship.js',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(cache => cache.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== VERSION && key !== PUSHED).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

let slowUntil = 0; // set when the network is slow; see the fetch handler
const STATIC = /\.(?:png|jpe?g|webp|svg|ico|woff2?|ttf)$/i;
const remember = (request, response) => {
  if (response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(VERSION).then(cache => cache.put(request, copy));
  }
  return response;
};
const fromCache = async request => {
  const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
  if (cached) return cached;
  if (request.mode === 'navigate') return caches.match('index.html');
  return Response.error();
};

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch Supabase or other hosts
  // Icons, images and fonts rarely change: answer from the cache at once and refresh it behind the scenes.
  if (STATIC.test(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => {
      const fresh = fetch(request).then(response => remember(request, response));
      if (cached) { event.waitUntil(fresh.catch(() => {})); return cached; }
      return fresh.catch(() => Response.error());
    }));
    return;
  }
  // Pages, scripts and styles: no-cache asks the server whether the file changed (a cheap 304 when it
  // hasn't), so a deploy shows up on the next visit. On a weak signal, give up after 3.5 seconds and
  // use the saved copy. Scripts import each other in rounds, so once one request is that slow, the
  // next 30 seconds answer straight from the cache instead of making every round wait again. The
  // network answer still refreshes the cache when it arrives.
  event.respondWith(new Promise(resolve => {
    let settled = false;
    const answer = response => { if (!settled && response) { settled = true; resolve(response); } };
    const network = fetch(request, { cache: 'no-cache' }).then(response => { slowUntil = 0; return remember(request, response); });
    event.waitUntil(network.catch(() => {}));
    const cachedCopy = caches.match(request, { ignoreSearch: request.mode === 'navigate' });
    const timer = setTimeout(async () => {
      slowUntil = Date.now() + 30000;
      answer(await cachedCopy);
    }, Date.now() < slowUntil ? 0 : 3500);
    network.then(response => { clearTimeout(timer); answer(response); })
      .catch(async () => { clearTimeout(timer); answer(await fromCache(request)); });
  }));
});

// Notes which reminders arrived as a push, so the open app doesn't say them again (js/reminders.js looks here).
async function notePushed(tag) {
  const cache = await caches.open(PUSHED);
  const old = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10);
  for (const request of await cache.keys()) if (request.url.slice(-10) < old) await cache.delete(request);
  await cache.put(`pushed/${encodeURIComponent(tag)}`, new Response('1'));
}
const localDay = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };

// Daily and event reminders pushed by the send-reminders Edge Function, and partner cheers.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() }; }
  // An event's tag matches the one the open app uses, so the same reminder never shows twice.
  const tag = data.tag === 'cheer' ? `cheer-${Date.now()}` : String(data.tag || '').startsWith('event-') ? String(data.tag).slice(0, 120) : 'daily-reminder';
  const shown = self.registration.showNotification(data.title || 'Alterity', {
    body: data.body || 'Take a moment for your routine today.',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag,
    data: { url: data.url || 'index.html' }
  });
  const noted = data.tag === 'cheer' ? null : notePushed(tag === 'daily-reminder' ? `daily-${localDay()}` : tag).catch(() => {});
  event.waitUntil(Promise.all([shown, noted]));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || 'index.html', self.location.href);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => new URL(client.url).origin === url.origin);
    if (open) { open.navigate(url.href).catch(() => {}); return open.focus(); }
    return self.clients.openWindow(url.href);
  }));
});
