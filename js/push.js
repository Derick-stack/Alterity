// Web push reminders: they arrive even when Alterity is closed. Needs a signed-in account (the
// server stores where to send them), a service worker, and VAPID_PUBLIC_KEY in config.js.
// Without those, reminders fall back to the in-tab scheduler.
import { VAPID_PUBLIC_KEY, supabaseConfigured } from './config.js';

const PUSH_FLAG = 'alterity-push';
export const pushAvailable = () => Boolean(VAPID_PUBLIC_KEY) && supabaseConfigured && 'serviceWorker' in navigator && 'PushManager' in window;

function keyBytes(base64) {
  const padded = (base64 + '='.repeat((4 - base64.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

async function registration() {
  // ready never settles without a service worker (plain http), so give up after a few seconds.
  return Promise.race([navigator.serviceWorker.ready, new Promise(resolve => setTimeout(() => resolve(null), 4000))]);
}

/** Subscribes this browser and saves it to the account. Returns 'on', 'signed-out' or 'unavailable'. */
/**
 * daily: false signs this browser up only for calendar reminders (no daily nudge).
 */
export async function enablePush({ time, areas, daily = true }) {
  if (!pushAvailable()) return 'unavailable';
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return 'signed-out';
    const reg = await registration();
    if (!reg) return 'unavailable';
    const subscription = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
    const { endpoint, keys } = subscription.toJSON();
    const { error } = await supabase.from('push_subscriptions').upsert({
      user_id: session.user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth,
      reminder_time: time, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      areas: daily ? areas.join(',') : 'none', updated_at: new Date().toISOString()
    }, { onConflict: 'endpoint' });
    if (error) return 'unavailable';
    localStorage.setItem(PUSH_FLAG, '1');
    return 'on';
  } catch {
    return 'unavailable';
  }
}

/** Turned on a calendar reminder: make sure it can arrive with the app closed (no daily nudge added). */
export async function ensureEventPush() {
  if (localStorage.getItem(PUSH_FLAG) || !pushAvailable()) return localStorage.getItem(PUSH_FLAG) ? 'on' : 'unavailable';
  return enablePush({ time: '18:00', areas: [], daily: false });
}

export async function disablePush() {
  localStorage.removeItem(PUSH_FLAG);
  if (!pushAvailable()) return;
  try {
    const reg = await registration();
    const subscription = await reg?.pushManager.getSubscription();
    if (!subscription) return;
    const { supabase } = await import('./auth.js');
    await supabase.from('push_subscriptions').delete().eq('endpoint', subscription.endpoint);
    await subscription.unsubscribe();
  } catch { /* nothing to undo */ }
}

/**
 * Smart reminders: with push on, the app tells the server which of today's three areas are done
 * (only the area names and a count, nothing you wrote), so the evening reminder can skip a finished
 * day and name only what's left. Runs on every page while signed in.
 */
export async function keepPushStatus() {
  if (!localStorage.getItem(PUSH_FLAG) || !pushAvailable()) return;
  const [{ socialSession, publishStatus }, { subscribe }] = await Promise.all([import('./social.js'), import('./store.js')]);
  const session = await socialSession();
  if (!session) return;
  let timer = 0;
  const send = () => { clearTimeout(timer); timer = setTimeout(() => { void publishStatus(session.client, session.user); }, 3000); };
  send();
  subscribe(send);
}
