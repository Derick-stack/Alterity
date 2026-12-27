// Accountability partners: up to 3 people who see only each other's Daily Three score for the day,
// a shared streak and one-tap encouragements. Everything else in either account stays private;
// the database rules (supabase/schema.sql) enforce that, this file only shows it.
import { mayHaveSession, supabaseConfigured } from './config.js';
import { getDayKey, getState, socialLocked, subscribe } from './store.js';
import { doneCount } from './daily-three.js';
import { publishStatus, resetPublished } from './social.js';
import { $, h, confirmDialog, toast, skeleton } from './ui.js';
import { plainError } from './plain-errors.js';

export const INVITE_KEY = 'alterity-partner-invite';
export const MAX_PARTNERS = 3;
export const CHEERS = {
  pray: { emoji: '🙏', label: 'Praying for you', sent: 'is praying for you' },
  keep: { emoji: '💪', label: 'Keep going', sent: 'says keep going' },
  proud: { emoji: '🎉', label: 'Proud of you', sent: 'is proud of you' }
};
const HISTORY_DAYS = 60;
const REFRESH_MS = 2 * 60 * 1000;

const dayKeyOffset = (offset, from = new Date()) => { const date = new Date(from); date.setHours(12, 0, 0, 0); date.setDate(date.getDate() + offset); return getDayKey(date); };
const daysBetween = (fromKey, toKey) => Math.round((Date.parse(`${toKey}T12:00:00`) - Date.parse(`${fromKey}T12:00:00`)) / 864e5);

/** Consecutive full days (3/3 for both people), counting back from today, or from yesterday while today is still open. */
export function sharedStreak(myCountFor, partnerDays, today = new Date()) {
  const full = key => myCountFor(key) === 3 && partnerDays[key] === 3;
  let offset = full(dayKeyOffset(0, today)) ? 0 : -1;
  let streak = 0;
  while (streak < HISTORY_DAYS && full(dayKeyOffset(offset, today))) { streak += 1; offset -= 1; }
  return streak;
}

/** Days since the partner last checked anything off, or null when they never have (in the loaded history). */
export function daysSinceCheckIn(partnerDays, today = new Date()) {
  const days = Object.keys(partnerDays).filter(key => partnerDays[key] > 0).sort();
  if (!days.length) return null;
  return Math.max(0, daysBetween(days.at(-1), dayKeyOffset(0, today)));
}

/** Reads ?partner=CODE off the address, keeps it until the person can accept, and cleans the address bar. */
export function captureInvite(location = window.location) {
  const url = new URL(location.href);
  const code = url.searchParams.get('partner');
  if (!code) return localStorage.getItem(INVITE_KEY);
  const clean = code.replace(/[^a-f0-9]/gi, '').slice(0, 64);
  if (clean) localStorage.setItem(INVITE_KEY, clean);
  url.searchParams.delete('partner');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  return clean || localStorage.getItem(INVITE_KEY);
}

function displayName(user) {
  return (getState().name || user.user_metadata?.display_name || user.email?.split('@')[0] || '').trim().slice(0, 40);
}

export function mountPartners() {
  const card = $('#partners');
  if (!card) return;
  if (socialLocked()) {
    if (supabaseConfigured) { card.hidden = false; $('[data-partners-body]', card)?.replaceChildren(h('p', { class: 'field-note' }, 'Partners and groups are turned off in Settings › Family controls.')); }
    return;
  }
  const pendingCode = captureInvite();
  if (!supabaseConfigured) return;
  // Switched off in Settings → Sections, unless someone just opened an invite link.
  if (getState().hiddenSections.includes('partners') && !pendingCode) return;
  card.hidden = false;
  const body = $('[data-partners-body]', card);
  let client = null;
  let user = null;
  let data = { partners: [], status: {}, received: [], sent: new Set() };
  let publishTimer = 0;
  let loading = false;

  const myCountFor = key => doneCount(getState(), key);

  const spot = document.createComment('partners');
  card.before(spot);
  const backInPlace = () => { if (card.previousSibling !== spot) spot.after(card); };
  const renderGuest = () => {
    const invite = localStorage.getItem(INVITE_KEY);
    // Guests without an invite get one short line instead of a full card: it can't do anything until they sign in.
    card.classList.toggle('is-teaser', !invite);
    // Nothing to do here yet, so it waits under “More for today” (unless a link led here).
    if (!invite && location.hash !== '#partners') document.querySelector('#more-today')?.append(card); else backInPlace();
    body.replaceChildren(
      h('p', {}, invite ? 'Someone invited you to be their accountability partner. Sign in or create a free account to accept.' : 'Partners and groups: a friend or your youth group can see your Daily Three score, never your notes.'),
      h('a', { class: invite ? 'btn small' : 'link-btn', href: 'login.html' }, invite ? 'Sign in to accept' : 'Free account to start'));
  };

  const renderSignedIn = () => {
    backInPlace();
    card.classList.remove('is-teaser');
    const today = getDayKey();
    const rows = data.partners.map(partner => {
      const days = data.status[partner.id] || {};
      const count = days[today] || 0;
      const streak = sharedStreak(myCountFor, days);
      const since = daysSinceCheckIn(days);
      const initial = (partner.name || '?').charAt(0).toUpperCase();
      const dots = h('span', { class: 'partner-dots', 'aria-hidden': 'true' }, ...[0, 1, 2].map(index => h('i', { class: index < count ? 'on' : '' })));
      const cheers = h('div', { class: 'partner-cheers', role: 'group', 'aria-label': `Encourage ${partner.name || 'your partner'}` },
        ...Object.entries(CHEERS).map(([kind, info]) => {
          const sent = data.sent.has(`${partner.id}:${kind}`);
          const button = h('button', { type: 'button', class: 'ghost cheer', 'aria-pressed': String(sent), title: sent ? `Sent: ${info.label}` : info.label, 'aria-label': `${info.label}${sent ? ' (sent today)' : ''}`, ...(sent ? { disabled: '' } : {}) }, info.emoji);
          button.addEventListener('click', () => sendCheer(partner, kind, button));
          return button;
        }));
      const nudge = since === null
        ? h('small', { class: 'partner-nudge' }, 'No check-ins yet. A quick 🙏 helps them start.')
        : since >= 2 ? h('small', { class: 'partner-nudge' }, `Last check-in ${since} days ago. Send some encouragement.`) : null;
      const remove = h('button', { type: 'button', class: 'link-btn partner-remove' }, 'Remove');
      remove.addEventListener('click', () => removePartner(partner));
      return h('li', { class: 'partner', 'data-partner': partner.id },
        h('span', { class: 'avatar-initial', 'aria-hidden': 'true' }, initial),
        h('div', { class: 'partner-text' },
          h('strong', {}, partner.name || 'Your partner'),
          h('span', { class: 'partner-score' }, dots, `${count}/3 today`, streak ? ` · ${streak}-day shared streak` : ''),
          nudge),
        cheers, remove);
    });
    const received = data.received.length
      ? h('p', { class: 'partner-received', 'aria-live': 'polite' }, data.received.map(cheer => `${CHEERS[cheer.kind].emoji} ${cheer.name || 'Your partner'} ${CHEERS[cheer.kind].sent}`).join(' · '))
      : null;
    const canInvite = data.partners.length < MAX_PARTNERS;
    const invite = h('button', { type: 'button', class: data.partners.length ? 'ghost small' : 'small' }, data.partners.length ? 'Invite another partner' : 'Invite a partner');
    invite.addEventListener('click', createInvite);
    body.replaceChildren(...[
      data.partners.length ? h('ul', { class: 'partner-list' }, ...rows) : h('p', {}, 'Add up to 3 people who keep you going. You each see only the other’s Daily Three score for the day. Nothing else in your account is shared.'),
      received,
      canInvite ? invite : h('small', {}, `You have ${MAX_PARTNERS} partners, the most allowed.`),
      h('p', { class: 'field-note' }, 'Partners see your score (like 2/3) and which areas are done. Not your notes, prayers, journal or habits.')].filter(Boolean));
  };

  const render = () => (user ? renderSignedIn() : renderGuest());

  async function load() {
    if (!client || !user || loading) return;
    loading = true;
    try {
      const { data: links, error } = await client.from('partnerships').select('id,user_a,user_b,name_a,name_b');
      if (error) throw error;
      const partners = (links || []).map(link => link.user_a === user.id
        ? { id: link.user_b, name: link.name_b, link: link.id }
        : { id: link.user_a, name: link.name_a, link: link.id });
      const status = {};
      let received = [];
      const sent = new Set();
      if (partners.length) {
        const ids = partners.map(partner => partner.id);
        const since = dayKeyOffset(-HISTORY_DAYS);
        const yesterday = dayKeyOffset(-1);
        const [days, cheers] = await Promise.all([
          client.from('daily_status').select('user_id,day,done_count').in('user_id', ids).gte('day', since),
          client.from('cheers').select('from_user,to_user,kind,day').gte('day', yesterday)
        ]);
        if (days.error) throw days.error;
        if (cheers.error) throw cheers.error;
        for (const row of days.data || []) (status[row.user_id] ||= {})[row.day] = row.done_count;
        const names = Object.fromEntries(partners.map(partner => [partner.id, partner.name]));
        const today = getDayKey();
        for (const cheer of cheers.data || []) {
          if (cheer.from_user === user.id && cheer.day === today) sent.add(`${cheer.to_user}:${cheer.kind}`);
          if (cheer.to_user === user.id && names[cheer.from_user] !== undefined) received.push({ ...cheer, name: names[cheer.from_user] });
        }
        received = received.filter((cheer, index, all) => all.findIndex(other => other.from_user === cheer.from_user && other.kind === cheer.kind) === index);
      }
      data = { partners, status, received, sent };
      render();
    } catch {
      // Keep whatever was shown; the next refresh tries again.
      if (!data.partners.length) body.replaceChildren(h('p', {}, 'Partners could not load right now. Your own progress is safe on this device.'));
    } finally {
      loading = false;
    }
  }

  async function publish() {
    if (await publishStatus(client, user) && data.partners.length) renderSignedIn();
  }
  const schedulePublish = () => { clearTimeout(publishTimer); publishTimer = setTimeout(() => { void publish(); }, 800); };

  async function sendCheer(partner, kind, button) {
    button.disabled = true;
    const { error } = await client.from('cheers').insert({ from_user: user.id, to_user: partner.id, kind, day: getDayKey() });
    // A duplicate means it was already sent today, which is what the person wanted anyway.
    if (error && error.code !== '23505') { button.disabled = false; toast('Could not send that. Try again in a moment.'); return; }
    data.sent.add(`${partner.id}:${kind}`);
    // Ask the server to notify them on their phone. Optional: it does nothing until push is set up.
    if (!error) void client.functions.invoke('notify-cheer', { body: { to: partner.id, kind, day: getDayKey() } }).catch(() => {});
    renderSignedIn();
    toast(`Sent to ${partner.name || 'your partner'}: ${CHEERS[kind].emoji} ${CHEERS[kind].label}`, { success: true });
  }

  async function removePartner(partner) {
    const ok = await confirmDialog({ title: `Remove ${partner.name || 'this partner'}?`, message: 'You will stop seeing each other’s Daily Three score. You can invite each other again later.', confirmLabel: 'Remove partner', danger: true });
    if (!ok) return;
    const { error } = await client.from('partnerships').delete().eq('id', partner.link);
    if (error) { toast('Could not remove the partner. Try again.'); return; }
    toast(`${partner.name || 'Partner'} removed.`);
    await load();
  }

  async function createInvite() {
    const { data: code, error } = await client.rpc('create_partner_invite', { p_name: displayName(user) });
    if (error || !code) { toast(error?.message?.includes('3 partners') ? 'You already have 3 partners.' : 'Could not create an invite. Try again.'); return; }
    const link = new URL('index.html', location.href);
    link.search = `?partner=${code}`;
    showInvite(link.href);
  }

  // Our own small window with the link, rather than the system share sheet straight away: on Windows
  // that sheet can open as a blank black box. Phones also get a Share button for their messaging apps.
  function showInvite(href) {
    const text = 'Be my accountability partner on Alterity? We’ll only see each other’s Daily Three score.';
    const input = h('input', { type: 'text', readonly: '', value: href, id: 'invite-link', class: 'partner-link' });
    const copy = h('button', { type: 'button' }, 'Copy link');
    // Windows' own share window can open as a blank black box, even on touchscreen laptops, so
    // offer Share only on phones and tablets that aren't Windows. Copy link works everywhere.
    const windows = /Windows/i.test(navigator.userAgent);
    const phone = Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches && !windows;
    const share = phone ? h('button', { type: 'button', class: 'ghost' }, 'Share…') : null;
    const close = h('button', { type: 'button', class: 'ghost' }, 'Done');
    const status = h('p', { class: 'field-note', 'aria-live': 'polite' }, 'It works once and expires in 7 days.');
    const dialog = h('dialog', { class: 'dialog invite-dialog', 'aria-labelledby': 'invite-title' },
      h('h2', { id: 'invite-title' }, 'Invite a partner'),
      h('p', {}, 'Send this link to one person. When they open it and sign in, you’ll each see the other’s Daily Three score. Nothing else is shared.'),
      h('label', { for: 'invite-link' }, 'Invite link'), input, status,
      h('div', { class: 'dialog-actions' }, close, share, copy));
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(href); status.textContent = 'Copied. Paste it in a text or message to your partner.'; copy.textContent = '✓ Copied'; copy.dataset.copied = 'true'; setTimeout(() => { copy.textContent = 'Copy link'; delete copy.dataset.copied; }, 1600); }
      catch { input.select(); status.textContent = 'Select the link above and copy it (Ctrl+C, or long-press on a phone).'; }
    });
    share?.addEventListener('click', async () => {
      try { await navigator.share({ title: 'Alterity partner invite', text, url: href }); dialog.close(); } catch { /* cancelled */ }
    });
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }

  async function handleInvite(code) {
    if (!code || !client || !user) return;
    const { data: rows, error } = await client.rpc('peek_partner_invite', { p_code: code });
    const invite = Array.isArray(rows) ? rows[0] : rows;
    if (error || !invite) { localStorage.removeItem(INVITE_KEY); toast('That partner invite was not found.'); return; }
    const reasons = { used: 'That partner invite was already used.', expired: 'That partner invite expired. Ask for a new link.', own: 'That is your own invite link. Send it to your partner instead.' };
    if (reasons[invite.status]) { localStorage.removeItem(INVITE_KEY); toast(reasons[invite.status]); return; }
    const who = invite.inviter_name || 'Someone';
    const ok = await confirmDialog({ title: `Partner up with ${who}?`, message: `You’ll each see the other’s Daily Three score for the day (like 2/3), a shared streak and encouragements. Nothing else in your account is shared, and either of you can end it any time.`, confirmLabel: 'Accept' });
    localStorage.removeItem(INVITE_KEY);
    if (!ok) return;
    const accepted = await client.rpc('accept_partner_invite', { p_code: code, p_name: displayName(user) });
    if (accepted.error) { toast(plainError(accepted.error, 'Could not accept the invite.')); return; }
    toast(`You and ${who} are now partners.`, { success: true });
    resetPublished();
    await publish();
    await load();
  }

  async function start(nextUser) {
    user = nextUser;
    render();
    if (!user) return;
    if (!data.partners.length) body.replaceChildren(skeleton(2, 'Loading partners'));
    await publish();
    await load();
    await handleInvite(pendingCode || localStorage.getItem(INVITE_KEY));
  }

  renderGuest();
  // Guests never need the account library here; the sign-in page loads it.
  if (!mayHaveSession()) return;
  subscribe(() => { if (user) schedulePublish(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { void publish(); void load(); } });
  setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
  void import('./auth.js').then(async auth => {
    client = auth.supabase;
    const { data: { session } } = await client.auth.getSession();
    let current = session?.user?.id || null;
    await start(session?.user || null);
    client.auth.onAuthStateChange((_event, next) => {
      const id = next?.user?.id || null;
      if (id === current) return;
      current = id;
      data = { partners: [], status: {}, received: [], sent: new Set() };
      resetPublished();
      void start(next?.user || null);
    });
  }).catch(() => { card.hidden = true; });
}
