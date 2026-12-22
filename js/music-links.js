// Music links: reads pasted Spotify, YouTube and Apple Music share links and builds player addresses.
// No imports, so the store can use it to clean saved playlists. Only parsed IDs are kept; addresses are
// rebuilt from fixed templates, so a saved link can never point anywhere else.
export const ACTIVITIES = [['focus', 'Study'], ['workout', 'Workout'], ['worship', 'Worship'], ['rest', 'Rest']];
const ACTIVITY_IDS = ACTIVITIES.map(([id]) => id);
export const MAX_PLAYLISTS = 12;
export const SERVICES = { spotify: 'Spotify', youtube: 'YouTube', apple: 'Apple Music' };

/** Built-in playlists (Spotify). Named by sound, so "Study" choices don't overlap. */
export const BUILT_IN = [
  { id: 'b-piano', service: 'spotify', kind: 'playlist', ref: '37i9dQZF1DX4sWSpwq3LiO', name: 'Calm piano', for: ['focus', 'rest'], builtIn: true, note: 'No lyrics' },
  { id: 'b-chill', service: 'spotify', kind: 'playlist', ref: '6PWIR0OLsmkqvQtadsLW87', name: 'Chill', for: ['focus', 'rest'], builtIn: true, note: 'Has lyrics' },
  { id: 'b-study', service: 'spotify', kind: 'playlist', ref: '79Wv4yQ5vXS58RJqQUZP3b', name: 'Study mix', for: ['focus'], builtIn: true, note: 'Has lyrics' },
  { id: 'b-study-2', service: 'spotify', kind: 'playlist', ref: '36IPhRzixWA0sxvvumIZiu', name: 'Study mix 2', for: ['focus'], builtIn: true, note: 'Has lyrics' },
  { id: 'b-workout', service: 'spotify', kind: 'playlist', ref: '0EfRmgN2SQENiI8U0PwWmK', name: 'Workout', for: ['workout'], builtIn: true, note: 'Upbeat, may have lyrics' },
  { id: 'b-worship', service: 'spotify', kind: 'playlist', ref: '37i9dQZF1DXcfZ6moR6J0P', name: 'Worship', for: ['worship', 'workout', 'rest'], builtIn: true, note: 'Worship songs' }
];

// What each service's IDs look like. Checked when a link is pasted and again before every use.
const ID = {
  spotify: /^[A-Za-z0-9]{22}$/,
  youtube: /^(PL|OLAK5uy_)[A-Za-z0-9_-]{10,60}$/,
  apple: /^(pl\.[A-Za-z0-9-]{1,64}|\d{1,12})$/
};
const KINDS = { spotify: ['playlist', 'album'], youtube: ['playlist'], apple: ['playlist', 'album'] };
const SPOTIFY_HOSTS = ['open.spotify.com'];
const YOUTUBE_HOSTS = ['www.youtube.com', 'youtube.com', 'm.youtube.com', 'music.youtube.com'];
const APPLE_HOSTS = ['music.apple.com'];

/**
 * Reads a pasted share link. Returns { service, kind, ref, region?, slug? } or null.
 * Only https links on the exact hosts above, with a well-formed playlist or album ID, are accepted;
 * anything else (other sites, look-alike hosts, javascript:, short links that redirect) is refused.
 */
export function parsePlaylistLink(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text || text.length > 500) return null;
  const uri = text.match(/^spotify:(playlist|album):([A-Za-z0-9]{22})$/);
  if (uri) return { service: 'spotify', kind: uri[1], ref: uri[2] };
  let url;
  try { url = new URL(text); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;
  if (SPOTIFY_HOSTS.includes(host)) {
    const match = path.match(/^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(playlist|album)\/([A-Za-z0-9]{22})\/?$/i);
    return match && ID.spotify.test(match[2]) ? { service: 'spotify', kind: match[1].toLowerCase(), ref: match[2] } : null;
  }
  if (YOUTUBE_HOSTS.includes(host)) {
    if (!/^\/(playlist|watch)\/?$/.test(path)) return null;
    const list = url.searchParams.get('list') || '';
    return ID.youtube.test(list) ? { service: 'youtube', kind: 'playlist', ref: list } : null;
  }
  if (APPLE_HOSTS.includes(host)) {
    const match = path.match(/^\/([a-z]{2})\/(playlist|album)\/(?:([^/]{0,160})\/)?(pl\.[A-Za-z0-9-]{1,64}|\d{1,12})\/?$/i);
    if (!match || !ID.apple.test(match[4])) return null;
    let slug = '';
    try { slug = decodeURIComponent(match[3] || ''); } catch { slug = ''; }
    return { service: 'apple', kind: match[2].toLowerCase(), ref: match[4], region: match[1].toLowerCase(), slug: safeSlug(slug) };
  }
  return null;
}
const safeSlug = text => String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'playlist';

/** True when a saved item still has a valid service, kind and ID. */
export function validItem(item) {
  if (!item || !SERVICES[item.service] || !KINDS[item.service].includes(item.kind) || !ID[item.service].test(item.ref || '')) return false;
  return item.service !== 'apple' || /^[a-z]{2}$/.test(item.region || '');
}

/** The player address, built only from checked parts. Returns '' for anything invalid. */
export function embedUrl(item) {
  if (!validItem(item)) return '';
  if (item.service === 'spotify') return `https://open.spotify.com/embed/${item.kind}/${item.ref}`;
  if (item.service === 'youtube') return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(item.ref)}&rel=0`;
  return `https://embed.music.apple.com/${item.region}/${item.kind}/${safeSlug(item.slug)}/${item.ref}`;
}

/** The link that opens the playlist in the service's own app (or site). */
export function openUrl(item) {
  if (!validItem(item)) return '';
  if (item.service === 'spotify') return `https://open.spotify.com/${item.kind}/${item.ref}`;
  if (item.service === 'youtube') return `https://www.youtube.com/playlist?list=${encodeURIComponent(item.ref)}`;
  return `https://music.apple.com/${item.region}/${item.kind}/${safeSlug(item.slug)}/${item.ref}`;
}

// Player sizes. Compact first; YouTube's player must be at least 200 px tall under its terms.
export const HEIGHT = { spotify: [152, 352], youtube: [220, 315], apple: [175, 450] };

/** Cleans saved playlists on load: valid ones only, at most 12, names clipped, no duplicates. */
export function normalizePlaylists(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).filter(item => {
    if (!validItem(item)) return false;
    const key = `${item.service}:${item.kind}:${item.ref}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MAX_PLAYLISTS).map(item => ({
    id: typeof item.id === 'string' && /^[\w-]{1,40}$/.test(item.id) ? item.id : `p-${Math.random().toString(36).slice(2, 10)}`,
    service: item.service, kind: item.kind, ref: item.ref,
    ...(item.service === 'apple' ? { region: item.region, slug: safeSlug(item.slug) } : {}),
    name: String(item.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'My playlist',
    for: [...new Set((Array.isArray(item.for) ? item.for : []).filter(id => ACTIVITY_IDS.includes(id)))]
  }));
}

/** Cleans music preferences: the last pick per place (home, focus, workout, worship), compact or large. */
export function normalizeMusicPrefs(value) {
  const prefs = value && typeof value === 'object' ? value : {};
  const pick = prefs.pick && typeof prefs.pick === 'object' ? prefs.pick : {};
  return {
    pick: Object.fromEntries(['home', ...ACTIVITY_IDS].filter(place => typeof pick[place] === 'string' && /^[\w-]{1,40}$/.test(pick[place])).map(place => [place, pick[place]])),
    large: prefs.large === true
  };
}

