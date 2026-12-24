// App lock for shared computers: a PIN screen covers the app until the PIN is entered, once per
// browser tab, and again after 10 minutes away. It's a privacy screen, not encryption: someone who
// opens the browser's developer tools can still read the saved data, and the page says so.
// The PIN is kept on this device only (not synced or exported), salted and stretched.
const KEY = 'alterity-lock';
const SESSION = 'alterity-unlocked';
const AWAY_MS = 10 * 60_000;

const read = () => { try { const value = JSON.parse(localStorage.getItem(KEY) || 'null'); return value && /^[0-9a-f]{64}$/.test(value.hash) && /^[0-9a-f]{32}$/.test(value.salt) ? value : null; } catch { return null; } };
export const lockEnabled = () => Boolean(read());

async function derive(pin, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150_000, hash: 'SHA-256' }, material, 256);
  return [...new Uint8Array(bits)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
const randomHex = bytes => [...crypto.getRandomValues(new Uint8Array(bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');

export async function setLock(pin) {
  const salt = randomHex(16);
  localStorage.setItem(KEY, JSON.stringify({ salt, hash: await derive(pin, salt) }));
  sessionStorage.setItem(SESSION, String(Date.now()));
}
export async function checkPin(pin) {
  const lock = read();
  return Boolean(lock) && (await derive(pin, lock.salt)) === lock.hash;
}
export function removeLock() { localStorage.removeItem(KEY); sessionStorage.removeItem(SESSION); }
export function lockNow() { sessionStorage.removeItem(SESSION); showLock(); }

let screen = null;
function showLock() {
  if (screen || !lockEnabled()) return;
  document.documentElement.classList.add('app-locked');
  screen = document.createElement('div');
  screen.className = 'lock-screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-modal', 'true');
  screen.setAttribute('aria-labelledby', 'lock-title');
  screen.innerHTML = `<form class="lock-card"><img src="icons/icon.svg" alt="" width="56" height="56"><h1 id="lock-title">Alterity is locked</h1><p>Enter your PIN to open it on this computer.</p><label for="lock-pin">PIN</label><input id="lock-pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" required><p class="lock-error" role="alert"></p><button type="submit">Unlock</button><p class="field-note">Forgot it? Clearing this site’s data in the browser removes the lock and everything saved here, so back up first next time.</p></form>`;
  document.body.append(screen);
  [...document.body.children].forEach(child => { if (child !== screen) child.inert = true; });
  const input = screen.querySelector('input');
  let tries = 0;
  screen.querySelector('form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = screen.querySelector('button');
    button.disabled = true;
    const ok = /^\d{4,8}$/.test(input.value) && await checkPin(input.value);
    if (ok) { unlock(); return; }
    tries += 1;
    // Slows down guessing: each wrong try waits a little longer.
    screen.querySelector('.lock-error').textContent = 'That PIN isn’t right.';
    input.value = '';
    setTimeout(() => { button.disabled = false; input.focus(); }, tries < 3 ? 500 : Math.min(30, (tries - 2) * 5) * 1000);
  });
  setTimeout(() => input.focus(), 50);
}
function unlock() {
  sessionStorage.setItem(SESSION, String(Date.now()));
  [...document.body.children].forEach(child => { child.inert = false; });
  screen?.remove();
  screen = null;
  document.documentElement.classList.remove('app-locked');
}

/** Runs first on every page. */
export function mountLock() {
  if (!lockEnabled()) return;
  const last = Number(sessionStorage.getItem(SESSION) || 0);
  if (!last || Date.now() - last > AWAY_MS) { document.documentElement.classList.add('app-locked'); if (document.body) showLock(); else addEventListener('DOMContentLoaded', showLock, { once: true }); }
  // Away for 10 minutes (tab hidden) locks again; while you're using it, the clock keeps resetting.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (!screen) sessionStorage.setItem(SESSION, String(Date.now())); return; }
    const since = Number(sessionStorage.getItem(SESSION) || 0);
    if (lockEnabled() && (!since || Date.now() - since > AWAY_MS)) lockNow();
  });
}
