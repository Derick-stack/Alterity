// Shared by partners, groups and shared prayer requests: the signed-in account (if any) and the
// day's Daily Three score that partners and groups read. Guests never load the account library.
import { mayHaveSession, supabaseConfigured } from './config.js';
import { getDayKey, getState } from './store.js';
import { isDone } from './daily-three.js';
import { hasBadWords } from './clean-words.js';

let ready = null;
/** Resolves to { client, user } when signed in, otherwise null. */
export function socialSession() {
  if (!supabaseConfigured || !mayHaveSession()) return Promise.resolve(null);
  ready ||= import('./auth.js').then(async auth => {
    const { data: { session } } = await auth.supabase.auth.getSession();
    return session?.user ? { client: auth.supabase, user: session.user } : null;
  }).catch(() => null);
  return ready;
}

export function displayName(user) {
  const name = (getState().name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '').trim().slice(0, 40);
  return hasBadWords(name) ? '' : name; // Others see “Someone” instead.
}

let lastPublished = '';
export const resetPublished = () => { lastPublished = ''; };
/** Saves today's score (like 2/3 and which areas) once per change. Returns true when something was written. */
export async function publishStatus(client, user) {
  if (!client || !user) return false;
  const state = getState();
  const day = getDayKey();
  const areas = state.dailyPicks.filter(area => isDone(area, state, day));
  const signature = `${user.id}|${day}|${areas.join(',')}`;
  if (signature === lastPublished) return false;
  const { error } = await client.from('daily_status').upsert({ user_id: user.id, day, done_count: areas.length, done_areas: areas, updated_at: new Date().toISOString() }, { onConflict: 'user_id,day' });
  if (error) return false;
  lastPublished = signature;
  return true;
}

/** Our own copy-link window: Windows' system share sheet can open as a blank black box. */
export function showLinkDialog({ title, intro, href, note, shareText, h }) {
  const input = h('input', { type: 'text', readonly: '', value: href, id: 'share-link', class: 'partner-link' });
  const copy = h('button', { type: 'button' }, 'Copy link');
  const phone = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches && !/Windows/i.test(navigator.userAgent);
  const share = phone ? h('button', { type: 'button', class: 'ghost' }, 'Share…') : null;
  const close = h('button', { type: 'button', class: 'ghost' }, 'Done');
  const status = h('p', { class: 'field-note', 'aria-live': 'polite' }, note);
  const dialog = h('dialog', { class: 'dialog invite-dialog', 'aria-labelledby': 'share-title' },
    h('h2', { id: 'share-title' }, title), h('p', {}, intro),
    h('label', { for: 'share-link' }, 'Link'), input, status,
    h('div', { class: 'dialog-actions' }, ...[close, share, copy].filter(Boolean)));
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(href); status.textContent = 'Copied. Paste it in a text or group chat.'; copy.textContent = '✓ Copied'; copy.dataset.copied = 'true'; setTimeout(() => { copy.textContent = 'Copy link'; delete copy.dataset.copied; }, 1600); }
    catch { input.select(); status.textContent = 'Select the link above and copy it (Ctrl+C, or long-press on a phone).'; }
  });
  share?.addEventListener('click', async () => { try { await navigator.share({ title, text: shareText, url: href }); dialog.close(); } catch { /* cancelled */ } });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  input.select();
}

/** Sends a report to the app owner. Reports are write-only: nobody can read them through the app. */
export async function reportContent(session, { kind, target, groupId = null, label = '', snapshot = '' }) {
  const { h, confirmDialog, toast } = await import('./ui.js');
  if (!session?.client) { toast('Sign in to report.'); return false; }
  const reason = h('textarea', { id: 'report-reason', maxlength: '500', rows: '3', placeholder: 'What happened? (optional)' });
  const ok = await confirmDialog({ title: `Report ${label ? `“${label.slice(0, 40)}”` : 'this'}?`, message: 'This goes to the people who run Alterity, not to the person you report. If someone is in danger, tell a trusted adult or call your local emergency number now.', confirmLabel: 'Send report', danger: true,
    body: h('div', {}, h('label', { for: 'report-reason' }, 'Reason'), reason) });
  if (!ok) return false;
  const { error } = await session.client.from('content_reports').insert({ kind, target: String(target).slice(0, 80), group_id: groupId, reason: reason.value.trim().slice(0, 500), snapshot: String(snapshot).slice(0, 400) });
  if (error) { toast('Could not send the report. You can send up to 20 a day.'); return false; }
  toast('Report sent. Thank you.', { success: true });
  return true;
}

const BLOCK_KEY = 'alterity-blocked';
export function blockedPeople() {
  try { return new Set(JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]')); } catch { return new Set(); }
}
const keepBlocked = ids => localStorage.setItem(BLOCK_KEY, JSON.stringify([...ids].slice(-200)));

/** Your block list from your account, joined with this device's. Resolves to false when the account can't keep one. */
export async function loadBlocked(session) {
  const { data, error } = await session.client.from('blocked_people').select('blocked');
  if (error) return false;
  keepBlocked(new Set([...blockedPeople(), ...(data || []).map(row => row.blocked)]));
  return true;
}
/** Blocks someone here and in your account. Resolves to true when the account saved it (so it works both ways, everywhere). */
export async function blockPerson(session, userId) {
  keepBlocked(blockedPeople().add(userId));
  const { error } = await session.client.from('blocked_people').insert({ owner: session.user.id, blocked: userId });
  return !error || error.code === '23505';
}
export async function unblockEveryone(session) {
  const { error } = await session.client.from('blocked_people').delete().eq('owner', session.user.id);
  // An account without a block list has nothing to undo there; any other failure keeps the blocks as they are.
  if (error && !/blocked_people/.test(error.message || '')) return false;
  localStorage.removeItem(BLOCK_KEY);
  return true;
}
