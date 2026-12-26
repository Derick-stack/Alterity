// "Subscribe in Google or Apple Calendar": a private link to your Alterity calendar that those apps keep up to date.
// One way only: what you change there doesn't come back. Needs an account, because the link is served from the cloud copy.
import { SUPABASE_URL, supabaseConfigured } from './config.js';
import { signedIn } from './extras.js';
import { h, toast } from './ui.js';

const feedUrl = code => `${SUPABASE_URL}/functions/v1/calendar-feed?t=${code}`;

async function getCode(fresh = false) {
  const { supabase } = await import('./auth.js');
  const { data, error } = await supabase.rpc('calendar_feed_token', { fresh });
  // The server part has to be added once by the site's owner (supabase/README.md): that isn't your connection.
  if (error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''))) throw Object.assign(new Error('not set up'), { missing: true });
  if (error || !/^[a-f0-9]{48}$/.test(data || '')) throw new Error(error?.message || 'No link');
  return data;
}

export async function openCalendarFeed() {
  const close = h('button', { type: 'button', class: 'ghost' }, 'Close');
  const body = h('div', { class: 'feed-body' });
  const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'feed-title' }, h('h2', { id: 'feed-title' }, 'Show this calendar in Google or Apple Calendar'), body, h('div', { class: 'dialog-actions' }, close));
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  if (!supabaseConfigured || !signedIn()) {
    body.append(h('p', {}, 'This needs a free account: the link is made from your calendar’s copy in the cloud.'), h('p', {}, h('a', { href: 'login.html', class: 'btn' }, 'Sign in or make an account')));
    return;
  }
  body.append(h('p', { role: 'status' }, 'Making your link…'));
  const show = code => {
    const https = feedUrl(code);
    const webcal = https.replace(/^https:/, 'webcal:');
    const field = h('input', { type: 'text', readonly: '', value: https, 'aria-label': 'Your private calendar link', class: 'feed-link' });
    const copy = h('button', { type: 'button', class: 'ghost' }, 'Copy link');
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(https); copy.textContent = 'Copied'; } catch { field.select(); toast('Select the link and copy it.'); }
    });
    const renew = h('button', { type: 'button', class: 'ghost' }, 'Make a new link');
    const stop = h('button', { type: 'button', class: 'ghost danger-text' }, 'Turn the link off');
    renew.addEventListener('click', async () => {
      renew.disabled = true;
      try { show(await getCode(true)); toast('New link made. The old one stopped working: add the new one where you used the old.'); } catch { renew.disabled = false; toast('Couldn’t make a new link. Check your connection and try again.'); }
    });
    stop.addEventListener('click', async () => {
      stop.disabled = true;
      const { supabase } = await import('./auth.js');
      const { data } = await supabase.auth.getUser();
      const { error } = await supabase.from('calendar_feeds').delete().eq('user_id', data?.user?.id || '');
      if (error) { stop.disabled = false; toast('Couldn’t turn it off. Try again.'); return; }
      body.replaceChildren(h('p', {}, 'The link is off. Calendars that used it stop updating and will show it as unavailable. You can make a new one any time.'));
    });
    body.replaceChildren(
      h('p', {}, 'Your Alterity events show up in your other calendar and stay up to date. It’s one way: changes you make there don’t come back here.'),
      h('div', { class: 'feed-buttons' },
        h('a', { class: 'btn', href: webcal }, 'Add to Apple Calendar'),
        h('a', { class: 'btn ghost-btn', href: `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Add to Google Calendar')),
      h('p', { class: 'setting-hint' }, 'Outlook or something else? Paste this link where it says “Subscribe” or “Add calendar from internet”:'),
      h('div', { class: 'feed-copy' }, field, copy),
      h('p', { class: 'setting-hint' }, 'Keep this link private: anyone who has it can see your event names and times. Google checks for changes every few hours; Apple about every hour.'),
      h('div', { class: 'feed-manage' }, renew, stop));
  };
  try { show(await getCode()); } catch (error) {
    body.replaceChildren(h('p', {}, error.missing ? 'Calendar links aren’t switched on yet for Alterity. Until they are, use “Export to calendar app (.ics)” in the same menu and open that file in your other calendar.' : 'Couldn’t make your link. Check your connection and try again.'));
  }
}
