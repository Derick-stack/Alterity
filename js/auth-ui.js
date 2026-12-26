import { mayHaveSession, supabaseConfigured } from './config.js';
import { $, confirmDialog, h, toast } from './ui.js';
import { showFresh } from './fresh.js';
import { plainError } from './plain-errors.js';
import { getState } from './store.js';

let currentUser = null;
let showSync = null;
let client = null;
const syncingUsers = new Set();
const loadedUsers = new Set();

/**
 * "Sign out?", with the choice to take your data off this device, for a school or shared computer: without it, the
 * next person could open your journal in guest mode. Your data is sent to your account first; if that doesn't work,
 * nothing is removed. Resolves true once you're signed out (and still on this page).
 */
export async function askToSignOut(auth) {
  const shared = h('input', { type: 'checkbox', id: 'signout-shared' });
  const yes = await confirmDialog({
    title: 'Sign out?', message: 'Everything is saved in your account.', confirmLabel: 'Sign out',
    body: h('label', { class: 'check-row', for: 'signout-shared' }, shared, h('span', {}, 'This is a shared or school computer: also remove my journal, chats and everything else from it.'))
  });
  if (!yes) return false;
  const sync = await import('./sync.js');
  if (shared.checked) {
    toast('Saving everything to your account first…');
    const sent = await sync.syncNow().catch(error => ({ ok: false, message: error.message }));
    if (!sent.ok) { toast('Not everything has reached your account yet, so nothing was removed and you’re still signed in. Check your connection and try again.', { duration: 8000 }); return false; }
  }
  const { error } = await auth.auth.signOut();
  if (error) { toast(plainError(error)); return false; }
  sync.stopAutoSync();
  if (!shared.checked) return true;
  const [{ clearData }, { clearPersonal }] = await Promise.all([import('./store.js'), import('./device-data.js')]);
  clearData();
  clearPersonal();
  ['alterity-entry', 'alterity-lock', 'lassitude'].forEach(key => localStorage.removeItem(key));
  sessionStorage.clear();
  location.replace('login.html?left=1');
  return false;
}

export async function initAuthHeader() {
  const bar = $('.bar');
  if (!bar) return;
  const area = h('div', { id: 'auth-controls', class: 'auth-controls', 'aria-live': 'polite' });
  bar.append(area);
  // Other modules (save toasts, Meridian) read this to say where data goes.
  // notice: only once we know this device really is signed out (not while the session is still loading).
  // Quiet on purpose: signing in is optional, and the page's own next step is the gold one. The sign-in page itself needs no link to it.
  const signIn = () => (document.body.dataset.page === 'loginPage' ? [] : [h('a', { class: 'btn quiet auth-link', href: 'login.html' }, 'Sign in')]);
  const renderGuest = (notice = false) => { delete document.documentElement.dataset.account; showSync = null; area.replaceChildren(...signIn()); if (notice) { document.dispatchEvent(new CustomEvent('signed-out')); standaloneNotice(); } };
  document.addEventListener('sync-status', event => showSync?.(event.detail));
  const renderSignedIn = user => {
    currentUser = user;
    document.documentElement.dataset.account = 'signed-in';
    const name = user.user_metadata?.display_name || getState().name || user.email || 'Account';
    const initial = name.trim().charAt(0).toUpperCase() || 'A';
    const signout = h('button', { type: 'button', class: 'ghost auth-signout' }, 'Sign out');
    signout.addEventListener('click', async () => {
      if (await askToSignOut(client)) { currentUser = null; renderGuest(); toast('Signed out. Guest mode remains available.'); }
    });
    const dot = h('span', { class: 'sync-dot', 'data-sync': 'syncing', 'aria-hidden': 'true' });
    const said = h('span', { class: 'sr' }, '');
    const chip = h('a', { class: 'account-chip', href: 'account.html' }, h('span', { class: 'avatar-initial', 'aria-hidden': 'true' }, initial, dot), h('span', { class: 'account-name' }, name), said);
    const show = ({ state, at, message }) => {
      dot.dataset.sync = state;
      const text = state === 'ok' ? `Synced${at ? ` ${timeAgo(at)}` : ''}` : state === 'error' ? `Not synced: ${message || 'trying again'}` : state === 'syncing' ? 'Syncing…' : 'Not syncing';
      chip.title = text;
      said.textContent = `, ${text}`;
    };
    showSync = show;
    void import('./sync.js').then(module => showSync?.(module.syncStatus()));
    area.replaceChildren(chip, signout);
    document.querySelector('.standalone-signin')?.remove();
  };
  if (!supabaseConfigured || !mayHaveSession()) { renderGuest(supabaseConfigured); return; }
  // Probably signed in: your badge's empty place until we know, never "Sign in" to someone who already is.
  area.replaceChildren(h('a', { class: 'account-wait', href: 'account.html', 'aria-label': 'Your account' }, h('span', { class: 'avatar-initial', 'aria-hidden': 'true' })));
  try {
    const auth = await import('./auth.js');
    client = auth.supabase;
    const { data: { session } } = await client.auth.getSession();
    if (session?.user) { renderSignedIn(session.user); void migrateOrLoad(session.user); } else renderGuest(true);
    client.auth.onAuthStateChange((event, nextSession) => {
      currentUser = nextSession?.user || null;
      if (currentUser) {
        renderSignedIn(currentUser);
        // Token refreshes and profile updates fire this too; only a real sign-in needs a full sync.
        if (event === 'SIGNED_IN') window.setTimeout(() => { void migrateOrLoad(currentUser); }, 0);
      }
      else { loadedUsers.clear(); renderGuest(true); void import('./sync.js').then(module => module.stopAutoSync()); }
    });
  } catch {
    area.replaceChildren(...signIn());
  }
}

async function migrateOrLoad(user) {
  // Supabase also reports SIGNED_IN when a tab regains focus; sync once per page load, after which auto-sync takes over.
  if (syncingUsers.has(user.id) || loadedUsers.has(user.id)) return;
  if (sessionStorage.getItem('lassitude-sync-declined') === user.id) return;
  syncingUsers.add(user.id);
  try {
    const [{ syncOnSignIn }, { confirmDialog }] = await Promise.all([import('./sync.js'), import('./ui.js')]);
    const result = await syncOnSignIn(user, confirmDialog, toast);
    if (result.ok) loadedUsers.add(user.id);
    // Pages draw before the account has loaded: show what it brought, like an event added on your laptop.
    if (result.changed) showFresh();
    if (result.reason === 'declined') {
      sessionStorage.setItem('lassitude-sync-declined', user.id);
      // Never stay "signed in" while nothing syncs: a no means this device stays a guest.
      await client?.auth.signOut();
      toast('Signed out. This device stays a guest, and nothing was synced.');
      return;
    }
  } catch {
    toast('Cloud sync is unavailable. Your local guest data is unchanged.');
  } finally {
    syncingUsers.delete(user.id);
  }
}

/** "2 min ago" style. */
export function timeAgo(iso, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h ago`;
  return `${Math.round(seconds / 86400)} days ago`;
}

// On iPhone, a site added to the home screen gets its own storage, separate from Safari, so it starts
// signed out even when Safari is signed in. Say so, once per launch, until it's signed in or dismissed.
function standaloneNotice() {
  const standalone = navigator.standalone === true || matchMedia?.('(display-mode: standalone)').matches;
  if (!standalone || !supabaseConfigured || document.querySelector('.standalone-signin')) return;
  if (localStorage.getItem('alterity-standalone-notice') === 'dismissed' || location.pathname.endsWith('login.html')) return;
  const close = h('button', { type: 'button', class: 'x', 'aria-label': 'Dismiss' }, '×');
  const notice = h('aside', { class: 'card standalone-signin', role: 'note' },
    h('p', {}, h('strong', {}, 'This app is signed out. '), 'The home-screen app keeps its own data, separate from your browser, so sign in here once to sync with your other devices.'),
    h('div', { class: 'standalone-actions' }, h('a', { class: 'btn', href: 'login.html' }, 'Sign in'), close));
  close.addEventListener('click', () => { localStorage.setItem('alterity-standalone-notice', 'dismissed'); notice.remove(); });
  document.querySelector('main')?.prepend(notice);
}

export function getSignedInUser() {
  return currentUser;
}
