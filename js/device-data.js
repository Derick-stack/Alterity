// Everything about you on this device besides the main saved data ("lassitude", js/store.js): chats with Meridian,
// half-typed words, what Meridian proposed, your weather city, recent searches. One place knows it all, so deleting
// your data, signing out of a shared computer and switching profiles never leave a piece behind.
// Kept: the app's own settings for this device, and other profiles' things ("…@profile").
const KEEP = new Set(['alterity-entry', 'alterity-lock', 'alterity-profiles', 'alterity-whats-new', 'alterity-push', 'alterity-standalone-notice', 'alterity-folds']);
const keys = () => { try { return Object.keys(localStorage); } catch { return []; } };

/** The keys that belong to whoever is using the app now. */
export const personalKeys = () => keys().filter(key => /^(?:alterity|lassitude)-/.test(key) && !key.includes('@') && !KEEP.has(key));

/** Takes them off this device. Returns a function that puts them back (for Undo). */
export function clearPersonal() {
  const saved = personalKeys().map(key => [key, localStorage.getItem(key)]);
  saved.forEach(([key]) => localStorage.removeItem(key));
  return () => saved.forEach(([key, value]) => { try { localStorage.setItem(key, value); } catch { /* storage full */ } });
}

/** Puts the open profile's things away under its name, and brings out the other one's. */
export function swapPersonal(from, to) {
  personalKeys().forEach(key => { localStorage.setItem(`${key}@${from}`, localStorage.getItem(key)); localStorage.removeItem(key); });
  keys().filter(key => key.endsWith(`@${to}`) && key !== `lassitude@${to}`).forEach(key => { localStorage.setItem(key.slice(0, -(to.length + 1)), localStorage.getItem(key)); localStorage.removeItem(key); });
}

/** Everything a deleted profile had. */
export function dropProfile(id) { keys().filter(key => key.endsWith(`@${id}`)).forEach(key => localStorage.removeItem(key)); }
