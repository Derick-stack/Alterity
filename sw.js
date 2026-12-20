// Offline support. Network first, so a fresh deploy is picked up on the next
// load; the cache is only used when the network fails. Bump VERSION when the
// file list below changes.
const VERSION = 'lassitude-v15';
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
  'js/today.js',
  'js/partners.js',
  'js/bible-plans.js',
  'js/weekly-note.js',
  'js/social.js',
  'js/groups.js',
  'js/shared-prayers.js',
  'js/mastery.js',
  'js/momentum.js',
  'js/study-plan.js',
  'js/vision.js',
  'js/build-planner.js',
  'js/report.js',
  'js/daily-three.js',
  'js/charts.js',
  'js/auth-ui.js',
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
  'js/pages/account.js',
  'js/pages/calendar.js',
  'js/pages/faith.js',
  'js/pages/focus.js',
  'js/pages/future.js',
  'js/pages/habits.js',
  'js/pages/help.js',
  'js/pages/home.js',
  'js/pages/login.js',
  'js/pages/onboarding.js',
  'js/pages/progress.js',
  'js/pages/settings.js',
  'js/pages/start.js',
  'js/pages/workouts.js',
  'js/store.js',
  'js/study.js',
  'js/sync.js',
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
    .then(keys => Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch Supabase or other hosts
  // no-cache: always ask the server whether the file changed (a cheap 304 when it hasn't), so a
  // deploy shows up on the next visit instead of after the browser's HTTP cache expires.
  event.respondWith(fetch(request, { cache: 'no-cache' }).then(response => {
    if (response.ok && response.type === 'basic') {
      const copy = response.clone();
      caches.open(VERSION).then(cache => cache.put(request, copy));
    }
    return response;
  }).catch(async () => {
    const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
    if (cached) return cached;
    if (request.mode === 'navigate') return caches.match('index.html');
    return Response.error();
  }));
});

// Daily reminder pushed by the send-reminders Edge Function.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'Alterity', {
    body: data.body || 'Take a moment for your routine today.',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: data.tag === 'cheer' ? `cheer-${Date.now()}` : 'daily-reminder',
    data: { url: data.url || 'index.html' }
  }));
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
