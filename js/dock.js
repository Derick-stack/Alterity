// The phone navigation: a floating tab pill that shrinks on scroll, slides its highlight as you swipe
// along it, pops its icons, opens shortcuts on a long press and grows into the More menu; a search
// button beside it; a push-over drawer with every page; a large page title that collapses into the
// header; and a swipe right anywhere to go back. Desktop keeps the header nav (search opens with "/").
import { tick } from './haptics.js';
import { h, icon, applyTheme } from './ui.js';
import { dayText } from './calendar-utils.js';
import { PLACES } from './places.js';
import { getState, subscribe, update } from './store.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
const page = href => href.split('#')[0];

// Long-press a tab for these.
export const SHORTCUTS = {
  'index.html': [['Your habits', 'index.html#quick-habits'], ['Ask the Meridian coach', 'index.html#nadir'], ['Today’s devotional', 'index.html#devotional']],
  'faith.html': [['Today’s reading', 'faith.html#bible-plan'], ['Write a prayer', 'journal.html#prayer'], ['Gratitude', 'journal.html#gratitude']],
  'workouts.html': [['This week’s plan', 'workouts.html#plan'], ['Ask the coach', 'workouts.html#coach'], ['Exercise library', 'workouts.html#exercise-library-section']],
  'focus.html': [['Start a focus timer', 'focus.html#timer'], ['Notes', 'focus.html#notes'], ['Study', 'focus.html#study']],
  'focus.html#study': [['Study and flashcards', 'focus.html#study'], ['Notes', 'focus.html#notes'], ['Start a focus timer', 'focus.html#timer']]
};

/** What the search sheet looks through: pages, shortcuts and the person's own things (all on this device). */
// Things the command menu can do, not just places it can go.
export const ACTIONS = [
  { label: 'Start a focus timer', url: 'focus.html#timer', kind: 'Action', keywords: 'pomodoro timer' },
  { label: 'Write a new note', url: 'focus.html#notes', kind: 'Action', keywords: 'study' },
  { label: 'Add a habit', url: 'habits.html#habit-form-heading', kind: 'Action', keywords: 'new' },
  { label: 'Add a calendar event', url: 'calendar.html#quick-add', kind: 'Action', keywords: 'new schedule' },
  { label: 'Start today’s workout', url: 'workouts.html#plan', kind: 'Action', keywords: 'gym lift' },
  { label: 'Switch light / dark mode', run: 'theme', kind: 'Action', keywords: 'theme appearance' },
  { label: 'Export my data', url: 'settings.html#data', kind: 'Action', keywords: 'backup download' },
  { label: 'Report a problem', run: 'report', kind: 'Action', keywords: 'bug help' }
];

export function searchIndex(state, pages) {
  // Every page and part of a page, also ones hidden from the menu: searching for something means you want it.
  const listed = new Set(PLACES.map(item => item.url));
  const items = [...PLACES, ...pages.filter(([url]) => !listed.has(url)).map(([url, label]) => ({ label, url, kind: 'Page' })), ...ACTIONS];
  const add = (list, kind, url, label = item => item.title) => (list || []).forEach(item => { const text = String(label(item) || '').trim(); if (text) items.push({ label: text, url, kind }); });
  add((state.habitDefinitions || []).filter(habit => !habit.archived), 'Habit', 'habits.html');
  add(state.workoutRoutines, 'Workout', 'workouts.html#routine-builder');
  add(state.studyNotes, 'Note', 'focus.html#notes');
  add(state.goals, 'Goal', 'future.html');
  add(state.calendarEvents, 'Event', 'calendar.html', event => `${event.title || ''}${event.date ? ` · ${dayText(event.date)}` : ''}`);
  add(state.prayerRequests, 'Prayer', 'faith.html#prayer-request-form');
  // Personal search: what's inside your things, not just their names. Matching words in a note's body,
  // a goal's steps or a reflection find it too, and a short snippet shows where.
  const body = (list, kind, url, title, text) => (list || []).forEach(item => {
    const label = String(title(item) || '').trim();
    const inside = String(text(item) || '').replace(/\s+/g, ' ').trim();
    if (label && inside) items.push({ label, url, kind, text: inside.slice(0, 4000) });
  });
  body(state.studyNotes, 'Note', 'focus.html#notes', note => note.title || 'Untitled note', note => `${note.notebook || ''} ${note.body || note.text || ''}`);
  body(state.goals, 'Goal', 'future.html', goal => goal.title, goal => (goal.steps || []).map(step => step.title || step.text || '').join(' · '));
  add(state.vision, 'Vision', 'future.html#vision');
  body(state.vision, 'Vision', 'future.html#vision', item => item.title, item => [item.why, item.trade, ...(item.steps || []).map(step => step.title || step.text || '')].filter(Boolean).join(' · '));
  add(state.studyTests, 'Practice test', 'focus.html#study', test => test.title || test.deck);
  add(state.scriptureCards, 'Scripture', 'faith.html#flashcard-review', card => `${card.reference || ''}${card.text ? ` · ${String(card.text).slice(0, 60)}` : ''}`);
  // Cards you made yourself (cards made from notes are found through the note).
  Object.values(state.studyCards || {}).filter(card => card?.manual).slice(0, 400).forEach(card => {
    const front = String(card.front || '').trim();
    if (front) items.push({ label: front.slice(0, 90), url: 'focus.html#study', kind: `Card · ${card.deck || 'General'}`, text: String(card.back || '').slice(0, 300) });
  });
  new Set([...(state.studyNotebooks || []), ...Object.values(state.studyCards || {}).filter(card => card?.manual).map(card => card.deck || 'General')]).forEach(name => items.push({ label: name, url: 'focus.html#study', kind: 'Class' }));
  (state.glossary || []).forEach(entry => items.push({ label: entry.term, url: 'focus.html#glossary', kind: `Glossary${entry.deck ? ` · ${entry.deck}` : ''}`, text: entry.definition }));
  add(state.studyMemory, 'Meridian remembers', 'settings.html#meridian-mentor', fact => fact.text);
  // Reflections are private: they only show in search on this device, and Private mode hides them.
  if (!state.appPrefs?.privateMode) {
    body(state.journal, 'Reflection', 'journal.html', entry => `${entry.type === 'devotional' ? 'Devotional reflection' : 'Reflection'} · ${entry.date || ''}`, entry => entry.text);
    body(state.gratitude, 'Gratitude', 'journal.html', entry => `Gratitude · ${entry.date || ''}`, entry => entry.text);
    body(state.prayerEntries, 'Prayer', 'journal.html', entry => `Prayer · ${entry.date || ''}`, entry => entry.text || entry.note);
  }
  return items;
}

/** A short piece of the text around the first matching word, for search results. */
export function searchSnippet(item, query) {
  if (!item.text) return '';
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = item.text.toLowerCase();
  const at = Math.min(...words.map(word => lower.indexOf(word)).filter(index => index >= 0));
  if (!Number.isFinite(at)) return '';
  const start = Math.max(0, at - 30);
  return `${start ? '…' : ''}${item.text.slice(start, start + 90).trim()}${start + 90 < item.text.length ? '…' : ''}`;
}

// Words that say you're looking, not what for: "how do I change my name" is a search for "name".
const FILLER = new Set('a an and the my me i to of in on for how do does can where is what when change set find see open go show turn use get'.split(' '));
// "goals" finds "goal", "studying" finds "study".
const root = word => (word.length < 4 ? word : word.endsWith('ies') ? `${word.slice(0, -3)}y` : /[^s]s$/.test(word) ? word.slice(0, -1) : word.length > 5 && word.endsWith('ing') ? word.slice(0, -3) : word);
const has = (text, word) => text.includes(word) || text.includes(root(word));
/** Letters to add, drop, swap or change to get from one word to the other, up to a small limit. */
function typos(from, to, limit) {
  if (Math.abs(from.length - to.length) > limit) return limit + 1;
  const rows = [Array.from({ length: to.length + 1 }, (_, index) => index)];
  for (let i = 1; i <= from.length; i += 1) {
    rows[i] = [i];
    for (let j = 1; j <= to.length; j += 1) {
      const cost = from[i - 1] === to[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[from.length][to.length];
}
function respell(items, words) {
  const known = new Set(items.flatMap(item => `${item.label} ${item.keywords || ''}`.toLowerCase().split(/[^\p{L}\p{N}]+/u)).filter(word => word.length > 3));
  return words.map(word => {
    if (word.length < 4) return word;
    const limit = word.length > 7 ? 2 : 1;
    const [best] = [...known].map(candidate => [candidate, typos(word, candidate, limit)]).filter(([, distance]) => distance <= limit).sort((a, b) => a[1] - b[1]);
    return best ? best[0] : word;
  });
}

export function searchMatches(items, query, limit = 30) {
  const typed = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!typed.length) return items.filter(item => item.kind === 'Page' || item.kind === 'Action').slice(0, limit);
  const useful = typed.filter(word => !FILLER.has(word));
  const words = useful.length ? useful : typed;
  const found = rank(items, words, limit);
  return found.length ? found : rank(items, respell(items, words), limit);
}

function rank(items, words, limit) {
  const scored = items.map(item => {
    const label = item.label.toLowerCase();
    const named = `${label} ${item.kind} ${item.keywords || ''}`.toLowerCase();
    const text = item.text ? `${named} ${item.text.toLowerCase()}` : named;
    if (!words.every(word => has(text, word))) return null;
    // Its own name ranks first, then the other words for it, then matches found only inside the text.
    const how = words.every(word => has(label, word)) ? (label.startsWith(words[0]) || label.startsWith(root(words[0])) ? 0 : 0.6) : words.every(word => has(named, word)) ? 1.4 : 3;
    return { item, score: how + (item.kind === 'Page' ? 0 : item.kind === 'Action' ? 0.1 : 0.3) };
  }).filter(Boolean);
  // One result per link among places and actions; your own things each keep theirs.
  const seen = new Set();
  return scored.sort((a, b) => a.score - b.score).filter(({ item }) => {
    const id = item.keywords !== undefined && item.url ? item.url : `${item.kind}|${item.label}|${item.url}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  }).slice(0, limit).map(entry => entry.item);
}

export function mountDock({ tabbar, tabLinks, tabs, more, header, pages }) {
  // Which page you were on, so "Ask Meridian" from Workouts can tell Meridian you came from Workouts.
  try {
    const home = path => /(^|\/)(index\.html)?$/.test(path);
    const cameFrom = document.referrer.startsWith(location.origin) ? new URL(document.referrer).pathname : '';
    if (!home(location.pathname)) sessionStorage.setItem('alterity-from', (document.title.split(/\s[·|–-]\s/)[0] || '').slice(0, 30));
    else if (!cameFrom || home(cameFrom)) sessionStorage.removeItem('alterity-from');
  } catch { /* Optional. */ }
  const root = document.documentElement;
  const indicator = h('span', { class: 'tab-indicator', 'aria-hidden': 'true' });
  tabbar.prepend(indicator);
  const search = h('button', { type: 'button', class: 'dock-search', 'aria-label': 'Search', 'aria-haspopup': 'dialog' }, icon('search'));
  const dock = h('div', { class: 'dock' }, tabbar, search);
  document.body.append(dock);
  const items = [...tabLinks, more];

  // 5 + highlight: a pill slides under the current tab (or wherever your finger is while swiping).
  const placeIndicator = (target = more.getAttribute('aria-expanded') === 'true' ? more : items.find(item => 'going' in item.dataset) || items.find(item => item.getAttribute('aria-current') === 'page')) => {
    if (!target) { indicator.style.opacity = '0'; return; }
    indicator.style.opacity = '1';
    indicator.style.width = `${target.offsetWidth}px`;
    indicator.style.transform = `translateX(${target.offsetLeft}px)`;
  };
  const pop = item => { const svg = item.querySelector('svg'); if (!svg || reduced()) return; svg.classList.remove('pop'); void svg.getBoundingClientRect(); svg.classList.add('pop'); };
  requestAnimationFrame(() => placeIndicator());
  addEventListener('resize', () => placeIndicator());
  // The bar gets smaller as you scroll: the highlight stays on its icon the whole way, with or without animations.
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => placeIndicator()).observe(tabbar);
  // The tab you tap lights up at once; its page follows when it's drawn.
  const setGoing = item => { items.forEach(tab => tab.toggleAttribute('data-going', tab === item)); tabbar.toggleAttribute('data-going', Boolean(item)); placeIndicator(); };
  tabLinks.forEach(link => link.addEventListener('click', event => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.getAttribute('aria-current') === 'page') return;
    setGoing(link);
    setTimeout(() => setGoing(null), 9000); // it never came
  }));
  addEventListener('pageshow', event => { if (event.persisted) setGoing(null); });
  addEventListener('hashchange', () => { setGoing(null); requestAnimationFrame(() => placeIndicator()); });
  tabbar.addEventListener('transitionend', () => placeIndicator());
  new MutationObserver(() => placeIndicator()).observe(more, { attributes: true, attributeFilter: ['aria-expanded'] });
  items.forEach(item => item.addEventListener('click', () => pop(item)));
  // Links are draggable by default, and a link drag cancels the swipe along the bar.
  tabLinks.forEach(link => { link.draggable = false; link.addEventListener('dragstart', event => event.preventDefault()); });

  // 8 Hold for shortcuts, 4 swipe along the bar to switch tabs.
  let press = null;
  let swallowClick = false;
  const itemAt = x => items.find(item => { const box = item.getBoundingClientRect(); return x >= box.left && x <= box.right; });
  tabbar.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button > 0) return;
    const item = event.target.closest('.tab-link');
    if (!item) return;
    press = { x: event.clientX, t: Date.now(), item, over: item, dragging: false, id: event.pointerId };
    press.hold = item.tagName === 'A' ? setTimeout(() => { if (press && !press.dragging) { swallowClick = true; openShortcuts(item); press = null; } }, 480) : 0;
  });
  tabbar.addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    if (!press.dragging && Math.abs(dx) > 12) {
      press.dragging = true;
      clearTimeout(press.hold);
      try { tabbar.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
      tabbar.dataset.dragging = 'true';
    }
    if (press.dragging) {
      const over = itemAt(event.clientX) || press.over;
      if (over !== press.over) { press.over = over; pop(over); navigator.vibrate?.(5); }
      placeIndicator(over);
    }
  });
  const endPress = event => {
    if (!press) return;
    clearTimeout(press.hold);
    const { dragging, item, x, t } = press;
    let { over } = press;
    press = null;
    delete tabbar.dataset.dragging;
    if (!dragging || event.type === 'pointercancel') { placeIndicator(); return; }
    swallowClick = true;
    // A quick flick that ends on the same tab moves one tab over.
    const dx = event.clientX - x;
    if (over === item && Math.abs(dx) > 30 && Date.now() - t < 300) over = items[Math.max(0, Math.min(items.length - 1, items.indexOf(item) + Math.sign(dx)))] || item;
    placeIndicator(over);
    if (over === more) more.click();
    else if (over && over.getAttribute('aria-current') !== 'page') { swallowClick = false; over.click(); swallowClick = true; }
    setTimeout(() => { swallowClick = false; }, 50);
  };
  tabbar.addEventListener('pointerup', endPress);
  tabbar.addEventListener('pointercancel', endPress);
  tabbar.addEventListener('click', event => { if (swallowClick) { event.preventDefault(); event.stopImmediatePropagation(); swallowClick = false; } }, true);
  tabbar.addEventListener('contextmenu', event => {
    const item = event.target.closest('a.tab-link');
    if (!item) return;
    event.preventDefault();
    if (press) { clearTimeout(press.hold); press = null; }
    openShortcuts(item);
  });

  let shortcuts = null;
  const closeShortcuts = (focusBack = false) => { if (!shortcuts) return; const { menu, item } = shortcuts; shortcuts = null; menu.remove(); if (focusBack) item.focus(); };
  function openShortcuts(item) {
    closeShortcuts();
    const href = item.getAttribute('href');
    const list = SHORTCUTS[href] || SHORTCUTS[page(href)];
    if (!list) return;
    navigator.vibrate?.(12);
    pop(item);
    const label = item.textContent.trim();
    const menu = h('div', { class: 'tab-shortcuts', role: 'menu', 'aria-label': `${label} shortcuts` },
      h('p', { class: 'tab-shortcuts-title', 'aria-hidden': 'true' }, label),
      list.map(([text, url]) => h('a', { href: url, role: 'menuitem' }, text)));
    document.body.append(menu);
    const box = item.getBoundingClientRect();
    const width = menu.offsetWidth;
    menu.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2))}px`;
    menu.style.bottom = `${innerHeight - dock.getBoundingClientRect().top + 8}px`;
    shortcuts = { menu, item };
    menu.querySelector('a')?.focus({ preventScroll: true });
    menu.addEventListener('click', event => { if (event.target.closest('a')) closeShortcuts(); });
  }
  document.addEventListener('pointerdown', event => { if (shortcuts && !shortcuts.menu.contains(event.target)) closeShortcuts(); });
  document.addEventListener('keydown', event => {
    if (!shortcuts) return;
    const links = [...shortcuts.menu.querySelectorAll('a')];
    const at = links.indexOf(document.activeElement);
    if (event.key === 'Escape') { event.preventDefault(); closeShortcuts(true); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); links[(at + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length].focus(); }
  });

  // 6 Search at the bottom: the box sits under your thumb, results above it.
  const input = h('input', { type: 'search', id: 'site-search-input', placeholder: 'Search goals, notes, reflections, cards…', autocomplete: 'off', enterkeyhint: 'go', 'aria-label': 'Search Alterity', 'aria-controls': 'site-search-results' });
  const results = h('ul', { id: 'site-search-results', class: 'search-results', 'aria-live': 'polite' });
  const closeSearch = h('button', { type: 'button', class: 'ghost search-close' }, 'Close');
  const form = h('form', { class: 'search-form', role: 'search' }, input, closeSearch);
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const kbd = text => h('kbd', {}, text);
  const hints = h('div', { class: 'search-hints' }, h('p', { class: 'search-scope' }, 'Your goals, notes, cards and reflections, plus the app’s pages.'), h('p', { class: 'key-hint' }, kbd('↵'), ' open · ', kbd('Esc'), ' close · ', kbd(isMac ? '⌘K' : 'Ctrl K'), ' or ', kbd('/'), ' from any page'));
  const sheet = h('dialog', { class: 'search-sheet', 'aria-label': 'Search and commands' }, h('span', { class: 'sheet-grabber', 'aria-hidden': 'true' }), form, results, hints);
  document.body.append(sheet);
  let index = [];
  // Recognition over recall: what you opened recently is listed first, so you don't have to remember it.
  const RECENT = 'alterity-recent';
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT)) || []; } catch { return []; } };
  const remember = item => { try { localStorage.setItem(RECENT, JSON.stringify([{ label: item.label, url: item.url, kind: item.kind }, ...recent().filter(old => old.url !== item.url || old.label !== item.label)].slice(0, 5))); } catch { /* storage full */ } };
  const show = () => {
    const recents = input.value.trim() ? [] : recent().map(item => ({ ...item, kind: `Recent · ${item.kind}` }));
    const found = [...recents, ...searchMatches(index, input.value).filter(item => !recents.some(old => old.url === item.url && old.label === item.label))];
    results.replaceChildren(...(found.length ? found.map(item => h('li', {}, item.run
      ? h('button', { type: 'button', class: 'search-action', 'data-run': item.run }, h('span', {}, item.label), h('small', {}, item.kind))
      : h('a', { href: item.url }, h('span', {}, item.label), ...[searchSnippet(item, input.value) && h('em', { class: 'search-snippet' }, searchSnippet(item, input.value))].filter(Boolean), h('small', {}, item.kind))))
      : [h('li', { class: 'search-empty' }, `Nothing in Alterity matches “${input.value.trim()}”.`), h('li', {}, h('a', { href: 'index.html#nadir' }, h('span', {}, 'Ask Meridian instead'), h('small', {}, 'Chat')))]));
  };
  const openSearch = () => {
    index = searchIndex(getState(), pages);
    input.value = '';
    show();
    if (!sheet.open) sheet.showModal();
    input.focus();
  };
  search.addEventListener('click', openSearch);
  input.addEventListener('input', show);
  // Escape in a search box only clears it in some browsers; here it closes the sheet.
  input.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); sheet.close(); } });
  form.addEventListener('submit', event => { event.preventDefault(); results.querySelector('a, .search-action')?.click(); });
  results.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link) remember({ label: link.querySelector('span').textContent, url: link.getAttribute('href'), kind: link.querySelector('small').textContent.replace(/^Recent · /, '') });
    const action = event.target.closest('.search-action');
    if (!action) return;
    sheet.close();
    if (action.dataset.run === 'theme') {
      update(state => { state.appPrefs.mode = document.documentElement.dataset.mode === 'light' ? 'dark' : 'light'; });
      applyTheme();
    }
    if (action.dataset.run === 'report') void import('./report.js').then(module => module.openReport());
  });
  closeSearch.addEventListener('click', () => sheet.close());
  sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); if (event.target.closest('a')) sheet.close(); });
  document.addEventListener('keydown', event => {
    // ⌘K / Ctrl+K works everywhere, even while typing; "/" only when you aren't typing.
    const commandKey = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey) && !event.altKey;
    if (commandKey) { event.preventDefault(); if (sheet.open) sheet.close(); else openSearch(); return; }
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest?.('input,textarea,select,[contenteditable],[contenteditable=""]') || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    openSearch();
  });

  // 1 Shrinks on scroll (down: icons only; up: back to full). 9 The page title collapses into the header.
  const title = document.querySelector('main h1');
  const bar = header?.querySelector('.bar');
  const barTitle = h('span', { class: 'bar-title', 'aria-hidden': 'true' });
  if (title && bar) { title.classList.add('large-title'); bar.append(barTitle); }
  let lastY = scrollY;
  let ticking = false;
  const onScroll = () => {
    ticking = false;
    const y = scrollY;
    if (y < 60 || y < lastY - 6) delete dock.dataset.compact;
    else if (y > lastY + 6) dock.dataset.compact = 'true';
    if (Math.abs(y - lastY) > 6 || y < 60) lastY = y;
    if (title && bar) {
      // How far until the title's bottom edge passes under the header (page coordinates, not offsetParent's).
      const end = title.getBoundingClientRect().bottom + y - (header.offsetHeight || 0);
      const progress = Math.max(0, Math.min(1, end > 0 ? y / end : 1));
      title.style.setProperty('--title-p', progress.toFixed(3));
      const collapsed = progress >= 0.98;
      if (collapsed && header.dataset.collapsed !== 'true') barTitle.textContent = title.textContent.trim();
      if (collapsed) header.dataset.collapsed = 'true'; else delete header.dataset.collapsed;
    }
  };
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  // 7 Push-over drawer: every page, the content slides aside to make room.
  const drawerButton = h('button', { type: 'button', class: 'drawer-btn ghost', 'aria-label': 'Open all pages', 'aria-expanded': 'false', 'aria-controls': 'side-drawer' }, icon('menu'));
  const current = location.pathname.split('/').pop() || 'index.html';
  const drawer = h('nav', { id: 'side-drawer', class: 'side-drawer', 'aria-label': 'All pages', inert: '' },
    h('div', { class: 'drawer-inner' },
      h('p', { class: 'drawer-title' }, 'Alterity'),
      pages.map(([url, label, symbol], index) => h('a', { href: url, style: `--i:${index}`, ...(url === current ? { 'aria-current': 'page' } : {}) }, icon(symbol), h('span', {}, label))),
      h('button', { type: 'button', class: 'ghost drawer-search', style: `--i:${pages.length}` }, icon('search'), h('span', {}, 'Search')),
      h('button', { type: 'button', class: 'ghost drawer-search drawer-private', style: `--i:${pages.length + 1}`, 'aria-pressed': String(Boolean(getState().appPrefs.privateMode)) }, h('span', { 'aria-hidden': 'true' }, '◐'), h('span', {}, 'Private mode')),
      h('a', { class: 'btn ghost drawer-search drawer-ask', href: 'index.html#nadir', style: `--i:${pages.length + 3}` }, h('span', { 'aria-hidden': 'true' }, '💬'), h('span', {}, 'Ask Meridian')),
      h('button', { type: 'button', class: 'ghost drawer-search drawer-text', style: `--i:${pages.length + 2}` }, h('span', { 'aria-hidden': 'true' }, 'Aa'), h('span', {}, 'Text size: ', h('b', { 'data-text-size': '' }, 'Default')))));
  const scrim = h('div', { class: 'drawer-scrim', 'aria-hidden': 'true' });
  document.body.append(scrim, drawer);
  bar?.prepend(drawerButton);
  const headerSearch = h('button', { type: 'button', class: 'ghost header-search', 'aria-label': 'Search and commands', 'aria-keyshortcuts': isMac ? 'Meta+K' : 'Control+K' }, icon('search'), h('span', {}, 'Search'), h('kbd', { 'aria-hidden': 'true' }, isMac ? '⌘K' : 'Ctrl K'));
  headerSearch.addEventListener('click', openSearch);
  header?.querySelector('.help-trigger')?.before(headerSearch);
  const setDrawer = open => {
    if (open !== root.classList.contains('drawer-open')) tick();
    root.classList.toggle('drawer-open', open);
    more.setAttribute('aria-expanded', String(open));
    drawerButton.setAttribute('aria-expanded', String(open));
    drawerButton.setAttribute('aria-label', open ? 'Close all pages' : 'Open all pages');
    if (open) { drawer.removeAttribute('inert'); drawer.querySelector('a')?.focus({ preventScroll: true }); }
    else { drawer.setAttribute('inert', ''); if (drawer.contains(document.activeElement)) (matchMedia('(max-width:700px)').matches ? more : drawerButton).focus(); }
  };
  drawerButton.addEventListener('click', () => setDrawer(!root.classList.contains('drawer-open')));
  scrim.addEventListener('click', () => setDrawer(false));
  drawer.querySelector('.drawer-search').addEventListener('click', () => { setDrawer(false); openSearch(); });
  const privateButton = drawer.querySelector('.drawer-private');
  privateButton.addEventListener('click', () => {
    const on = !getState().appPrefs.privateMode;
    privateButton.setAttribute('aria-pressed', String(on));
    void import('./extras.js').then(module => module.setPrivateMode(on));
  });
  subscribe(() => privateButton.setAttribute('aria-pressed', String(Boolean(getState().appPrefs.privateMode))));
  // Bigger text without hunting through Settings.
  const SIZES = [['default', 'Default'], ['large', 'Large'], ['larger', 'Largest']];
  const textButton = drawer.querySelector('.drawer-text');
  const showSize = () => { textButton.querySelector('[data-text-size]').textContent = (SIZES.find(([id]) => id === getState().appPrefs.textSize) || SIZES[0])[1]; };
  showSize();
  textButton.addEventListener('click', () => {
    const index = SIZES.findIndex(([id]) => id === getState().appPrefs.textSize);
    const next = SIZES[(index + 1) % SIZES.length][0];
    update(state => { state.appPrefs.textSize = next; });
    applyTheme();
    showSize();
  });
  subscribe(showSize);
  drawer.addEventListener('click', event => { if (event.target.closest('a')) setDrawer(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && root.classList.contains('drawer-open')) setDrawer(false); });

  // Slide in the menu: drag a finger up or down and a highlight follows it (with a tick per item);
  // let go to open that page. Swipe left and the menu follows your finger closed.
  const inner = drawer.querySelector('.drawer-inner');
  const pick = h('span', { class: 'drawer-pick', 'aria-hidden': 'true' });
  inner.prepend(pick);
  const choices = () => [...inner.querySelectorAll('a,.drawer-search')];
  const showPick = item => {
    if (!item) { pick.style.opacity = '0'; return; }
    pick.style.opacity = '1';
    pick.style.height = `${item.offsetHeight}px`;
    pick.style.width = `${item.offsetWidth}px`;
    pick.style.transform = `translate(${item.offsetLeft}px, ${item.offsetTop}px)`;
  };
  const itemAtY = y => choices().find(item => { const box = item.getBoundingClientRect(); return y >= box.top && y <= box.bottom; });
  let slide = null;
  drawer.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) { slide = null; return; }
    const touch = event.touches[0];
    const fits = drawer.scrollHeight <= drawer.clientHeight + 4;
    slide = { x: touch.clientX, y: touch.clientY, t: Date.now(), fits, mode: null, over: null, dx: 0 };
    // When the list is longer than the screen, a short hold first means "pick", so plain swipes still scroll.
    if (!fits) slide.hold = setTimeout(() => { if (slide && !slide.mode) { slide.mode = 'pick'; slide.over = itemAtY(slide.y); showPick(slide.over); tick(); } }, 180);
  }, { passive: true });
  drawer.addEventListener('touchmove', event => {
    if (!slide) return;
    const touch = event.touches[0];
    const dx = touch.clientX - slide.x;
    const dy = touch.clientY - slide.y;
    if (!slide.mode) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      clearTimeout(slide.hold);
      if (dx < -8 && Math.abs(dx) > Math.abs(dy)) slide.mode = 'close';
      else if (slide.fits && Math.abs(dy) >= Math.abs(dx)) { slide.mode = 'pick'; slide.over = null; }
      else { slide = null; return; }
    }
    if (event.cancelable) event.preventDefault();
    if (slide.mode === 'close') {
      slide.dx = Math.min(0, dx);
      drawer.dataset.dragging = 'true';
      drawer.style.transform = `translateX(${slide.dx}px)`;
      root.style.setProperty('--drawer-pull', `${slide.dx}px`);
      return;
    }
    const over = itemAtY(touch.clientY);
    if (over !== slide.over) { slide.over = over; showPick(over); if (over) tick(); }
  }, { passive: false });
  const endSlide = () => {
    if (!slide) return;
    clearTimeout(slide.hold);
    const { mode, over, dx, t } = slide;
    slide = null;
    if (mode === 'close') {
      delete drawer.dataset.dragging;
      drawer.style.transform = '';
      root.style.removeProperty('--drawer-pull');
      if (dx < -70 || (dx < -30 && -dx / Math.max(1, Date.now() - t) > 0.5)) setDrawer(false);
    } else if (mode === 'pick') {
      showPick(null);
      if (over) over.click();
    }
  };
  drawer.addEventListener('touchend', endSlide);
  drawer.addEventListener('touchcancel', () => { if (slide?.mode === 'close') { delete drawer.dataset.dragging; drawer.style.transform = ''; root.style.removeProperty('--drawer-pull'); } slide = null; showPick(null); });
  // A tapped item can keep focus (and a ring) when you come back to the page; drop it when the menu closes.
  drawer.addEventListener('transitionend', () => { if (!root.classList.contains('drawer-open')) drawer.querySelector(':focus')?.blur(); });

  // 10 Swipe back anywhere: a right swipe from anywhere on the page (not just the edge) goes back.
  const hint = h('div', { class: 'back-hint', 'aria-hidden': 'true' }, h('span', {}, '‹'), h('small', {}));
  // Predictive back: while you swipe, the page slides with your finger and the hint names where Back goes.
  const backLabel = () => {
    try {
      const ref = document.referrer && new URL(document.referrer);
      if (!ref || ref.origin !== location.origin) return '';
      const file = ref.pathname.split('/').pop() || 'index.html';
      return (pages.find(([url]) => url === file) || [])[1] || '';
    } catch { return ''; }
  };
  const moved = () => [document.querySelector('main'), header, document.querySelector('body > footer')].filter(Boolean);
  const follow = dx => moved().forEach(element => { element.style.transition = dx ? 'none' : ''; element.style.transform = dx ? `translateX(${dx}px)` : ''; });
  document.body.append(hint);
  const scrollsSideways = element => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
    }
    return false;
  };
  let swipe = null;
  document.addEventListener('touchstart', event => {
    swipe = null;
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    const target = event.target;
    // The left 20 px belong to the browser's own back gesture; drawers, dialogs, the dock and controls keep their touches.
    if (touch.clientX < 20 || target.closest?.('input,textarea,select,[contenteditable],dialog,.dock,.tab-shortcuts,.side-drawer,.nav-links,[data-no-swipe],.swipe-row')) return;
    if (scrollsSideways(target)) return;
    if (root.classList.contains('drawer-open')) { swipe = { x: touch.clientX, y: touch.clientY, closeDrawer: true }; return; }
    if (history.length < 2) return;
    swipe = { x: touch.clientX, y: touch.clientY, t: Date.now(), active: false };
  }, { passive: true });
  document.addEventListener('touchmove', event => {
    if (!swipe) return;
    const touch = event.touches[0];
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    if (swipe.closeDrawer) { if (dx < -50 && Math.abs(dx) > Math.abs(dy)) { setDrawer(false); swipe = null; } return; }
    if (!swipe.active) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
      if (dx > 14 && dx > Math.abs(dy) * 1.5) swipe.active = true; else return;
    }
    swipe.dx = dx;
    if (!swipe.label) { swipe.label = true; hint.querySelector('small').textContent = backLabel(); }
    follow(Math.min(dx * 0.45, 140));
    const pull = Math.min(dx, 110);
    hint.style.opacity = String(Math.min(1, pull / 90));
    hint.style.transform = `translateX(${pull * 0.6 - 40}px)`;
    hint.dataset.ready = String(dx > 90);
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!swipe?.active) { swipe = null; return; }
    const { dx = 0, t } = swipe;
    swipe = null;
    requestAnimationFrame(() => follow(0));
    hint.style.opacity = '0';
    hint.style.transform = '';
    delete hint.dataset.ready;
    if (dx > 90 || (dx > 50 && dx / (Date.now() - t) > 0.5)) history.back();
  });
  document.addEventListener('touchcancel', () => { swipe = null; follow(0); hint.style.opacity = '0'; hint.style.transform = ''; });

  // Swipe-to-dismiss: drag a sheet down (the search sheet, the More menu, shortcuts, a dialog) and let go.
  const sheets = () => [sheet.open && sheet, more.getAttribute('aria-expanded') === 'true' && document.getElementById('main-nav'), shortcuts?.menu, document.querySelector('dialog.dialog[open]')].filter(Boolean);
  const dismiss = element => {
    if (element === sheet || element.tagName === 'DIALOG') element.close?.();
    else if (element.id === 'main-nav') more.click();
    else closeShortcuts();
  };
  let drag = null;
  document.addEventListener('touchstart', event => {
    drag = null;
    const element = sheets().find(candidate => candidate.contains(event.target));
    if (!element || event.touches.length !== 1 || !matchMedia('(max-width:700px)').matches) return;
    if (event.target.closest('input,textarea,select,[contenteditable]')) return;
    const scroller = event.target.closest('.search-results') || element;
    if (scroller.scrollTop > 0) return;
    // A sheet that drops from the top (search on phones) is pushed back up; the others are pulled down.
    const up = element.getBoundingClientRect().top < 4 && element.getBoundingClientRect().bottom < innerHeight - 40;
    drag = { element, up, y: event.touches[0].clientY, x: event.touches[0].clientX, t: Date.now(), dy: 0 };
  }, { passive: true });
  document.addEventListener('touchmove', event => {
    if (!drag) return;
    const dy = (event.touches[0].clientY - drag.y) * (drag.up ? -1 : 1);
    if (!drag.active) {
      if (Math.abs(event.touches[0].clientX - drag.x) > Math.abs(dy) || dy < 8) { if (dy < -8 || Math.abs(event.touches[0].clientX - drag.x) > 12) drag = null; return; }
      drag.active = true;
    }
    drag.dy = Math.max(0, dy);
    drag.element.style.transition = 'none';
    drag.element.style.translate = `0 ${drag.up ? -drag.dy : drag.dy}px`;
  }, { passive: true });
  document.addEventListener('touchend', () => {
    if (!drag?.active) { drag = null; return; }
    const { element, dy, t, up } = drag;
    drag = null;
    const fast = dy / Math.max(1, Date.now() - t) > 0.6;
    element.style.transition = 'translate .22s ease-out';
    if (dy > 90 || (dy > 40 && fast)) {
      element.style.translate = up ? '0 -100vh' : '0 100vh';
      setTimeout(() => { dismiss(element); element.style.translate = ''; element.style.transition = ''; }, 200);
    } else {
      element.style.translate = '';
      setTimeout(() => { element.style.transition = ''; }, 240);
    }
  });

  return { dock, openSearch, setDrawer, openShortcuts };
}
