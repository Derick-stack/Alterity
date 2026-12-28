// Haptics you can feel, like a "like" in a social app: a light tick for small things, a firmer double tap when
// something is finished, a longer one when the whole day is done. Android browsers have navigator.vibrate.
// iPhone Safari has nothing a page can call: it only plays its own tick when your finger flips an
// <input type="checkbox" switch>, and since iOS 26 not when code flips it. So on an iPhone each button that
// should be felt carries data-haptic and gets a see-through label laid over it, wired to a hidden switch: your
// tap lands on the label, flips the switch (the tick) and still reaches the button. On an iPhone that's one
// tick for those taps, and nothing for things that finish on their own (a timer running out). Apple may
// change this again, so it is always optional: nothing depends on it. Off in Settings › Appearance.
import { getState } from './store.js';
import { playCue } from './sounds.js';

let last = { at: 0, level: 0 };
const enabled = () => { try { return getState().appPrefs?.haptics !== false; } catch { return true; } };
export const ios = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** iPhone: lay a see-through switch over a button, so tapping it plays Safari's own tick. */
export function armHaptic(host) {
  if (!host || host.querySelector(':scope > [data-haptic-label]')) return;
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  input.style.cssText = 'position:absolute;width:1px;height:1px;margin:0;visibility:hidden;pointer-events:none';
  // The switch's own click must not reach the button a second time.
  input.addEventListener('click', event => event.stopPropagation());
  const label = document.createElement('label');
  label.setAttribute('data-haptic-label', '');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText = 'position:absolute;inset:0;margin:0;padding:0;border-radius:inherit;touch-action:manipulation;-webkit-tap-highlight-color:transparent;cursor:inherit';
  // Haptics off, or the button off: the switch can't flip, so nothing is felt.
  const ready = () => { input.disabled = !enabled() || host.disabled; };
  label.addEventListener('touchstart', ready, { passive: true });
  label.addEventListener('pointerdown', ready);
  // A tap on a label inside a submit button no longer sends its form by itself, so it's sent here.
  label.addEventListener('click', () => { if (host.type === 'submit' && host.form && !host.disabled) host.form.requestSubmit(host); });
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  label.append(input);
  host.append(label);
}

let watching = false;
/** iPhone: arm every [data-haptic] button now and as pages draw new ones. */
export function watchHaptics(root = document.body) {
  if (watching || !ios() || !root || typeof MutationObserver !== 'function') return;
  watching = true;
  let queued = false;
  const arm = () => { queued = false; root.querySelectorAll('button[data-haptic]').forEach(armHaptic); };
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(arm); } }).observe(root, { childList: true, subtree: true });
  arm();
}

// One feel per moment: a tick and a "saved" message from the same tap are felt once, as the stronger of the two.
// Only Android can be made to vibrate from code; an iPhone feels the armed buttons above instead.
function feel(level, pattern) {
  if (!enabled() || !navigator.vibrate) return false;
  const now = Date.now();
  if (now - last.at < 350 && level <= last.level) return false;
  last = { at: now, level };
  try { navigator.vibrate(pattern); } catch { /* not allowed */ }
  return true;
}

/** A light tick: a check, a tab under your finger, a sheet settling. */
export function tick() { feel(1, 8); }
/** Something finished: a card confirmed, something saved, a set or a session done. */
export function success() {
  // Optional check-off sound (Settings › Appearance › App sounds).
  if (getState().appPrefs.checkSounds) playCue('success');
  feel(2, [12, 50, 20]);
}
/** The big one: all three done for the day, a workout finished. */
export function celebrate() { feel(3, [15, 60, 15, 60, 40]); }
/** Something went wrong or was refused. */
export function warn() { feel(2, [20, 40, 20, 40, 20]); }
