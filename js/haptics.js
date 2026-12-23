// Haptics you can feel. Android browsers have navigator.vibrate. iPhone Safari doesn't, but since iOS 18
// toggling an <input type="checkbox" switch> plays the system "tick", so a hidden one is flipped here.
// It only works inside a tap (not after a delay or while scrolling), and Apple may stop it in a future
// update, so it is always optional: nothing in the app depends on it. Turn it off in Settings › Appearance.
import { getState } from './store.js';
import { playCue } from './sounds.js';

let label = null;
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

/** A light tick: selection changes, a tab under your finger, a sheet settling. */
export function tick() {
  if (!enabled()) return;
  if (navigator.vibrate) { try { navigator.vibrate(8); } catch { /* not allowed */ } return; }
  if (ios()) iosTick();
}
/** Something finished: a habit done, a set completed, a timer ended. */
export function success() {
  // Optional check-off sound (Settings › Appearance › App sounds).
  if (getState().appPrefs.checkSounds) playCue('success');
  if (!enabled()) return;
  if (navigator.vibrate) { try { navigator.vibrate([10, 40, 18]); } catch { /* not allowed */ } return; }
  if (ios()) { iosTick(); setTimeout(iosTick, 90); }
}
/** Something went wrong or was refused. */
export function warn() {
  if (!enabled()) return;
  if (navigator.vibrate) { try { navigator.vibrate([20, 40, 20, 40, 20]); } catch { /* not allowed */ } return; }
  if (ios()) { iosTick(); setTimeout(iosTick, 80); setTimeout(iosTick, 160); }
}
