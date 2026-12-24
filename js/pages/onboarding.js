import { finishOnboarding, getState, getDayKey, update } from '../store.js';
import { $, $$, applyTheme, h, toast } from '../ui.js';
import { TRACKS, trackOf } from '../daily-three.js';

const starterOptions = [
  ['scripture', 'Read scripture'], ['workout', 'Workout'], ['water', 'Drink 8 glasses of water'],
  ['focus', 'Focus session'], ['walk', 'Take a walk'], ['stretch', 'Stretch'],
  ['journal', 'Write a reflection'], ['prayer', 'Prayer or quiet time']
];
const goalOptions = ['Faith', 'Fitness', 'Focus', 'Habits'];
// Pre-pick habits that match what the visitor said matters, so step 2 is a quick confirm, not homework.
const habitsForGoals = { faith: ['scripture', 'prayer'], fitness: ['workout', 'walk'], focus: ['focus', 'journal'], habits: ['water', 'stretch'] };
const suggestHabits = goals => {
  const picks = [];
  for (let round = 0; round < 2 && picks.length < 3; round += 1) goals.forEach(goal => { const id = habitsForGoals[goal]?.[round]; if (id && !picks.includes(id) && picks.length < 3) picks.push(id); });
  return (picks.length ? picks : ['scripture', 'workout', 'water']).map(id => ({ id, title: starterOptions.find(([key]) => key === id)[1], custom: false }));
};
const STEPS = 3;

export function showOnboardingIfNeeded() {
  if (getState().onboarding.completed) return;
  const values = {
    name: getState().name,
    goals: [...getState().profileGoals],
    starterHabits: [...getState().starterHabits],
    workoutExperience: getState().workoutExperience,
    workoutDays: getState().workoutDays,
    equipment: getState().workoutPrefs.equipment,
    reminders: { ...getState().reminders },
    dailyPicks: [...getState().dailyPicks]
  };
  let step = 0;
  let dialog;

  const close = (skipped = false) => {
    if (!getState().onboarding.completed) finishOnboarding({}, true);
    if (dialog.open) dialog.close();
    if (skipped) toast('No problem. We added four starter habits; change them anytime on the Habits page.', { duration: 6000 });
  };

  const capture = () => {
    if (step === 0) {
      values.name = $('#wizard-name', dialog).value.trim();
      values.goals = $$('input[name="wizard-goal"]:checked', dialog).map(input => input.value);
      const track = TRACKS.find(item => item.id === $('input[name="wizard-track"]:checked', dialog)?.value);
      if (track) values.dailyPicks = [...track.picks];
      if (!values.starterHabits.length || !values.pickedHabits) values.starterHabits = suggestHabits(values.goals);
    } else if (step === 1) {
      values.pickedHabits = true;
      values.starterHabits = $$('input[name="wizard-habit"]:checked', dialog).map(input => ({
        id: input.value,
        title: starterOptions.find(([id]) => id === input.value)?.[1] || input.value,
        custom: false
      }));
    } else {
      values.workoutExperience = $('#wizard-experience', dialog).value;
      values.workoutDays = Number($('#wizard-days', dialog).value);
      values.equipment = $('#wizard-equipment', dialog).value;
      values.reminders.enabled = $('#wizard-reminders', dialog).checked;
      values.reminders.time = $('#wizard-time', dialog).value || '18:00';
    }
  };

  const finish = async () => {
    let reminderEnabled = false;
    let permissionDenied = false;
    if (values.reminders.enabled) {
      if (!('Notification' in window)) {
        permissionDenied = true;
      } else {
        let permission = Notification.permission;
        if (permission === 'default') {
          try { permission = await Notification.requestPermission(); } catch { permission = 'denied'; }
        }
        reminderEnabled = permission === 'granted';
        permissionDenied = !reminderEnabled;
      }
    }
    values.reminders.enabled = reminderEnabled;
    finishOnboarding(values);
    applyTheme();
    dialog.close();
    toast(permissionDenied ? 'Setup saved. Browser notifications are unavailable or were not allowed.' : 'Your routine is ready.');
    if (reminderEnabled) toast('Reminder set for when Alterity is open.');
  };

  const render = () => {
    const title = ['Welcome to Alterity', 'Your starter habits', 'Your rhythm'][step];
    const description = [
      'Alterity helps you do three small things each day, one each for faith, fitness and focus or study, and shows you growing over time. Setup takes about a minute, and you can change everything later.',
      'We picked these from your priorities. Keep them, or choose up to three.',
      'Tell us how you like to train. Every field has a sensible default.'
    ][step];
    const content = [];
    if (step === 0) {
      content.push(h('ul', { class: 'wizard-perks' },
        h('li', {}, h('strong', {}, 'A Daily Three:'), ' one small faith, fitness, focus or study action each day'),
        h('li', {}, h('strong', {}, 'Check off habits'), ' with one tap and keep forgiving streaks'),
        h('li', {}, h('strong', {}, 'Guided workouts'), ' that fit your equipment'),
        h('li', {}, h('strong', {}, 'Focus timer, devotionals'), ' and a friendly coach, Meridian'),
        h('li', {}, h('strong', {}, 'Free to use'), ', with no ads and no account needed')));
      content.push(h('label', { for: 'wizard-name' }, 'What should we call you? ', h('span', { class: 'field-note' }, '(optional)')), h('input', { id: 'wizard-name', type: 'text', maxlength: '40', autocomplete: 'nickname', value: values.name }));
      content.push(h('fieldset', { class: 'wizard-options' }, h('legend', {}, 'What matters to you?'), goalOptions.map(goal => {
        const input = h('input', { type: 'checkbox', name: 'wizard-goal', value: goal.toLowerCase(), checked: values.goals.includes(goal.toLowerCase()) });
        return h('label', { class: 'choice' }, input, h('span', {}, goal));
      })));
      const current = trackOf(values.dailyPicks).id;
      content.push(h('fieldset', { class: 'wizard-options wizard-tracks' }, h('legend', {}, 'Your Daily Three'), TRACKS.map(track => {
        const input = h('input', { type: 'radio', name: 'wizard-track', value: track.id, checked: track.id === current });
        return h('label', { class: 'choice' }, input, h('span', {}, track.label));
      })));
    } else if (step === 1) {
      const fieldset = h('fieldset', { class: 'wizard-options', id: 'wizard-habits' }, h('legend', {}, 'Choose 1 to 3 habits'));
      starterOptions.forEach(([id, label]) => {
        const input = h('input', { type: 'checkbox', name: 'wizard-habit', value: id, checked: values.starterHabits.some(item => item.id === id) });
        input.addEventListener('change', () => {
          const selected = $$('input[name="wizard-habit"]:checked', fieldset);
          if (selected.length > 3) input.checked = false;
          $('#wizard-habit-count', dialog).textContent = `${$$('input[name="wizard-habit"]:checked', fieldset).length} selected`;
        });
        fieldset.append(h('label', { class: 'choice' }, input, h('span', {}, label)));
      });
      content.push(fieldset, h('p', { id: 'wizard-habit-count', class: 'field-note', 'aria-live': 'polite' }, `${values.starterHabits.length} selected`));
    } else {
      content.push(h('label', { for: 'wizard-experience' }, 'Experience level'), h('select', { id: 'wizard-experience' },
        [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']].map(([value, label]) => h('option', { value, selected: values.workoutExperience === value }, label))));
      content.push(h('label', { for: 'wizard-days' }, 'Training days per week'), h('select', { id: 'wizard-days' },
        Array.from({ length: 7 }, (_, index) => index + 1).map(days => h('option', { value: days, selected: values.workoutDays === days }, `${days} ${days === 1 ? 'day' : 'days'}`))));
      content.push(h('label', { for: 'wizard-equipment' }, 'Equipment you have'), h('select', { id: 'wizard-equipment' },
        [['bodyweight', 'Bodyweight only'], ['dumbbells', 'Dumbbells'], ['gym', 'Full gym']].map(([value, label]) => h('option', { value, selected: values.equipment === value }, label))));
      const enabled = h('input', { id: 'wizard-reminders', type: 'checkbox', checked: values.reminders.enabled });
      content.push(h('label', { class: 'choice', for: 'wizard-reminders' }, enabled, h('span', {}, 'Send me a daily browser reminder')));
      const timeRow = h('div', { class: 'wizard-time-row', hidden: !values.reminders.enabled }, h('label', { for: 'wizard-time' }, 'Reminder time'), h('input', { id: 'wizard-time', type: 'time', value: values.reminders.time || '18:00' }));
      enabled.addEventListener('change', () => { timeRow.hidden = !enabled.checked; });
      content.push(timeRow);
      content.push(h('p', { class: 'field-note' }, 'Optional. Reminders need browser permission and work while this site is open.'));
    }

    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const back = step > 0 ? h('button', { type: 'button', class: 'ghost' }, 'Back') : h('span');
    if (step > 0) back.addEventListener('click', () => { capture(); step -= 1; render(); });
    const form = h('form', { class: 'wizard-form' }, ...content, error,
      h('div', { class: 'wizard-actions' },
        back,
        h('button', { type: 'button', class: 'ghost wizard-skip' }, step === 0 ? 'Just look around' : 'Skip for now'),
        h('button', { type: 'submit' }, step === STEPS - 1 ? 'Start my day' : step === 0 ? 'Get started' : 'Continue')));
    form.querySelector('.wizard-skip').addEventListener('click', () => close(true));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      capture();
      if (step === 1 && (values.starterHabits.length < 1 || values.starterHabits.length > 3)) {
        error.hidden = false;
        error.textContent = 'Choose at least one habit, or tap Skip for now.';
        return;
      }
      if (step < STEPS - 1) { step += 1; render(); return; }
      await finish();
    });
    dialog.replaceChildren(h('div', { class: 'wizard-heading', 'aria-live': 'polite' }, h('p', { class: 'eyebrow' }, `Step ${step + 1} of ${STEPS}`), h('ol', { class: 'stepper', 'aria-hidden': 'true' }, ['Welcome', 'Habits', 'Rhythm'].map((label, index) => h('li', { 'data-step': index < step ? 'done' : index === step ? 'current' : 'next', class: index === step - 1 ? 'just-done' : '' }, label))), h('h2', { id: 'wizard-title' }, title), h('p', {}, description)), form);
    // Focus the heading's first control only on keyboard-sized screens; on phones it pops the keyboard over the welcome.
    const firstControl = step === 0 ? null : $('input, select', form);
    (firstControl || $('button[type="submit"]', form))?.focus({ preventScroll: true });
  };

  dialog = h('dialog', { id: 'onboarding-dialog', class: 'dialog wizard-dialog', 'aria-labelledby': 'wizard-title' });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(true); });
  document.body.append(dialog);
  render();
  dialog.showModal();
}

export function startReminderScheduler() {
  const check = () => {
    const state = getState();
    if (!state.reminders.enabled || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (state.reminders.push) return; // the server sends it as a push notification instead
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const today = getDayKey(now);
    if (time < state.reminders.time || state.reminders.lastSent === today) return;
    new Notification('Alterity reminder', { body: 'Take a moment for your routine today.' });
    update(draft => { draft.reminders.lastSent = today; });
  };
  window.setInterval(check, 30000);
}
