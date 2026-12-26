import { clearData, exportData, getState, update } from '../store.js';
import { supabaseConfigured } from '../config.js';
import { $, confirmDialog, h, toast } from '../ui.js';
import { progressButton } from '../interactions.js';
import { askToSignOut } from '../auth-ui.js';
import { clearPersonal } from '../device-data.js';
import { plainError } from '../plain-errors.js';

/** Says how it went right under what you pressed (the top of the page can be out of sight). */
function answer(where, words) {
  const spot = $(where);
  const box = spot.matches('form') ? spot : spot.parentElement;
  let line = box.querySelector('[data-answer]');
  if (!line) box.append(line = h('p', { class: 'field-note', 'data-answer': '', role: 'status' }));
  line.textContent = words;
}

export async function initAccount() {
  if (!supabaseConfigured) {
    $('#account-status').textContent = 'Accounts are off on this copy of Alterity. Everything is saved in this browser.';
    $('#account-email').textContent = 'No accounts here.';
    bindExport();
    return;
  }
  try {
    const { supabase } = await import('../auth.js');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      bindExport();
      // Signed in, but the account can't be reached: that's not the same as having no account.
      const { data: { session } } = await supabase.auth.getSession();
      if (session) $('#account-status').textContent = 'Couldn’t reach your account just now. Check your connection, then open this page again.';
      else $('#account-guest').hidden = false;
      return;
    }
    document.querySelectorAll('[data-account-only]').forEach(part => { part.hidden = false; });
    $('#account-email').textContent = user.email || 'Signed in';
    // Sign out lives here (on phones the header only shows your avatar, which links to this page).
    const signOut = $('#account-signout');
    signOut.hidden = false;
    signOut.addEventListener('click', async () => {
      if (await askToSignOut(supabase)) location.href = 'index.html';
    });
    $('#account-name').value = user.user_metadata?.display_name || getState().name;
    $('#account-profile-form').addEventListener('submit', async event => {
      event.preventDefault();
      const displayName = $('#account-name').value.trim().slice(0, 40);
      update(state => { state.name = displayName; });
      const { error } = await supabase.auth.updateUser({ data: { display_name: displayName } });
      answer('#account-profile-form', error ? `Saved on this device, but not in your account yet. ${plainError(error)}` : 'Name saved.');
      if (!error) toast('Name saved.');
    });
    $('#email-form').addEventListener('submit', async event => {
      event.preventDefault();
      const email = $('#new-email').value.trim();
      if (!email) return;
      const { error } = await supabase.auth.updateUser({ email });
      answer('#email-form', error ? plainError(error) : 'Check your inbox to confirm the new email. Nothing changes until you do.');
      if (!error) toast('Confirmation email sent.');
    });
    $('#password-form').addEventListener('submit', async event => {
      event.preventDefault();
      const password = $('#new-password').value;
      if (password.length < 10) { answer('#password-form', 'Use at least 10 characters.'); return; }
      const { error } = await supabase.auth.updateUser({ password });
      if (!error) $('#new-password').value = '';
      answer('#password-form', error ? plainError(error) : 'Password updated.');
      if (!error) toast('Password updated.');
    });
    $('#sync-now').addEventListener('click', () => progressButton($('#sync-now'), syncNow));
    // What this device last did: synced when, or what went wrong.
    const syncLine = ({ state, at, message }) => {
      const line = $('#sync-line');
      if (!line) return;
      line.dataset.sync = state;
      line.textContent = state === 'error' ? `Not synced: ${message || 'it will keep trying'}. Tap Sync now to try again.`
        : state === 'syncing' ? 'Syncing…'
        : at ? `This device last synced ${new Date(at).toLocaleString()}.` : 'This device hasn’t synced yet.';
    };
    document.addEventListener('sync-status', event => syncLine(event.detail));
    void import('../sync.js').then(module => syncLine(module.syncStatus()));
    $('#delete-account').addEventListener('click', deleteAccount);
    bindExport();
    if (new URLSearchParams(location.search).get('delete') === '1') {
      history.replaceState(null, '', 'account.html');
      void deleteAccount();
    }

    async function syncNow() {
      try {
        const { syncNow: sync } = await import('../sync.js');
        const result = await sync(toast, confirmDialog);
        $('#account-status').textContent = result.ok ? `Last synced ${new Date(getState().accountSync.lastSyncedAt).toLocaleString()}.` : result.message;
        return result;
      } catch { $('#account-status').textContent = 'Couldn’t sync just now. Everything is still saved on this device.'; return false; }
    }

    async function deleteAccount() {
      // Two separate confirmations: an "are you sure" step, then typing DELETE.
      const proceed = await confirmDialog({ title: 'Delete your account?', message: 'Your account, synced habits, workouts, journal and prayer entries will be permanently deleted. This cannot be undone. Consider exporting your data first.', confirmLabel: 'Continue', danger: true });
      if (!proceed) return;
      const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'delete-account-title' });
      const form = h('form', { method: 'dialog' });
      const typed = h('input', { type: 'text', autocomplete: 'off', required: true, 'aria-label': 'Type DELETE to confirm' });
      const message = h('p', { role: 'alert', class: 'form-error', hidden: true });
      const cancel = h('button', { value: 'cancel', class: 'ghost', formnovalidate: true }, 'Cancel');
      const confirm = h('button', { value: 'confirm', class: 'danger' }, 'Delete account');
      form.append(h('h2', { id: 'delete-account-title' }, 'Delete account and cloud data'), h('p', {}, 'This deletes your account and everything saved in it, for good, and then clears Alterity in this browser. Type DELETE to confirm.'), h('label', {}, 'Type DELETE', typed), message, h('div', { class: 'dialog-actions' }, cancel, confirm));
      dialog.append(form);
      document.body.append(dialog);
      const confirmed = await new Promise(resolve => {
        form.addEventListener('submit', event => {
          if (event.submitter?.value !== 'confirm') return;
          if (typed.value !== 'DELETE') { event.preventDefault(); message.hidden = false; message.textContent = 'Type DELETE exactly to continue.'; typed.focus(); return; }
        });
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
        dialog.showModal();
        typed.focus();
      });
      dialog.remove();
      if (!confirmed) return;
      const { data, error } = await supabase.functions.invoke('delete-account', { body: { confirmation: 'DELETE' } });
      if (error || !data?.deleted) {
        const detail = await error?.context?.json?.().catch(() => null);
        answer('#delete-account', detail?.error === 'reauth' ? detail.message : `Your account wasn’t deleted. ${plainError(error, 'The server didn’t confirm it. Try again in a minute.')}`);
        return;
      }
      await supabase.auth.signOut();
      clearData();
      clearPersonal();
      location.href = 'index.html';
    }
  } catch (error) {
    $('#account-status').textContent = plainError(error, 'Could not load your account. Try again in a minute.');
    bindExport();
  }
}

function bindExport() {
  const button = $('#account-export');
  if (!button) return;
  button.addEventListener('click', () => {
    const blob = new Blob([exportData()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: 'alterity-account-data.json' });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Data export downloaded.');
  });
}
