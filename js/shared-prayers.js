// Prayer requests shared with your partners or one of your groups. Others tap "Praying"; you mark
// a request answered later. Your private prayer list on this page never leaves this device.
import { supabaseConfigured } from './config.js';
import { socialLocked } from './store.js';
import { $, h, confirmDialog, toast, skeleton } from './ui.js';
import { disableWithReason, heartPop } from './interactions.js';
import { blockedPeople, blockPerson, displayName, loadBlocked, reportContent, socialSession, unblockEveryone } from './social.js';
import { BAD_WORDS_NOTE, hasBadWords } from './clean-words.js';

export const MAX_OPEN = 10;
const ago = iso => {
  const days = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

export function mountSharedPrayers() {
  const card = $('#shared-prayers');
  if (!card || !supabaseConfigured || socialLocked()) return;
  card.hidden = false;
  const body = $('[data-shared-body]', card);
  let session = null;
  let groups = [];
  let prayers = [];
  let support = [];

  const render = () => {
    if (!session) {
      body.replaceChildren(h('p', {}, 'Share a request with your accountability partners or your group, and see who’s praying. Your own list, just above, stays on this device.'), h('a', { class: 'btn small quiet', href: 'login.html' }, 'Sign in to share'));
      return;
    }
    const me = session.user.id;
    const text = h('textarea', { id: 'shared-body', rows: '2', maxlength: '200', required: '', placeholder: 'e.g. Pray for my exam on Friday' });
    const audience = h('select', { id: 'shared-audience' }, h('option', { value: '' }, 'My partners'), ...groups.map(group => h('option', { value: group.id }, group.name)));
    const open = prayers.filter(item => item.owner === me && !item.answered).length;
    const send = h('button', {}, 'Share request');
    // Gray, but it says why when tapped.
    if (open >= MAX_OPEN) disableWithReason(send, `You have ${MAX_OPEN} open requests. Mark one answered to share another.`);
    const form = h('form', { class: 'shared-form' },
      h('label', { for: 'shared-body' }, 'Request'), text,
      h('label', { for: 'shared-audience' }, 'Share with'), audience, send,
      open >= MAX_OPEN ? h('small', { class: 'field-note' }, `You have ${MAX_OPEN} open requests. Mark one answered to share another.`) : null);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const value = text.value.trim();
      if (!value) return;
      if (hasBadWords(value)) { toast(BAD_WORDS_NOTE); text.focus(); return; }
      send.disabled = true;
      const { error } = await session.client.from('shared_prayers').insert({ owner: me, owner_name: displayName(session.user), body: value.slice(0, 200), group_id: audience.value || null });
      send.disabled = false;
      if (error) { toast(/not allowed/.test(error.message || '') ? BAD_WORDS_NOTE : 'Could not share that. Try again.'); return; }
      toast(audience.value ? `Shared with ${audience.selectedOptions[0].textContent}.` : 'Shared with your partners.', { success: true });
      await load();
    });
    const label = item => (item.group_id ? groups.find(group => group.id === item.group_id)?.name || 'Group' : 'Partners');
    const blocked = blockedPeople();
    const hiddenCount = prayers.filter(item => blocked.has(item.owner)).length;
    const leads = id => groups.some(group => group.id === id && group.created_by === me);
    const rows = prayers.filter(item => !blocked.has(item.owner)).map(item => {
      const mine = item.owner === me;
      const praying = support.filter(row => row.prayer_id === item.id);
      const iPray = praying.some(row => row.user_id === me);
      const actions = [];
      if (mine) {
        if (!item.answered) {
          const answered = h('button', { type: 'button', class: 'ghost small' }, 'Mark answered');
          answered.addEventListener('click', () => markAnswered(item));
          actions.push(answered);
        }
        const remove = h('button', { type: 'button', class: 'link-btn' }, 'Delete');
        remove.addEventListener('click', () => removePrayer(item));
        actions.push(remove);
      } else if (!item.answered) {
        const pray = h('button', { type: 'button', class: 'ghost small', 'aria-pressed': String(iPray) }, iPray ? '🙏 Praying ✓' : '🙏 Praying');
        pray.addEventListener('click', () => { if (!iPray) heartPop(pray); togglePraying(item, iPray); });
        actions.push(pray);
      }
      if (!mine) {
        if (item.group_id && leads(item.group_id)) {
          const remove = h('button', { type: 'button', class: 'link-btn' }, 'Remove');
          remove.addEventListener('click', () => removePrayer(item, true));
          actions.push(remove);
        }
        const report = h('button', { type: 'button', class: 'link-btn' }, 'Report');
        report.addEventListener('click', () => reportContent(session, { kind: 'prayer', target: item.id, groupId: item.group_id, label: item.owner_name, snapshot: item.body }));
        const hide = h('button', { type: 'button', class: 'link-btn' }, 'Block this person');
        hide.addEventListener('click', async () => {
          if (!(await confirmDialog({ title: `Block ${item.owner_name || 'this person'}?`, message: 'You won’t see their requests anymore. They aren’t told. You can unblock them below. To have a request looked at, use Report too.', confirmLabel: 'Block', danger: true }))) return;
          const saved = await blockPerson(session, item.owner);
          toast(saved ? 'Blocked. You won’t see each other’s requests.' : 'Blocked on this device.', { success: true });
          render();
        });
        actions.push(report, hide);
      }
      return h('li', { class: `shared-prayer${item.answered ? ' is-answered' : ''}`, 'data-shared': item.id },
        h('span', { class: 'shared-meta' }, `${mine ? 'You' : item.owner_name || 'Someone'} · ${label(item)} · ${ago(item.created_at)}`),
        h('p', {}, !mine && hasBadWords(item.body) ? 'Hidden: this has words that aren’t allowed here.' : item.body),
        h('div', { class: 'shared-actions' },
          h('small', {}, item.answered ? 'Answered ✓' : praying.length ? `${praying.length} praying` : 'Be the first to pray'), ...actions));
    });
    body.replaceChildren(...[form, rows.length ? h('ul', { class: 'shared-list' }, ...rows) : h('p', { class: 'empty' }, 'No shared requests yet.'),
      blocked.size ? unhideButton(hiddenCount) : null,
      h('p', { class: 'field-note' }, 'Partner requests are seen by your partners; group requests by that group. Text can’t be edited after sharing, only deleted. Anything wrong? Tap Report.')].filter(Boolean));
  };

  function unhideButton(count) {
    const button = h('button', { type: 'button', class: 'link-btn', 'data-unhide': '' }, count ? `Unblock everyone (${count} hidden ${count === 1 ? 'request' : 'requests'})` : 'Unblock everyone');
    button.addEventListener('click', async () => { if (await unblockEveryone(session)) await load(); else toast('Could not unblock. Try again.'); });
    return button;
  }

  async function load() {
    const { client, user } = session;
    const [mine, list] = await Promise.all([
      client.from('group_members').select('group_id').eq('user_id', user.id),
      client.from('shared_prayers').select('id,owner,owner_name,group_id,body,answered,created_at').order('created_at', { ascending: false }).limit(40),
      loadBlocked(session)
    ]);
    if (list.error) { body.replaceChildren(h('p', {}, 'Shared requests could not load right now.')); return; }
    const ids = (mine.data || []).map(row => row.group_id);
    groups = ids.length ? ((await client.from('groups').select('id,name,created_by').in('id', ids)).data || []) : [];
    prayers = list.data || [];
    support = prayers.length ? ((await client.from('prayer_support').select('prayer_id,user_id').in('prayer_id', prayers.map(item => item.id))).data || []) : [];
    render();
  }

  async function togglePraying(item, on) {
    const query = on
      ? session.client.from('prayer_support').delete().eq('prayer_id', item.id).eq('user_id', session.user.id)
      : session.client.from('prayer_support').insert({ prayer_id: item.id, user_id: session.user.id });
    const { error } = await query;
    if (error && error.code !== '23505') { toast('Could not save that. Try again.'); return; }
    if (!on) toast(`Praying for ${item.owner_name || 'them'}.`, { success: true });
    await load();
  }

  async function markAnswered(item) {
    const { error } = await session.client.from('shared_prayers').update({ answered: true }).eq('id', item.id);
    if (error) { toast('Could not update it. Try again.'); return; }
    toast('Marked answered. Praise God!', { success: true });
    await load();
  }

  async function removePrayer(item, asLeader = false) {
    if (!(await confirmDialog({ title: asLeader ? 'Remove this request from the group?' : 'Delete this request?', message: asLeader ? 'As the leader you can take down a request that doesn’t belong. It disappears for everyone.' : 'It disappears for everyone it was shared with.', confirmLabel: asLeader ? 'Remove' : 'Delete', danger: true }))) return;
    const { error } = await session.client.from('shared_prayers').delete().eq('id', item.id);
    if (error) { toast('Could not delete it. Try again.'); return; }
    await load();
  }

  render();
  void socialSession().then(async current => {
    session = current;
    render();
    if (session) { body.replaceChildren(skeleton(3, 'Loading shared requests')); await load(); }
  });
}
