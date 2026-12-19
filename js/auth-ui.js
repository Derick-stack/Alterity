import { mayHaveSession, supabaseConfigured } from './config.js';
import { $, h, toast } from './ui.js';

let currentUser = null;
let client = null;
const syncingUsers = new Set();
const loadedUsers = new Set();

export async function initAuthHeader() {
  const bar = $('.bar');
  if (!bar) return;
  const area = h('div', { id: 'auth-controls', class: 'auth-controls', 'aria-live': 'polite' });
  bar.append(area);
  // Other modules (save toasts, Meridian) read this to say where data goes.
  const renderGuest = () => { delete document.documentElement.dataset.account; area.replaceChildren(h('a', { class: 'btn auth-link', href: 'login.html' }, 'Sign in / Sync')); };
  const renderSignedIn = user => {
    currentUser = user;
    document.documentElement.dataset.account = 'signed-in';
    const name = user.user_metadata?.display_name || user.email || 'Account';
    const initial = name.trim().charAt(0).toUpperCase() || 'A';
    const signout = h('button', { type: 'button', class: 'ghost auth-signout' }, 'Sign out');
    signout.addEventListener('click', async () => {
      const { error } = await client.auth.signOut();
      if (error) toast(error.message); else { currentUser = null; renderGuest(); void import('./sync.js').then(module => module.stopAutoSync()); toast('Signed out. Guest mode remains available.'); }
    });
    area.replaceChildren(h('a', { class: 'account-chip', href: 'account.html' }, h('span', { class: 'avatar-initial', 'aria-hidden': 'true' }, initial), h('span', {}, name)), signout);
  };
  renderGuest();
  if (!supabaseConfigured || !mayHaveSession()) return;
  try {
    const auth = await import('./auth.js');
    client = auth.supabase;
    const { data: { session } } = await client.auth.getSession();
    if (session?.user) { renderSignedIn(session.user); void migrateOrLoad(session.user); }
    client.auth.onAuthStateChange((event, nextSession) => {
      currentUser = nextSession?.user || null;
      if (currentUser) {
        renderSignedIn(currentUser);
        // Token refreshes and profile updates fire this too; only a real sign-in needs a full sync.
        if (event === 'SIGNED_IN') window.setTimeout(() => { void migrateOrLoad(currentUser); }, 0);
      }
      else { loadedUsers.clear(); renderGuest(); void import('./sync.js').then(module => module.stopAutoSync()); }
    });
  } catch {
    area.replaceChildren(h('a', { class: 'btn auth-link', href: 'login.html' }, 'Sign in / Sync'));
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
    if (result.reason === 'declined') {
      sessionStorage.setItem('lassitude-sync-declined', user.id);
      if (result.accountSwitch) await client?.auth.signOut();
      return;
    }
  } catch {
    toast('Cloud sync is unavailable. Your local guest data is unchanged.');
  } finally {
    syncingUsers.delete(user.id);
  }
}

export function getSignedInUser() {
  return currentUser;
}
