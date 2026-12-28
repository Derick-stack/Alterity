import { AREA_PAGES, DAILY_AREAS, HIDEABLE, THEMES, clearData, exportData, getDayKey, getState, pickThree, restoreData, update, validateBackup } from '../store.js';
import { mayHaveSession, supabaseConfigured } from '../config.js';
import { chatMessageCount, chatTranscript, clearChatHistory, replySpeed } from '../nadir.js';
import { $, $$, applyTheme, arriveAt, confirmDialog, h, toast } from '../ui.js';
import { activeProfile, addProfile, deleteProfile, homeLayout, profiles, renameProfile, setPrivateMode, signedIn, switchProfile } from '../extras.js';
import { playCue } from '../sounds.js';
import { checkPin, lockEnabled, lockNow, removeLock, setLock } from '../app-lock.js';
import { readableExport } from '../export-text.js';
import { slideToConfirm } from '../interactions.js';
import { pickThreeOptions } from '../pick-three.js';
import { disablePush, enablePush } from '../push.js';
import { askToNotify, niceTime } from '../reminders.js';
import { addToPhoneCalendar, dailyEvent } from '../phone-calendar.js';
import { clearLog, readLog } from '../meridian-actions.js';
import { clearPersonal } from '../device-data.js';
import { askToSignOut } from '../auth-ui.js';
import { aiChoice, askAiConsent, setAiChoice } from '../ai-consent.js';

const THEME_LABELS = { midnight: 'Midnight gold', emerald: 'Emerald', royal: 'Royal blue', ocean: 'Ocean', sunset: 'Warm sunset', rose: 'Rose', violet: 'Midnight violet' };
const THEME_SWATCH = { midnight: '#d9b25c', emerald: '#58d6a0', royal: '#6f97ff', ocean: '#5cc8e8', sunset: '#ff9a5c', rose: '#f08aa8', violet: '#b48cff' };
const GOALS = [['faith', 'Faith'], ['fitness', 'Fitness'], ['focus', 'Focus'], ['habits', 'Habits']];
const SECTION_LABELS = {
  faith: ['Faith', 'The Faith page, the devotional on Today, and faith in your Daily Three. Meridian won’t bring up faith unless you do.'],
  workouts: ['Workouts', 'The Workouts page and the workout idea on Today.'],
  music: ['Music', 'Playlists under “More for today”.'], challenge: ['Daily challenge', 'The bonus challenge under “More for today”.'],
  motivation: ['Motivation quotes', 'The quote card under “More for today”.'], partners: ['Partners', 'The accountability card on Today.'], groups: ['Groups', 'The small-groups card on Today.'],
  calendar: ['Calendar', 'The Calendar page in the menu.'], future: ['Goals', 'The Goals page (goals, year plan and vision board) in the menu.']
};
const PANELS = ['profile', 'appearance', 'notifications', 'training', 'chat', 'data', 'account', 'legal'];

// Small helper: every preference saves the moment it changes, with one short confirmation.
function save(mutator, message = 'Saved') {
  update(mutator);
  toast(message, { duration: 1800 });
}

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = h('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function radioGroup(container, name, options, current, onChange) {
  container.replaceChildren(...options.map(({ value, label, badge, swatch }) => {
    const input = h('input', { type: 'radio', name, value, id: `${name}-${value}` });
    input.checked = value === current;
    input.addEventListener('change', () => onChange(value));
    return h('label', { class: 'option', for: `${name}-${value}` }, input,
      swatch ? h('span', { class: 'swatch', style: `--swatch:${swatch}`, 'aria-hidden': 'true' }) : null,
      h('span', { class: 'option-label' }, label), badge ? h('span', { class: 'badge' }, badge) : null);
  }));
}

function bindSwitch(id, read, write, message) {
  const input = $(`#${id}`);
  input.checked = read();
  input.addEventListener('change', () => save(state => write(state, input.checked), message?.(input.checked)));
}

export function initSettings() {
  mountFind();
  setupTabs();
  setupProfile();
  setupAppearance();
  setupNotifications();
  setupTraining();
  setupChat();
  setupFamily();
  setupData();
  void setupAccount();
  setupExtras();
}

function setupTabs() {
  const tabs = $$('[role="tab"][data-panel]');
  const show = (panel, focus = false) => {
    if (!PANELS.includes(panel)) panel = 'profile';
    tabs.forEach(tab => {
      const selected = tab.dataset.panel === panel;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      if (selected && focus) tab.focus();
      if (selected) tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    PANELS.forEach(id => { $(`#panel-${id}`).hidden = id !== panel; });
    if (location.hash !== `#${panel}`) history.replaceState(null, '', `#${panel}`);
  };
  tabs.forEach(tab => tab.addEventListener('click', () => show(tab.dataset.panel)));
  $('.settings-tabs').addEventListener('keydown', event => {
    const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    if (!(event.key in keys) && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + keys[event.key] + tabs.length) % tabs.length;
    show(tabs[next].dataset.panel, true);
  });
  // settings.html#data opens a tab; settings.html#text-options opens the tab that has it and goes to it.
  const go = () => {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = PANELS.includes(id) ? null : document.getElementById(id);
    const panel = target?.closest('.settings-panel');
    show(panel ? panel.id.replace('panel-', '') : id);
    if (panel) requestAnimationFrame(() => arriveAt(target));
  };
  window.addEventListener('hashchange', go);
  go();
}

function setupProfile() {
  const name = $('#name');
  name.value = getState().name;
  name.addEventListener('change', () => save(state => { state.name = name.value.trim().slice(0, 40); }, 'Display name saved'));

  // Saved only when three are picked, so Today never asks for two things or four.
  const showPages = () => $$('#section-options input').forEach(input => { input.checked = !getState().hiddenSections.includes(input.id.replace('section-', '')); });
  const three = pickThreeOptions(getState().dailyPicks, picks => { pickThree(picks); showPages(); if (getState().reminders.push) void enablePush({ time: getState().reminders.time, areas: picks }); toast('Daily Three saved. The tab bar updates on your next page.', { duration: 1800 }); });
  $('#track-options').replaceChildren(three.choices, three.status);

  const rest = $('#rest-day');
  rest.value = String(getState().restDay);
  rest.addEventListener('change', () => save(state => { state.restDay = Number(rest.value); }, Number(rest.value) < 0 ? 'No rest day' : `${rest.selectedOptions[0].textContent} is your rest day`));

  $('#section-options').replaceChildren(...HIDEABLE.map(id => {
    const [label, detail] = SECTION_LABELS[id];
    const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch', id: `section-${id}` });
    input.checked = !getState().hiddenSections.includes(id);
    input.addEventListener('change', () => save(state => {
      state.hiddenSections = input.checked ? state.hiddenSections.filter(item => item !== id) : [...state.hiddenSections, id];
      // Hiding a page also swaps its area out of the Daily Three (and so out of the bottom bar).
      const gone = Object.keys(AREA_PAGES).find(area => AREA_PAGES[area] === id);
      if (gone && !input.checked && state.dailyPicks.includes(gone)) {
        const spare = ['study', 'focus', 'habits', ...DAILY_AREAS].find(area => !state.dailyPicks.includes(area) && !state.hiddenSections.includes(AREA_PAGES[area]));
        state.dailyPicks = state.dailyPicks.map(area => (area === gone ? spare : area));
        three.set(state.dailyPicks);
      }
    }, `${label} ${input.checked ? 'shown' : 'hidden'}`));
    return h('div', { class: 'setting-row' }, h('div', { class: 'setting-text' }, h('label', { for: `section-${id}` }, label), h('p', {}, detail)), input);
  }));

  const goals = $('#goal-options');
  goals.replaceChildren(...GOALS.map(([value, label]) => {
    const input = h('input', { type: 'checkbox', value, id: `goal-${value}` });
    input.checked = getState().profileGoals.includes(value);
    input.addEventListener('change', () => save(state => {
      state.profileGoals = GOALS.map(([id]) => id).filter(id => id === value ? input.checked : state.profileGoals.includes(id));
    }, 'Focus areas saved'));
    return h('label', { class: 'chip-option', for: `goal-${value}` }, input, h('span', {}, label));
  }));

  const experience = $('#experience');
  experience.value = getState().workoutExperience;
  experience.addEventListener('change', () => save(state => { state.workoutExperience = experience.value; }, 'Fitness level saved'));
  const days = $('#workout-days');
  days.replaceChildren(...[1, 2, 3, 4, 5, 6, 7].map(count => h('option', { value: String(count) }, `${count} day${count === 1 ? '' : 's'}`)));
  days.value = String(getState().workoutDays);
  days.addEventListener('change', () => save(state => { state.workoutDays = Number(days.value); }, 'Weekly target saved'));
  const equipment = $('#workout-equipment');
  equipment.value = getState().workoutPrefs.equipment;
  equipment.addEventListener('change', () => save(state => { state.workoutPrefs.equipment = equipment.value; }, 'Equipment saved'));
  const unit = $('#weight-unit');
  unit.value = getState().workoutPrefs.unit;
  unit.addEventListener('change', () => save(state => { state.workoutPrefs.unit = unit.value; state.workoutPrefs.unitSet = true; }, unit.value === 'lb' ? 'Weights in pounds, distance in miles' : 'Weights in kilograms, distance in kilometers'));
  const warmUp = $('#workout-warmup');
  warmUp.checked = getState().workoutPrefs.warmUp;
  warmUp.addEventListener('change', () => save(state => { state.workoutPrefs.warmUp = warmUp.checked; }, warmUp.checked ? 'Warm-up reminder on' : 'Warm-up reminder off'));
  bindSwitch('workout-auto-habit', () => getState().workoutPrefs.autoHabit, (state, on) => { state.workoutPrefs.autoHabit = on; }, on => on ? 'Workouts will check off your Workout habit' : 'Workouts won’t check off your habit automatically');
}

function setupAppearance() {
  bindSwitch('grace-mode', () => getState().appPrefs.grace, (state, on) => { state.appPrefs.grace = on; }, on => on ? 'Grace mode on' : 'Grace mode off');
  $('#grace-mode').addEventListener('change', () => applyTheme());
  const version = $('#bible-version');
  version.value = getState().appPrefs.bibleVersion;
  version.addEventListener('change', () => save(state => { state.appPrefs.bibleVersion = version.value; }, `${version.value} links on`));
  const renderMode = () => radioGroup($('#mode-options'), 'mode', [
    { value: 'system', label: 'System', badge: 'Recommended' }, { value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }
  ], getState().appPrefs.mode, value => {
    save(state => { state.appPrefs.mode = value; state.light = value === 'light'; }, `${value === 'system' ? 'System' : value === 'dark' ? 'Dark' : 'Light'} mode on`);
    applyTheme();
  });
  renderMode();
  radioGroup($('#theme-options'), 'theme', THEMES.map(value => ({ value, label: THEME_LABELS[value], swatch: THEME_SWATCH[value], badge: value === 'midnight' ? 'Default' : '' })), getState().theme, value => {
    save(state => { state.theme = value; }, `${THEME_LABELS[value]} applied`);
    applyTheme();
  });
  radioGroup($('#text-options'), 'text-size', [{ value: 'default', label: 'Default' }, { value: 'large', label: 'Large' }, { value: 'larger', label: 'Largest' }], getState().appPrefs.textSize, value => {
    save(state => { state.appPrefs.textSize = value; }, 'Text size updated');
    applyTheme();
  });
  const motion = $('#reduce-motion');
  motion.checked = getState().appPrefs.reduceMotion === 'on';
  motion.addEventListener('change', () => {
    save(state => { state.appPrefs.reduceMotion = motion.checked ? 'on' : 'system'; }, motion.checked ? 'Animations off' : 'Following your device');
    applyTheme();
  });
  const haptics = $('#haptics');
  haptics.checked = getState().appPrefs.haptics !== false;
  haptics.addEventListener('change', () => {
    save(state => { state.appPrefs.haptics = haptics.checked; }, haptics.checked ? 'Haptics on' : 'Haptics off');
  });
}

function setupNotifications() {
  const enabledInput = $('#reminder-enabled');
  const timeInput = $('#reminder-time');
  enabledInput.checked = getState().reminders.enabled;
  timeInput.value = getState().reminders.time || '18:00';
  $('#reminderForm').addEventListener('submit', async event => {
    event.preventDefault();
    const enabled = enabledInput.checked;
    const time = timeInput.value || '18:00';
    const allowed = enabled && await askToNotify();
    // Push reaches you with the app closed; without it the reminder shows while Alterity is open, or when you open it.
    // Turning the daily reminder off keeps push for calendar reminders, if any are set.
    const eventReminders = getState().calendarEvents.some(item => item.reminder);
    const push = allowed ? await enablePush({ time, areas: getState().dailyPicks })
      : (void (!enabled && eventReminders ? enablePush({ time, areas: [], daily: false }) : disablePush()), 'off'); // no need to wait for these
    update(state => { state.reminders = { ...state.reminders, enabled, time, push: push === 'on' }; });
    const message = !enabled ? 'Reminder turned off.'
      : push === 'on' ? `Reminder set for ${niceTime(time)}. It arrives even when Alterity is closed.`
        : `Reminder set for ${niceTime(time)}. It shows while Alterity is open, or when you next open it.${allowed ? '' : ' Notifications are off here, so it shows as a message.'}`;
    $('#reminder-status').textContent = message;
    toast(message);
  });
  $('#reminder-phone').addEventListener('click', () => addToPhoneCalendar(dailyEvent(timeInput.value || '18:00')));
}

function setupTraining() {
  bindSwitch('workout-sound', () => getState().workoutPrefs.sound, (state, on) => { state.workoutPrefs.sound = on; }, on => on ? 'Sound cues on' : 'Sound cues off');
  bindSwitch('workout-vibration', () => getState().workoutPrefs.vibration, (state, on) => { state.workoutPrefs.vibration = on; }, on => on ? 'Vibration on' : 'Vibration off');
  const focusMinutes = $('#focus-minutes');
  const focusOptions = [...new Set([15, 20, 25, 30, 45, 50, 60, getState().focusPrefs.focusMinutes])].sort((a, b) => a - b);
  focusMinutes.replaceChildren(...focusOptions.map(minutes => h('option', { value: String(minutes) }, `${minutes} min${minutes === 25 ? ' (recommended)' : ''}`)));
  focusMinutes.value = String(getState().focusPrefs.focusMinutes);
  focusMinutes.addEventListener('change', () => save(state => { state.focusPrefs.focusMinutes = Number(focusMinutes.value); }, 'Focus length saved'));
  const breakMinutes = $('#break-minutes');
  const breakOptions = [...new Set([3, 5, 10, 15, getState().focusPrefs.shortBreakMinutes])].sort((a, b) => a - b);
  breakMinutes.replaceChildren(...breakOptions.map(minutes => h('option', { value: String(minutes) }, `${minutes} minutes`)));
  breakMinutes.value = String(getState().focusPrefs.shortBreakMinutes);
  breakMinutes.addEventListener('change', () => save(state => { state.focusPrefs.shortBreakMinutes = Number(breakMinutes.value); }, 'Break length saved'));
  bindSwitch('wither-enabled', () => getState().focusPrefs.witherOnLeave, (state, on) => { state.focusPrefs.witherOnLeave = on; }, on => on ? 'Withering on' : 'Withering off');
  const seconds = $('#wither-seconds');
  seconds.value = String(getState().focusPrefs.witherAfterSeconds);
  seconds.addEventListener('change', () => {
    const value = Math.max(10, Math.min(3600, Number.parseInt(seconds.value, 10) || 60));
    seconds.value = String(value);
    save(state => { state.focusPrefs.witherAfterSeconds = value; }, 'Saved');
  });
}

function setupChat() {
  bindSwitch('chat-sound', () => getState().appPrefs.chatSound, (state, on) => { state.appPrefs.chatSound = on; }, on => on ? 'Message sounds on' : 'Message sounds off');
  bindSwitch('chat-scroll', () => getState().appPrefs.chatAutoScroll, (state, on) => { state.appPrefs.chatAutoScroll = on; });
  bindSwitch('chat-time', () => getState().appPrefs.chatTimestamps, (state, on) => { state.appPrefs.chatTimestamps = on; });
  setupMentor();
  const renderCount = () => {
    const count = chatMessageCount();
    $('#chat-count').textContent = count ? `${count} message${count === 1 ? '' : 's'} saved in this browser.` : 'No saved messages.';
    $('#chat-export').disabled = !count;
    $('#chat-clear').disabled = !count;
  };
  renderCount();
  $('#chat-export').addEventListener('click', () => {
    download(`meridian-chat-${getDayKey()}.txt`, chatTranscript(), 'text/plain');
    toast('Transcript downloaded');
  });
  $('#chat-clear').addEventListener('click', async () => {
    if (!await confirmDialog({ title: 'Clear chat history?', message: 'This deletes all your chats with Meridian from this browser.', confirmLabel: 'Clear history', danger: true })) return;
    clearChatHistory();
    renderCount();
    toast('Chat history cleared');
  });
  $('#ai-status').textContent = supabaseConfigured
    ? 'If you are signed in and allow it, Meridian answers with AI (Groq, or Anthropic’s Claude) using your recent messages and a short summary of today’s progress. Coach chats are never sent to Google. Guests use the built-in offline coach.'
    : 'Meridian is using its built-in offline coach. Nothing you type leaves this browser.';
  void setupAiAllow();
}

// The same yes or no as the question before the first AI answer (js/ai-consent.js), for signed-in people.
async function setupAiAllow() {
  if (!supabaseConfigured || !mayHaveSession()) return;
  try {
    const { supabase } = await import('../auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const user = session.user.id;
    const input = $('#ai-allow');
    input.checked = aiChoice(user) === true;
    input.addEventListener('change', async () => {
      if (input.checked) input.checked = await askAiConsent(user, { again: true }); else setAiChoice(user, false);
      toast(input.checked ? 'AI answers are on' : 'AI answers are off. Nothing is sent.');
    });
    $('#ai-allow-row').hidden = false;
  } catch { /* The question still comes before the first AI answer. */ }
}

const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`alterity-family:${text}`)))].map(byte => byte.toString(16).padStart(2, '0')).join('');

async function askPin(title) {
  const field = h('input', { id: 'family-pin-field', type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '8', autocomplete: 'off' });
  const ok = await confirmDialog({ title, message: '4 to 8 digits.', confirmLabel: 'OK', body: h('div', {}, h('label', { for: 'family-pin-field' }, 'PIN'), field) });
  return ok && /^\d{4,8}$/.test(field.value) ? field.value : null;
}

function setupFamily() {
  const ai = $('#family-ai');
  const social = $('#family-social');
  const music = $('#family-music');
  const pinButton = $('#family-pin');
  let unlocked = false;
  const render = () => {
    const prefs = getState().appPrefs;
    ai.checked = prefs.noAI;
    social.checked = prefs.noSocial;
    music.value = prefs.music;
    const locked = Boolean(prefs.familyPin) && !unlocked;
    ai.disabled = locked;
    social.disabled = locked;
    music.disabled = locked;
    pinButton.textContent = !prefs.familyPin ? 'Set a PIN' : locked ? 'Unlock' : 'Remove PIN';
    $('#family-pin-status').textContent = !prefs.familyPin ? 'Optional. Stops these switches being changed without the PIN.' : locked ? 'Locked. Enter the PIN to change these.' : 'Unlocked until you leave this page.';
  };
  ai.addEventListener('change', () => save(state => { state.appPrefs.noAI = ai.checked; }, ai.checked ? 'AI turned off' : 'AI turned on'));
  social.addEventListener('change', () => save(state => { state.appPrefs.noSocial = social.checked; }, social.checked ? 'Partners and groups turned off' : 'Partners and groups turned on'));
  const MUSIC_SAVED = { on: 'Music: all playlists', builtin: 'Music: built-in playlists only', worship: 'Music: worship only', off: 'Music turned off' };
  music.addEventListener('change', () => save(state => { state.appPrefs.music = music.value; }, MUSIC_SAVED[music.value] || 'Saved'));
  pinButton.addEventListener('click', async () => {
    const stored = getState().appPrefs.familyPin;
    if (!stored) {
      const pin = await askPin('Choose a Family controls PIN');
      if (!pin) return toast('PIN not set. Use 4 to 8 digits.');
      const hash = await sha256(pin);
      save(state => { state.appPrefs.familyPin = hash; }, 'PIN set');
      unlocked = false;
    } else if (!unlocked) {
      const pin = await askPin('Enter the Family controls PIN');
      if (!pin || await sha256(pin) !== stored) return toast('That PIN didn’t match.');
      unlocked = true;
    } else {
      save(state => { state.appPrefs.familyPin = ''; }, 'PIN removed');
    }
    render();
  });
  render();
}

function setupData() {
  const synced = getState().accountSync.lastSyncedAt;
  $('#storage-status').textContent = synced ? `Saved in this browser and synced to your account. Last synced ${new Date(synced).toLocaleString()}.` : 'Saved only in this browser. Sign in to back it up and use it on other devices.';
  // "Install as an app": Chromium browsers fire beforeinstallprompt; iPhone Safari needs Share > Add to Home Screen.
  const installRow = $('#install-row');
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
    $('#install-help').textContent = 'On iPhone or iPad: tap Share, then Add to Home Screen. It opens full screen and works offline.';
    installRow.hidden = false;
  }
  let installPrompt = null;
  addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    installRow.hidden = false;
    $('#install-app').hidden = false;
  });
  $('#install-app').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    $('#install-app').hidden = true;
    if (outcome === 'accepted') { installRow.hidden = true; toast('Installed. Open Alterity from your home screen.'); }
  });
  $('#export').addEventListener('click', () => {
    download(`alterity-backup-${getDayKey()}.json`, exportData(), 'application/json');
    localStorage.setItem('lassitude-backup-at', String(Date.now()));
    toast('Backup downloaded');
  });
  const file = $('#import-file');
  file.addEventListener('change', async () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    if (chosen.size > 20 * 1024 * 1024) { toast('That file is too large to be a Alterity backup.'); return; }
    let data;
    try { data = JSON.parse(await chosen.text()); } catch { toast('That file isn’t a Alterity backup.'); return; }
    if (!data || typeof data !== 'object' || Array.isArray(data) || !('habits' in data || 'habitLogs' in data || 'schemaVersion' in data)) { toast('That file isn’t a Alterity backup.'); return; }
    const backup = validateBackup(data);
    if (!backup) { toast('That file isn’t a Alterity backup.'); return; }
    if (!await confirmDialog({ title: 'Restore this backup?', message: `This replaces the data in this browser with “${chosen.name}”.`, confirmLabel: 'Restore backup' })) return;
    const previous = JSON.parse(exportData());
    if (!restoreData(backup)) { toast('This backup is too large for this browser’s storage. Nothing was changed.'); return; }
    applyTheme();
    toast('Backup restored', { actionLabel: 'Undo', duration: 6000, onAction: () => { restoreData(previous, false); applyTheme(); toast('Restore undone'); } });
  });
  $('#clear').addEventListener('click', async () => {
    const first = await confirmDialog({ title: 'Delete all data on this device?', message: `Habits, logs, journal entries, workouts, chats and settings will be removed from this browser.${profiles().list.length > 1 ? ` Only the open profile (“${activeProfile().name}”) is deleted; the others stay.` : ''}`, confirmLabel: 'Continue', danger: true });
    if (!first) return;
    const second = await slideToConfirm({ title: 'Delete everything?', message: 'Export a backup first if you might want this later. You’ll have 5 seconds to undo.', label: 'Slide to delete everything' });
    if (!second) return;
    const putBack = clearPersonal(); // chats, half-typed words, your weather city…
    const previous = clearData();
    applyTheme();
    toast('Your data was deleted.', { actionLabel: 'Undo', duration: 5000, onAction: () => { restoreData(previous, false); putBack(); applyTheme(); toast('Your data was restored.'); } });
  });
}

async function setupAccount() {
  const summary = $('#account-summary');
  const guest = message => summary.replaceChildren(...[
    h('div', { class: 'account-row' }, h('span', { class: 'avatar-initial', 'aria-hidden': 'true' }, 'G'), h('div', {}, h('strong', {}, 'Guest mode'), h('p', {}, message))),
    supabaseConfigured ? h('div', { class: 'setting-buttons' }, h('a', { class: 'btn', href: 'login.html' }, 'Sign in'), h('a', { class: 'btn ghost-btn', href: 'login.html?mode=signup' }, 'Create account')) : null].filter(Boolean));
  if (!supabaseConfigured) { guest('Accounts are not available yet. Your data is saved in this browser.'); return; }
  if (!mayHaveSession()) { guest('Sign in to back up your data and use Alterity on all your devices.'); return; }
  try {
    const { supabase } = await import('../auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) { guest('Sign in to back up your data and use Alterity on all your devices.'); return; }
    const name = user.user_metadata?.display_name || getState().name || user.email;
    const signOut = h('button', { type: 'button', class: 'ghost' }, 'Sign out');
    signOut.addEventListener('click', async () => {
      if (!await askToSignOut(supabase)) return;
      toast('Signed out');
      void setupAccount();
    });
    summary.replaceChildren(
      h('div', { class: 'account-row' }, h('span', { class: 'avatar-initial', 'aria-hidden': 'true' }, name.trim().charAt(0).toUpperCase()), h('div', {}, h('strong', {}, name), h('p', {}, user.email || ''))),
      h('nav', { class: 'setting-nav', 'aria-label': 'Account options' },
        h('a', { href: 'account.html' }, h('span', {}, 'Profile and sync'), h('small', {}, 'Display name, sync now')),
        h('a', { href: 'account.html#email-form' }, h('span', {}, 'Change email'), h('small', {}, 'We’ll send a confirmation link')),
        h('a', { href: 'account.html#password-form' }, h('span', {}, 'Change password'), h('small', {}, 'At least 10 characters'))),
      h('div', { class: 'setting-buttons' }, signOut));
    $('#account-danger').hidden = false;
  } catch {
    guest('Account details could not be loaded. Your local data is safe.');
  }
}

// What Meridian proposed and what happened to each one (kept on this device only).
function renderActionLog() {
  const list = $('#ai-action-log');
  if (!list) return;
  const entries = readLog().slice(-30).reverse();
  const label = { proposed: 'Proposed', completed: 'Done', cancelled: 'You cancelled', rejected: 'Blocked' };
  list.replaceChildren(...(entries.length ? entries.map(entry => h('li', {}, h('span', {}, `${label[entry.status] || entry.status}: ${entry.summary || entry.tool}${entry.reason ? ` (${entry.reason})` : ''}`), h('time', { class: 'field-note', datetime: new Date(entry.at).toISOString() }, ` ${new Date(entry.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}`))) : [h('li', { class: 'field-note' }, 'Nothing yet.')]));
  const speed = replySpeed();
  const speedNote = $('#ai-speed');
  if (speedNote) speedNote.textContent = speed ? `Last ${speed.count} AI replies on this device: first words after about ${(speed.first / 1000).toFixed(1)} s, finished after ${(speed.total / 1000).toFixed(1)} s (middle values).` : '';
  const clear = $('#ai-action-log-clear');
  if (clear && !clear.dataset.bound) { clear.dataset.bound = '1'; clear.addEventListener('click', () => { clearLog(); renderActionLog(); toast('Action history cleared'); }); }
}

// Meridian as a mentor: reply style, memory on/off, what it may see, what it remembers, your corrections.
function setupMentor() {
  const style = $('#ai-style');
  if (!style) return;
  style.value = getState().appPrefs.aiStyle || 'balanced';
  style.addEventListener('change', () => save(state => { state.appPrefs.aiStyle = style.value; }, 'Reply style saved'));
  const level = $('#ai-level');
  if (level) { level.value = getState().appPrefs.aiLevel || 'personalized'; level.addEventListener('change', () => save(state => { state.appPrefs.aiLevel = level.value; }, 'Saved')); }
  renderActionLog();
  bindSwitch('ai-memory', () => getState().appPrefs.aiMemory !== false, (state, on) => { state.appPrefs.aiMemory = on; }, on => (on ? 'Meridian can remember things' : 'Meridian won’t save new memories'));
  document.querySelectorAll('#ai-access input').forEach(input => {
    input.checked = getState().appPrefs.aiAccess?.[input.value] !== false;
    input.addEventListener('change', () => save(state => { state.appPrefs.aiAccess = { ...state.appPrefs.aiAccess, [input.value]: input.checked }; }, 'Saved'));
  });
  const list = $('#ai-memories');
  const renderMemories = () => {
    const facts = getState().studyMemory;
    list.replaceChildren(...(facts.length ? facts.map(fact => {
      const forget = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Forget: ${fact.text}` }, 'Forget');
      forget.addEventListener('click', () => { save(state => { state.studyMemory = state.studyMemory.filter(item => item.id !== fact.id); }, 'Forgotten'); renderMemories(); });
      return h('li', {}, h('span', {}, fact.text), forget);
    }) : [h('li', { class: 'field-note' }, 'Nothing yet.')]));
  };
  renderMemories();
  const corrections = () => { const count = getState().meridianCorrections.length; $('#ai-corrections-clear').disabled = !count; if (count) $('#ai-corrections').textContent = `${count} correction${count === 1 ? '' : 's'} saved. Meridian takes them into account (it still checks facts).`; };
  corrections();
  $('#ai-corrections-clear').addEventListener('click', () => { save(state => { state.meridianCorrections = []; }, 'Corrections cleared'); $('#ai-corrections').textContent = 'Cleared.'; corrections(); });
}

// Sounds, Private mode, smart reminders, home layout, profiles and the readable export.
function setupExtras() {
  document.querySelectorAll('#avoid-joints input').forEach(input => {
    input.checked = (getState().workoutPrefs.avoid || []).includes(input.value);
    input.addEventListener('change', () => save(state => {
      const avoid = new Set(state.workoutPrefs.avoid || []);
      if (input.checked) avoid.add(input.value); else avoid.delete(input.value);
      state.workoutPrefs = { ...state.workoutPrefs, avoid: [...avoid] };
    }, input.checked ? `Plans will go easy on your ${input.parentElement.textContent.trim().toLowerCase()}` : 'Saved'));
  });
  if ($('#hide-xp')) {
    // Easy to flip by accident, so hiding comes with Undo and says where to turn it back on.
    const xp = $('#hide-xp');
    xp.checked = getState().appPrefs.hideXP;
    xp.addEventListener('change', () => {
      const on = xp.checked;
      update(state => { state.appPrefs.hideXP = on; });
      applyTheme();
      toast(on ? 'XP and levels hidden. Turn them back on here in Settings › Appearance.' : 'XP and levels shown', on ? { actionLabel: 'Undo', duration: 6000, onAction: () => { update(state => { state.appPrefs.hideXP = false; }); applyTheme(); xp.checked = false; } } : { duration: 1800 });
    });
    const start = $('#day-start');
    start.value = getState().appPrefs.dayStart;
    start.addEventListener('change', () => { if (/^\d{2}:\d{2}$/.test(start.value)) save(state => { state.appPrefs.dayStart = start.value; }, 'Saved'); });
  }
  const theme = $('#sound-theme');
  if (theme) {
    theme.value = getState().appPrefs.soundTheme;
    theme.addEventListener('change', () => { save(state => { state.appPrefs.soundTheme = theme.value; }, theme.value === 'off' ? 'App sounds off' : 'Sound saved'); playCue('receive', theme.value); });
    $('#sound-preview').addEventListener('click', () => playCue('success', theme.value));
    bindSwitch('check-sounds', () => getState().appPrefs.checkSounds, (state, on) => { state.appPrefs.checkSounds = on; });
    const privateSwitch = $('#private-mode');
    privateSwitch.checked = getState().appPrefs.privateMode;
    privateSwitch.addEventListener('change', () => setPrivateMode(privateSwitch.checked));
    const lockButton = $('#app-lock');
    const showLock = () => { lockButton.textContent = lockEnabled() ? 'Remove PIN' : 'Set a PIN'; $('#lock-now').hidden = !lockEnabled(); };
    showLock();
    lockButton.addEventListener('click', async () => {
      if (lockEnabled()) {
        const pin = await askPin('Enter your app-lock PIN to remove it');
        if (pin && await checkPin(pin)) { removeLock(); toast('App lock removed'); } else if (pin) toast('That PIN isn’t right.');
      } else {
        const pin = await askPin('Choose an app-lock PIN');
        if (!pin) return;
        const again = await askPin('Type the PIN again');
        if (again !== pin) { toast('The PINs didn’t match. Nothing changed.'); return; }
        await setLock(pin);
        toast('App lock on. Use “Lock now” before you step away.', { duration: 5000 });
      }
      showLock();
    });
    $('#lock-now').addEventListener('click', lockNow);
  }
  if ($('#smart-habits')) {
    const rule = key => (state, on) => { state.appPrefs.smartReminders = { ...state.appPrefs.smartReminders, [key]: on }; };
    bindSwitch('smart-habits', () => getState().appPrefs.smartReminders.habits, rule('habits'));
    bindSwitch('smart-tests', () => getState().appPrefs.smartReminders.tests, rule('tests'));
    bindSwitch('smart-goals', () => getState().appPrefs.smartReminders.goals, rule('goals'));
    const time = $('#smart-time');
    time.value = getState().appPrefs.smartReminders.time;
    time.addEventListener('change', () => { if (/^\d{2}:\d{2}$/.test(time.value)) save(state => { state.appPrefs.smartReminders = { ...state.appPrefs.smartReminders, time: time.value }; }, 'Saved'); });
  }
  const order = $('#home-order');
  if (order) {
    const render = (focusId, direction) => {
      const layout = homeLayout();
      order.replaceChildren(...layout.map((card, index) => {
        const move = (step, label) => {
          const button = h('button', { type: 'button', class: 'icon-btn ghost', 'aria-label': `Move ${card.label} ${label}`, disabled: index + step < 0 || index + step >= layout.length, 'data-move': label }, step < 0 ? '↑' : '↓');
          button.addEventListener('click', () => {
            const ids = layout.map(item => item.id);
            [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
            save(state => { state.appPrefs.homeOrder = ids; }, `${card.label} moved ${label}`);
            render(card.id, label);
          });
          return button;
        };
        const pin = card.top ? h('span', { class: 'field-note' }, 'Always on top') : h('label', { class: 'inline-check' }, h('input', { type: 'checkbox', checked: card.shown, 'data-pin': card.id }), ' On top');
        pin.querySelector?.('input')?.addEventListener('change', event => save(state => { const pins = new Set(state.appPrefs.homePinned); event.target.checked ? pins.add(card.id) : pins.delete(card.id); state.appPrefs.homePinned = [...pins]; }, event.target.checked ? `${card.label} shows on top` : `${card.label} moved into More for today`));
        return h('li', { 'data-card': card.id }, h('span', { class: 'home-order-name' }, card.label), pin, h('span', { class: 'home-order-moves' }, move(-1, 'up'), move(1, 'down')));
      }));
      if (focusId) order.querySelector(`[data-card="${focusId}"] [data-move="${direction}"]:not(:disabled)`)?.focus();
    };
    render();
  }
  const list = $('#profile-list');
  if (list) {
    const render = () => {
      const all = profiles();
      const locked = signedIn();
      list.replaceChildren(...all.list.map(item => {
        const active = item.id === activeProfile().id;
        const open = active ? null : h('button', { type: 'button', class: 'ghost', disabled: locked, 'data-profile': item.id }, 'Switch');
        open?.addEventListener('click', () => switchProfile(item.id));
        const rename = h('button', { type: 'button', class: 'link-btn', 'aria-label': `Rename ${item.name}` }, 'Rename');
        rename.addEventListener('click', () => {
          const field = h('input', { type: 'text', maxlength: '30', value: item.name, 'aria-label': `New name for ${item.name}` });
          const done = () => { if (field.value.trim() && field.value.trim() !== item.name) { renameProfile(item.id, field.value); toast('Renamed'); } render(); };
          field.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); done(); } if (event.key === 'Escape') render(); });
          field.addEventListener('blur', done, { once: true });
          rename.closest('li').querySelector('.profile-name').replaceWith(field);
          field.focus(); field.select();
        });
        const remove = item.id === 'main' || active ? null : h('button', { type: 'button', class: 'link-btn danger-text', 'aria-label': `Delete ${item.name}` }, 'Delete');
        remove?.addEventListener('click', async () => {
          if (await confirmDialog({ title: `Delete ${item.name}?`, message: 'Its habits, notes and settings on this device are deleted. This can’t be undone.', confirmLabel: 'Delete', danger: true })) { deleteProfile(item.id); render(); toast(`${item.name} deleted`); }
        });
        return h('li', {}, h('span', { class: 'profile-name' }, item.name, active ? h('small', {}, ' · open now') : null), h('span', { class: 'setting-buttons' }, rename, remove, open));
      }));
      $('#profile-form button').disabled = locked || all.list.length >= 5;
      $('#profile-name').disabled = locked;
    };
    render();
    $('#profile-form').addEventListener('submit', event => {
      event.preventDefault();
      const input = $('#profile-name');
      const id = addProfile(input.value);
      if (!id) { toast(profiles().list.length >= 5 ? 'Up to 5 profiles' : 'Pick a different name'); return; }
      input.value = '';
      render();
      toast('Profile added. Tap Switch to open it.');
    });
  }
  $('#export-readable')?.addEventListener('click', () => {
    download(`alterity-notes-and-progress-${getDayKey()}.md`, readableExport(getState(), { reflections: $('#export-reflections').checked }), 'text/markdown');
    toast('Exported');
  });
}

// "Find a setting": shows the matching rows from every panel at once, so nobody has to page through.
function mountFind() {
  const input = $('#settings-find');
  if (!input) return;
  const panels = $$('.settings-panel');
  const rows = $$('.settings-panel .setting-row, .settings-panel .setting-group > p, .settings-panel fieldset');
  const wasHidden = new Map();
  input.addEventListener('input', () => {
    const query = input.value.trim().toLowerCase();
    const layout = $('.settings-layout');
    if (!query) {
      layout.classList.remove('finding');
      rows.forEach(row => row.classList.remove('find-miss'));
      panels.forEach(panel => { if (wasHidden.has(panel)) panel.hidden = wasHidden.get(panel); });
      wasHidden.clear();
      $('#settings-find-status').textContent = '';
      return;
    }
    if (!wasHidden.size) panels.forEach(panel => wasHidden.set(panel, panel.hidden));
    layout.classList.add('finding');
    let found = 0;
    rows.forEach(row => { const hit = row.textContent.toLowerCase().includes(query); row.classList.toggle('find-miss', !hit); if (hit) found += 1; });
    panels.forEach(panel => { panel.hidden = ![...panel.querySelectorAll('.setting-row, .setting-group > p, fieldset')].some(row => !row.classList.contains('find-miss')); });
    $('#settings-find-status').textContent = found ? `${found} match${found === 1 ? '' : 'es'}` : 'No setting matches that. Try another word.';
  });
}
