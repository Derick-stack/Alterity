// Music: built-in playlists plus your own, pasted as a Spotify, YouTube or Apple Music link.
//   • Only a parsed ID is kept. The player address is rebuilt from a fixed template every time, so a
//     pasted link can never point the player anywhere else.
//   • Nothing loads from a music service until you tap a playlist. One player at a time.
//   • "Open in app" plays the full playlist in the service's own app, which keeps playing when you
//     change pages or lock the screen (the player here stops when you leave the page).
//   • Family controls can limit music to the built-in playlists, worship only, or turn it off.
// No audio is uploaded or stored by Alterity.
import { getState, update } from './store.js';
import { h, toast } from './ui.js';
import { ACTIVITIES, MAX_PLAYLISTS, SERVICES, BUILT_IN, parsePlaylistLink, validItem, embedUrl, openUrl, normalizePlaylists, normalizeMusicPrefs, HEIGHT } from './music-links.js';

export { ACTIVITIES, MAX_PLAYLISTS, SERVICES, BUILT_IN, parsePlaylistLink, validItem, embedUrl, openUrl, normalizePlaylists, normalizeMusicPrefs };
const ACTIVITY_IDS = ACTIVITIES.map(([id]) => id);

// ---------- Family controls ----------
/** 'on' (everything), 'builtin' (built-in playlists only), 'worship' (the worship playlist only), 'off'. */
export const musicMode = (state = getState()) => (['on', 'builtin', 'worship', 'off'].includes(state.appPrefs?.music) ? state.appPrefs.music : 'on');
export const canAddOwn = (state = getState()) => musicMode(state) === 'on';

/** The playlists allowed here, best match for this place first: your own for it, built-in for it, then the rest. */
export function playlistsFor(place, state = getState()) {
  const mode = musicMode(state);
  if (mode === 'off') return [];
  const own = mode === 'on' ? state.musicPlaylists || [] : [];
  const builtIn = mode === 'worship' ? BUILT_IN.filter(item => item.id === 'b-worship') : BUILT_IN;
  const all = [...own, ...builtIn];
  const fits = item => place === 'home' || item.for.includes(place);
  return [...all.filter(item => fits(item) && !item.builtIn), ...all.filter(item => fits(item) && item.builtIn), ...all.filter(item => !fits(item))];
}

/** The playlist to offer first here: the last one you picked here, if it's still allowed, else the best match. */
export function defaultFor(place, state = getState()) {
  const list = playlistsFor(place, state);
  return list.find(item => item.id === state.musicPrefs?.pick?.[place]) || list[0] || null;
}

// ---------- Saving ----------
/** Saves a pasted link. Returns { item } or { error }. */
export function addPlaylist(link, name, activities) {
  if (!canAddOwn()) return { error: 'Adding playlists is turned off in Family controls.' };
  const parsed = parsePlaylistLink(link);
  if (!parsed) return { error: 'That isn’t a Spotify, YouTube or Apple Music playlist or album link. Use the Share button in the app and copy the link.' };
  const existing = getState().musicPlaylists;
  if (existing.some(item => item.service === parsed.service && item.ref === parsed.ref)) return { error: 'That playlist is already saved.' };
  if (existing.length >= MAX_PLAYLISTS) return { error: `You can save up to ${MAX_PLAYLISTS} playlists. Remove one first.` };
  const item = normalizePlaylists([{ ...parsed, id: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name, for: activities }])[0];
  update(state => { state.musicPlaylists = [...state.musicPlaylists, item]; });
  return { item };
}
export function removePlaylist(id) {
  const item = getState().musicPlaylists.find(entry => entry.id === id);
  update(state => { state.musicPlaylists = state.musicPlaylists.filter(entry => entry.id !== id); });
  return item;
}
const remember = (place, id) => update(state => { state.musicPrefs.pick[place] = id; });

// ---------- The player ----------
let counter = 0;
/**
 * A music picker and player for one place ('home', 'focus', 'workout', 'worship', 'rest').
 * Tap a playlist to load it (compact); Open in app, Bigger/Smaller, Stop and Skip past player sit above it.
 */
export function musicPlayer(place = 'home') {
  const uid = `music-${place}-${(counter += 1)}`;
  const root = h('div', { class: 'music', 'data-music': place });
  const status = h('p', { class: 'sr', role: 'status', id: `${uid}-status` });
  let current = null;

  const draw = () => {
    const state = getState();
    const mode = musicMode(state);
    if (mode === 'off') {
      root.replaceChildren(h('p', { class: 'field-note', 'data-music-off': '' }, 'Music is turned off in Settings › Family controls.'), status);
      return;
    }
    const list = playlistsFor(place, state);
    const chosen = current && list.some(item => item.id === current.id) ? current : null;
    const label = h('span', { class: 'music-label', id: `${uid}-label` }, 'Playlists');
    const chips = h('div', { class: 'music-chips', role: 'group', 'aria-labelledby': `${uid}-label` },
      ...list.map(item => {
        const chip = h('button', { type: 'button', class: 'music-chip', 'aria-pressed': String(chosen?.id === item.id), 'data-playlist': item.id, title: item.note || SERVICES[item.service] },
          item.name, item.builtIn ? null : h('small', {}, ` · ${SERVICES[item.service]}`));
        chip.addEventListener('click', () => play(item));
        return chip;
      }),
      canAddOwn(state) ? (() => { const add = h('button', { type: 'button', class: 'music-chip music-add', 'data-add-playlist': '' }, '+ Add your playlist'); add.addEventListener('click', () => openAdd(place, draw)); return add; })() : null);
    const suggestion = !chosen ? defaultFor(place, state) : null;
    const hint = h('p', { class: 'field-note music-note' },
      suggestion && place !== 'home' ? [`Suggested: ${suggestion.name}. `] : null,
      'Plays from ', mode === 'on' ? 'Spotify, YouTube or Apple Music' : 'Spotify', ' only when you tap a playlist; that service may set cookies. Signed out or on a free plan, some play 30-second previews: ', h('strong', {}, 'Open in app'), ' plays the whole thing.');
    const own = mode === 'on' ? ownList(state) : null;
    root.replaceChildren(...[h('div', { class: 'music-head' }, label, chips), stage, hint, own, status].filter(Boolean));
  };

  const stage = h('div', { class: 'music-stage' });
  function play(item) {
    if (!validItem(item)) return;
    current = item;
    remember(place, item.id);
    if (navigator.onLine === false) {
      stage.replaceChildren(h('p', { class: 'field-note', 'data-music-offline': '' }, 'Music needs an internet connection. The built-in sounds on the Focus timer work offline.'));
      status.textContent = 'Offline: music needs a connection.';
      draw();
      return;
    }
    const large = getState().musicPrefs.large;
    const [small, big] = HEIGHT[item.service];
    const frame = h('iframe', {
      src: embedUrl(item), title: `${item.name}: ${SERVICES[item.service]} player`, height: String(large ? big : small), loading: 'eager',
      allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
      sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-storage-access-by-user-activation',
      referrerpolicy: 'strict-origin-when-cross-origin', 'data-music-frame': item.service
    });
    const after = h('span', { id: `${uid}-after`, tabindex: '-1', class: 'sr' }, 'End of player');
    const skip = h('a', { href: `#${uid}-after`, class: 'music-skip' }, 'Skip past player');
    skip.addEventListener('click', event => { event.preventDefault(); after.focus(); });
    const size = h('button', { type: 'button', class: 'ghost small', 'data-music-size': '' }, large ? 'Smaller' : 'Bigger');
    size.addEventListener('click', () => {
      const next = !getState().musicPrefs.large;
      update(state => { state.musicPrefs.large = next; });
      frame.height = String(next ? big : small);
      size.textContent = next ? 'Smaller' : 'Bigger';
    });
    const stop = h('button', { type: 'button', class: 'ghost small', 'data-music-stop': '' }, 'Stop');
    stop.addEventListener('click', () => {
      current = null;
      stage.replaceChildren();
      status.textContent = 'Player closed.';
      draw();
      if (!stop.dataset.quiet) root.querySelector('.music-chip')?.focus();
    });
    const open = h('a', { class: 'btn small', href: openUrl(item), target: '_blank', rel: 'noopener noreferrer', 'data-music-open': '' }, `Open in ${SERVICES[item.service]} ↗`);
    stage.replaceChildren(h('div', { class: 'music-bar' }, open, size, stop, skip), frame, after);
    status.textContent = `${item.name} loaded below: a ${SERVICES[item.service]} player with its own controls. Use Skip past player to move on.`;
    draw();
  }

  function ownList(state) {
    const items = state.musicPlaylists;
    if (!items.length) return null;
    const heading = h('h3', { id: `${uid}-own`, tabindex: '-1' }, 'Your playlists');
    const rows = items.map((item, index) => {
      const remove = h('button', { type: 'button', class: 'link-btn', 'data-remove-playlist': item.id, 'aria-label': `Remove ${item.name}` }, 'Remove');
      remove.addEventListener('click', () => {
        const removed = removePlaylist(item.id);
        if (current?.id === item.id) { current = null; stage.replaceChildren(); }
        draw();
        status.textContent = `${item.name} removed.`;
        const next = root.querySelectorAll('[data-remove-playlist]')[Math.min(index, items.length - 2)];
        (next || root.querySelector(`#${uid}-own`) || root.querySelector('.music-chip'))?.focus();
        toast(`${item.name} removed`, { actionLabel: 'Undo', duration: 6000, onAction: () => { update(next => { if (next.musicPlaylists.length < MAX_PLAYLISTS && !next.musicPlaylists.some(entry => entry.id === removed.id)) next.musicPlaylists = [...next.musicPlaylists, removed]; }); draw(); } });
      });
      const tags = item.for.map(id => ACTIVITIES.find(([key]) => key === id)?.[1]).filter(Boolean).join(', ');
      return h('li', {}, h('span', {}, h('strong', {}, item.name), h('small', {}, ` ${SERVICES[item.service]}${tags ? ` · ${tags}` : ''}`)), remove);
    });
    return h('details', { class: 'music-own' }, h('summary', {}, `Your playlists (${items.length})`), heading, h('ul', { class: 'music-own-list' }, ...rows));
  }

  draw();
  return root;
}

/** The "Add your playlist" form, in a dialog. Errors are shown next to the field and announced. */
export function openAdd(place = 'home', after = () => {}) {
  const link = h('input', { id: 'music-link', type: 'text', inputmode: 'url', autocomplete: 'off', maxlength: '500', required: '', 'aria-describedby': 'music-link-hint music-link-error', placeholder: 'https://open.spotify.com/playlist/…' });
  const hint = h('p', { class: 'field-note', id: 'music-link-hint' }, 'In Spotify, YouTube or Apple Music, open the playlist, tap Share, then Copy link, and paste it here.');
  const error = h('p', { class: 'field-error', id: 'music-link-error', role: 'alert' });
  const found = h('p', { class: 'field-note', 'aria-live': 'polite', 'data-link-found': '' });
  const name = h('input', { id: 'music-name', type: 'text', maxlength: '40', autocomplete: 'off', placeholder: 'e.g. Study mix' });
  const boxes = ACTIVITIES.map(([id, text]) => h('label', { class: 'option-row' }, h('input', { type: 'checkbox', value: id, ...(id === place ? { checked: '' } : {}) }), h('span', {}, text)));
  const save = h('button', {}, 'Save playlist');
  const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
  const form = h('form', { class: 'music-add-form', novalidate: '' },
    h('label', { for: 'music-link' }, 'Playlist or album link'), link, hint, error, found,
    h('label', { for: 'music-name' }, 'Name'), name,
    h('fieldset', { class: 'music-for' }, h('legend', {}, 'Use it for'), ...boxes),
    h('p', { class: 'field-note' }, 'Alterity can’t check what’s in a playlist. Choose clean versions where the app offers them. Links are saved on this device and in your account when signed in; nobody else sees them.'),
    h('div', { class: 'dialog-actions' }, cancel, save));
  const dialog = h('dialog', { class: 'dialog music-dialog', 'aria-labelledby': 'music-add-title' }, h('h2', { id: 'music-add-title' }, 'Add your playlist'), form);
  document.body.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  cancel.addEventListener('click', () => dialog.close());
  link.addEventListener('input', () => {
    const parsed = parsePlaylistLink(link.value);
    link.removeAttribute('aria-invalid');
    error.textContent = '';
    found.textContent = parsed ? `✓ ${SERVICES[parsed.service]} ${parsed.kind}` : '';
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const activities = boxes.map(label => label.querySelector('input')).filter(box => box.checked).map(box => box.value);
    const result = addPlaylist(link.value, name.value, activities);
    if (result.error) { link.setAttribute('aria-invalid', 'true'); error.textContent = result.error; link.focus(); return; }
    dialog.close();
    toast(`${result.item.name} saved`);
    after(result.item);
  });
  dialog.showModal();
  link.focus();
  return dialog;
}

/** Closes any player inside scope (when a hidden panel shouldn't keep playing). */
export function stopMusic(scope = document) {
  scope.querySelectorAll('[data-music-stop]').forEach(button => { button.dataset.quiet = '1'; button.click(); });
}

/** Puts a player into every [data-music-mount] on the page (its value is the place). */
export function mountMusic(scope = document) {
  scope.querySelectorAll('[data-music-mount]').forEach(slot => {
    if (slot.dataset.mounted) return;
    slot.dataset.mounted = '1';
    slot.replaceChildren(musicPlayer(slot.dataset.musicMount || 'home'));
  });
}

