import { mayHaveSession } from '../config.js';
import { showFresh } from '../fresh.js';
import { finishOnboarding, getState, subscribe } from '../store.js';
import { askToNotify } from '../reminders.js';
import { addToPhoneCalendar, dailyEvent } from '../phone-calendar.js';
import { $, $$, applyTheme, h, toast } from '../ui.js';
import { slideIn } from '../interactions.js';
import { pickThreeOptions } from '../pick-three.js';

// [id, name, area it belongs to]: habits that belong to an area are only offered when you picked it.
const starterOptions = [
  ['scripture', 'Read scripture', 'faith'], ['prayer', 'Prayer or quiet time', 'faith'], ['workout', 'Workout', 'fitness'],
  ['walk', 'Take a walk'], ['stretch', 'Stretch'], ['water', 'Drink 8 glasses of water'],
  ['focus', 'Focus session'], ['study', 'Study for 20 minutes'], ['journal', 'Write a reflection']
];
const offered = picks => starterOptions.filter(([, , area]) => !area || picks.includes(area));
// Pre-pick habits that match your three, so step 2 is a quick confirm, not homework.
const habitsFor = { faith: ['scripture', 'prayer'], fitness: ['workout', 'walk'], focus: ['focus', 'journal'], study: ['study', 'focus'], habits: ['water', 'stretch'] };
const asHabit = id => ({ id, title: starterOptions.find(([key]) => key === id)[1], custom: false });
const suggestHabits = picks => {
  const ids = [];
  for (let round = 0; round < 2 && ids.length < 3; round += 1) picks.forEach(area => { const id = habitsFor[area]?.[round]; if (id && !ids.includes(id) && ids.length < 3) ids.push(id); });
  return ids.map(asHabit);
};
const STEPS = 3;

/** Resolves once the account's own copy has arrived (or there turned out to be no account, or no connection). */
const accountChecked = () => new Promise(resolve => {
  const done = event => { if (event.type === 'signed-out' || ['ok', 'error', 'off'].includes(event.detail?.state)) finish(); };
  const finish = () => { clearTimeout(late); document.removeEventListener('sync-status', done); document.removeEventListener('signed-out', done); resolve(); };
  const late = setTimeout(finish, 15000);
  document.addEventListener('sync-status', done);
  document.addEventListener('signed-out', done);
});

export async function showOnboardingIfNeeded() {
  if (getState().onboarding.completed) return;
  // Signed in on a new phone or laptop: this person may have set everything up long ago. Their account is asked first.
  if (mayHaveSession()) { await accountChecked(); if (getState().onboarding.completed) return; }
  const values = {
    name: getState().name,
    dailyPicks: [],
    starterHabits: [],
    workoutExperience: getState().workoutExperience,
    workoutDays: getState().workoutDays,
    equipment: getState().workoutPrefs.equipment,
    reminders: { ...getState().reminders }
  };
  let step = 0;
  let shown = 0;
  let dialog;
  let three;

  // Their account turned out to be set up after all (a very slow connection): it wins, and this closes.
  let mine = false;
  const stop = subscribe(state => { if (mine || !state.onboarding.completed || !dialog?.open) return; stop(); dialog.close(); setTimeout(() => showFresh(), 0); });

  const close = (skipped = false) => {
    mine = true;
    if (!getState().onboarding.completed) finishOnboarding({}, true);
    if (dialog.open) dialog.close();
    if (skipped) toast('No problem. We added four starter habits; change them anytime on the Habits page.', { duration: 6000 });
  };

  const capture = () => {
    if (step === 0) {
      values.name = $('#wizard-name', dialog).value.trim();
      values.dailyPicks = three.value();
      if (values.pickedHabits) values.starterHabits = values.starterHabits.filter(habit => offered(values.dailyPicks).some(([id]) => id === habit.id));
      if (!values.starterHabits.length || !values.pickedHabits) values.starterHabits = suggestHabits(values.dailyPicks);
    } else if (step === 1) {
      values.pickedHabits = true;
      values.starterHabits = $$('input[name="wizard-habit"]:checked', dialog).map(input => asHabit(input.value));
    } else {
      if ($('#wizard-experience', dialog)) {
        values.workoutExperience = $('#wizard-experience', dialog).value;
        values.workoutDays = Number($('#wizard-days', dialog).value);
        values.equipment = $('#wizard-equipment', dialog).value;
      }
      values.reminders.enabled = $('#wizard-reminders', dialog).checked;
      values.reminders.time = $('#wizard-time', dialog).value || '18:00';
    }
  };

  const finish = async () => {
    mine = true;
    if (values.reminders.enabled) await askToNotify();
    // Meridian leans toward the same areas (Settings › Meridian › Focus areas).
    finishOnboarding({ ...values, goals: values.dailyPicks.filter(area => area !== 'study') });
    applyTheme();
    dialog.close();
    toast('Your routine is ready.');
    if (values.reminders.enabled) toast('Want the reminder with Alterity closed, too?', { duration: 12000, actionLabel: 'Add to phone calendar', onAction: () => addToPhoneCalendar(dailyEvent(values.reminders.time)) });
  };

  const render = () => {
    const trains = values.dailyPicks.includes('fitness');
    const title = ['Pick your three', 'Your starter habits', trains ? 'How you train' : 'One last thing'][step];
    const description = [
      'Each day you’ll do one small thing for each: that’s your Daily Three. Setup takes about a minute, and you can change it all later.',
      'We picked these from your three. Keep them, or choose up to three.',
      trains ? 'So workouts fit you. The defaults are fine too.' : 'A nudge once a day, if you’d like one.'
    ][step];
    const content = [];
    if (step === 0) {
      three = pickThreeOptions(values.dailyPicks);
      content.push(h('fieldset', { class: 'wizard-options wizard-three' }, h('legend', {}, 'What matters most to you?'), three.choices), three.status);
      content.push(h('label', { for: 'wizard-name' }, 'What should we call you? ', h('span', { class: 'field-note' }, '(optional)')), h('input', { id: 'wizard-name', type: 'text', maxlength: '40', autocomplete: 'nickname', value: values.name }));
      content.push(h('p', { class: 'field-note' }, 'Free to use, with no ads and no account needed.'));
    } else if (step === 1) {
      const fieldset = h('fieldset', { class: 'wizard-options', id: 'wizard-habits' }, h('legend', {}, 'Choose 1 to 3 habits'));
      offered(values.dailyPicks).forEach(([id, label]) => {
        const input = h('input', { type: 'checkbox', name: 'wizard-habit', value: id, checked: values.starterHabits.some(item => item.id === id) });
        input.addEventListener('change', () => {
          const selected = $$('input[name="wizard-habit"]:checked', fieldset);
          if (selected.length > 3) input.checked = false;
          $('#wizard-habit-count', dialog).textContent = selected.length > 3 ? 'You have three already. Untick one to swap it.' : `${selected.length} selected`;
        });
        fieldset.append(h('label', { class: 'choice' }, input, h('span', {}, label)));
      });
      content.push(fieldset, h('p', { id: 'wizard-habit-count', class: 'field-note', 'aria-live': 'polite' }, `${values.starterHabits.length} selected`));
    } else {
      if (trains) {
        content.push(h('label', { for: 'wizard-experience' }, 'Experience level'), h('select', { id: 'wizard-experience' },
          [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']].map(([value, label]) => h('option', { value, selected: values.workoutExperience === value }, label))));
        content.push(h('label', { for: 'wizard-days' }, 'Training days per week'), h('select', { id: 'wizard-days' },
          Array.from({ length: 7 }, (_, index) => index + 1).map(days => h('option', { value: days, selected: values.workoutDays === days }, `${days} ${days === 1 ? 'day' : 'days'}`))));
        content.push(h('label', { for: 'wizard-equipment' }, 'Equipment you have'), h('select', { id: 'wizard-equipment' },
          [['bodyweight', 'Bodyweight only'], ['dumbbells', 'Dumbbells'], ['gym', 'Full gym']].map(([value, label]) => h('option', { value, selected: values.equipment === value }, label))));
      }
      const enabled = h('input', { id: 'wizard-reminders', type: 'checkbox', checked: values.reminders.enabled });
      content.push(h('label', { class: 'choice', for: 'wizard-reminders' }, enabled, h('span', {}, 'Remind me once a day')));
      const timeRow = h('div', { class: 'wizard-time-row', hidden: !values.reminders.enabled }, h('label', { for: 'wizard-time' }, 'Reminder time'), h('input', { id: 'wizard-time', type: 'time', value: values.reminders.time || '18:00' }));
      enabled.addEventListener('change', () => { timeRow.hidden = !enabled.checked; });
      content.push(timeRow);
      content.push(h('p', { class: 'field-note' }, 'Optional. It shows while Alterity is open. Sign in later and it can reach you with Alterity closed, too.'));
    }

    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const complain = message => { error.hidden = false; error.textContent = message; };
    const back = step > 0 ? h('button', { type: 'button', class: 'ghost' }, 'Back') : h('span');
    if (step > 0) back.addEventListener('click', () => { capture(); step -= 1; render(); });
    const form = h('form', { class: 'wizard-form' }, ...content, error,
      h('div', { class: 'wizard-actions' },
        back,
        h('button', { type: 'button', class: 'ghost wizard-skip' }, step === 0 ? 'Just look around' : 'Skip'),
        h('button', { type: 'submit' }, step === STEPS - 1 ? 'Start my day' : step === 0 ? 'Get started' : 'Continue')));
    form.querySelector('.wizard-skip').addEventListener('click', () => close(true));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      capture();
      if (step === 0 && values.dailyPicks.length !== 3) { complain('Pick three to go on, or tap “Just look around”.'); three.first.focus({ preventScroll: true }); return; }
      if (step === 1 && (values.starterHabits.length < 1 || values.starterHabits.length > 3)) { complain('Choose at least one habit, or tap Skip.'); return; }
      if (step < STEPS - 1) { step += 1; render(); return; }
      await finish();
    });
    const heading = h('h2', { id: 'wizard-title', tabindex: '-1' }, title);
    dialog.replaceChildren(h('div', { class: 'wizard-heading' }, h('p', { class: 'eyebrow' }, `Step ${step + 1} of ${STEPS}`),
      h('ol', { class: 'stepper', 'aria-hidden': 'true' }, ['Your three', 'Habits', 'Finish'].map((label, index) => h('li', { 'data-step': index < step ? 'done' : index === step ? 'current' : 'next', class: index === step - 1 ? 'just-done' : '' }, label))),
      heading, h('p', {}, description)), form);
    slideIn(form, step - shown);
    shown = step;
    // Every screen starts at its own title. Focusing a field would scroll past it and pop the keyboard over it.
    heading.focus({ preventScroll: true });
    dialog.scrollTop = 0;
  };

  dialog = h('dialog', { id: 'onboarding-dialog', class: 'dialog wizard-dialog', 'aria-labelledby': 'wizard-title' });
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(true); });
  document.body.append(dialog);
  dialog.showModal();
  render();
}
