// Runs in <head>, before anything is drawn: the first time someone opens Alterity they choose how to use
// it (create an account, sign in, or continue as a guest) on login.html, then land where they were going.
// People who already chose, are signed in, or already have data in this browser go straight in.
(function () {
  try {
    var store = localStorage;
    if (store.getItem('alterity-entry') || store.getItem('lassitude')) return;
    for (var index = 0; index < store.length; index++) if (/^sb-.+-auth-token$/.test(store.key(index) || '')) return;
    var here = location.pathname.split('/').pop() || 'index.html';
    location.replace('login.html?next=' + encodeURIComponent(here + location.search + location.hash));
  } catch (error) { /* storage blocked: let them in rather than loop */ }
})();
