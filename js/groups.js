// Small groups: up to 150 people (a youth group, a Bible study) who join with a code. The group sees
// how many members finished their Daily Three today (a count, never who) and shared prayer requests.
// The database rules (supabase/schema.sql) enforce all of this; this file only shows it.
import { supabaseConfigured } from './config.js';
import { getDayKey, getState, socialLocked, subscribe } from './store.js';
import { $, h, confirmDialog, toast, skeleton } from './ui.js';
import { chunkCode } from './interactions.js';
import { plainError } from './plain-errors.js';
import { BAD_WORDS_NOTE, hasBadWords } from './clean-words.js';
import { displayName, publishStatus, reportContent, showLinkDialog, socialSession } from './social.js';

export const GROUP_KEY = 'alterity-group-code';
export const MAX_GROUPS = 3;
export const GROUP_SIZE = 150;

/** Reads ?group=CODE off the address and keeps it until the person can join. */
export function captureGroupCode(location = window.location) {
  const url = new URL(location.href);
  const code = (url.searchParams.get('group') || '').replace(/[^a-z0-9]/gi, '').slice(0, 12).toUpperCase();
  if (!url.searchParams.has('group')) return localStorage.getItem(GROUP_KEY);
  if (code) localStorage.setItem(GROUP_KEY, code);
  url.searchParams.delete('group');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  return code || localStorage.getItem(GROUP_KEY);
}

export const inviteHref = code => { const link = new URL('index.html', location.href); link.search = `?group=${code}`; return link.href; };

export function mountGroups() {
  const card = $('#groups');
  if (!card || socialLocked()) return;
  const pending = captureGroupCode();
  if (!supabaseConfigured) return;
  if (getState().hiddenSections.includes('groups') && !pending) return;
  card.hidden = false;
  const body = $('[data-groups-body]', card);
  let session = null;
  let groups = [];

  const joinForm = () => {
    const input = h('input', { type: 'text', id: 'group-code', maxlength: '16', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'e.g. 4F7 A21 C9B 03E', value: localStorage.getItem(GROUP_KEY) || '' });
    const form = h('form', { class: 'row' }, h('label', { for: 'group-code' }, 'Have a code?'), input, h('button', { class: 'ghost small' }, 'Join'));
    form.addEventListener('submit', event => { event.preventDefault(); void join(input.value.replace(/\s+/g, '')); });
    return form;
  };

  // Without a pending invite, the partners card already carries a one-line pointer for guests.
  const renderGuest = () => { card.hidden = !localStorage.getItem(GROUP_KEY); body.replaceChildren(
    h('p', {}, localStorage.getItem(GROUP_KEY) ? 'You were invited to a group. Sign in or create a free account to join.' : 'A youth group, Bible study or church of up to 150. You’ll see how many finished their Daily Three today, never who, plus prayer requests shared with the group.'),
    h('a', { class: 'btn small quiet', href: 'login.html' }, localStorage.getItem(GROUP_KEY) ? 'Sign in to join' : 'Sign in to start or join')); };

  const render = () => {
    if (!session) { renderGuest(); return; }
    card.hidden = false;
    const rows = groups.map(group => {
      const leader = group.role === 'leader';
      const invite = h('button', { type: 'button', class: 'ghost small' }, 'Invite');
      invite.addEventListener('click', () => showLinkDialog({ h, title: `Invite to ${group.name}`, intro: `Anyone with this link or the code ${chunkCode(group.code)} can join, up to ${GROUP_SIZE} people. They’ll see the group’s count, not your notes or habits.`, href: inviteHref(group.code), note: leader ? 'Passed around too far? Use “New code” to stop the old one working.' : `Code: ${group.code}`, shareText: `Join our group “${group.name}” on Alterity` }));
      const actions = [invite];
      if (leader) {
        const reset = h('button', { type: 'button', class: 'link-btn' }, 'New code');
        reset.addEventListener('click', () => resetCode(group));
        const end = h('button', { type: 'button', class: 'link-btn' }, 'End group');
        end.addEventListener('click', () => endGroup(group));
        const people = h('button', { type: 'button', class: 'link-btn' }, 'Members');
        people.addEventListener('click', () => manageMembers(group));
        const note = h('button', { type: 'button', class: 'link-btn' }, group.note ? 'Edit note' : 'Post a note');
        note.addEventListener('click', () => editNote(group));
        actions.push(note, people, reset, end);
      } else {
        const leave = h('button', { type: 'button', class: 'link-btn' }, 'Leave');
        leave.addEventListener('click', () => leaveGroup(group));
        const report = h('button', { type: 'button', class: 'link-btn' }, 'Report');
        report.addEventListener('click', () => reportContent(session, { kind: 'group', target: group.id, groupId: group.id, label: group.name }));
        actions.push(leave, report);
      }
      const finished = group.today?.finished ?? 0;
      const members = group.today?.members ?? group.members.length;
      return h('li', { class: 'group', 'data-group': group.id },
        h('div', { class: 'group-head' }, h('strong', {}, group.name), leader ? h('span', { class: 'badge' }, 'Leader') : null),
        group.note ? h('p', { class: 'group-note', 'data-group-note': '' }, h('strong', {}, 'From the leader: '), group.note) : null,
        h('p', { class: 'group-score', 'data-group-score': '' }, `${finished} of ${members} finished their Daily Three today`),
        h('div', { class: 'bible-progress', 'aria-hidden': 'true' }, h('span', { style: `width:${members ? Math.round(finished / members * 100) : 0}%` })),
        h('small', { class: 'field-note' }, group.members.map(member => member.display_name || 'Member').join(' · ')),
        h('div', { class: 'group-actions' }, ...actions));
    });
    const start = h('button', { type: 'button', class: groups.length ? 'ghost small' : 'small' }, 'Start a group');
    start.addEventListener('click', createGroup);
    body.replaceChildren(...[
      groups.length ? h('ul', { class: 'group-list' }, ...rows) : h('p', {}, 'Start a group for your youth group, team or Bible study (up to 150), or join one with a code.'),
      groups.length ? h('a', { class: 'link-btn', href: 'faith.html#shared-prayers' }, 'Shared prayer requests') : null,
      groups.length < MAX_GROUPS ? h('div', { class: 'group-start' }, start, joinForm()) : h('small', {}, `You’re in ${MAX_GROUPS} groups, the most allowed.`),
      h('p', { class: 'field-note' }, 'Groups see only a count of who finished today and requests you choose to share. Never your notes, journal or habits.')].filter(Boolean));
  };

  async function load() {
    if (!session) return;
    const { client, user } = session;
    const { data: mine, error } = await client.from('group_members').select('group_id,role').eq('user_id', user.id);
    if (error) { body.replaceChildren(h('p', {}, 'Groups could not load right now.')); return; }
    const ids = (mine || []).map(row => row.group_id);
    if (!ids.length) { groups = []; render(); return; }
    const [info, members] = await Promise.all([
      client.from('groups').select('id,name,join_code,note').in('id', ids),
      client.from('group_members').select('group_id,user_id,display_name,role').in('group_id', ids)
    ]);
    const counts = await Promise.all(ids.map(id => client.rpc('group_today', { g: id, p_day: getDayKey() })));
    groups = (info.data || []).map(group => ({
      id: group.id, name: group.name, code: group.join_code, note: group.note || '',
      role: mine.find(row => row.group_id === group.id)?.role,
      members: (members.data || []).filter(member => member.group_id === group.id),
      today: (counts[ids.indexOf(group.id)]?.data || [])[0]
    }));
    render();
  }

  async function createGroup() {
    const input = h('input', { type: 'text', id: 'group-name', maxlength: '40', required: '', placeholder: 'e.g. Friday youth group' });
    const create = h('button', { type: 'submit' }, 'Create group');
    const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    const form = h('form', { method: 'dialog' }, h('label', { for: 'group-name' }, 'Group name'), input, h('div', { class: 'dialog-actions' }, cancel, create));
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'group-dialog-title' }, h('h2', { id: 'group-dialog-title' }, 'Start a group'), h('p', {}, `You’ll be the leader. Up to ${GROUP_SIZE} people can join with a code.`), form);
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      if (hasBadWords(name)) { toast(BAD_WORDS_NOTE); input.focus(); return; }
      create.disabled = true;
      const { error } = await session.client.rpc('create_group', { p_name: name, p_display: displayName(session.user) });
      dialog.close();
      if (error) { toast(error.message?.includes('3 groups') ? 'You’re already in 3 groups.' : 'Could not create the group. Try again.'); return; }
      toast(`${name} created. Tap Invite to add people.`, { success: true });
      await load();
    });
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  async function join(raw) {
    const code = String(raw || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (!session || ![8, 12].includes(code.length)) { toast('Group codes are 12 letters and numbers.'); return; }
    const { data: rows, error } = await session.client.rpc('peek_group', { p_code: code });
    const found = Array.isArray(rows) ? rows[0] : rows;
    localStorage.removeItem(GROUP_KEY);
    if (error || !found) { toast(/Too many codes/.test(error?.message || '') ? 'Too many codes tried. Wait an hour, or ask for the invite link.' : 'No group has that code.'); return; }
    if (found.status === 'member') { toast(`You’re already in ${found.name}.`); return; }
    if (found.status === 'full') { toast(`${found.name} is full (${GROUP_SIZE} people).`); return; }
    const ok = await confirmDialog({ title: `Join ${found.name}?`, message: `${found.members} ${found.members === 1 ? 'person is' : 'people are'} in it. The group sees your display name, a count of who finished their Daily Three today (not who), and prayer requests you choose to share with it.`, confirmLabel: 'Join group' });
    if (!ok) return;
    const joined = await session.client.rpc('join_group', { p_code: code, p_display: displayName(session.user) });
    if (joined.error) { toast(plainError(joined.error, 'Could not join.')); return; }
    toast(`You joined ${found.name}.`, { success: true });
    await publishStatus(session.client, session.user);
    await load();
  }

  async function resetCode(group) {
    const ok = await confirmDialog({ title: 'Make a new code?', message: 'The old code and invite links stop working. Members already in the group stay.', confirmLabel: 'New code' });
    if (!ok) return;
    const { error } = await session.client.rpc('new_group_code', { g: group.id });
    if (error) { toast('Could not change the code.'); return; }
    toast('New code ready. Tap Invite to share it.');
    await load();
  }

  async function leaveGroup(group) {
    const ok = await confirmDialog({ title: `Leave ${group.name}?`, message: 'Requests you shared with the group are hidden from it. You can rejoin with a code.', confirmLabel: 'Leave group', danger: true });
    if (!ok) return;
    const { error } = await session.client.from('group_members').delete().eq('group_id', group.id).eq('user_id', session.user.id);
    if (error) { toast('Could not leave. Try again.'); return; }
    toast(`You left ${group.name}.`);
    await load();
  }

  async function editNote(group) {
    const field = h('textarea', { id: 'group-note-field', maxlength: '280', rows: '3', placeholder: 'This week: read James 1, and pray for someone by name.' }, group.note);
    const ok = await confirmDialog({ title: 'Note for the group', message: 'Every member sees this under the group name. A verse, a challenge, or what’s on this week.', confirmLabel: 'Post note', body: h('div', {}, h('label', { for: 'group-note-field', class: 'sr' }, 'Note'), field) });
    if (!ok) return;
    if (hasBadWords(field.value)) { toast(BAD_WORDS_NOTE); return; }
    const { error } = await session.client.from('groups').update({ note: field.value.trim().slice(0, 280) }).eq('id', group.id);
    if (error) { toast('Could not post the note.'); return; }
    toast(field.value.trim() ? 'Note posted.' : 'Note removed.', { success: true });
    await load();
  }

  // The leader sees everyone in the group and can remove someone; that person's group requests go with them.
  async function manageMembers(group) {
    const list = h('ul', { class: 'member-list' });
    const fill = () => list.replaceChildren(...group.members.map(member => {
      const row = h('li', {}, h('span', {}, member.display_name || 'Member', member.role === 'leader' ? ' (leader)' : ''));
      if (member.role !== 'leader') {
        const remove = h('button', { type: 'button', class: 'ghost small' }, 'Remove');
        remove.addEventListener('click', async () => {
          if (!await confirmDialog({ title: `Remove ${member.display_name || 'this member'}?`, message: 'They leave the group and their shared requests are hidden from it. Use “New code” too if they shouldn’t rejoin.', confirmLabel: 'Remove', danger: true })) return;
          const { error } = await session.client.from('group_members').delete().eq('group_id', group.id).eq('user_id', member.user_id);
          if (error) { toast('Could not remove them.'); return; }
          group.members = group.members.filter(item => item.user_id !== member.user_id);
          fill();
          toast('Removed from the group.');
        });
        row.append(remove);
      }
      return row;
    }));
    fill();
    const dialog = h('dialog', { class: 'dialog', 'aria-labelledby': 'members-title' }, h('h2', { id: 'members-title' }, `${group.name}: members`), h('p', { class: 'field-note' }, `${group.members.length} of ${GROUP_SIZE}. Only you, the leader, can remove people.`), list,
      h('form', { method: 'dialog', class: 'dialog-actions' }, h('button', {}, 'Done')));
    dialog.addEventListener('close', () => { dialog.remove(); void load(); }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  async function endGroup(group) {
    const ok = await confirmDialog({ title: `End ${group.name}?`, message: 'This removes the group and its shared prayer requests for everyone. It can’t be undone.', confirmLabel: 'End group', danger: true });
    if (!ok) return;
    const { error } = await session.client.from('groups').delete().eq('id', group.id);
    if (error) { toast('Could not end the group. Try again.'); return; }
    toast(`${group.name} ended.`);
    await load();
  }

  renderGuest();
  void socialSession().then(async current => {
    session = current;
    render();
    if (!session) return;
    body.replaceChildren(skeleton(2, 'Loading groups'));
    await publishStatus(session.client, session.user);
    await load();
    if (pending) await join(pending);
    let timer = 0;
    subscribe(() => { clearTimeout(timer); timer = setTimeout(async () => { if (await publishStatus(session.client, session.user)) void load(); }, 1000); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void load(); });
  });
}
