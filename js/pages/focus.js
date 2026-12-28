import { getDayKey, getState, removeItem, update } from '../store.js';
import { clearFocusRun, finishFocusRun, focusUnderway, noteFocusBack, noteFocusLeft, readFocusRun, saveFocusRun, secondsLeft } from '../in-progress.js';
import { $, $$, arriveAt, confirmDialog, h, saved, toast, emptyState } from '../ui.js';
import { tick, success as feelDone } from '../haptics.js';
import { addToParkingLot, dueCount, initNotes, initStudy } from '../study.js';
import { mountMusic } from '../music.js';
import { glide, replay } from '../interactions.js';

const RING = 2 * Math.PI * 100;
const PRESETS = [
  { id: 'quick', label: 'Quick start', detail: '15 / 3', focus: 15, short: 3, hint: 'Good for getting started' },
  { id: 'classic', label: 'Classic', detail: '25 / 5', focus: 25, short: 5, hint: 'Recommended' },
  { id: 'deep', label: 'Deep work', detail: '50 / 10', focus: 50, short: 10, hint: 'For long tasks' }
];
// Fills a 2-second loop. Brown and pink noise are filtered white noise (pink uses Paul Kellet's filter);
// the drone is three soft sine tones on half-hertz steps, so the loop joins without a click.
export function fillSound(type, channel, rate) {
  let brown = 0;
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let index = 0; index < channel.length; index += 1) {
    const white = Math.random() * 2 - 1;
    if (type === 'brown') { brown = (brown + 0.02 * white) / 1.02; channel[index] = brown * 3.5; }
    else if (type === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179; b1 = 0.99332 * b1 + white * 0.0750759; b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856; b4 = 0.55 * b4 + white * 0.5329522; b5 = -0.7616 * b5 - white * 0.016898;
      channel[index] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11; b6 = white * 0.115926;
    } else if (type === 'drone') {
      const t = index / rate;
      channel[index] = 0.32 * Math.sin(2 * Math.PI * 110 * t) + 0.18 * Math.sin(2 * Math.PI * 164.5 * t) + 0.1 * Math.sin(2 * Math.PI * 220 * t);
    } else channel[index] = white * (type === 'white' ? 0.35 : 0.55);
  }
  // Filtered noise can wander past full volume now and then, which crackles: turn that loop down to fit.
  const peak = channel.reduce((most, sample) => Math.max(most, Math.abs(sample)), 0);
  if (peak > 0.98) for (let index = 0; index < channel.length; index += 1) channel[index] *= 0.98 / peak;
  return channel;
}
const SOUNDS = [['off', 'Off'], ['rain', 'Rain'], ['ocean', 'Ocean'], ['forest', 'Forest'], ['brown', 'Brown noise'], ['pink', 'Pink noise'], ['white', 'White noise'], ['drone', 'Soft drone']];
const TABS = ['timer', 'notes', 'study'];
const STUDY_PARTS = ['tutor', 'study-tools', 'glossary', 'study-classes'];
const pageTitle = document.title;

export function initFocus() {
  let prefs = { ...getState().focusPrefs };
  let phase = 'focus';
  let cycles = 0;
  let totalSeconds = prefs.focusMinutes * 60;
  let remaining = totalSeconds;
  let timer = null;
  let endsAt = 0;
  let sessionStartedAt = 0;
  let sessionWithered = false;
  let audioContext = null;
  let audioSource = null;
  let audioGain = null;
  let audioModulator = null;
  let birdTimer = null;
  const birds = new Set();

  setupTabs();
  $('#pomodoro-settings').addEventListener('submit', savePreferences);
  $('#start').addEventListener('click', () => { try { unlockAudio(); } catch { /* sound is optional */ } return timer ? pauseTimer() : startTimer(); });
  $('#reset').addEventListener('click', resetTimer);
  $('#skip').addEventListener('click', skipPhase);
  $('#focus-mode').addEventListener('click', toggleFocusMode);
  $('#quick-task').addEventListener('click', showQuickTask);
  $('#focus-task-form').addEventListener('submit', addTask);
  $('#parking-form').addEventListener('submit', parkThought);
  $('#ambient-volume').addEventListener('input', changeVolume);
  $('#sound-preview').addEventListener('click', previewSounds);
  document.addEventListener('visibilitychange', handleVisibility);
  document.addEventListener('keydown', handleKeys);
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('focus-mode-on'); syncFocusModeButton(); });
  window.addEventListener('pagehide', () => { stopSound(); noteFocusLeft(); });
  $('#focus-task-select').addEventListener('change', keepRun);
  loadPreferences();
  renderPresets();
  renderSounds();
  renderTasks();
  renderStats();
  renderGarden();
  pickUpRun();
  updateDisplay();
  initNotes();
  mountMusic();
  initStudy(renderDueBadge);
  renderDueBadge();

  function setupTabs() {
    const tabs = $$('[data-ftab]');
    const show = (tab, focus = false) => {
      // A shared-quiz link (focus.html#quiz=CODE) opens Study and asks to open that quiz.
      const shared = /^quiz=([A-Za-z0-9]{12})$/.exec(tab || '');
      if (shared) { tab = 'study'; window.setTimeout(() => document.dispatchEvent(new CustomEvent('shared-quiz', { detail: shared[1].toUpperCase() })), 0); }
      // focus.html#glossary (or #tutor, #study-tools…) is part of the Study tab.
      if (STUDY_PARTS.includes(tab)) { const part = tab; tab = 'study'; window.setTimeout(() => arriveAt(document.getElementById(part)), 0); }
      if (!TABS.includes(tab)) tab = 'timer';
      tabs.forEach(button => {
        const selected = button.dataset.ftab === tab;
        button.setAttribute('aria-selected', String(selected));
        button.tabIndex = selected ? 0 : -1;
        if (selected && focus) button.focus();
      });
      TABS.forEach(id => { $(`#fpanel-${id}`).hidden = id !== tab; });
      if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
      document.dispatchEvent(new CustomEvent('focus-tab', { detail: tab }));
    };
    tabs.forEach(button => button.addEventListener('click', () => show(button.dataset.ftab)));
    $('.focus-tabs').addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      const index = tabs.indexOf(document.activeElement);
      show(tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length].dataset.ftab, true);
    });
    window.addEventListener('hashchange', () => show(location.hash.slice(1)));
    const pill = glide($('.focus-tabs'), { items: '[data-ftab]', active: () => tabs.find(button => button.getAttribute('aria-selected') === 'true') });
    document.addEventListener('focus-tab', () => pill?.place());
    show(location.hash.slice(1));
  }

  function renderDueBadge() {
    const count = dueCount();
    const badge = $('#due-badge');
    badge.hidden = !count;
    badge.textContent = String(count);
    badge.setAttribute('aria-label', `${count} cards due`);
  }

  function loadPreferences() {
    $('#focus-minutes').value = prefs.focusMinutes;
    $('#short-minutes').value = prefs.shortBreakMinutes;
    $('#long-minutes').value = prefs.longBreakMinutes;
    $('#long-every').value = prefs.longBreakEvery;
    $('#ambient-volume').value = prefs.ambientVolume;
    $('#ambient-volume-value').textContent = `${Math.round(prefs.ambientVolume * 100)}%`;
  }
  function applyPrefs(next, message) {
    prefs = { ...prefs, ...next };
    update(state => { state.focusPrefs = { ...state.focusPrefs, ...next }; });
    if (!timer) { totalSeconds = remaining = phaseDuration() * 60; sessionStartedAt = 0; sessionWithered = false; keepRun(); updateDisplay(); }
    loadPreferences();
    renderPresets();
    if (message) toast(message, { duration: 1800 });
  }
  function savePreferences(event) {
    event.preventDefault();
    applyPrefs({ focusMinutes: clamp($('#focus-minutes').value, 1, 120, 25), shortBreakMinutes: clamp($('#short-minutes').value, 1, 60, 5), longBreakMinutes: clamp($('#long-minutes').value, 1, 90, 15), longBreakEvery: clamp($('#long-every').value, 2, 8, 4) }, 'Timer settings saved');
    $('#focus-settings-status').textContent = timer ? 'Saved. New lengths apply from the next interval.' : 'Saved.';
  }
  function renderPresets() {
    $('#presets').replaceChildren(...PRESETS.map(preset => {
      const active = prefs.focusMinutes === preset.focus && prefs.shortBreakMinutes === preset.short;
      const button = h('button', { type: 'button', class: 'preset', 'aria-pressed': String(active), title: preset.hint }, h('strong', {}, preset.label), h('span', {}, preset.detail), preset.id === 'classic' ? h('em', {}, 'Recommended') : null);
      button.addEventListener('click', () => {
        if (timer) { toast('Pause the timer to change presets.'); return; }
        applyPrefs({ focusMinutes: preset.focus, shortBreakMinutes: preset.short }, `${preset.label}: ${preset.detail} minutes`);
      });
      return button;
    }));
  }

  // The timer is saved as it goes, so it's still here (and still counting) after another page or a reload.
  function currentRun() {
    return { phase, cycles, total: totalSeconds, remaining, running: Boolean(timer), endsAt: timer ? endsAt : 0, startedAt: sessionStartedAt, withered: sessionWithered, taskId: $('#focus-task-select').value, leftAt: 0, savedAt: Date.now() };
  }
  function keepRun() {
    if (!timer && phase === 'focus' && !cycles && remaining === totalSeconds) clearFocusRun();
    else saveFocusRun(currentRun());
  }
  function adoptRun(run) {
    ({ phase, cycles } = run);
    totalSeconds = run.total;
    remaining = secondsLeft(run);
    sessionStartedAt = run.startedAt;
    sessionWithered = run.withered;
    const select = $('#focus-task-select');
    if ([...select.options].some(option => option.value === run.taskId)) select.value = run.taskId;
  }
  function pickUpRun() {
    const away = noteFocusBack();
    const done = finishFocusRun();
    const run = readFocusRun();
    if (!run) return;
    // Yesterday's "Cycle 3 of 4" means nothing today: an interval nobody started is forgotten after 2 hours.
    if (!done && !focusUnderway(run) && Date.now() - run.savedAt > 2 * 3600_000) { clearFocusRun(); return; }
    adoptRun(run);
    if (run.running) { endsAt = run.endsAt; beginTicking(); $('#note').textContent = phase === 'focus' ? 'Still going. It kept counting while you were on another page.' : 'Your break is still running.'; }
    if (away) sayWithered(away);
    if (done) announceFinished(done);
  }
  function beginTicking() {
    timer = window.setInterval(tick, 200);
    $('#timer-card').dataset.running = 'true';
  }

  function phaseDuration() { return phase === 'short' ? prefs.shortBreakMinutes : phase === 'long' ? prefs.longBreakMinutes : prefs.focusMinutes; }
  function startTimer() {
    if (timer) return;
    // A session paused on one day and finished on another counts for the day it's finished.
    if (phase === 'focus' && (!sessionStartedAt || getDayKey(new Date(sessionStartedAt)) !== getDayKey())) sessionStartedAt = Date.now();
    endsAt = Date.now() + remaining * 1000;
    beginTicking();
    $('#note').textContent = phase === 'focus' ? 'Stay with it. Park any stray thoughts below.' : 'Stand up, stretch, drink some water.';
    keepRun();
    updateDisplay();
  }
  function pauseTimer() {
    if (!timer) return;
    remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    window.clearInterval(timer);
    timer = null;
    $('#note').textContent = 'Paused.';
    delete $('#timer-card').dataset.running;
    keepRun();
    updateDisplay();
  }
  function resetTimer() {
    window.clearInterval(timer);
    timer = null;
    remaining = totalSeconds = phaseDuration() * 60;
    sessionStartedAt = 0;
    sessionWithered = false;
    delete $('#timer-card').dataset.running;
    $('#note').textContent = 'Interval restarted.';
    keepRun();
    renderGarden();
    updateDisplay();
  }
  async function skipPhase() {
    if (phase === 'focus' && sessionStartedAt && totalSeconds - remaining > 60) {
      const ok = await confirmDialog({ title: 'End this focus session early?', message: 'Sessions that end early aren’t added to your garden or stats.', confirmLabel: 'End session' });
      if (!ok) return;
    }
    window.clearInterval(timer);
    timer = null;
    delete $('#timer-card').dataset.running;
    if (phase === 'focus') { sessionStartedAt = 0; sessionWithered = false; phase = 'short'; $('#note').textContent = 'Skipped. Take a short break, or skip again to keep going.'; }
    else { phase = 'focus'; $('#note').textContent = 'Break skipped. Ready when you are.'; }
    totalSeconds = remaining = phaseDuration() * 60;
    keepRun();
    renderGarden();
    updateDisplay();
  }
  function tick() {
    remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    updateDisplay();
    if (remaining === 0) finishPhase();
  }
  function chime() {
    try {
      // Reuse the context your Start tap unlocked; a new one made by a timer stays silent on iPhone.
      const shared = audioContext && audioContext.state !== 'closed';
      const context = shared ? audioContext : new (window.AudioContext || window.webkitAudioContext)();
      if (context.state !== 'running') void context.resume().catch(() => {});
      [523, 659, 784].forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = context.currentTime + index * 0.15;
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.12, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.5);
      });
      if (!shared) window.setTimeout(() => context.close(), 1200);
    } catch { /* Sound is optional. */ }
  }
  function finishPhase() {
    const done = finishFocusRun(Date.now(), currentRun());
    window.clearInterval(timer);
    timer = null;
    delete $('#timer-card').dataset.running;
    chime();
    if (done) { adoptRun(done.next); announceFinished(done); }
    updateDisplay();
    $('#time-announcer').textContent = $('#note').textContent;
  }
  function announceFinished({ phase: finished, minutes, withered }) {
    if (finished === 'focus') {
      $('#note').textContent = withered ? 'Session complete, but your tree withered while you were away.' : `Well done! ${minutes} minutes of focus. Your tree has grown.`;
      // Felt on Android even though no tap ended it; an iPhone can only feel it from a tap.
      if (!withered) feelDone();
      toast(withered ? 'Focus complete. Tree withered.' : `Focus complete. Cycle ${cycles} saved.`);
      renderGarden();
      renderStats();
      renderTasks();
    } else {
      $('#note').textContent = 'Break complete. Ready for another round?';
      toast('Break complete.');
    }
  }
  function updateDisplay() {
    const percent = totalSeconds ? (totalSeconds - remaining) / totalSeconds : 0;
    const clock = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
    $('#time').textContent = clock;
    $('#ring-fill').style.strokeDasharray = String(RING);
    $('#ring-fill').style.strokeDashoffset = String(RING * (1 - percent));
    const label = phase === 'focus' ? 'Focus' : phase === 'short' ? 'Short break' : 'Long break';
    $('#phase-title').textContent = label;
    $('#phase-title').dataset.phase = phase;
    $('#timer-card').dataset.phase = phase;
    const cycleNumber = phase === 'focus' ? (cycles % prefs.longBreakEvery) + 1 : ((cycles - 1) % prefs.longBreakEvery) + 1;
    $('#cycle-count').textContent = `Cycle ${cycleNumber} of ${prefs.longBreakEvery}`;
    $('#cycle-dots').replaceChildren(...Array.from({ length: prefs.longBreakEvery }, (_, index) => h('span', { class: index < cycles % prefs.longBreakEvery || (phase !== 'focus' && index === cycleNumber - 1) ? 'is-done' : index === cycleNumber - 1 ? 'is-current' : '' })));
    const started = remaining < totalSeconds;
    $('#start').textContent = timer ? 'Pause' : started ? 'Resume' : phase === 'focus' ? 'Start focus' : 'Start break';
    // The tree grows a little every second of focus (not just at three steps), and pops when it reaches a new stage.
    const plant = $('#plant');
    const stage = phase !== 'focus' ? '☕' : sessionWithered ? '🍂' : percent < 0.34 ? '🌱' : percent < 0.67 ? '🌿' : '🌳';
    if (plant.textContent !== stage) { const grew = plant.textContent && stage !== '☕' && stage !== '🍂'; plant.textContent = stage; if (grew && started) replay(plant, 'is-new-stage'); }
    plant.style.setProperty('--grow', phase !== 'focus' || sessionWithered ? '1' : (0.6 + percent * 0.6).toFixed(3));
    document.title = timer ? `${clock} · ${label}` : pageTitle;
  }
  function handleVisibility() {
    if (document.hidden) { noteFocusLeft(); return; }
    const away = noteFocusBack();
    if (away) sayWithered(away);
    if (timer) tick();
  }
  function sayWithered(awaySeconds) {
    sessionWithered = true;
    $('#garden-status').textContent = `You were away for ${Math.floor(awaySeconds)} seconds, so this session’s tree withered. The timer kept counting.`;
    renderGarden();
    toast('Your tree withered while you were away.');
  }
  function handleKeys(event) {
    if ($('#fpanel-timer').hidden || event.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    // Space or Enter starts and pauses, unless a button or link has focus (Enter already presses it).
    if (event.code === 'Space' || (event.key === 'Enter' && !event.target.closest('button, a, summary'))) { event.preventDefault(); $('#start').click(); }
    if (event.key === 'f' || event.key === 'F') toggleFocusMode();
  }
  function toggleFocusMode() {
    const on = !document.body.classList.contains('focus-mode-on');
    document.body.classList.toggle('focus-mode-on', on);
    if (on) document.documentElement.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    syncFocusModeButton();
  }
  function syncFocusModeButton() {
    const on = document.body.classList.contains('focus-mode-on');
    $('#focus-mode').setAttribute('aria-label', on ? 'Exit full-screen focus mode' : 'Enter full-screen focus mode');
    $('#focus-mode').setAttribute('aria-pressed', String(on));
  }

  function showQuickTask() {
    const row = $('.task-pick-row');
    const input = h('input', { type: 'text', maxlength: '100', placeholder: 'New task', 'aria-label': 'New task name' });
    const add = h('button', { type: 'submit' }, 'Add');
    const cancel = h('button', { type: 'button', class: 'ghost' }, 'Cancel');
    const form = h('form', { class: 'task-pick-row' }, input, add, cancel);
    const restore = () => { form.replaceWith(row); $('#focus-task-select').focus(); };
    cancel.addEventListener('click', restore);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const title = input.value.trim();
      if (!title) return;
      const id = `task-${crypto.randomUUID()}`;
      update(state => state.focusTasks.push({ id, title, done: false, createdAt: Date.now() }));
      restore();
      renderTasks();
      $('#focus-task-select').value = id;
      toast('Task added');
    });
    row.replaceWith(form);
    input.focus();
  }
  function renderTasks() {
    const state = getState();
    const select = $('#focus-task-select');
    const selected = select.value;
    const open = state.focusTasks.filter(task => !task.done);
    select.replaceChildren(h('option', { value: '' }, 'Just focusing'), ...open.map(task => h('option', { value: task.id }, task.title)));
    if (open.some(task => task.id === selected)) select.value = selected;
    const sessionsByTask = state.focusSessions.reduce((counts, session) => { if (session.type === 'focus' && session.taskId) counts[session.taskId] = (counts[session.taskId] || 0) + 1; return counts; }, {});
    const list = $('#focus-task-list');
    list.replaceChildren();
    if (!state.focusTasks.length) list.append(emptyState('li', 'Add what you need to get done, then pick it on the timer.', 'Add a task', '#focus-task-title'));
    [...state.focusTasks].sort((a, b) => Number(a.done) - Number(b.done)).forEach(task => {
      const done = h('input', { type: 'checkbox', checked: task.done, 'aria-label': `${task.done ? 'Reopen' : 'Complete'} ${task.title}` });
      done.addEventListener('change', () => { if (done.checked) tick(); update(data => { const item = data.focusTasks.find(entry => entry.id === task.id); if (item) item.done = done.checked; }); toast(done.checked ? 'Nice, task done.' : 'Task reopened.'); renderTasks(); });
      const play = h('button', { type: 'button', class: 'icon-btn small', 'aria-label': `Focus on ${task.title}`, title: 'Focus on this' }, '▶');
      play.addEventListener('click', () => { select.value = task.id; if (!timer && phase === 'focus') startTimer(); $('#timer-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      const remove = h('button', { type: 'button', class: 'x', 'aria-label': `Delete ${task.title}` }, '×');
      remove.addEventListener('click', () => removeTask(task));
      const count = sessionsByTask[task.id];
      list.append(h('li', { class: task.done ? 'is-done' : '' }, done, h('span', { class: 'task-title' }, task.title, count ? h('small', {}, `${count} session${count === 1 ? '' : 's'}`) : null), task.done ? null : play, remove));
    });
  }
  function addTask(event) {
    event.preventDefault();
    const input = $('#focus-task-title');
    const title = input.value.trim();
    if (!title) return;
    update(state => state.focusTasks.push({ id: `task-${crypto.randomUUID()}`, title, done: false, createdAt: Date.now() }));
    input.value = '';
    saved('Task added.');
    renderTasks();
  }
  async function removeTask(task) {
    const undo = removeItem('focusTasks', task);
    if (undo) toast('Task deleted.', { actionLabel: 'Undo', duration: 5000, onAction: () => { undo(); renderTasks(); } });
    renderTasks();
  }
  function parkThought(event) {
    event.preventDefault();
    const input = $('#parking-input');
    const text = input.value.trim();
    if (!text) return;
    addToParkingLot(text);
    input.value = '';
    saved('Parked in Notes → Parking lot. Back to it!', { duration: 2500 });
  }

  function renderGarden() {
    const state = getState();
    const withered = state.gardenHistory.filter(item => item.outcome === 'withered').length;
    $('#plantNote').textContent = state.plant ? `${state.plant} tree${state.plant === 1 ? '' : 's'} grown${withered ? ` · ${withered} withered` : ''}` : 'No trees yet. Finish a focus session to grow the first one.';
    if (!sessionWithered) $('#garden-status').textContent = prefs.witherOnLeave ? `Leave this tab for more than ${prefs.witherAfterSeconds} seconds during focus and your tree withers.` : 'Each completed focus session grows a tree.';
  }
  function renderStats() {
    const sessions = getState().focusSessions.filter(session => session.type === 'focus');
    const today = getDayKey();
    const todaySessions = sessions.filter(session => session.date === today);
    const todayMinutes = todaySessions.reduce((sum, session) => sum + (session.focusMinutes || 0), 0);
    const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(); date.setDate(date.getDate() - (6 - index)); const key = getDayKey(date); return { date, key, minutes: sessions.filter(session => session.date === key).reduce((sum, session) => sum + (session.focusMinutes || 0), 0) }; });
    const weekMinutes = days.reduce((sum, day) => sum + day.minutes, 0);
    const stat = (value, label) => h('div', { class: 'focus-stat' }, h('strong', {}, value), h('span', {}, label));
    $('#focus-stats').replaceChildren(stat(String(todaySessions.length), todaySessions.length === 1 ? 'session' : 'sessions'), stat(`${todayMinutes}`, 'minutes'), stat(`${weekMinutes}`, 'min in 7 days'));
    const max = Math.max(25, ...days.map(day => day.minutes));
    $('#focus-chart').replaceChildren(...days.map(day => h('li', { class: day.key === today ? 'is-today' : '' },
      h('span', { class: 'bar-value' }, day.minutes ? `${day.minutes}` : ''),
      h('span', { class: 'week-bar', style: `--h:${Math.max(4, day.minutes / max * 100)}%`, role: 'img', 'aria-label': `${day.date.toLocaleDateString(undefined, { weekday: 'long' })}: ${day.minutes} minutes` }),
      h('span', { class: 'bar-day', 'aria-hidden': 'true' }, day.date.toLocaleDateString(undefined, { weekday: 'narrow' })))));
  }

  // Plays each sound for a few seconds so people know audio works before they start a session.
  let previewTimer = 0;
  function previewSounds() {
    window.clearTimeout(previewTimer);
    try { unlockAudio(); } catch { /* handled in startSound */ }
    const chosen = $('input[name="ambient"]:checked')?.value || 'off';
    const order = SOUNDS.map(([id]) => id).filter(id => id !== 'off');
    let step = 0;
    const next = () => {
      if (step >= order.length) {
        if (chosen === 'off') { stopSound(); $('#ambient-status').textContent = 'Preview finished. Pick a sound to keep it on.'; }
        else void startSound(chosen);
        return;
      }
      const id = order[step];
      step += 1;
      const label = `Previewing ${SOUNDS.find(([key]) => key === id)[1]} (${step} of ${order.length})`;
      void startSound(id).then(() => { $('#ambient-status').textContent = label; });
      previewTimer = window.setTimeout(next, 3000);
    };
    next();
  }

  function renderSounds() {
    $('#sound-pills').replaceChildren(...SOUNDS.map(([id, label]) => {
      const input = h('input', { type: 'radio', name: 'ambient', value: id, id: `sound-${id}` });
      input.checked = id === 'off';
      input.addEventListener('change', () => { $('#sound-now').textContent = label; if (id === 'off') stopSound(); else startSound(id); });
      return h('label', { class: 'sound-pill', for: `sound-${id}` }, input, label);
    }));
  }
  function changeVolume() {
    const value = Number($('#ambient-volume').value);
    $('#ambient-volume-value').textContent = `${Math.round(value * 100)}%`;
    prefs = { ...prefs, ambientVolume: value };
    update(state => { state.focusPrefs.ambientVolume = value; });
    if (audioGain && audioContext) audioGain.gain.setTargetAtTime(value, audioContext.currentTime, 0.08);
  }
  // One audio context for the whole page, created and resumed inside your tap. iPhone blocks audio that
  // starts outside a tap (the preview's timer did that) and can leave resume() hanging forever, and it
  // mutes web audio with the silent switch unless the page says it is media playback.
  function unlockAudio() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older Safari */ }
    if (!audioContext || audioContext.state === 'closed') {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error('Web Audio is unavailable.');
      audioContext = new AudioContextClass();
    }
    if (audioContext.state !== 'running') void audioContext.resume().catch(() => {});
    return audioContext;
  }
  async function startSound(type) {
    stopSound({ keepContext: true });
    try {
      unlockAudio();
      $('#ambient-status').textContent = 'Starting sound…';
      // Don't wait forever: if the phone hasn't let audio start within a second, say how to fix it.
      await Promise.race([audioContext.state === 'running' ? null : audioContext.resume(), new Promise(resolve => setTimeout(resolve, 1000))]);
      const buffer = audioContext.createBuffer(1, audioContext.sampleRate * 2, audioContext.sampleRate);
      const channel = buffer.getChannelData(0);
      fillSound(type, channel, audioContext.sampleRate);
      audioSource = audioContext.createBufferSource();
      audioSource.buffer = buffer;
      audioSource.loop = true;
      const filter = audioContext.createBiquadFilter();
      filter.type = type === 'rain' ? 'highpass' : 'lowpass';
      filter.frequency.value = { rain: 900, forest: 2400, ocean: 500, brown: 180, pink: 9000, white: 14000, drone: 900 }[type] || 180;
      audioGain = audioContext.createGain();
      audioGain.gain.value = prefs.ambientVolume;
      audioSource.connect(filter);
      filter.connect(audioGain);
      audioGain.connect(audioContext.destination);
      audioSource.start();
      if (type === 'ocean') {
        audioModulator = audioContext.createOscillator();
        const depth = audioContext.createGain();
        audioModulator.frequency.value = 0.08;
        depth.gain.value = prefs.ambientVolume * 0.35;
        audioModulator.connect(depth);
        depth.connect(audioGain.gain);
        audioModulator.start();
      }
      if (type === 'forest') startBirdNotes();
      $('#ambient-status').textContent = audioContext.state === 'running'
        ? `${SOUNDS.find(([id]) => id === type)?.[1] || 'Sound'} is playing. Adjust the volume, then start the timer.`
        : 'Tap the sound again to start it. If you still hear nothing, check your volume and the silent switch.';
    } catch {
      $('#ambient-status').textContent = 'Could not start sound in this browser.';
      toast('Sound isn’t available in this browser.');
      $('#sound-off').checked = true;
      $('#sound-now').textContent = 'Off';
    }
  }
  function startBirdNotes() {
    birdTimer = window.setInterval(() => {
      if (!audioContext) return;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      const start = audioContext.currentTime;
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(1500 + Math.random() * 900, start);
      oscillator.frequency.exponentialRampToValueAtTime(2400 + Math.random() * 500, start + 0.12);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.006, prefs.ambientVolume * 0.08), start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.23);
      birds.add(oscillator);
      oscillator.onended = () => birds.delete(oscillator);
    }, 4200);
  }
  function stopSound({ keepContext = false } = {}) {
    window.clearInterval(birdTimer);
    birdTimer = null;
    birds.forEach(oscillator => { try { oscillator.stop(); } catch { /* already stopped */ } });
    birds.clear();
    try { audioSource?.stop(); } catch { /* already stopped */ }
    try { audioModulator?.stop(); } catch { /* already stopped */ }
    audioSource = null;
    audioModulator = null;
    audioGain = null;
    // Keep the unlocked context (suspended) so the next sound, even from a timer, can play.
    if (audioContext && !keepContext) void audioContext.suspend().catch(() => {});
    if (!keepContext) $('#ambient-status').textContent = 'Sound off';
  }
}

function clamp(value, min, max, fallback) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback;
}
