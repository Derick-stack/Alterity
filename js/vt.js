// Runs in <head>, before the page is first drawn: page-to-page transitions the browser cancels (window
// resized, motion turned off mid-way) reject their promises; that's harmless, so it's handled quietly here.
// It also keeps a form you send too early from reloading the page, and puts on your look (light or dark, colours, text
// size) before anything is drawn, so light mode never starts with a dark flash.
(function () {
  function quiet(event) {
    var transition = event.viewTransition;
    if (!transition) return;
    [transition.ready, transition.finished, transition.updateCallbackDone].forEach(function (promise) { if (promise && promise.catch) promise.catch(function () {}); });
  }
  addEventListener('pageswap', quiet);
  addEventListener('pagereveal', quiet);
  var root = document.documentElement;
  // js/ui.js leaves a small note of your look. Without one (the first visit after an update) the settings are read once.
  try {
    var look = JSON.parse(localStorage.getItem('alterity-look') || 'null');
    if (!look) {
      var saved = JSON.parse(localStorage.getItem('lassitude') || 'null');
      var prefs = saved && saved.appPrefs || {};
      if (saved) look = { mode: prefs.mode || (saved.light ? 'light' : 'dark'), theme: saved.theme, text: prefs.textSize, still: prefs.reduceMotion === 'on' };
    }
    if (look) {
      var mode = look.mode === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : look.mode === 'light' ? 'light' : 'dark';
      root.dataset.mode = mode;
      if (look.theme) root.dataset.theme = look.theme;
      if (look.text) root.dataset.text = look.text;
      if (look.still) root.dataset.motion = 'reduce';
      // The phone's own bar, and room for the top bar, so nothing jumps when it arrives.
      var bar = document.querySelector('meta[name=theme-color]');
      if (bar && look.bar && look.shown === mode) bar.content = look.bar;
      if (look.tall && look.wide === innerWidth) root.style.setProperty('--header-h', look.tall + 'px');
    }
  } catch (error) { /* storage blocked: the usual look, then js/ui.js */ }
  // A page opens finished. The one you came from stays on the screen until this one is drawn with your numbers in it, so
  // nothing jumps under your finger; on a first visit the opening screen covers that moment. Never for long: when the code
  // is slow to come (or never does), what the page already holds is shown.
  var hold = null;
  var show = function () {
    if (hold) hold.remove(); // lets a browser that was holding the first picture draw it
    hold = null;
    root.classList.remove('opening');
  };
  var open = function () {
    var inside = false;
    try { inside = Boolean(document.referrer) && new URL(document.referrer).origin === location.origin; } catch (error) { /* an odd address */ }
    var fades = 'CSSViewTransitionRule' in window; // this browser fades from page to page by itself: no opening screen needed
    if (inside && fades) root.classList.add('loader-done');
    window.setTimeout(show, inside ? 1200 : 1800);
  };
  root.classList.add('opening');
  try {
    if (document.referrer && new URL(document.referrer).origin === location.origin) {
      hold = document.createElement('link');
      hold.rel = 'expect';
      hold.href = '#finished';
      hold.setAttribute('blocking', 'render');
      document.head.append(hold);
    }
  } catch (error) { hold = null; }
  // A page the browser prepared in the background starts counting when you open it.
  if (document.prerendering) document.addEventListener('prerenderingchange', open, { once: true }); else open();
  addEventListener('alterity-ready', show, { once: true });
  // A form sent before the rest of the page's code has arrived (a slow phone) would reload the page and lose what was
  // typed. It's held here instead, and sent again once the page is ready (js/boot.js says when).
  var held = null;
  addEventListener('submit', function (event) {
    if (root.dataset.ready) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    held = event.target;
  }, true);
  addEventListener('alterity-ready', function () {
    root.dataset.ready = 'true';
    var form = held;
    held = null;
    if (form && form.isConnected && form.requestSubmit) form.requestSubmit();
  });
})();
