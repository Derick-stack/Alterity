// Button and micro-interactions: spinner → check, hold to confirm, slide to confirm, shake on error,
// heart pop and particle bursts, "Copied", disabled buttons that say why, the bouncy switch (CSS),
// swipe-to-action rows, a floating toolbar for selected text, live input feedback, skeleton-to-content,
// and numbers that animate when they change. Everything respects reduced motion.
import { h } from './ui.js';
import { tick, success, warn } from './haptics.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce';
// Short taps tick, longer ones mean "done", patterns mean "no". All of it can be turned off in Settings.
const buzz = ms => (Array.isArray(ms) ? warn() : ms >= 15 ? success() : tick());

/** Restart a one-shot CSS animation class on an element. */
export function replay(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
  element.addEventListener('animationend', () => element.classList.remove(className), { once: true });
}

/** Shake on error: a quick side-to-side shake (and a short buzz on phones). */
export function shake(element) { if (!element) return; buzz([20, 40, 20]); replay(element, 'is-shaking'); }

/**
 * Spinner, then check: the button shows a spinner while `task` runs, then a check (or shakes on failure).
 * `task` resolves truthy for success; a result with ok === false counts as a failure.
 */
export async function progressButton(button, task) {
  if (!button || button.dataset.state === 'busy') return undefined;
  button.dataset.state = 'busy';
  button.setAttribute('aria-busy', 'true');
  let result;
  let failed = false;
  try { result = await task(); failed = result === false || result?.ok === false; }
  catch (error) { failed = true; result = error; }
  button.removeAttribute('aria-busy');
  button.dataset.state = failed ? 'error' : 'done';
  if (failed) shake(button);
  setTimeout(() => { if (button.dataset.state !== 'busy') delete button.dataset.state; }, failed ? 900 : 1400);
  return result;
}

/** "Copied": copy text and show it on the button itself for a moment. */
export async function copyWithFeedback(button, text) {
  try { await navigator.clipboard.writeText(text); }
  catch { shake(button); return false; }
  if (button) {
    if (!button.dataset.label) button.dataset.label = button.textContent;
    button.replaceChildren(h('span', { class: 'tick' }, '✓'), ' Copied');
    button.dataset.copied = 'true';
    clearTimeout(button.copiedTimer);
    button.copiedTimer = setTimeout(() => { button.textContent = button.dataset.label; delete button.dataset.copied; }, 1600);
  }
  return true;
}

/** Heart pop + a particle burst from an element (hearts, sparkles or anything else). */
export function burst(element, { symbols = ['✦', '✧', '•'], count = 10 } = {}) {
  if (!element) return;
  replay(element, 'is-popping');
  buzz(8);
  if (reduced()) return;
  const box = element.getBoundingClientRect();
  const layer = h('div', { class: 'burst-layer', 'aria-hidden': 'true', style: `left:${box.left + box.width / 2}px;top:${box.top + box.height / 2}px` });
  for (let index = 0; index < count; index++) {
    const angle = (Math.PI * 2 * index) / count + Math.random() * 0.5;
    const distance = 34 + Math.random() * 30;
    layer.append(h('span', { class: 'burst-bit', style: `--dx:${Math.cos(angle) * distance}px;--dy:${Math.sin(angle) * distance}px;--r:${Math.round(Math.random() * 90 - 45)}deg;animation-delay:${Math.random() * 60}ms` }, symbols[index % symbols.length]));
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 900);
}
export const heartPop = element => burst(element, { symbols: ['♥', '♥', '✦'], count: 9 });

/**
 * Hold to confirm: the button fills while held and acts only when full. Letting go early drains it back
 * from wherever it got to. Works with a finger, a mouse, and Space or Enter held down.
 */
export function holdToConfirm(button, onConfirm, { ms = 900, label = 'Hold to confirm' } = {}) {
  button.classList.add('hold-btn');
  button.setAttribute('aria-description', `${label}: press and hold`);
  let progress = 0;
  let frame = 0;
  let last = 0;
  let holding = false;
  let fired = false;
  let pointer = null;
  const step = now => {
    const dt = last ? now - last : 16;
    last = now;
    progress = Math.max(0, Math.min(1, progress + (holding ? dt / ms : -dt / 260)));
    button.style.setProperty('--hold', progress.toFixed(3));
    if (progress >= 1 && holding && !fired) { fired = true; holding = false; buzz(25); replay(button, 'is-popping'); onConfirm(); }
    if (progress > 0 || holding) frame = requestAnimationFrame(step); else { frame = 0; last = 0; }
  };
  const start = event => {
    if (event.type === 'keydown') { if (event.repeat || (event.key !== ' ' && event.key !== 'Enter')) return; event.preventDefault(); }
    if (event.type === 'pointerdown') {
      if (event.button > 0) return;
      pointer = event.pointerId;
      try { button.setPointerCapture(event.pointerId); } catch { /* synthetic pointer */ }
    } else pointer = null;
    holding = true; fired = false;
    cancelAnimationFrame(frame); last = 0; frame = requestAnimationFrame(step);
  };
  // Only the finger (or key) that started the hold can end it; a stray leave from an earlier tap can't.
  const stop = event => { if (!holding || (event?.pointerId !== undefined && pointer !== null && event.pointerId !== pointer)) return; holding = false; cancelAnimationFrame(frame); last = 0; frame = requestAnimationFrame(step); };
  button.addEventListener('pointerdown', start);
  button.addEventListener('keydown', start);
  ['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur'].forEach(type => button.addEventListener(type, stop));
  // A plain tap explains instead of doing nothing.
  button.addEventListener('click', event => { event.preventDefault(); if (!fired && progress < 0.2) tip(button, `${label}: press and hold`); });
  button.addEventListener('contextmenu', event => event.preventDefault());
  return button;
}

/**
 * Slide to confirm, in a small dialog. Resolves true only when the knob reaches the end; letting go
 * early springs it back. The slider is a real range input, so keyboards and screen readers can use it.
 */
export function slideToConfirm({ title, message, label = 'Slide to confirm' }) {
  return new Promise(resolve => {
    const range = h('input', { type: 'range', min: '0', max: '100', value: '0', class: 'slide-range', 'aria-label': label });
    const track = h('div', { class: 'slide-confirm' }, h('span', { class: 'slide-label', 'aria-hidden': 'true' }, label), range);
    const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'slide-title' }, h('h2', { id: 'slide-title' }, title), message ? h('p', {}, message) : null, track, h('div', { class: 'dialog-actions' }, cancel));
    let done = false;
    const finish = value => { if (done) return; done = true; dialog.close(); dialog.remove(); resolve(value); };
    const paint = () => track.style.setProperty('--slide', `${range.value}%`);
    range.addEventListener('input', () => { paint(); if (Number(range.value) >= 98) { buzz(25); range.value = '100'; paint(); setTimeout(() => finish(true), 160); } });
    const springBack = () => { if (Number(range.value) < 98) { track.classList.add('is-returning'); range.value = '0'; paint(); setTimeout(() => track.classList.remove('is-returning'), 260); } };
    range.addEventListener('pointerup', springBack);
    range.addEventListener('touchend', springBack);
    range.addEventListener('change', springBack);
    cancel.addEventListener('click', () => finish(false));
    dialog.addEventListener('cancel', () => finish(false));
    document.body.append(dialog);
    dialog.showModal();
    range.focus();
  });
}

/** A small bubble next to an element (used to say why a button is gray). */
export function tip(element, text) {
  document.querySelector('.why-tip')?.remove();
  const box = element.getBoundingClientRect();
  const bubble = h('div', { class: 'why-tip', role: 'status' }, text);
  document.body.append(bubble);
  const width = bubble.offsetWidth;
  bubble.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2))}px`;
  bubble.style.top = `${Math.max(8, box.top - bubble.offsetHeight - 10)}px`;
  setTimeout(() => bubble.remove(), 2600);
}

/** A button that is gray but still says why when tapped (aria-disabled instead of disabled). */
export function disableWithReason(button, why) {
  if (why) { button.setAttribute('aria-disabled', 'true'); button.dataset.why = why; }
  else { button.removeAttribute('aria-disabled'); delete button.dataset.why; }
}

/** Grows to screen: the button morphs into the panel it opens (a same-page view transition). */
export function growInto(button, target, change) {
  if (!document.startViewTransition || reduced() || !button || !target) { change(); return; }
  button.style.viewTransitionName = 'grow-source';
  const transition = document.startViewTransition(() => {
    button.style.viewTransitionName = '';
    change();
    target.style.viewTransitionName = 'grow-source';
  });
  // A cancelled transition (the screen rotated, say) is fine: the change has still happened.
  [transition.ready, transition.updateCallbackDone].forEach(promise => promise.catch(() => {}));
  transition.finished.catch(() => {}).finally(() => { target.style.viewTransitionName = ''; });
}

/**
 * Swipe-to-action on list rows: swipe right or left past a threshold to run that side's action.
 * The row follows the finger and shows the action's label underneath.
 */
export function swipeActions(row, { right, left }) {
  if (!row || row.dataset.swipe) return;
  row.dataset.swipe = 'true';
  row.classList.add('swipe-row');
  let start = null;
  const reveal = h('span', { class: 'swipe-reveal', 'aria-hidden': 'true' });
  row.prepend(reveal);
  row.addEventListener('touchstart', event => {
    if (event.touches.length !== 1 || event.target.closest('input,textarea,select,details[open],button,a')) { start = null; return; }
    start = { x: event.touches[0].clientX, y: event.touches[0].clientY, dx: 0, active: false };
  }, { passive: true });
  row.addEventListener('touchmove', event => {
    if (!start) return;
    const dx = event.touches[0].clientX - start.x;
    const dy = event.touches[0].clientY - start.y;
    if (!start.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start = null; return; }
      if (Math.abs(dx) < 12) return;
      start.active = true;
      row.dataset.swiping = 'true';
    }
    const side = dx > 0 ? right : left;
    if (!side) return;
    start.dx = dx;
    const pull = Math.sign(dx) * Math.min(Math.abs(dx), 140);
    row.style.setProperty('--swipe', `${pull}px`);
    reveal.textContent = side.label;
    reveal.dataset.side = dx > 0 ? 'right' : 'left';
    reveal.dataset.ready = String(Math.abs(dx) > 90);
  }, { passive: true });
  const end = () => {
    if (!start?.active) { start = null; return; }
    const { dx } = start;
    start = null;
    delete row.dataset.swiping;
    row.style.setProperty('--swipe', '0px');
    const side = dx > 0 ? right : left;
    if (side && Math.abs(dx) > 90) { buzz(15); side.run(); }
  };
  row.addEventListener('touchend', end);
  row.addEventListener('touchcancel', end);
}

/**
 * Selection-aware floating toolbar for a textarea: select text and Bold / Italic / Heading / List /
 * Flashcard appear above it. The formatting is Markdown, which the note preview already reads.
 */
export function selectionToolbar(textarea, onChange = () => {}) {
  if (!textarea || textarea.dataset.toolbar) return;
  textarea.dataset.toolbar = 'true';
  const wrap = (before, after = before) => () => {
    const { selectionStart: start, selectionEnd: end, value } = textarea;
    textarea.setRangeText(`${before}${value.slice(start, end)}${after}`, start, end, 'select');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    onChange();
  };
  const linePrefix = prefix => () => {
    const { selectionStart: start, selectionEnd: end, value } = textarea;
    const from = value.lastIndexOf('\n', start - 1) + 1;
    const block = value.slice(from, end).split('\n').map(line => (line.startsWith(prefix) ? line.slice(prefix.length) : prefix + line)).join('\n');
    textarea.setRangeText(block, from, end, 'select');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    onChange();
  };
  const actions = [['B', 'Bold', wrap('**')], ['I', 'Italic', wrap('*')], ['H', 'Heading', linePrefix('## ')], ['•', 'Bullet list', linePrefix('- ')], ['::', 'Make a flashcard (selected text is the front)', wrap('', ' :: ')]];
  const bar = h('div', { class: 'select-toolbar', role: 'toolbar', 'aria-label': 'Format selected text', hidden: '' },
    actions.map(([text, name, run]) => { const button = h('button', { type: 'button', 'aria-label': name, title: name }, text); button.addEventListener('pointerdown', event => event.preventDefault()); button.addEventListener('click', run); return button; }));
  textarea.insertAdjacentElement('beforebegin', bar);
  const update = () => {
    const selected = document.activeElement === textarea && textarea.selectionEnd > textarea.selectionStart;
    bar.hidden = !selected;
  };
  ['select', 'keyup', 'pointerup', 'focus', 'blur', 'input'].forEach(type => textarea.addEventListener(type, () => requestAnimationFrame(update)));
  document.addEventListener('selectionchange', () => { if (document.activeElement === textarea) update(); });
}

/** Chunking for codes: "K7Q2MX" reads as "K7Q 2MX". */
export const chunkCode = code => String(code || '').replace(/\s+/g, '').replace(/(.{3})(?=.)/g, '$1 ');

/** Animated number change: count from the old value to the new one, and flash so the change is seen. */
export function animateChange(element) {
  if (!element) return;
  replay(element, 'is-changed');
}

/** Rolls a whole number from its old value to the new one. The text itself is already the new number; only what you see rolls. */
export function rollNumber(element, from, to) {
  if (reduced() || !/^\d{1,6}$/.test(String(from).trim()) || !/^\d{1,6}$/.test(String(to).trim())) return;
  element.classList.add('is-rolling');
  const roll = element.animate([{ '--roll': Number(from) }, { '--roll': Number(to) }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
  element.rolling?.cancel();
  element.rolling = roll;
  const done = () => { if (element.rolling === roll) { element.classList.remove('is-rolling'); element.rolling = null; } };
  roll.finished.then(done, done);
}

/** Forward comes in from the right, back from the left (the other way round in right-to-left languages). */
export function slideIn(element, direction) {
  if (!element || !direction || reduced()) return;
  const side = Math.sign(direction) * (getComputedStyle(element).direction === 'rtl' ? -1 : 1);
  element.sliding?.cancel(); // a second tap starts over at once
  element.sliding = element.animate([{ transform: `translateX(${side * 28}px)`, opacity: 0.25 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

// Lists whose rows glide to their new place when something is sorted, filtered, moved, removed or put back.
const MOVING = '#focus-task-list, #note-list, #habit-list, #routine-exercises, #journal-list, #prayer-request-list, #cardio-list, #goalList';
// Rows of choices where one highlight slides to the one you pick.
const CHOICES = '.segmented-pills, .segmented, :has(> .nb-chip)';
const PICKED = ':scope > [aria-pressed=true], :scope > [aria-checked=true], :scope > label:has(input:checked)';

/** Where every row of a list is right now, also halfway through a move, so a second tap carries on from there. */
function placesOf(list) {
  const top = list.getBoundingClientRect();
  const seen = new Map();
  const places = new Map();
  for (const row of [...list.children].slice(0, 60)) {
    const name = row.dataset.id || (row.querySelector('strong, h3, h4, label, .task-title') || row).textContent.trim().slice(0, 80);
    const count = (seen.get(name) || 0) + 1;
    seen.set(name, count);
    const box = row.getBoundingClientRect();
    places.set(`${name}#${count}`, { row, x: box.left - top.left, y: box.top - top.top });
  }
  return { places, height: top.height, rows: list.children.length };
}

function initMoves() {
  const before = new Map();
  let forget = 0;
  const ease = { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' };
  const observer = new MutationObserver(records => {
    for (const list of new Set(records.map(record => record.target))) {
      const old = before.get(list);
      if (!old || !list.isConnected) continue;
      const now = placesOf(list);
      before.set(list, now);
      if (![...now.places.keys()].some(key => old.places.has(key))) continue;
      now.places.forEach(({ row, x, y }, key) => {
        const was = old.places.get(key);
        if (!was) { row.animate([{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], ease); return; }
        const [dx, dy] = [was.x - x, was.y - y];
        if (Math.abs(dx) + Math.abs(dy) > 1) row.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], ease);
      });
      // One thing taken out or put back: its space closes or opens, so what's below moves along too.
      if (Math.abs(now.rows - old.rows) === 1 && Math.abs(now.height - old.height) > 1) list.animate([{ height: `${old.height}px`, overflow: 'clip' }, { height: `${now.height}px`, overflow: 'clip' }], ease);
    }
  });
  // A fold unfolds smoothly from the first tap on it (css: details[data-tapped]).
  addEventListener('click', event => { const fold = event.target.closest?.('summary')?.parentElement; if (fold) { fold.dataset.tapped = ''; void fold.offsetHeight; } }, { capture: true });
  const look = event => {
    if (reduced()) return;
    observer.disconnect(); before.clear(); clearTimeout(forget);
    document.querySelectorAll(MOVING).forEach(list => { if (!list.children.length || !list.checkVisibility?.()) return; before.set(list, placesOf(list)); observer.observe(list, { childList: true }); });
    forget = setTimeout(() => { observer.disconnect(); before.clear(); }, 900);
    if (event.type === 'click') slideChoice(event.target.closest?.(CHOICES));
  };
  // Before the page's own code answers, so this is how things were.
  ['click', 'input', 'drop'].forEach(type => addEventListener(type, look, { capture: true }));
}

function slideChoice(row) {
  if (!row || row.dataset.glide) return;
  const box = () => row.getBoundingClientRect();
  const flying = row.querySelector(':scope > .choice-pill');
  const from = (flying || row.querySelector(PICKED))?.getBoundingClientRect();
  if (!from) return;
  const start = box();
  requestAnimationFrame(() => {
    const picked = row.querySelector(PICKED);
    if (!picked || !row.isConnected) return;
    const to = picked.getBoundingClientRect();
    const end = box();
    const [x, y] = [to.left - end.left + row.scrollLeft - row.clientLeft, to.top - end.top - row.clientTop];
    const [dx, dy] = [from.left - start.left - (to.left - end.left), from.top - start.top - (to.top - end.top)];
    row.querySelector(':scope > .choice-pill')?.remove();
    if (Math.abs(dx) + Math.abs(dy) < 1) { row.classList.remove('is-sliding'); return; }
    const pill = h('span', { class: 'choice-pill', 'aria-hidden': 'true', style: `left:${x}px;top:${y}px;width:${to.width}px;height:${to.height}px;border-radius:${getComputedStyle(picked).borderRadius}` });
    row.classList.add('is-sliding');
    row.append(pill);
    const move = pill.animate([{ transform: `translate(${dx}px, ${dy}px)`, width: `${from.width}px` }, { transform: 'none', width: `${to.width}px` }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
    move.finished.catch(() => {}).then(() => { if (!pill.isConnected) return; pill.remove(); row.classList.remove('is-sliding'); });
  });
}

// Charts draw themselves the first time you scroll to them: bars grow, lines run from left to right. Never again when
// their numbers are drawn anew, and the numbers themselves are there from the start.
const CHARTS = '.chart-plot, .week-bars, .momentum-line';
const drawn = new Set();
const seenCharts = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
  if (!isIntersecting) return;
  seenCharts.unobserve(target);
  const name = chartName(target);
  if (drawn.has(name) || reduced()) return;
  drawn.add(name);
  const ease = { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' };
  target.querySelectorAll('.chart-bar, .week-bar').forEach((bar, index) => bar.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { ...ease, delay: Math.min(index, 12) * 35 }));
  target.querySelectorAll('.chart-line, .momentum-trace').forEach(line => { const length = line.getTotalLength(); line.animate([{ strokeDasharray: `${length}`, strokeDashoffset: `${length}` }, { strokeDasharray: `${length}`, strokeDashoffset: '0' }], { ...ease, duration: 800 }); });
  target.querySelectorAll('.chart-dot, .momentum-dot').forEach((dot, index, all) => dot.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 700 * (index + 1) / all.length, fill: 'backwards' }));
}), { threshold: 0.25 }) : null;
const chartName = chart => `${chart.closest('[id]')?.id || ''} ${chart.className?.baseVal ?? chart.className}`;
const watchCharts = () => { if (seenCharts && document.documentElement.dataset.ready === 'true') document.querySelectorAll(CHARTS).forEach(chart => { if (!drawn.has(chartName(chart))) seenCharts.observe(chart); }); };

const withMouse = () => matchMedia('(hover: hover) and (pointer: fine)').matches;

/** The main button on Today leans toward the mouse, 6 px at most. Never on a phone. */
function initMagnet() {
  if (!document.querySelector('.today-card') || !withMouse()) return;
  const REACH = 60; const MOST = 6;
  let at = [0, 0];
  let button = null;
  addEventListener('pointermove', event => {
    // The first one still to do is the gold one. The list is drawn again as you tick things off.
    const main = document.querySelector('.today-card .today-go:not(.quiet)');
    if (main !== button) { if (button) button.style.translate = ''; button = main; at = [0, 0]; }
    if (!button) return;
    const box = button.getBoundingClientRect();
    const [x, y] = [box.left - at[0] + box.width / 2, box.top - at[1] + box.height / 2];
    const [dx, dy] = [event.clientX - x, event.clientY - y];
    const near = !reduced() && event.pointerType === 'mouse' && Math.abs(dx) < box.width / 2 + REACH && Math.abs(dy) < box.height / 2 + REACH;
    const far = Math.hypot(dx, dy) || 1;
    const pull = near ? Math.min(MOST, far * 0.12) : 0;
    const next = [Math.round(dx / far * pull * 10) / 10, Math.round(dy / far * pull * 10) / 10];
    if (next[0] === at[0] && next[1] === at[1]) return;
    at = next;
    button.style.translate = pull ? `${at[0]}px ${at[1]}px` : '';
  }, { passive: true });
}

/** A soft gold glow follows the mouse over the Today card, in dark mode only (css). Never on a phone. */
function initSpotlight(card) {
  if (!card || !withMouse()) return;
  const light = h('span', { class: 'spotlight', 'aria-hidden': 'true' });
  card.append(light);
  card.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || reduced()) return;
    const box = card.getBoundingClientRect();
    light.style.setProperty('--mx', `${Math.round(event.clientX - box.left)}px`);
    light.style.setProperty('--my', `${Math.round(event.clientY - box.top)}px`);
  }, { passive: true });
}

let started = false;
let lastTap = null;

/**
 * Animated theme switching: run `apply` (which changes data-mode / data-theme) inside a view transition
 * that reveals the new look in a circle from the last tap. Without support, or with reduced motion, it just applies.
 */
export function revealTheme(apply) {
  if (!document.startViewTransition || reduced() || !lastTap) { apply(); return; }
  const root = document.documentElement;
  const { x, y } = lastTap;
  root.style.setProperty('--reveal-x', `${x}px`);
  root.style.setProperty('--reveal-y', `${y}px`);
  root.style.setProperty('--reveal-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
  root.classList.add('theme-reveal');
  const transition = document.startViewTransition(apply);
  [transition.ready, transition.updateCallbackDone].forEach(promise => promise.catch(() => {}));
  transition.finished.catch(() => {}).finally(() => root.classList.remove('theme-reveal'));
}

/** Plus menu: a + that turns into × and fans out quick-add options above it. */
export function plusMenu(options) {
  const fab = h('button', { type: 'button', class: 'plus-fab', 'aria-expanded': 'false', 'aria-controls': 'plus-options', 'aria-label': 'Quick add' }, h('span', { 'aria-hidden': 'true' }, '+'));
  const list = h('ul', { class: 'plus-options', id: 'plus-options' }, options.map(([label, href], index) => h('li', {}, h('a', { href, style: `--i:${index};--n:${options.length}` }, label))));
  const menu = h('div', { class: 'plus-menu' }, list, fab);
  const set = open => { menu.dataset.open = String(open); fab.setAttribute('aria-expanded', String(open)); fab.setAttribute('aria-label', open ? 'Close quick add' : 'Quick add'); };
  fab.addEventListener('click', () => { set(menu.dataset.open !== 'true'); if (menu.dataset.open === 'true') list.querySelector('a')?.focus({ preventScroll: true }); });
  list.addEventListener('click', event => { if (event.target.closest('a')) set(false); });
  document.addEventListener('pointerdown', event => { if (menu.dataset.open === 'true' && !menu.contains(event.target)) set(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && menu.dataset.open === 'true') { set(false); fab.focus(); } });
  document.body.append(menu);
  return menu;
}
export function initInteractions() {
  if (started) return;
  started = true;

  // Opening a link to a spot on a page (like start.html#guide) lands there, and stays there while the page
  // fills in above it, until things settle or you touch, scroll or type.
  if (location.hash.length > 1) {
    const hold = () => { try { const spot = document.querySelector(decodeURIComponent(location.hash)); if (spot?.getClientRects().length) spot.scrollIntoView({ behavior: 'instant', block: 'start' }); } catch { /* not a valid selector */ } };
    const watcher = new ResizeObserver(() => requestAnimationFrame(hold));
    const touches = ['pointerdown', 'touchstart', 'wheel', 'keydown'];
    const stop = () => { watcher.disconnect(); touches.forEach(type => removeEventListener(type, stop)); };
    touches.forEach(type => addEventListener(type, stop, { passive: true }));
    watcher.observe(document.body);
    if (document.readyState === 'complete') requestAnimationFrame(hold); else addEventListener('load', () => requestAnimationFrame(hold), { once: true });
    setTimeout(stop, 2500);
  }

  // Shake on error: a form field the browser marks invalid shakes when submit is tried.
  document.addEventListener('invalid', event => shake(event.target), true);

  // Disabled buttons that say why.
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[aria-disabled="true"][data-why]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    tip(button, button.dataset.why);
    shake(button);
  }, true);

  // Real-time input feedback / inline validation: a counter on long text fields as you near the limit,
  // and email and required fields checked as you type once you've left them the first time.
  const counterFor = field => {
    let counter = field.nextElementSibling?.classList?.contains('char-count') ? field.nextElementSibling : null;
    if (!counter) { counter = h('small', { class: 'char-count', 'aria-live': 'polite' }); field.after(counter); }
    return counter;
  };
  const check = field => {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.type === 'search' || field.type === 'password') return;
    const max = Number(field.getAttribute('maxlength')) || 0;
    if (max >= 60 && field.closest('form')) {
      const used = field.value.length;
      const counter = counterFor(field);
      counter.textContent = used >= max * 0.7 ? `${used} / ${max}` : '';
      counter.dataset.near = String(used >= max * 0.9);
    }
    if (field.dataset.touched && (field.type === 'email' || field.required)) {
      const valid = field.checkValidity();
      if (valid) field.removeAttribute('aria-invalid'); else field.setAttribute('aria-invalid', 'true');
      field.dataset.valid = String(valid && field.value.length > 0);
    }
  };
  document.addEventListener('input', event => check(event.target));
  document.addEventListener('focusout', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement) || !(field.type === 'email' || field.required) || !field.value) return;
    field.dataset.touched = 'true';
    check(field);
  });

  // Skeleton → content: whatever replaces a skeleton fades and rises in.
  new MutationObserver(records => {
    for (const record of records) {
      // Before the page is shown (js/vt.js) there's nothing to see change.
      if (document.documentElement.classList.contains('opening') || ![...record.removedNodes].some(node => node.classList?.contains('skeleton'))) continue;
      [...record.addedNodes].forEach(node => { if (node.nodeType === 1) replay(node, 'content-in'); });
    }
  }).observe(document.body, { childList: true, subtree: true });

  // Change blindness: header stats (level, XP, streak…) flash when their number changes.
  const seen = new WeakMap();
  const watch = () => document.querySelectorAll('[data-stat], .focus-stat strong').forEach(element => {
    const value = element.textContent;
    // Not while the page is still opening: a number that hasn't changed doesn't move.
    if (seen.has(element) && seen.get(element) !== value && document.documentElement.dataset.ready === 'true') { animateChange(element); rollNumber(element, seen.get(element), value); }
    seen.set(element, value);
  });
  watch();
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; watch(); watchCharts(); }); } }).observe(document.body, { subtree: true, characterData: true, childList: true });

  // Pages can finish without another change: look once more when this one is ready.
  if (document.documentElement.dataset.ready === 'true') watchCharts(); else addEventListener('alterity-ready', () => setTimeout(watchCharts, 0), { once: true });
  // The tick draws itself when you tick a box, not when a page opens with it ticked.
  document.addEventListener('change', event => { if (event.target.matches?.('input[type=checkbox]:not(.switch)') && event.target.checked) replay(event.target, 'just-ticked'); });
  initMoves();
  initMagnet();
  initSpotlight(document.querySelector('.today-card'));

  // Remember where the last tap was, so a theme change can spread out from that spot.
  addEventListener('pointerdown', event => { lastTap = { x: event.clientX, y: event.clientY }; }, { capture: true, passive: true });
}

/**
 * A sliding pill behind a row of tabs or links. Drag your finger along the row and the pill follows,
 * with a tick for each new item; let go and the item under your finger opens. `active()` says which
 * item is current (it is re-read whenever `place()` is called, e.g. after a tab change or scroll-spy).
 */
export function glide(row, { items: selector, active, onPick }) {
  if (!row || row.dataset.glide) return null;
  row.dataset.glide = 'on';
  row.classList.add('glide');
  const pill = h('span', { class: 'glide-pill', 'aria-hidden': 'true' });
  row.prepend(pill);
  const items = () => [...row.querySelectorAll(selector)];
  const moveTo = (item, instant = false) => {
    if (!item) { pill.style.opacity = '0'; return; }
    if (instant) pill.style.transition = 'none';
    pill.style.opacity = '1';
    pill.style.width = `${item.offsetWidth}px`;
    pill.style.height = `${item.offsetHeight}px`;
    pill.style.transform = `translate(${item.offsetLeft}px, ${item.offsetTop}px)`;
    if (instant) { pill.getBoundingClientRect(); pill.style.transition = ''; }
  };
  let first = true;
  const place = () => { moveTo(active(), first); first = false; };
  let drag = null;
  let swallowUntil = 0;
  let picking = false;
  row.addEventListener('click', event => { if (!picking && Date.now() < swallowUntil) { event.preventDefault(); event.stopPropagation(); } }, { capture: true });
  const itemAt = x => items().find(item => { const box = item.getBoundingClientRect(); return x >= box.left && x <= box.right; });
  row.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, over: itemAt(event.clientX), moved: false };
  });
  row.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.abs(event.clientY - drag.y) > 14) { drag = null; return; }
      if (Math.abs(event.clientX - drag.x) < 8) return;
      drag.moved = true;
      row.dataset.dragging = 'true';
      try { row.setPointerCapture(event.pointerId); } catch { /* already released */ }
    }
    const over = itemAt(event.clientX);
    if (over && over !== drag.over) { drag.over = over; tick(); over.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); }
    const box = row.getBoundingClientRect();
    const target = drag.over;
    if (!target) return;
    // Follow the finger, but stay attached to the item under it (a little rubber band, like iOS).
    const centre = target.offsetLeft + target.offsetWidth / 2;
    const finger = event.clientX - box.left + row.scrollLeft;
    const pull = Math.max(-18, Math.min(18, (finger - centre) * 0.35));
    pill.style.width = `${target.offsetWidth}px`;
    pill.style.transform = `translate(${target.offsetLeft + pull}px, ${target.offsetTop}px)`;
  });
  const end = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { moved, over } = drag;
    drag = null;
    delete row.dataset.dragging;
    if (moved && over) {
      event.preventDefault();
      // Swallow the stray click the browser may send after the drag, then open the item once.
      swallowUntil = Date.now() + 350;
      picking = true;
      try { (onPick || (item => item.click()))(over); } finally { picking = false; }
      requestAnimationFrame(place);
    } else if (moved) place();
  };
  row.addEventListener('pointerup', end);
  row.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.id) { drag = null; delete row.dataset.dragging; place(); } });
  row.addEventListener('click', event => { const item = event.target.closest(selector); if (item && row.contains(item)) { moveTo(item); tick(); } });
  new ResizeObserver(() => moveTo(active(), true)).observe(row);
  addEventListener('resize', () => moveTo(active(), true));
  requestAnimationFrame(place);
  return { place };
}
