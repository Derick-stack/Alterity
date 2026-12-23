// Runs in <head>, before the page is first drawn: page-to-page transitions the browser cancels (window
// resized, motion turned off mid-way) reject their promises; that's harmless, so it's handled quietly here.
(function () {
  function quiet(event) {
    var transition = event.viewTransition;
    if (!transition) return;
    [transition.ready, transition.finished, transition.updateCallbackDone].forEach(function (promise) { if (promise && promise.catch) promise.catch(function () {}); });
  }
  addEventListener('pageswap', quiet);
  addEventListener('pagereveal', quiet);
})();
