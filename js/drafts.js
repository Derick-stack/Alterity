// Half-written words (a journal entry, a reflection, a letter, a chat message) are kept on this device until
// you save them, so leaving the page or a phone closing the app doesn't lose them. Drafts aren't synced.
import { RUN_KEYS } from './store.js';

const KEEP = 30 * 864e5;
/** How long a half-typed chat message waits. Later than that, it isn't what you came to ask. */
export const TODAY_ONLY = 12 * 3600_000;
function read() {
  try {
    const all = JSON.parse(localStorage.getItem(RUN_KEYS.drafts));
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  } catch { return {}; }
}
/** { text, … } or null when there's nothing half-written (or it's a month old). */
export function draftOf(id, keep = KEEP) {
  const draft = read()[id];
  return typeof draft?.text === 'string' && draft.text && Date.now() - Number(draft.at) < keep ? draft : null;
}
export function saveDraft(id, text, extra = {}) {
  const all = Object.fromEntries(Object.entries(read()).filter(([, draft]) => Date.now() - Number(draft?.at) < KEEP));
  if (text.trim()) all[id] = { ...extra, text: text.slice(0, 8000), at: Date.now() }; else delete all[id];
  try { if (Object.keys(all).length) localStorage.setItem(RUN_KEYS.drafts, JSON.stringify(all)); else localStorage.removeItem(RUN_KEYS.drafts); } catch { /* storage full: the text is still in the box */ }
}
export const clearDraft = id => saveDraft(id, '');
/** Puts back what you'd started in an empty field, and keeps it as you type. `extra` adds what else to remember. */
export function keepDraft(field, id, { extra = () => ({}), keep = KEEP } = {}) {
  const kept = draftOf(id, keep);
  if (kept && !field.value) field.value = kept.text;
  field.addEventListener('input', () => saveDraft(id, field.value, extra()));
  return kept;
}
