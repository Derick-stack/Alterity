// More than one chat with Meridian, kept on this device only (like the chat itself). The open chat always lives
// where it always has (lassitude-nadir-chat), so everything that reads it keeps working; the others wait under
// their own keys until you switch to them.
const OPEN_KEY = 'lassitude-nadir-chat';
const INDEX_KEY = 'alterity-chats';
const keyOf = id => `alterity-chat-${id}`;
const MAX_CHATS = 20;
const store = () => { try { return globalThis.localStorage; } catch { return null; } };
const read = (key, fallback) => { try { return JSON.parse(store()?.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { store()?.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** "Chem test help", from the first thing you said. */
export function titleOf(history = []) {
  const first = history.find(item => item.role === 'user' && item.text?.trim())?.text.trim().replace(/\s+/g, ' ') || '';
  return first ? (first.length > 40 ? `${first.slice(0, 38).replace(/\s+\S*$/, '')}…` : first) : 'New chat';
}

function index() {
  const saved = read(INDEX_KEY, null);
  if (saved?.active && Array.isArray(saved.list) && saved.list.some(item => item.id === saved.active)) return saved;
  const id = newId();
  const fresh = { active: id, list: [{ id, title: titleOf(read(OPEN_KEY, [])), at: Date.now() }] };
  write(INDEX_KEY, fresh);
  return fresh;
}

/** Your chats, newest first: [{ id, title, at, open }]. */
export function listChats() {
  const { active, list } = index();
  const open = read(OPEN_KEY, []);
  return list.map(item => (item.id === active ? { ...item, title: titleOf(open), at: open.at(-1)?.at || item.at, open: true } : item)).sort((a, b) => b.at - a.at);
}

function park(saved) {
  const open = read(OPEN_KEY, []);
  const item = saved.list.find(entry => entry.id === saved.active);
  if (item) { item.title = titleOf(open); item.at = open.at(-1)?.at || item.at; }
  write(keyOf(saved.active), open);
}

/** Puts the open chat away and opens `id`. Returns false if there's no such chat. */
export function switchChat(id) {
  const saved = index();
  if (id === saved.active) return true;
  if (!saved.list.some(item => item.id === id)) return false;
  park(saved);
  write(OPEN_KEY, read(keyOf(id), []));
  store()?.removeItem(keyOf(id));
  saved.active = id;
  return write(INDEX_KEY, saved);
}

/** Puts the open chat away (if it has anything in it) and starts an empty one. */
export function newChat() {
  const saved = index();
  const open = read(OPEN_KEY, []);
  if (!open.some(item => item.role === 'user')) return saved.active; // already a fresh chat
  park(saved);
  const id = newId();
  saved.list.push({ id, title: 'New chat', at: Date.now() });
  saved.active = id;
  // The oldest chats go once there are more than 20.
  saved.list.sort((a, b) => b.at - a.at);
  for (const gone of saved.list.splice(MAX_CHATS)) store()?.removeItem(keyOf(gone.id));
  if (!saved.list.some(item => item.id === id)) saved.list.unshift({ id, title: 'New chat', at: Date.now() });
  write(OPEN_KEY, []);
  write(INDEX_KEY, saved);
  return id;
}

/** Deletes the open chat and opens the next newest one (or a new, empty one). */
export function deleteOpenChat() {
  const saved = index();
  saved.list = saved.list.filter(item => item.id !== saved.active);
  const next = saved.list.sort((a, b) => b.at - a.at)[0];
  if (next) {
    write(OPEN_KEY, read(keyOf(next.id), []));
    store()?.removeItem(keyOf(next.id));
    saved.active = next.id;
  } else {
    const id = newId();
    saved.list = [{ id, title: 'New chat', at: Date.now() }];
    saved.active = id;
    write(OPEN_KEY, []);
  }
  write(INDEX_KEY, saved);
  return saved.active;
}

/** Every chat with its messages, newest first: [{ id, title, messages }]. */
export const everyChat = () => listChats().map(chat => ({ id: chat.id, title: chat.title, messages: chat.open ? read(OPEN_KEY, []) : read(keyOf(chat.id), []) }));

/** Every chat's keys (for "clear chat history"). */
export function allChatKeys() { return [OPEN_KEY, INDEX_KEY, ...index().list.map(item => keyOf(item.id))]; }

// Read by Settings, which shouldn't have to load Meridian itself to show them.
export const chatMessageCount = () => everyChat().reduce((sum, chat) => sum + chat.messages.length, 0);
export const SPEED_KEY = 'alterity-ai-speed';
/** How fast the AI has answered on this device lately (middle of the last few). */
export function replySpeed() {
  try {
    const list = JSON.parse(localStorage.getItem(SPEED_KEY) || '[]');
    if (!list.length) return null;
    const middle = values => { const sorted = values.filter(Boolean).sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
    return { count: list.length, first: middle(list.map(item => item.first)), total: middle(list.map(item => item.total)) };
  } catch { return null; }
}
