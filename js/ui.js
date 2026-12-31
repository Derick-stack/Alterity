import { getDayKey, getSaveProblem, getState, onSaveProblem, subscribe } from './store.js';
import { initMesh } from './mesh.js';
import { initPageTransitions, initReveal, initScenes } from './motion.js';
import { brandContents } from './brand.js';
import { mountDock } from './dock.js';
import { initInteractions, revealTheme } from './interactions.js';
import { success as feelDone, watchHaptics } from './haptics.js';

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith('on') && typeof value === 'function') element.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) element.setAttribute(key, value === true ? '' : String(value));
  }
  element.append(...children.flat().filter(child => child != null));
  return element;
}

/**
 * An empty list or panel with one clear next step. `action` is a function, or a selector:
 * a field to focus, or a button to click.
 */
export function emptyState(tag, text, label, action) {
  // Outlined when the section already has its own gold submit button; gold only when it's the lone action.
  const button = h('button', { type: 'button', class: 'small empty-go' }, label);
  queueMicrotask(() => { if ((typeof action === 'string' && document.querySelector(action)?.matches('button')) || button.closest('section, .card')?.querySelector('form button:not([type=button]):not(.ghost)')) button.classList.add('ghost'); });
  button.addEventListener('click', () => {
    if (typeof action === 'function') { action(); return; }
    const target = document.querySelector(action);
    if (!target) return;
    unfold(target);
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (target.matches('input, textarea, select')) target.focus({ preventScroll: true }); else target.click();
  });
  return h(tag, { class: 'empty empty-action' }, h('span', {}, text), button);
}

const iconPaths = {
  home: 'M3 10.5 12 3l9 7.5M5.5 9v11h13V9M9 20v-6h6v6',
  start: 'M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8m-7.2 7.2-2.8 2.8M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  focus: 'M12 8v4l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  progress: 'M4 19V5m0 14h17M8 15l3-4 3 2 5-7',
  future: 'M12 3v18m-9-9h18M5.6 5.6l12.8 12.8m0-12.8L5.6 18.4',
  journal: 'M7 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 0v18M12 8h4m-4 4h4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-5v2m0 14v2m9-9h-2M5 12H3m15.36-6.36-1.42 1.42M7.06 16.94l-1.42 1.42m12.72 0-1.42-1.42M7.06 7.06 5.64 5.64',
  calendar: 'M8 3v4m8-4v4M4 9h16M5 5h14a1 1 0 0 1 1 1v13H4V6a1 1 0 0 1 1-1Zm2 8h3m2 0h3m-8 4h3',
  workouts: 'M6 8v8m12-8v8M3 10v4m18-4v4M6 12h12M6 6v12m12-12v12',
  habits: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  faith: 'M12 3v18m-7-11h14m-12-4h10',
  study: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Zm0 15A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5ZM9 7h7m-7 4h5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-4.2-4.2',
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 9a7 7 0 0 1 14 0'
};

export function icon(name) {
  // SVG must be created in the SVG namespace; document.createElement('svg') renders nothing.
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', iconPaths[name] || iconPaths.home);
  svg.append(path);
  return svg;
}

// Fold-away sections. <details data-fold="key"> and <section data-fold="key"> remember open/closed per key.
// Sections get a Hide/Show button in their heading; links to anything inside a folded section unfold it.
const FOLD_KEY = 'alterity-folds';
const readFolds = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) || {}; } catch { return {}; } };
const saveFold = (key, open) => {
  const folds = readFolds();
  folds[key] = open ? 'open' : 'closed';
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(folds)); } catch { /* storage full: folding still works for this visit */ }
};
/** Opens the folded section (or <details>) that holds an element, before code scrolls to it. */
export function unfold(element) {
  element?.closest?.('section[data-folded]')?.unfold?.();
  const details = element?.closest?.('details');
  if (details && !details.open) details.open = true;
}

/** Goes to one part of a page and marks it for a moment, so a link to a single setting or tool is easy to spot. */
export function arriveAt(element) {
  if (!element) return;
  unfold(element);
  if (element.matches('details')) element.open = true;
  const box = element.closest('.setting-row') || element;
  box.scrollIntoView({ behavior: 'instant', block: box.offsetHeight > innerHeight * 0.6 ? 'start' : 'center' });
  box.classList.add('arrived');
  window.setTimeout(() => box.classList.remove('arrived'), 2000);
}

/** Lets a section with [data-fold] fold away. Its whole heading opens and closes it, not just the small button. */
export function makeFold(section) {
  let heading = section.querySelector(':scope > .section-heading');
  const title = section.querySelector('h2')?.textContent || 'section';
  if (!heading) {
    const h2 = section.querySelector(':scope > h2');
    if (!h2) return;
    heading = h('div', { class: 'section-heading fold-heading' });
    h2.before(heading);
    heading.append(h2);
  }
  if (heading.querySelector('.fold-btn')) return;
  const button = h('button', { type: 'button', class: 'ghost small fold-btn', 'aria-expanded': 'true' });
  const set = (open, remember = true) => {
    section.toggleAttribute('data-folded', !open);
    button.setAttribute('aria-expanded', String(open));
    button.textContent = open ? 'Hide' : 'Show';
    button.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} ${title}`);
    if (remember) saveFold(section.dataset.fold, open);
  };
  const remembered = readFolds()[section.dataset.fold];
  set(remembered ? remembered === 'open' : section.dataset.foldDefault !== 'closed', false);
  heading.addEventListener('click', event => {
    if (!event.target.closest('button:not(.fold-btn), a, input, select, label, summary') && !String(getSelection())) set(section.hasAttribute('data-folded'));
  });
  section.unfold = () => set(true);
  heading.append(button);
}

export function initFolds(root = document) {
  const folds = readFolds();
  root.querySelectorAll('details[data-fold]').forEach(details => {
    if (folds[details.dataset.fold]) details.open = folds[details.dataset.fold] === 'open';
    details.addEventListener('toggle', () => saveFold(details.dataset.fold, details.open));
  });
  root.querySelectorAll('section[data-fold]').forEach(makeFold);
  const unfoldTarget = hash => {
    const target = hash && hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    target?.closest('section[data-folded]')?.unfold?.();
    const details = target?.closest('details');
    if (details && !details.open) details.open = true;
  };
  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href*="#"]');
    if (link && link.pathname === location.pathname) unfoldTarget(link.hash);
  });
  unfoldTarget(location.hash);
}

/** Hides every [data-section] block the person switched off in Settings. */
export function applyHiddenSections(root = document) {
  const hidden = getState().hiddenSections || [];
  root.querySelectorAll('[data-section]').forEach(element => { element.hidden = hidden.includes(element.dataset.section); });
}

export function mountShell() {
  const header = $('#site-header');
  // Six everyday pages stay in the bar; the rest sit under "More" so the header fits on one row.
  const primaryItems = [
    ['index.html', 'Today', 'home'], ['focus.html', 'Focus', 'focus'], ['workouts.html', 'Workouts', 'workouts'],
    ['habits.html', 'Habits', 'habits'], ['faith.html', 'Faith', 'faith'], ['calendar.html', 'Calendar', 'calendar']
  ];
  const secondaryItems = [
    ['journal.html', 'Journal', 'journal'], ['progress.html', 'Progress', 'progress'], ['future.html', 'Goals', 'future'],
    ['start.html', 'Start here', 'start'], ['settings.html', 'Settings', 'settings']
  ];
  const current = location.pathname.split('/').pop() || 'index.html';
  // Pages switched off in Settings → Sections leave the menu (but stay reachable while you're on them).
  const hidden = getState().hiddenSections || [];
  const shown = ([url]) => !hidden.includes(url.replace('.html', '')) || url === current;
  primaryItems.splice(0, primaryItems.length, ...primaryItems.filter(shown));
  secondaryItems.splice(0, secondaryItems.length, ...secondaryItems.filter(shown));
  applyHiddenSections();
  const navLink = ([url, label, symbol]) => h('a', { href: url, ...(url === current ? { 'aria-current': 'page' } : {}) }, icon(symbol), h('span', {}, label));
  const main = $('main');
  if (main && !main.id) main.id = 'main';
  if (main && !$('.skip-link')) document.body.prepend(h('a', { class: 'skip-link', href: '#main' }, 'Skip to main content'));
  if (main && !main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
  if (header) {
    const moreMenu = h('div', { id: 'nav-more-menu', class: 'nav-more-menu' }, secondaryItems.map(navLink));
    const moreButton = h('button', { type: 'button', class: 'nav-more-btn', 'aria-expanded': 'false', 'aria-controls': 'nav-more-menu', ...(secondaryItems.some(([url]) => url === current) ? { 'data-current': 'true' } : {}) }, icon('more'), h('span', {}, 'More'));
    const setMoreOpen = open => { moreButton.setAttribute('aria-expanded', String(open)); moreMenu.dataset.open = String(open); };
    moreButton.addEventListener('click', () => setMoreOpen(moreButton.getAttribute('aria-expanded') !== 'true'));
    document.addEventListener('click', event => { if (!moreButton.contains(event.target) && !moreMenu.contains(event.target)) setMoreOpen(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && moreMenu.dataset.open === 'true') { setMoreOpen(false); moreButton.focus(); } });
    const nav = h('nav', { id: 'main-nav', class: 'nav-links', 'aria-label': 'Main navigation' },
      primaryItems.map(navLink), h('div', { class: 'nav-more' }, moreButton, moreMenu));
    const menu = h('button', { class: 'nav-toggle ghost', type: 'button', 'aria-controls': 'main-nav', 'aria-expanded': 'false', 'aria-label': 'Open navigation' }, icon('menu'), h('span', { class: 'sr' }, 'Open menu'));
    menu.addEventListener('click', () => {
      const open = menu.getAttribute('aria-expanded') !== 'true';
      menu.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
      nav.dataset.open = String(open);
    });
    nav.addEventListener('click', event => {
      if (event.target.closest('a')) {
        menu.setAttribute('aria-expanded', 'false');
        menu.setAttribute('aria-label', 'Open navigation');
        nav.dataset.open = 'false';
      }
    });
    const help = h('button', { id: 'help-trigger', class: 'help-trigger ghost', type: 'button', 'aria-label': 'Open help' }, '?');
    header.replaceChildren(h('div', { class: 'bar' }, h('a', { class: 'brand', href: 'index.html' }, brandContents()), menu, nav, help));
    // Phones get the most-used pages in a bottom bar within thumb reach; "More" opens the full menu above it.
    const more = h('button', { type: 'button', class: 'tab-link', 'aria-controls': 'main-nav', 'aria-expanded': 'false' }, icon('more'), h('span', {}, 'More'));
    const setOpen = open => {
      nav.dataset.open = String(open);
      [menu, more].forEach(button => button.setAttribute('aria-expanded', String(open)));
      menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
    };
    // On phones More opens the one side menu (set up by the dock); wider screens keep the header menu.
    let openPhoneMenu = null;
    more.addEventListener('click', () => { if (openPhoneMenu && matchMedia('(max-width:700px)').matches) openPhoneMenu(); else setOpen(nav.dataset.open !== 'true'); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && nav.dataset.open === 'true') { setOpen(false); more.focus(); } });
    document.addEventListener('click', event => { if (nav.dataset.open === 'true' && !nav.contains(event.target) && !more.contains(event.target) && !menu.contains(event.target)) setOpen(false); });
    // The bottom bar follows the person's Daily Three: Today, then one tab per area, then More.
    const areaTabs = { faith: ['faith.html', 'Faith', 'faith'], fitness: ['workouts.html', 'Workouts', 'workouts'], focus: ['focus.html', 'Focus', 'focus'], study: ['focus.html#study', 'Study', 'study'], habits: ['habits.html', 'Habits', 'habits'] };
    const tabs = [['index.html', 'Today', 'home'], ...getState().dailyPicks.map(area => areaTabs[area])];
    const tabLinks = tabs.map(([url, label, symbol]) => h('a', { class: 'tab-link', href: url }, icon(symbol), h('span', {}, label)));
    const markTabs = () => {
      const studyHash = ['#study', '#notes'].includes(location.hash);
      const hasStudyTab = tabs.some(([url]) => url === 'focus.html#study');
      tabLinks.forEach((link, index) => {
        const [page, hash] = tabs[index][0].split('#');
        const active = page === current && (hash ? studyHash : !(hasStudyTab && page === 'focus.html' && studyHash));
        if (active) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
      });
    };
    markTabs();
    addEventListener('hashchange', markTabs);
    const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Quick navigation' }, tabLinks, more);
    const dockApi = mountDock({ tabbar, tabLinks, tabs, more, header, pages: [...primaryItems, ...secondaryItems, ['account.html', 'Account', 'account']] });
    openPhoneMenu = () => dockApi.setDrawer(!document.documentElement.classList.contains('drawer-open'));
    document.body.append(h('footer', {}, h('a', { href: 'settings.html#data' }, 'Your data: export, restore & sync'), h('a', { href: 'privacy.html' }, 'Privacy'), h('a', { href: 'terms.html' }, 'Terms'), reportButton()));
  }
  initInteractions();
  document.addEventListener('keydown', handleEnterToSubmit);
  labelSaveShortcuts();
  initFolds();
  if (!$('#toast-region')) document.body.append(h('div', { id: 'toast-region', class: 'toast-region', 'aria-live': 'polite', 'aria-atomic': 'false' }));
  let carried = null;
  try { carried = JSON.parse(sessionStorage.getItem(CARRIED)); sessionStorage.removeItem(CARRIED); } catch { /* none */ }
  if (carried?.message) toast(carried.message, { success: Boolean(carried.success), detail: carried.detail || '', felt: false });
  applyTheme(getState(), { instant: true });
  watchHaptics();
  showSaveProblem(getSaveProblem());
  onSaveProblem(showSaveProblem);
  // The top bar is taller on a computer and with bigger text: links to a spot on the page land below it.
  if (header && typeof ResizeObserver === 'function') new ResizeObserver(() => rememberLook()).observe(header);
  initMesh();
  initPageTransitions();
  requestAnimationFrame(initReveal);
  initScenes();
}

/** Grey placeholder rows that shimmer while something loads, shaped like the content that is coming. */
export function skeleton(rows = 3, label = 'Loading') {
  return h('div', { class: 'skeleton', role: 'status', 'aria-label': label }, Array.from({ length: rows }, (_, index) => h('span', { class: 'skeleton-line', style: `--w:${[92, 74, 84, 60][index % 4]}%` })));
}

// A double tap never does a thing twice: a second submit of the same form with the same values within
// 600 ms (a double tap, or Enter pressed twice) is ignored, and so is a second press of a [data-once]
// button. Entering something different, or the same thing again later, works as normal.
if (typeof document !== 'undefined') {
  const last = new WeakMap();
  const tooSoon = (target, key) => {
    const now = Date.now();
    const before = last.get(target);
    last.set(target, { at: now, key });
    return Boolean(before) && before.key === key && now - before.at < 600;
  };
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-once]');
    if (button && tooSoon(button, '')) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('submit', event => {
    const form = event.target;
    const key = [...form.elements].map(field => `${field.name || field.id}=${field.type === 'checkbox' || field.type === 'radio' ? field.checked : field.value}`).join('&');
    if (tooSoon(form, key)) { event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
}

// In-text "Report a problem" buttons (privacy and terms pages) open the same form as the footer one.
if (typeof document !== 'undefined') document.addEventListener('click', event => {
  if (event.target.closest?.('[data-open-report]')) void import('./report.js').then(module => module.openReport());
});

function reportButton() {
  const button = h('button', { type: 'button', class: 'link-btn footer-report' }, 'Report a problem');
  button.addEventListener('click', () => { void import('./report.js').then(module => module.openReport()); });
  return button;
}

/** Typing, choosing in a dialog, or looking at a card to confirm: a message that isn't urgent waits. */
export const occupied = () => Boolean(document.activeElement?.matches?.('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), textarea, select, [contenteditable="true"]') || document.querySelector('dialog[open]')
  || [...document.querySelectorAll('[data-proposal="pending"]')].some(card => { const box = card.getBoundingClientRect(); return box.height && box.bottom > 0 && box.top < innerHeight; }));

const CARRIED = 'alterity-message';
let leaving = false;
/** Loads this page again. A message that comes up while it's on its way out is shown on the new page, so it isn't lost. */
export function loadAgain() { leaving = true; location.reload(); }

// How long a message stays: long enough to read it, and at least ten seconds when it offers something, like Undo.
const stay = (text, duration, offers) => Math.max(duration, 1400 + text.length * 55, offers ? 10_000 : 0);

/**
 * A short message at the bottom. It waits while your finger, mouse or keyboard is on it, or while the page is in the
 * background. `passing`: a nudge, not an answer to something you did, so it leaves as soon as you start typing.
 */
export function toast(message, { actionLabel, onAction, duration = 4000, success = false, detail = '', passing = false, felt = success } = {}) {
  if (felt) feelDone();
  if (leaving && !actionLabel && typeof message === 'string') try { sessionStorage.setItem(CARRIED, JSON.stringify({ message, success, detail })); } catch { /* storage blocked: it's shown for as long as this page lasts */ }
  const region = $('#toast-region');
  if (!region) return;
  if (/^Undo/.test(actionLabel || '')) duration = Math.max(duration, 6000);
  const text = h('span', { class: 'toast-text' }, message, detail ? h('small', { class: 'toast-detail' }, detail) : null);
  const item = h('div', { class: `toast${success ? ' toast-success' : ''}`, role: 'status' }, success ? h('span', { class: 'toast-icon', 'aria-hidden': 'true' }, '✓') : null, text);
  if (actionLabel && onAction) item.append(h('button', { class: 'ghost toast-action', type: 'button' }, actionLabel));
  region.append(item);
  // Two at most: a third takes the place of the oldest, so they never pile up over the page.
  while (region.children.length > 2) region.firstElementChild.remove();
  const action = $('.toast-action', item);
  if (action) action.addEventListener('click', () => { onAction(); item.remove(); });
  // In the way? A tap on the message itself puts it away.
  text.addEventListener('click', () => item.remove());
  let left = stay(`${text.textContent}`, duration, Boolean(action) && !passing);
  let since = 0;
  let timer = 0;
  const go = () => { window.clearTimeout(timer); since = Date.now(); timer = window.setTimeout(() => { if (item.isConnected) item.remove(); document.removeEventListener('visibilitychange', away); }, left); };
  const wait = () => { window.clearTimeout(timer); left = Math.max(3000, left - (Date.now() - since)); };
  const away = () => (document.hidden ? wait() : go());
  ['pointerenter', 'focusin'].forEach(name => item.addEventListener(name, wait));
  ['pointerleave', 'focusout'].forEach(name => item.addEventListener(name, go));
  document.addEventListener('visibilitychange', away);
  if (document.hidden) since = Date.now(); else go();
  if (passing) {
    const typing = event => { if (event.target.matches?.('input, textarea, select, [contenteditable="true"]')) { item.remove(); document.removeEventListener('focusin', typing); } };
    document.addEventListener('focusin', typing);
    window.setTimeout(() => document.removeEventListener('focusin', typing), duration);
  }
}

/** Goes to a page of the app; if you're already on it, to the spot itself, without loading everything again. */
export function goTo(url) {
  const to = new URL(url, location.href);
  const page = path => path.replace(/\/$/, '/index.html');
  if (page(to.pathname) !== page(location.pathname)) { location.href = url; return; }
  const spot = document.getElementById(decodeURIComponent(to.hash.slice(1))) || $('main');
  spot?.scrollIntoView({ behavior: document.documentElement.dataset.motion === 'reduce' || matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth', block: 'start' });
}

// When this browser isn't keeping what you do, a note at the top of every page says so, plainly, until it is.
const SAVE_PROBLEMS = {
  blocked: ['This browser isn’t letting Alterity save.', 'Anything you add will be gone when you reload or close this page. Turn off private browsing, or allow site data for this site, then reload.'],
  full: ['Your last change wasn’t saved: this browser’s space for Alterity is full.', 'Export a backup, then delete old journal photos to make room.'],
  'nearly-full': ['This browser’s space for Alterity is nearly full.', 'Export a backup, and delete old journal photos to make room, before changes stop saving.']
};
function showSaveProblem(problem) {
  const old = document.getElementById('save-problem');
  let dismissed = false;
  try { dismissed = problem === 'nearly-full' && sessionStorage.getItem('alterity-nearly-full-seen') === '1'; } catch { /* not kept */ }
  if (!SAVE_PROBLEMS[problem] || dismissed) { old?.remove(); return; }
  const [title, detail] = SAVE_PROBLEMS[problem];
  const actions = h('div', { class: 'save-problem-actions' });
  if (problem !== 'blocked') actions.append(h('a', { class: 'btn ghost-btn', href: 'settings.html#data' }, 'Export a backup'));
  if (problem === 'nearly-full') {
    const close = h('button', { type: 'button', class: 'ghost' }, 'Not now');
    close.addEventListener('click', () => { try { sessionStorage.setItem('alterity-nearly-full-seen', '1'); } catch { /* not kept */ } note.remove(); });
    actions.append(close);
  }
  const note = h('section', { id: 'save-problem', class: `save-problem save-problem-${problem}`, role: problem === 'nearly-full' ? 'status' : 'alert', 'aria-label': 'Saving' },
    h('p', { class: 'save-problem-title' }, title), h('p', { class: 'save-problem-detail' }, detail), actions.childElementCount ? actions : '');
  if (old) old.replaceWith(note); else (document.querySelector('main') || document.body).prepend(note);
}

// A save confirmation that also says where the data went, and never says "saved" when it wasn't.
export function saved(message, options = {}) {
  const problem = getSaveProblem();
  if (problem === 'full') { toast('That wasn’t saved: this browser’s space for Alterity is full.', { ...options, success: false, felt: false }); return; }
  if (problem === 'blocked') { toast(message, { ...options, success: false, detail: 'Only until you reload or close this page: this browser isn’t saving' }); return; }
  const where = document.documentElement.dataset.account === 'signed-in' ? 'Saved and syncing to your account' : 'Saved to this browser';
  toast(message, { success: true, detail: where, ...options });
}

// Ctrl+Z (⌘Z on a Mac) presses the Undo of the message that's showing, unless you're typing: there it undoes your typing.
if (typeof document !== 'undefined') document.addEventListener('keydown', event => {
  if (event.key.toLowerCase() !== 'z' || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.target.closest?.('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable="true"]')) return;
  const undo = $$('#toast-region .toast-action').filter(button => button.textContent === 'Undo').at(-1);
  if (undo) { event.preventDefault(); undo.click(); }
});

// One rule for every chat and short note box: Enter sends, Shift+Enter adds a line.
// Long journal boxes keep Enter for new lines; Ctrl/Cmd+Enter saves them.
function handleEnterToSubmit(event) {
  if (event.key !== 'Enter' || event.isComposing || event.defaultPrevented) return;
  const field = event.target;
  if (!(field instanceof HTMLTextAreaElement) || !field.form) return;
  const quick = field.hasAttribute('data-enter-submit');
  if ((quick && !event.shiftKey && !event.altKey) || event.ctrlKey || event.metaKey) {
    event.preventDefault();
    field.form.requestSubmit();
  }
}

// Long text boxes inside a form save with Ctrl/Cmd+Enter; say so under each one on keyboard devices.
function labelSaveShortcuts() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  $$('form textarea:not([data-enter-submit])').forEach(field => {
    if (field.dataset.keyHint) return;
    field.dataset.keyHint = 'true';
    field.setAttribute('aria-keyshortcuts', mac ? 'Meta+Enter' : 'Control+Enter');
    field.after(h('small', { class: 'key-hint', 'aria-hidden': 'true' }, `${mac ? '⌘' : 'Ctrl'}+Enter to save`));
  });
}

export function confirmDialog({ title, message, confirmLabel = 'Continue', cancelLabel = 'Cancel', danger = false, body = null }) {
  return new Promise(resolve => {
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'confirm-title', 'aria-describedby': 'confirm-message' },
      h('form', { method: 'dialog' },
        h('h2', { id: 'confirm-title' }, title), h('p', { id: 'confirm-message' }, message), body,
        h('div', { class: 'dialog-actions' },
          h('button', { value: 'cancel', class: 'ghost' }, cancelLabel),
          h('button', { value: 'confirm', class: danger ? 'danger' : '' }, confirmLabel))));
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'confirm');
      dialog.remove();
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const systemDark = window.matchMedia?.('(prefers-color-scheme: dark)');
let followingSystem = false;

/** A small note of your look for js/vt.js, which puts it on before the page is drawn. Also colours the phone's own bar. */
function rememberLook(state = getState()) {
  const root = document.documentElement;
  const tall = document.getElementById('site-header')?.offsetHeight || 0;
  if (tall) root.style.setProperty('--header-h', `${tall}px`);
  const bar = getComputedStyle(root).getPropertyValue('--bg1').trim();
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta && bar) meta.content = bar;
  try {
    const look = JSON.stringify({ mode: state.appPrefs.mode, theme: state.theme, text: state.appPrefs.textSize, still: state.appPrefs.reduceMotion === 'on', bar, shown: root.dataset.mode, ...(tall ? { tall, wide: innerWidth } : {}) });
    if (localStorage.getItem('alterity-look') !== look) localStorage.setItem('alterity-look', look);
  } catch { /* storage blocked or full: the look arrives with the app's code */ }
}

export function applyTheme(state = getState(), { instant = false } = {}) {
  const root = document.documentElement;
  const prefs = state.appPrefs;
  const mode = prefs.mode === 'system' ? (systemDark?.matches ?? true ? 'dark' : 'light') : prefs.mode === 'dark' ? 'dark' : 'light';
  // A change of light/dark or colour theme (not the first paint) spreads out from where you tapped.
  if (!instant && root.dataset.mode && (root.dataset.mode !== mode || root.dataset.theme !== state.theme)) {
    revealTheme(() => applyTheme(state, { instant: true }));
    return;
  }
  const dark = prefs.mode === 'system' ? systemDark?.matches ?? true : prefs.mode === 'dark';
  root.dataset.theme = state.theme;
  root.dataset.mode = dark ? 'dark' : 'light';
  root.dataset.text = prefs.textSize;
  if (prefs.reduceMotion === 'on') root.dataset.motion = 'reduce'; else delete root.dataset.motion;
  if (prefs.grace) root.dataset.grace = 'on'; else delete root.dataset.grace;
  if (prefs.hideXP) root.dataset.noxp = ''; else delete root.dataset.noxp;
  rememberLook(state);
  if (!followingSystem && systemDark) {
    followingSystem = true;
    systemDark.addEventListener('change', () => { if (getState().appPrefs.mode === 'system') applyTheme(); });
  }
}
