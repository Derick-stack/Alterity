// The saved data changed behind this page's back: on another device, or in another tab. Most pages draw themselves
// once, so the page is loaded again to show it, unless that would interrupt something; then a message offers it.
import { $$, loadAgain, toast } from './ui.js';

let typedAt = 0;
globalThis.document?.addEventListener?.('input', () => { typedAt = Date.now(); }, true);

/** True while loading the page again would interrupt something: typing, a dialog, a video, a running timer or workout, a card or answer from Meridian (not a card from an earlier visit: it survives). */
export function pageBusy(doc = document) {
  const active = doc.activeElement;
  if (active && (active.matches?.('input, textarea, select, [contenteditable="true"]'))) return true;
  if (Date.now() - typedAt < 30_000) return true;
  return Boolean(doc.querySelector('dialog[open], iframe, #timer-card[data-running], #active-workout:not([hidden]), [data-proposal="pending"]:not([data-revived]) [data-confirm], .ai-typing-indicator, .is-live, audio.is-playing'));
}

const LOADED = 'alterity-shown-fresh';
let waiting = 0;
/** Shows the new data: right away when nothing is going on, otherwise with a Refresh button. */
export function showFresh(message = 'Updated with changes from your other device.') {
  if (document.body.dataset.page === 'loginPage') return; // it moves on by itself
  // A message is on screen (“That is your own invite link.”): it's read first, for 15 seconds at most.
  if (!pageBusy() && waiting < 15 && document.querySelector('.toast')) { if (!waiting) { const look = () => { waiting += 1; if (waiting < 15 && document.querySelector('.toast')) { setTimeout(look, 1000); return; } showFresh(message); waiting = 0; }; waiting = 1; setTimeout(look, 1000); } return; }
  // Three times a minute at most: if something kept changing, the page would keep loading.
  let recent = [];
  try { recent = JSON.parse(sessionStorage.getItem(LOADED) || '[]').filter(at => Date.now() - at < 60_000); } catch { /* none */ }
  if (!pageBusy() && recent.length < 3) { sessionStorage.setItem(LOADED, JSON.stringify([...recent, Date.now()])); loadAgain(); return; }
  if ($$('.toast-text').some(item => item.textContent === message)) return;
  toast(message, { actionLabel: 'Refresh', duration: 8000, onAction: loadAgain });
}
