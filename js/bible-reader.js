// Reads public-domain translations inside Alterity (from bible-api.com, no account or key), so a
// reading plan doesn't have to leave the app. Copyrighted translations (NIV, ESV, NLT, NABRE, RSV-CE)
// can't be shown here and still open on BibleGateway.
import { h } from './ui.js';

export const IN_APP = { KJV: 'kjv', WEB: 'web', DRA: 'dra' };
export const VERSIONS = [
  ['KJV', 'KJV (King James)'], ['WEB', 'WEB (World English)'], ['NIV', 'NIV'], ['ESV', 'ESV'], ['NLT', 'NLT'],
  ['NABRE', 'NABRE (Catholic)'], ['RSVCE', 'RSV Catholic Edition'], ['DRA', 'Douay-Rheims (Catholic)']
];
export const readsInApp = version => Boolean(IN_APP[version]);
const MAX_CHAPTERS = 6;
const cache = new Map();

/** [book, first, last] ranges → the chapters to fetch, capped so one day's reading stays small. */
export function chaptersFor(ranges) {
  return ranges.flatMap(([book, first, last]) => Array.from({ length: last - first + 1 }, (_, index) => `${book} ${first + index}`)).slice(0, MAX_CHAPTERS);
}

async function fetchChapter(reference, version, fetcher = fetch) {
  const id = `${version}|${reference}`;
  if (cache.has(id)) return cache.get(id);
  const response = await fetcher(`https://bible-api.com/${encodeURIComponent(reference)}?translation=${IN_APP[version]}`);
  if (!response.ok) throw new Error(`Couldn't load ${reference}`);
  const data = await response.json();
  const verses = (data.verses || []).map(verse => ({ verse: verse.verse, text: String(verse.text || '').replace(/\s+/g, ' ').trim() }));
  if (!verses.length) throw new Error(`Couldn't load ${reference}`);
  cache.set(id, verses);
  return verses;
}

/** Renders the passage into `target`: a heading per chapter and numbered verses. */
export async function readPassage(target, ranges, version, { fetcher = fetch } = {}) {
  target.replaceChildren(h('p', { class: 'field-note', role: 'status' }, 'Loading the passage…'));
  const chapters = chaptersFor(ranges);
  try {
    const loaded = [];
    for (const reference of chapters) loaded.push([reference, await fetchChapter(reference, version, fetcher)]);
    const more = ranges.reduce((sum, [, first, last]) => sum + last - first + 1, 0) > chapters.length;
    target.replaceChildren(
      ...loaded.flatMap(([reference, verses]) => [h('h4', { class: 'reader-chapter' }, reference), h('p', { class: 'reader-text' }, ...verses.flatMap(verse => [h('sup', {}, String(verse.verse)), ` ${verse.text} `]))]),
      ...(more ? [h('p', { class: 'field-note' }, `Showing the first ${chapters.length} chapters.`)] : []),
      h('p', { class: 'field-note' }, `${version === 'DRA' ? 'Douay-Rheims' : version === 'WEB' ? 'World English Bible' : 'King James Version'}, public domain.`));
    return true;
  } catch {
    target.replaceChildren(h('p', { class: 'field-note', role: 'alert' }, 'Couldn’t load the passage here (are you offline?). Use “Open on BibleGateway” instead.'));
    return false;
  }
}
