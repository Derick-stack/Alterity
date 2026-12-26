// Runs in <head>, before the page is first drawn: page-to-page transitions the browser cancels (window
// resized, motion turned off mid-way) reject their promises; that's harmless, so it's handled quietly here.
// It also keeps a form you send too early from reloading the page.
(function () {
  function quiet(event) {
    var transition = event.viewTransition;
    if (!transition) return;
    [transition.ready, transition.finished, transition.updateCallbackDone].forEach(function (promise) { if (promise && promise.catch) promise.catch(function () {}); });
  }
  addEventListener('pageswap', quiet);
  addEventListener('pagereveal', quiet);
  // A form sent before the rest of the page's code has arrived (a slow phone) would reload the page and lose what was
  // typed. It's held here instead, and sent again once the page is ready (js/boot.js says when).
  var root = document.documentElement;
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
