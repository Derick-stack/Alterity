// Haptics you can feel, like a "like" in a social app: a light tick for small things, a firmer double tap when
// something is finished, a longer one when the whole day is done. Android browsers have navigator.vibrate.
// iPhone Safari doesn't, but since iOS 18 toggling an <input type="checkbox" switch> plays the system "tick",
// so a hidden one is flipped here. That only works inside a tap (not after a delay), so on an iPhone every
// kind is one tick, and things that finish on their own (a timer running out) can't be felt there. Apple may
// stop it in a future update, so it is always optional: nothing depends on it. Off in Settings › Appearance.
import { getState } from './store.js';
import { playCue } from './sounds.js';

let label = null;
let last = { at: 0, level: 0 };
const enabled = () => { try { return getState().appPrefs?.haptics !== false; } catch { return true; } };
const ios = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function iosTick() {
  if (!label) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.id = 'haptic-switch';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');
    label = document.createElement('label');
    label.htmlFor = input.id;
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);pointer-events:none;opacity:0';
    label.append(input);
    document.body.append(label);
  }
  label.click();
}

// One feel per moment: a tick and a "saved" message from the same tap are felt once, as the stronger of the two.
function feel(level, pattern) {
  if (!enabled()) return false;
  const now = Date.now();
  if (now - last.at < 350 && level <= last.level) return false;
  last = { at: now, level };
  if (navigator.vibrate) { try { navigator.vibrate(pattern); } catch { /* not allowed */ } return true; }
  if (ios()) iosTick();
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
