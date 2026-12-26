// Page transitions and Apple-style scroll reveals.
// Content is only hidden once this script runs, so pages still work if it fails.

// Small stat tiles grow into place (scale in); everything else rises (fade up).
const SCALE_TARGETS = '.focus-stat, .history-stat, .skill-map';
const REVEAL_TARGETS = 'main .card, main .skill-map, main .workout-section, main .setting-group, main .program-item, main .worship-series, main .deck, main .focus-stat, main .history-stat, main .exercise-item';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';

export const viewTransitions = () => typeof CSS !== 'undefined' && CSS.supports?.('selector(:active-view-transition)') && 'CSSViewTransitionRule' in window;

export function initPageTransitions() {
  // Pre-render the pages people open most (the tab and menu pages) when a finger or pointer settles on a
  // link, so the tap opens an already-loaded page. Chrome and Edge support it; others ignore it.
  if (HTMLScriptElement.supports?.('speculationrules') && !document.querySelector('script[type=speculationrules]')) {
    const rules = h => { const script = document.createElement('script'); script.type = 'speculationrules'; script.textContent = JSON.stringify(h); document.head.append(script); };
    rules({ prerender: [{ where: { and: [{ href_matches: '/*.html' }, { selector_matches: '.tabbar a, .nav-links a, .side-drawer a, .tab-shortcuts a' }] }, eagerness: 'moderate' }] });
  }
  // A pre-rendered page must not run until it is shown: it would read and write data that the page you
  // are on is still changing. js/app.js waits for activation; reduced motion skips the view transition.
  addEventListener('pageswap', event => { const t = event.viewTransition; if (t) [t.ready, t.finished, t.updateCallbackDone].forEach(promise => promise?.catch?.(() => {})); });
  addEventListener('pagereveal', event => {
    const transition = event.viewTransition;
    if (!transition) return;
    // A skipped or aborted transition rejects these promises; that's fine, the page just appears.
    [transition.ready, transition.finished, transition.updateCallbackDone].forEach(promise => promise?.catch?.(() => {}));
    if (reducedMotion()) transition.skipTransition();
  });
  // A tap on a link answers at once. Browsers that don't fade from page to page by themselves bring up the opening screen.
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href]');
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin || !/\.html$|\/$/.test(url.pathname)) return;
    if (url.pathname === location.pathname && url.search === location.search) return;
    // This page stays until the next one is drawn. When that takes a moment, a line at the top says it's on its way.
    const sign = viewTransitions() || reducedMotion() ? 'is-going' : 'is-leaving';
    document.documentElement.classList.add(sign);
    // If the next page never loads (offline, blocked, a download), take the sign down again.
    window.setTimeout(() => document.documentElement.classList.remove(sign), sign === 'is-going' ? 9000 : 4000);
  });
  // The opening screen fades when the page is finished (js/vt.js says when), then it's removed outright: browsers can pause
  // animations (background tabs, power saving, some embedded views), which once left it covering the page.
  const done = () => document.documentElement.classList.add('loader-done');
  addEventListener('alterity-ready', () => window.setTimeout(done, 400), { once: true });
  window.setTimeout(done, 3000);
  // Coming back with the browser's Back button restores the page from cache; clear the overlay.
  addEventListener('pageshow', event => { if (event.persisted) document.documentElement.classList.remove('is-leaving', 'is-going'); });
}

export function initReveal() {
  if (reducedMotion() || !('IntersectionObserver' in window)) return;
  const root = document.documentElement;
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const element = entry.target;
      element.classList.add('is-in');
      observer.unobserve(element);
      // Drop the reveal transition afterwards so hover effects keep their own timing.
      element.addEventListener('transitionend', () => { element.classList.remove('reveal', 'reveal-scale', 'is-in'); element.style.removeProperty('--reveal-delay'); }, { once: true });
    });
  // Reveal as soon as any part is on screen: with a bottom margin, content at the very end of a page
  // could never scroll far enough to trigger and stayed hidden or half-faded.
  }, { rootMargin: '0px', threshold: 0.01 });

  const prepare = () => {
    const fold = innerHeight * 0.92;
    const siblings = new Map();
    document.querySelectorAll(REVEAL_TARGETS).forEach(element => {
      if (element.dataset.revealed || element.closest('dialog, .coach-log, .nadir-log, .note-editor, .flashcard')) return;
      element.dataset.revealed = 'true';
      // Anything already on screen when the page opens is left alone, so nothing pops in late.
      if (element.getBoundingClientRect().top < fold) return;
      const index = siblings.get(element.parentElement) || 0;
      siblings.set(element.parentElement, index + 1);
      element.style.setProperty('--reveal-delay', `${Math.min(index, 3) * 0.08}s`);
      element.classList.add('reveal');
      if (element.matches(SCALE_TARGETS)) element.classList.add('reveal-scale');
      observer.observe(element);
    });
  };
  root.classList.add('reveal-on');
  prepare();
  // Some pages render cards after their data loads.
  window.setTimeout(prepare, 400);
  window.setTimeout(prepare, 1200);
  // Reaching the end of the page shows everything that is left.
  addEventListener('scroll', () => {
    if (innerHeight + scrollY < document.documentElement.scrollHeight - 4) return;
    document.querySelectorAll('.reveal:not(.is-in)').forEach(element => element.classList.add('is-in'));
  }, { passive: true });
}

// Pinned section: a panel holds still while the steps beside it scroll; it shows whichever step is in
// the middle of the screen. Marquee: a row of examples loops by (it stands still with reduced motion).
export function initScenes() {
  document.querySelectorAll('[data-pin]').forEach(scene => {
    const stage = scene.querySelector('.pin-stage');
    const steps = [...scene.querySelectorAll('[data-pin-step]')];
    if (!stage || !steps.length || !('IntersectionObserver' in window)) return;
    const icon = stage.querySelector('.pin-icon');
    const label = stage.querySelector('.pin-label');
    const dots = [...stage.querySelectorAll('.pin-dots i')];
    let current = -1;
    const show = index => {
      if (index === current) return;
      current = index;
      const step = steps[index];
      stage.classList.remove('is-changing');
      void stage.offsetWidth;
      stage.classList.add('is-changing');
      icon.textContent = step.dataset.icon || '';
      label.textContent = step.querySelector('h4')?.textContent || '';
      steps.forEach((item, i) => item.classList.toggle('is-current', i === index));
      dots.forEach((dot, i) => dot.classList.toggle('is-on', i <= index));
    };
    scene.classList.add('is-pinned');
    show(0);
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => { if (entry.isIntersecting) show(steps.indexOf(entry.target)); });
    }, { rootMargin: '-45% 0px -45% 0px' });
    steps.forEach(step => observer.observe(step));
  });
  document.querySelectorAll('.marquee-track').forEach(track => {
    if (track.dataset.looped) return;
    track.dataset.looped = 'true';
    // A second copy makes the loop seamless: the row slides exactly one copy's width, then repeats.
    // The copy is only for the eye: keyboards and screen readers meet each example once.
    [...track.children].forEach(item => { const copy = item.cloneNode(true); copy.setAttribute('aria-hidden', 'true'); if (copy.matches('a')) copy.tabIndex = -1; track.append(copy); });
  });
}
