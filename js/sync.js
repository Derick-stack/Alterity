import { clearData, getState, update } from './store.js';
import { supabaseConfigured } from './config.js';
import { pageBusy, showFresh } from './fresh.js';
import { loadAgain } from './ui.js';

export { pageBusy };

let clientPromise;
let syncing = false;
let syncTimer = 0;
let unsubscribe = null;
let lastSyncSignature = '';
let stopRefresh = null;
let retryDelay = 15_000;

// ---------- Sync status, shown on the account chip and the Account page ----------
// state: 'off' (signed out or not syncing), 'syncing', 'ok' or 'error'. "at" is the last good sync.
let status = { state: 'off', at: '', message: '' };
export const syncStatus = () => ({ ...status, at: status.at || getState().accountSync?.lastSyncedAt || '' });
function setStatus(state, message = '') {
  status = { state, message, at: state === 'ok' ? new Date().toISOString() : status.at };
  if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('sync-status', { detail: syncStatus() }));
}

async function getClient() {
  if (!supabaseConfigured) return null;
  clientPromise ||= import('./auth.js').then(module => module.supabase);
  return clientPromise;
}

export function hasGuestData(state = getState()) {
  const builtInHabits = ['workout', 'scripture', 'water', 'focus'];
  const customizedHabits = state.habitDefinitions.some(habit => !builtInHabits.includes(habit.id) || habit.archived || habit.schedule?.type !== 'daily');
  // Finishing the welcome steps alone isn't worth asking about: a fresh device just loads the account.
  return Boolean(state.name || state.xp || state.plant || customizedHabits || Object.keys(state.habitLogs).length || Object.keys(state.habits).length || state.calendarEvents.length || state.workoutSessions.length || state.workoutRoutines.some(routine => !routine.programId) || state.journal.length || state.prayerEntries.length || state.prayerRequests.length || state.scriptureCards.length || state.gratitude.length || state.focusSessions.length || state.focusTasks.length || state.studyNotes.length || Object.keys(state.studyCards).length || state.goals.length || state.miles.length || state.vision.length || state.workoutPosts.length || Object.keys(state.water).length || Object.keys(state.prayer).length);
}

export async function syncOnSignIn(user, confirmDialog, toast) {
  const client = await getClient();
  if (!client || !user) return { ok: false, reason: 'not-configured' };
  setStatus('syncing');
  let state = getState();
  let sync = state.accountSync || {};
  if (sync.migratedUserId && sync.migratedUserId !== user.id) {
    const confirmed = await confirmDialog({
      title: 'Switch accounts?',
      message: 'This browser has another account’s things in it. They are never added to the one you just signed in to. If something hasn’t synced yet, export it first: switching clears this browser and loads your account.',
      confirmLabel: 'Switch account',
      danger: true
    });
    if (!confirmed) { setStatus('off'); return { ok: false, reason: 'declined', accountSwitch: true }; }
    clearData();
    state = getState();
    sync = state.accountSync;
  }
  if (sync.migratedUserId !== user.id && hasGuestData(state)) {
    const combine = await confirmDialog({
      title: 'This device has its own data',
      message: 'Things you did here before signing in (habits, workouts, notes, plans and settings) can be added to your account, so they show on your other devices too. No passwords are included.',
      confirmLabel: 'Combine with my account'
    });
    if (!combine) {
      const replace = await confirmDialog({
        title: 'Use your account only?',
        message: 'This device will load your account, and what was done here before signing in is removed from this device. Export it first in Settings if you need it. Cancel signs you out, and this device stays a guest.',
        confirmLabel: 'Use my account only',
        danger: true
      });
      if (!replace) { setStatus('off'); return { ok: false, reason: 'declined' }; }
      clearData();
      state = getState();
    }
  }
  if (sync.migratedUserId !== user.id && hasGuestData(state)) {
    // Read the account first so guest data is added to it rather than replacing its settings.
    const existing = await downloadState(client);
    if (!existing.ok) { toast(`Could not sync guest data: ${existing.message}`); setStatus('error', existing.message); return existing; }
    const mine = getState();
    const merged = withAccountSettings(mine, existing.data);
    const result = await uploadState(client, user.id, merged, false);
    if (!result.ok) { toast(`Could not sync guest data: ${result.message}`); setStatus('error', result.message); return result; }
    markSent(user.id, mine, merged, true);
  } else if (sync.migratedUserId !== user.id) {
    // A fresh device: nothing here is worth sending yet, so only what's added from now on counts as new. (Saved once
    // first, so the starter habits read the same as they will later and aren't taken for changes.)
    update(() => {});
    markSent(user.id, getState(), null, true);
  }
  const start = getState();
  const result = await exchange(client, user.id);
  if (!result.ok) { toast(`${result.sending ? 'Could not sync local changes' : 'Cloud sync could not load'}: ${result.message}`); setStatus('error', result.message); return result; }
  await startAutoSync(user.id, client, toast);
  setStatus('ok');
  // Whether the account had something this device didn't show yet.
  return { ok: true, changed: Boolean(result.merged) && !sameRows(buildRows(user.id, start), buildRows(user.id, getState())) };
}

/** The same rows, in any order: the database sorts them its own way, and lists carry their place (`listPlace`). */
function sameRows(a, b) {
  return Object.keys(a).every(table => {
    const fields = keyFields[table] || ['user_id']; const sorted = rows => [...rows].sort((x, y) => (rowKey(fields, x) < rowKey(fields, y) ? -1 : 1));
    return same(sorted(a[table]), sorted(b[table]));
  });
}

/** Remembers what the account has from this device: `snapshot` is the state that was sent. `halfway`: the account's own copy is still to come, so this isn't "last synced" yet. */
function markSent(userId, snapshot, sent = snapshot, halfway = false) {
  lastSyncSignature = syncSignature(snapshot);
  update(state => { state.accountSync = { ...state.accountSync, migratedUserId: userId, ...(halfway ? {} : { lastSyncedAt: new Date().toISOString() }), snapshotHash: lastSyncSignature, syncedKeys: sent ? rowKeys(userId, sent) : {} }; });
}

/**
 * Sends what's new here, then takes the account's copy. Things get added and deleted while that's going on (the app
 * syncs as each page opens), so the copy is only taken when nothing changed here since it was sent; otherwise the new
 * change goes up first and it starts over. Someone who keeps going is left alone: `later` says to send it in a moment.
 */
async function exchange(client, userId) {
  let sentThisRound = false;
  for (let round = 0; round < 5; round += 1) {
    sentThisRound = false;
    const snapshot = getState();
    const known = snapshot.accountSync || {};
    // (A device that lost track of its last sync sends everything once: better twice in the account than gone.)
    if (known.migratedUserId === userId && known.snapshotHash !== syncSignature(snapshot)) {
      const sent = await uploadState(client, userId, snapshot, true);
      if (!sent.ok) return { ...sent, sending: true };
      markSent(userId, snapshot, snapshot, true);
      sentThisRound = true;
      if (syncSignature(getState()) !== lastSyncSignature) continue;
    }
    const before = syncSignature(getState());
    // Read the account's change number first (one tiny row): unchanged since the last full download here, and
    // nothing was sent this round, means there's nothing new to take, so the whole account isn't pulled again.
    const mark = await readMark(client, userId);
    const seen = getState().accountSync || {};
    if (mark && seen.cloudMark === mark && seen.cloudMarkUser === userId && sentThisRound === false) {
      update(state => { state.accountSync = { ...state.accountSync, lastSyncedAt: new Date().toISOString() }; });
      return { ok: true, merged: false, unchanged: true };
    }
    const downloaded = await downloadState(client);
    if (!downloaded.ok) return downloaded;
    // Nothing in the account yet: that's as synced as it gets.
    if (!downloaded.data) { update(state => { state.accountSync = { ...state.accountSync, lastSyncedAt: new Date().toISOString() }; }); return { ok: true }; }
    if (syncSignature(getState()) !== before) continue;
    mergeCloudState(downloaded.data, userId);
    lastSyncSignature = syncSignature(getState());
    // The number read before this download: a change made elsewhere since then moves it, so it's taken next time.
    if (mark) update(state => { state.accountSync = { ...state.accountSync, cloudMark: mark, cloudMarkUser: userId }; });
    return { ok: true, merged: true };
  }
  return { ok: true, later: true };
}

async function startAutoSync(userId, client, toast) {
  unsubscribe?.();
  unsubscribe = null;
  const { subscribe } = await import('./store.js');
  startRefresh(userId, client, toast);
  unsubscribe = subscribe(state => {
    if (syncing || state.accountSync.migratedUserId !== userId || syncSignature(state) === lastSyncSignature) return;
    queueSync(userId, client, toast);
  });
  if (syncSignature(getState()) !== lastSyncSignature) queueSync(userId, client, toast);
}

export function stopAutoSync() {
  setStatus('off');
  unsubscribe?.();
  unsubscribe = null;
  window.clearTimeout(syncTimer);
  stopRefresh?.();
  stopRefresh = null;
}

// ---------- Picking up the other device's changes ----------
// A phone that resumes the app from the background, or a laptop tab left open, never reloads, so check
// the cloud when the page comes back into view, when the connection returns, and every 2 minutes while
// it's on screen. Local changes are sent (and merged) first, so nothing typed here is lost.
let refreshing = false;
let lastRefresh = 0;
const REFRESH_EVERY = 120_000;

function showRemoteChanges(toast, resumed) {
  if (resumed) { showFresh(); return; }
  toast('Updated with changes from your other device.', { actionLabel: 'Refresh', duration: 8000, onAction: loadAgain });
}

export async function refreshFromCloud(userId, client, toast, { resumed = false } = {}) {
  if (syncing || refreshing || !navigator.onLine) return { ok: false, reason: 'busy' };
  refreshing = true;
  lastRefresh = Date.now();
  try {
    window.clearTimeout(syncTimer);
    const start = getState();
    const result = await exchange(client, userId);
    if (!result.ok) { setStatus('error', result.message); return result; }
    // Still changing here: that goes up in a moment, and the other device's changes come with the next check.
    if (result.later) { queueSync(userId, client, toast); return { ok: false, reason: 'changed' }; }
    // Compared as saved rows: the database hands fields back in its own order, which isn't a change.
    const changed = Boolean(result.merged) && !sameRows(buildRows(userId, start), buildRows(userId, getState()));
    if (changed) showRemoteChanges(toast, resumed);
    setStatus('ok');
    return { ok: true, changed };
  } catch (error) {
    setStatus('error', error instanceof Error ? error.message : 'Refresh failed');
    return { ok: false, message: error instanceof Error ? error.message : 'Refresh failed' };
  } finally {
    refreshing = false;
  }
}

function startRefresh(userId, client, toast) {
  stopRefresh?.();
  lastRefresh = Date.now();
  const onVisible = () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRefresh > 5_000) void refreshFromCloud(userId, client, toast, { resumed: true });
  };
  const onOnline = () => { void refreshFromCloud(userId, client, toast, { resumed: true }); };
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible' && Date.now() - lastRefresh >= REFRESH_EVERY) void refreshFromCloud(userId, client, toast);
  }, 15_000);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', onVisible);
  window.addEventListener('online', onOnline);
  stopRefresh = () => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', onVisible);
    window.removeEventListener('online', onOnline);
  };
}

function syncSignature(state) {
  const { accountSync, ...syncable } = state;
  return JSON.stringify(syncable);
}

function queueSync(userId, client, toast) {
  window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(async () => {
    const snapshot = getState();
    const signature = syncSignature(snapshot);
    setStatus('syncing');
    const result = await uploadState(client, userId, snapshot, true);
    if (!result.ok) {
      // Don't give up: try again with growing gaps (15 s up to 5 min), and when the connection returns.
      if (status.state !== 'error') toast(`Couldn’t sync right now: ${result.message}. It will keep trying.`);
      setStatus('error', result.message);
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(() => queueSync(userId, client, toast), retryDelay);
      retryDelay = Math.min(retryDelay * 2, 300_000);
      return;
    }
    retryDelay = 15_000;
    setStatus('ok');
    lastSyncSignature = signature;
    update(state => { state.accountSync = { ...state.accountSync, lastSyncedAt: new Date().toISOString(), snapshotHash: signature, syncedKeys: rowKeys(userId, snapshot) }; });
    if (syncSignature(getState()) !== lastSyncSignature) queueSync(userId, client, toast);
  }, 1200);
}

async function upsertRows(client, table, rows, conflict) {
  if (!rows.length) return { data: [], error: null };
  return client.from(table).upsert(rows, { onConflict: conflict });
}

// The database keeps no order, so every list row carries its place in the list. In lists that grow at the front
// (newest first) places count from the back, so adding one doesn't move, and re-send, all the others.
const placed = (item, index) => ({ ...item, listPlace: index });
const placedNewest = (item, index, list) => ({ ...item, listPlace: list.length - 1 - index });
const madeAt = item => Number(item.finishedAt || item.at || item.createdAt || item.updatedAt) || Date.parse(`${item.date || item.d}T12:00:00`) || 0;
/** Rows back in the order the app had them. Rows saved before they carried a place are the older ones, by date. */
function inOrder(rows, newestFirst = false) {
  const place = item => (Number.isInteger(item.listPlace) ? item.listPlace : -1);
  const items = rows.map(row => row.data).sort((a, b) => place(a) - place(b) || madeAt(a) - madeAt(b));
  if (newestFirst) items.reverse();
  return items.map(({ listPlace, ...item }) => item);
}

// The reminder server finds repeating events by this column. Its first version takes every kind of repeat for weekly, so
// monthly and yearly ones say they don't repeat here; the event itself (`data`) has the real one, which is what's read back.
const serverRecurrence = recurrence => (['monthly', 'yearly'].includes(recurrence?.frequency) ? { ...recurrence, frequency: 'none', shown: recurrence.frequency } : recurrence);

function buildRows(userId, state) {
  const base = { user_id: userId };
  return {
    profiles: [{ ...base, display_name: state.name, avatar: state.avatar || '' }],
    settings: [{ ...base, data: { name: state.name, xp: state.xp, theme: state.theme, light: state.light, appPrefs: state.appPrefs, reminders: state.reminders, focusPrefs: state.focusPrefs, workoutPrefs: state.workoutPrefs, workoutExperience: state.workoutExperience, workoutDays: state.workoutDays, profileGoals: state.profileGoals, starterHabits: state.starterHabits, onboarding: state.onboarding, firstWeek: state.firstWeek, habitXP: state.habitXP, focusXP: state.focusXP, habitFreezeWeeks: state.habitFreezeWeeks, habits: state.habits, custom: state.custom, devotionalRead: state.devotionalRead, chal: state.chal, plant: state.plant, workoutLogs: state.workoutLogs, miles: state.miles, vision: state.vision, faithPlan: state.faithPlan, worshipSeries: state.worshipSeries, studyNotes: state.studyNotes, studyNotebooks: state.studyNotebooks, studyCards: state.studyCards, studyExams: state.studyExams, dailyPicks: state.dailyPicks, dailyChecks: state.dailyChecks, studyDays: state.studyDays, dailyDone: state.dailyDone, biblePlan: state.biblePlan, restDay: state.restDay, hiddenSections: state.hiddenSections, studyTests: state.studyTests, studyMissed: state.studyMissed, studyGrades: state.studyGrades, floorLogs: state.floorLogs, studyWeights: state.studyWeights, studyPrefs: state.studyPrefs, studyMemory: state.studyMemory, glossary: state.glossary, meridianCorrections: state.meridianCorrections, cardioLogs: state.cardioLogs, sleepLogs: state.sleepLogs, yearWord: state.yearWord, lifeWheel: state.lifeWheel, futureLetters: state.futureLetters, tomorrowPlan: state.tomorrowPlan, buildProfile: state.buildProfile } }],
    habits: state.habitDefinitions.map(habit => ({ ...base, habit_id: habit.id, title: habit.title, schedule: habit.schedule, archived: habit.archived, sort_order: habit.order })),
    habit_logs: Object.entries(state.habitLogs).flatMap(([date, logs]) => Object.entries(logs).map(([habitId, log]) => ({ ...base, habit_id: habitId, log_date: date, status: log.status, note: log.note || '', frozen: Boolean(log.freeze), updated_at: toTimestamp(log.updatedAt) }))),
    workouts: state.workoutRoutines.map((routine, index) => ({ ...base, routine_id: routine.id, title: routine.title, schedule_days: routine.days, data: placed(routine, index) })),
    workout_sessions: state.workoutSessions.map((session, index, list) => ({ ...base, session_id: session.id, session_date: session.date, data: placedNewest(session, index, list) })),
    workout_posts: state.workoutPosts.map((post, index, list) => ({ ...base, post_id: post.id, post_date: post.date, data: placedNewest(post, index, list) })),
    calendar_events: state.calendarEvents.map((event, index) => ({ ...base, event_id: event.id, event_date: event.date, title: event.title, event_type: event.type, event_time: event.time || '09:00', recurrence: serverRecurrence(event.recurrence), data: placed(event, index) })),
    goals: state.goals.map((goal, index) => ({ ...base, entry_id: goal.id || `goal-${index}-${goal.title || goal.t}`, title: goal.title || goal.t, due_date: goal.dueDate || null, data: placed(goal, index) })),
    journal_entries: state.journal.map((entry, index, list) => ({ ...base, entry_id: entry.id || `journal-${entry.date}-${index}`, entry_date: entry.date || entry.d, kind: entry.type || 'reflection', data: placedNewest(entry, index, list) })),
    prayer_entries: state.prayerEntries.map((entry, index, list) => ({ ...base, entry_id: entry.id, entry_date: entry.date, data: placedNewest(entry, index, list) })),
    prayer_requests: state.prayerRequests.map((entry, index, list) => ({ ...base, entry_id: entry.id, entry_date: entry.date, data: placedNewest(entry, index, list) })),
    scripture_cards: state.scriptureCards.map((entry, index) => ({ ...base, card_id: entry.id, reference: entry.reference, due_date: entry.dueDate, data: placed(entry, index) })),
    gratitude_entries: state.gratitude.map((entry, index, list) => ({ ...base, entry_id: entry.id, entry_date: entry.date, data: placedNewest(entry, index, list) })),
    focus_sessions: state.focusSessions.map((entry, index, list) => ({ ...base, session_id: entry.id, session_date: entry.date, data: placedNewest(entry, index, list) })),
    focus_tasks: state.focusTasks.map((entry, index) => ({ ...base, task_id: entry.id, title: entry.title, data: placed(entry, index) })),
    focus_garden: state.gardenHistory.map((entry, index, list) => ({ ...base, entry_id: entry.sessionId || `garden-${index}`, entry_date: entry.date, outcome: entry.outcome, data: placedNewest(entry, index, list) })),
    water_logs: Object.entries(state.water).map(([date, amount]) => ({ ...base, log_date: date, amount })),
    prayer_time_logs: Object.entries(state.prayer).map(([date, minutes]) => ({ ...base, log_date: date, minutes })),
    future_items: [
      ...state.miles.map((item, index) => ({ ...base, entry_id: item.id || `milestone-${index}-${item.title || item.t}`, kind: 'milestone', data: placed(item, index) })),
      ...state.vision.map((item, index) => ({ ...base, entry_id: item.id || `vision-${index}-${item.title || item.t}`, kind: 'vision', data: placed(item, index) }))
    ]
  };
}

const conflictKeys = {
  profiles: 'user_id', settings: 'user_id', habits: 'user_id,habit_id', habit_logs: 'user_id,habit_id,log_date',
  workouts: 'user_id,routine_id', workout_sessions: 'user_id,session_id', workout_posts: 'user_id,post_id',
  calendar_events: 'user_id,event_id', goals: 'user_id,entry_id', journal_entries: 'user_id,entry_id',
  prayer_entries: 'user_id,entry_id', prayer_requests: 'user_id,entry_id', scripture_cards: 'user_id,card_id',
  gratitude_entries: 'user_id,entry_id', focus_sessions: 'user_id,session_id', focus_tasks: 'user_id,task_id',
  focus_garden: 'user_id,entry_id', water_logs: 'user_id,log_date', prayer_time_logs: 'user_id,log_date', future_items: 'user_id,entry_id'
};

const keyFields = {
  habits: ['habit_id'], habit_logs: ['habit_id', 'log_date'], workouts: ['routine_id'],
  workout_sessions: ['session_id'], workout_posts: ['post_id'], calendar_events: ['event_id'],
  goals: ['entry_id'], journal_entries: ['entry_id'], prayer_entries: ['entry_id'],
  prayer_requests: ['entry_id'], scripture_cards: ['card_id'], gratitude_entries: ['entry_id'],
  focus_sessions: ['session_id'], focus_tasks: ['task_id'], focus_garden: ['entry_id'],
  water_logs: ['log_date'], prayer_time_logs: ['log_date'], future_items: ['entry_id']
};

// habit_logs.updated_at is timestamptz; local logs keep epoch milliseconds (or an ISO string from older syncs).
function toTimestamp(value) {
  const time = typeof value === 'string' ? Date.parse(value) : Number(value);
  return new Date(Number.isFinite(time) && time > 0 ? time : Date.now()).toISOString();
}

function rowKey(fields, row) {
  return fields.map(field => String(row[field])).join('\u0001');
}

// The keys of every row this browser has seen in the cloud. Only these may be pruned, so rows that
// another device added after this browser last synced are never deleted from here.
function rowKeys(userId, state) {
  const rows = buildRows(userId, state);
  return Object.fromEntries(Object.entries(keyFields).map(([table, fields]) => [table, rows[table].map(row => rowKey(fields, row))]));
}

const MAP_SETTINGS = ['habitXP', 'focusXP', 'habitFreezeWeeks', 'habits', 'devotionalRead', 'chal', 'studyCards', 'studyExams', 'dailyChecks', 'studyDays', 'dailyDone', 'floorLogs', 'studyWeights', 'studyGrades', 'sleepLogs'];
const LIST_SETTINGS = ['custom', 'workoutLogs', 'miles', 'vision', 'studyNotes', 'studyNotebooks', 'profileGoals', 'starterHabits', 'futureLetters'];

function unionList(account, guest) {
  const keyOf = item => (item && typeof item === 'object' && item.id ? `id:${item.id}` : JSON.stringify(item));
  const seen = new Set(account.map(keyOf));
  return [...account, ...guest.filter(item => !seen.has(keyOf(item)))];
}

// Combines guest data with an account that already has settings: the account keeps its preferences,
// lists and day maps are combined, and counters keep the higher value.
function withAccountSettings(state, cloud) {
  const settings = cloud?.settings?.[0]?.data;
  const profile = cloud?.profiles?.[0];
  if (!settings) return state;
  const merged = { ...state };
  Object.entries(settings).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (MAP_SETTINGS.includes(key)) merged[key] = { ...(state[key] || {}), ...value };
    else if (LIST_SETTINGS.includes(key) && Array.isArray(value)) merged[key] = unionList(value, Array.isArray(state[key]) ? state[key] : []);
    else if (key === 'xp' || key === 'plant') merged[key] = Math.max(Number(value) || 0, Number(state[key]) || 0);
    else merged[key] = value;
  });
  if (profile?.display_name) merged.name = profile.display_name;
  if (profile?.avatar) merged.avatar = profile.avatar;
  return merged;
}


// ---------- Merging the settings row ----------
// Notes, flashcards and preferences travel in one settings row. Before writing it, read the cloud copy:
// if another device changed it since this one last synced, combine the two instead of overwriting.
// "base" is what this device last synced (accountSync.snapshotHash holds that state as JSON).
export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}
const same = (a, b) => stableStringify(a) === stableStringify(b);
const isPlain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const hasIds = list => list.length > 0 && list.every(item => isPlain(item) && typeof item.id === 'string');

function mergeList(base, local, cloud) {
  if (hasIds([...local, ...cloud])) {
    const baseById = new Map((Array.isArray(base) ? base : []).filter(isPlain).map(item => [item.id, item]));
    const cloudById = new Map(cloud.map(item => [item.id, item]));
    const localIds = new Set(local.map(item => item.id));
    const out = [];
    for (const item of local) {
      const old = baseById.get(item.id);
      if (!cloudById.has(item.id)) {
        // Missing from the cloud: another device deleted it, unless it is new here or changed here since.
        if (!old || !same(old, item)) out.push(item);
        continue;
      }
      const other = cloudById.get(item.id);
      const changedHere = !old || !same(old, item);
      const changedThere = !old || !same(old, other);
      if (changedHere && changedThere && Number(item.updatedAt) !== Number(other.updatedAt) && Number.isFinite(Number(item.updatedAt)) && Number.isFinite(Number(other.updatedAt))) {
        out.push(Number(other.updatedAt) > Number(item.updatedAt) ? other : item);
      } else out.push(mergeValue(old, item, other));
    }
    for (const item of cloud) {
      if (localIds.has(item.id)) continue;
      const old = baseById.get(item.id);
      // Only in the cloud: new from another device, unless it was deleted here (and not changed there).
      if (!old || !same(old, item)) out.push(item);
    }
    return out;
  }
  const baseKeys = new Set((Array.isArray(base) ? base : []).map(stableStringify));
  const localKeys = new Set(local.map(stableStringify));
  const cloudKeys = new Set(cloud.map(stableStringify));
  const keep = (item, otherSide) => !baseKeys.has(stableStringify(item)) || otherSide.has(stableStringify(item));
  const out = local.filter(item => keep(item, cloudKeys));
  cloud.forEach(item => { const key = stableStringify(item); if (!localKeys.has(key) && keep(item, localKeys)) out.push(item); });
  return out;
}

/** Three-way merge: what changed on only one side wins; both sides changed merges inside lists and objects. */
export function mergeValue(base, local, cloud, key = '') {
  if (cloud === undefined) return local;
  if (local === undefined) return cloud;
  if (same(local, cloud)) return local;
  if (base !== undefined && same(local, base)) return cloud;
  if (base !== undefined && same(cloud, base)) return local;
  if (key === 'xp' && [base, local, cloud].every(value => Number.isFinite(Number(value)))) return Math.max(0, Number(local) + Number(cloud) - Number(base));
  if (Array.isArray(local) && Array.isArray(cloud)) return mergeList(base, local, cloud);
  if (isPlain(local) && isPlain(cloud)) {
    const old = isPlain(base) ? base : {};
    const out = {};
    new Set([...Object.keys(local), ...Object.keys(cloud)]).forEach(name => {
      const inLocal = name in local;
      const inCloud = name in cloud;
      // Deleted on one side and untouched on the other: stays deleted.
      if (!inLocal && name in old && same(cloud[name], old[name])) return;
      if (!inCloud && name in old && same(local[name], old[name])) return;
      const value = mergeValue(old[name], local[name], cloud[name]);
      if (value !== undefined) out[name] = value;
    });
    return out;
  }
  return local;
}

/** Combines this device's settings with the cloud's, given what this device last synced. */
export function mergeSettings(base, local, cloud) {
  const out = {};
  new Set([...Object.keys(local || {}), ...Object.keys(cloud || {})]).forEach(key => {
    const value = mergeValue(base?.[key], local?.[key], cloud?.[key], key);
    if (value !== undefined) out[key] = value;
  });
  return out;
}

// Rows whose content differs from the last synced copy (habit_logs' updated_at is ignored: it is
// filled with "now" when a log has no time, which would make every old log look changed).
function changedRows(table, rows, previous) {
  const fields = keyFields[table] || ['user_id'];
  const strip = row => { if (table !== 'habit_logs') return row; const { updated_at, ...rest } = row; return rest; };
  const old = new Map(previous.map(row => [rowKey(fields, row), stableStringify(strip(row))]));
  return rows.filter(row => old.get(rowKey(fields, row)) !== stableStringify(strip(row)));
}

// Deletes by key in batches ("in" lists), instead of reading every key back and deleting one by one.
async function deleteRows(client, userId, table, fields, keys) {
  if (!keys.length) return null;
  const [first, second] = fields;
  const groups = new Map();
  keys.forEach(parts => { const group = second ? parts[0] : ''; groups.set(group, [...(groups.get(group) || []), second ? parts[1] : parts[0]]); });
  for (const [group, values] of groups) {
    for (let start = 0; start < values.length; start += 200) {
      let query = client.from(table).delete().eq('user_id', userId);
      if (second) query = query.eq(first, group).in(second, values.slice(start, start + 200));
      else query = query.in(first, values.slice(start, start + 200));
      const { error } = await query;
      if (error) return error;
    }
  }
  return null;
}

function syncedBase(state) {
  try { return state.accountSync?.snapshotHash ? JSON.parse(state.accountSync.snapshotHash) : null; } catch { return null; }
}

/** The rows as this device last synced them, or null when that isn't known in full (then everything is sent). */
function syncedRows(userId, base) {
  try { return base ? buildRows(userId, base) : null; } catch { return null; }
}
async function uploadState(client, userId, state, prune = false) {
  syncing = true;
  try {
    const rows = buildRows(userId, state);
    const base = prune ? syncedBase(state) : null;
    const before = syncedRows(userId, base);
    if (prune) {
      const { data: cloudRows, error: readError } = await client.from('settings').select('data').eq('user_id', userId);
      if (readError) return { ok: false, message: readError.message };
      const cloud = cloudRows?.[0]?.data;
      const baseSettings = base ? buildRows(userId, { ...state, ...base }).settings[0].data : null;
      // What's here now, which may be newer than when this started (reading the account takes a moment).
      rows.settings = buildRows(userId, getState()).settings;
      if (cloud && !same(cloud, baseSettings ?? {}) && !same(cloud, rows.settings[0].data)) {
        const merged = mergeSettings(baseSettings, rows.settings[0].data, cloud);
        rows.settings[0].data = merged;
        // Show the combined result here too (the store re-checks every field as it loads).
        update(draft => { Object.keys(merged).forEach(key => { if (key in draft && key !== 'accountSync') draft[key] = merged[key]; }); });
      }
    }
    // Only what changed since this device's last sync goes up: one habit tap is one row, not the whole account, and
    // a device that hasn't refreshed can't undo another's edits or bring back what it deleted. Without a saved
    // base (first sync on this device), everything goes up once.
    for (const [table, data] of Object.entries(rows)) {
      const changed = before ? changedRows(table, data, before[table] || []) : data;
      const { error } = await upsertRows(client, table, changed, conflictKeys[table]);
      if (error) return { ok: false, message: error.message };
      const known = state.accountSync?.syncedKeys?.[table];
      if (prune && keyFields[table] && Array.isArray(known) && known.length) {
        // Delete only rows this browser had synced before and has since removed. Rows another device
        // added are never in "known", so they are never deleted from here.
        const fields = keyFields[table];
        const local = new Set(data.map(item => rowKey(fields, item)));
        const gone = known.filter(key => !local.has(key)).map(key => key.split('\u0001'));
        const deleteError = await deleteRows(client, userId, table, fields, gone);
        if (deleteError) return { ok: false, message: deleteError.message };
      }
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Unknown sync error' };
  } finally {
    syncing = false;
  }
}

const PAGE = 1000;
// The database answers with at most 1,000 rows at a time (about 200 days of five habits), so long tables come in
// pages, sorted by the table's own key so none is skipped or repeated.
async function readTable(client, table) {
  const columns = conflictKeys[table].split(',');
  const found = new Map();
  for (let from = 0; ; from += PAGE) {
    let query = client.from(table).select('*');
    columns.forEach(column => { query = query.order(column); });
    const { data, error } = await query.range(from, from + PAGE - 1);
    if (error) return { data: null, error };
    const before = found.size;
    (data || []).forEach(row => found.set(rowKey(columns, row), row));
    if (!data || data.length < PAGE || found.size === before) return { data: [...found.values()], error: null };
  }
}

/** The account's change number (supabase/schema.sql: sync_marks), or '' when it can't be read: then everything is downloaded as before. */
async function readMark(client, userId) {
  try {
    const { data, error } = await client.from('sync_marks').select('version').eq('user_id', userId).limit(1);
    return !error && data?.[0]?.version != null ? String(data[0].version) : '';
  } catch {
    return '';
  }
}

async function downloadState(client) {
  const tables = Object.keys(conflictKeys);
  try {
    const results = await Promise.all(tables.map(table => readTable(client, table)));
    const failed = results.find(result => result.error);
    if (failed) return { ok: false, message: failed.error.message };
    const data = Object.fromEntries(tables.map((table, index) => [table, results[index].data || []]));
    return { ok: true, data };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Unknown download error' };
  }
}

function mergeCloudState(cloud, userId) {
  syncing = true;
  const profile = cloud.profiles[0];
  const settings = cloud.settings[0]?.data || {};
  update(state => {
    if (profile) { state.name = profile.display_name ?? ''; state.avatar = profile.avatar ?? ''; }
    Object.assign(state, {
      xp: settings.xp ?? state.xp,
      theme: settings.theme ?? state.theme,
      light: settings.light ?? state.light,
      appPrefs: settings.appPrefs ?? state.appPrefs,
      reminders: settings.reminders ?? state.reminders,
      focusPrefs: settings.focusPrefs ?? state.focusPrefs,
      workoutPrefs: settings.workoutPrefs ?? state.workoutPrefs,
      workoutExperience: settings.workoutExperience ?? state.workoutExperience,
      workoutDays: settings.workoutDays ?? state.workoutDays,
      name: settings.name ?? state.name,
      profileGoals: settings.profileGoals ?? state.profileGoals,
      starterHabits: settings.starterHabits ?? state.starterHabits,
      onboarding: settings.onboarding ?? state.onboarding,
      firstWeek: settings.firstWeek ?? state.firstWeek,
      habitXP: settings.habitXP ?? state.habitXP,
      focusXP: settings.focusXP ?? state.focusXP,
      habitFreezeWeeks: settings.habitFreezeWeeks ?? state.habitFreezeWeeks,
      habits: settings.habits ?? state.habits,
      custom: settings.custom ?? state.custom,
      devotionalRead: settings.devotionalRead ?? state.devotionalRead,
      chal: settings.chal ?? state.chal,
      plant: settings.plant ?? state.plant,
      workoutLogs: settings.workoutLogs ?? state.workoutLogs,
      miles: settings.miles ?? state.miles,
      vision: settings.vision ?? state.vision,
      faithPlan: settings.faithPlan ?? state.faithPlan,
      worshipSeries: settings.worshipSeries ?? state.worshipSeries,
      studyNotes: settings.studyNotes ?? state.studyNotes,
      studyNotebooks: settings.studyNotebooks ?? state.studyNotebooks,
      studyCards: settings.studyCards ?? state.studyCards,
      studyExams: settings.studyExams ?? state.studyExams,
      dailyPicks: settings.dailyPicks ?? state.dailyPicks,
      dailyChecks: settings.dailyChecks ?? state.dailyChecks,
      studyDays: settings.studyDays ?? state.studyDays,
      dailyDone: settings.dailyDone ?? state.dailyDone,
      biblePlan: settings.biblePlan ?? state.biblePlan,
      restDay: settings.restDay ?? state.restDay,
      hiddenSections: settings.hiddenSections ?? state.hiddenSections,
      studyTests: settings.studyTests ?? state.studyTests,
      studyMissed: settings.studyMissed ?? state.studyMissed,
      studyGrades: settings.studyGrades ?? state.studyGrades,
      floorLogs: settings.floorLogs ?? state.floorLogs,
      studyWeights: settings.studyWeights ?? state.studyWeights,
      studyPrefs: settings.studyPrefs ?? state.studyPrefs,
      studyMemory: settings.studyMemory ?? state.studyMemory,
      glossary: settings.glossary ?? state.glossary,
      cardioLogs: settings.cardioLogs ?? state.cardioLogs,
      meridianCorrections: settings.meridianCorrections ?? state.meridianCorrections,
      futureLetters: settings.futureLetters ?? state.futureLetters,
      tomorrowPlan: settings.tomorrowPlan ?? state.tomorrowPlan,
      buildProfile: settings.buildProfile ?? state.buildProfile,
      sleepLogs: settings.sleepLogs ?? state.sleepLogs,
      yearWord: settings.yearWord ?? state.yearWord,
      lifeWheel: settings.lifeWheel ?? state.lifeWheel
    });
    state.workoutRoutines = inOrder(cloud.workouts);
    state.workoutSessions = inOrder(cloud.workout_sessions, true);
    state.workoutPosts = inOrder(cloud.workout_posts, true);
    state.calendarEvents = inOrder(cloud.calendar_events);
    state.goals = inOrder(cloud.goals);
    state.journal = inOrder(cloud.journal_entries, true);
    state.prayerEntries = inOrder(cloud.prayer_entries, true);
    state.prayerRequests = inOrder(cloud.prayer_requests, true);
    state.scriptureCards = inOrder(cloud.scripture_cards);
    state.gratitude = inOrder(cloud.gratitude_entries, true);
    state.focusSessions = inOrder(cloud.focus_sessions, true);
    state.focusTasks = inOrder(cloud.focus_tasks);
    state.gardenHistory = inOrder(cloud.focus_garden, true);
    state.habitDefinitions = cloud.habits.map(row => ({ id: row.habit_id, title: row.title, schedule: row.schedule, archived: row.archived, order: row.sort_order }));
    state.habitLogs = {};
    cloud.habit_logs.forEach(row => {
      state.habitLogs[row.log_date] ??= {};
      state.habitLogs[row.log_date][row.habit_id] = { status: row.status, note: row.note || '', freeze: row.frozen, updatedAt: Date.parse(row.updated_at) || 0 };
    });
    state.water = Object.fromEntries(cloud.water_logs.map(row => [row.log_date, row.amount]));
    state.prayer = Object.fromEntries(cloud.prayer_time_logs.map(row => [row.log_date, row.minutes]));
    const future = cloud.future_items;
    state.miles = inOrder(future.filter(row => row.kind === 'milestone'));
    state.vision = inOrder(future.filter(row => row.kind === 'vision'));
    state.accountSync = { migratedUserId: userId, lastSyncedAt: new Date().toISOString(), snapshotHash: '' };
  });
  update(state => { state.accountSync.snapshotHash = syncSignature(state); state.accountSync.syncedKeys = rowKeys(userId, state); });
  syncing = false;
}

export async function syncNow(toast = () => {}, confirmDialog) {
  const client = await getClient();
  if (!client) return { ok: false, message: 'Accounts are off on this copy of Alterity.' };
  const { data: { session } } = await client.auth.getSession();
  if (!session?.user) return { ok: false, message: 'Sign in to sync.' };
  return syncOnSignIn(session.user, confirmDialog, toast);
}
