import { jointSafe } from './joints.js';
// "Plan for my goal": a weekly routine that trains the muscles behind a build (a V-taper, an
// hourglass, athletic, strength…) from your height, weight, experience, equipment and schedule.
// Signed in, the coach AI writes it (Groq or Claude, never Gemini, because these are health
// details). Otherwise, or if the AI is busy, a built-in planner makes one from the same choices.
import { supabaseConfigured } from './config.js';
import { aiLocked, getState, update } from './store.js';
import { defaultDays } from './workout-plan.js';
import { h, toast } from './ui.js';

export const BUILDS = {
  'v-taper': { label: 'V-taper', blurb: 'Broad shoulders and lats, trim waist.', emphasis: ['Back', 'Shoulders'], slots: ['Back', 'Shoulders', 'Back', 'Chest', 'Shoulders', 'Quadriceps', 'Core'] },
  hourglass: { label: 'Hourglass', blurb: 'Glutes and hips, with shoulders and back for balance.', emphasis: ['Glutes', 'Hamstrings'], slots: ['Glutes', 'Hamstrings', 'Back', 'Glutes', 'Shoulders', 'Quadriceps', 'Core'] },
  athletic: { label: 'Athletic', blurb: 'Balanced strength, speed and conditioning.', emphasis: ['Quadriceps', 'Back'], slots: ['Quadriceps', 'Back', 'Chest', 'Hamstrings', 'Shoulders', 'Cardio', 'Core'] },
  strength: { label: 'Strength', blurb: 'Heavier compound lifts, lower reps.', emphasis: ['Quadriceps', 'Chest', 'Back'], slots: ['Quadriceps', 'Chest', 'Back', 'Hamstrings', 'Shoulders', 'Core'] },
  muscle: { label: 'Muscle size', blurb: 'Overall size, moderate reps.', emphasis: ['Chest', 'Back'], slots: ['Chest', 'Back', 'Quadriceps', 'Shoulders', 'Biceps', 'Triceps', 'Hamstrings'] },
  toned: { label: 'Toned and fit', blurb: 'Full-body strength plus conditioning.', emphasis: ['Glutes', 'Core'], slots: ['Quadriceps', 'Back', 'Chest', 'Glutes', 'Core', 'Cardio'] }
};
const UPPER = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Upper back'];
const ALLOWED = {
  bodyweight: ['Bodyweight', 'Resistance band', 'Outdoors', 'Wall', 'Jump rope'],
  dumbbells: ['Bodyweight', 'Resistance band', 'Outdoors', 'Wall', 'Jump rope', 'Dumbbell', 'Bench', 'Kettlebell']
};
const LEVEL_ORDER = { beginner: ['Beginner', 'Intermediate', 'Advanced'], intermediate: ['Intermediate', 'Beginner', 'Advanced'], advanced: ['Advanced', 'Intermediate', 'Beginner'] };

export const usableExercises = (library, equipment, avoid = []) => library.filter(item => (equipment === 'gym' || (ALLOWED[equipment] || ALLOWED.bodyweight).includes(item.equipment)) && jointSafe(item, avoid));

function prescription(build, muscle, age) {
  const teen = age === 'under-16' || age === '16-17';
  if (muscle === 'Cardio') return { sets: 4, reps: 30, unit: 'seconds', rest: 45 };
  if (muscle === 'Core') return { sets: 3, reps: 12, unit: 'reps', rest: 45 };
  if (build === 'strength' && !teen && muscle !== 'Biceps' && muscle !== 'Triceps') return { sets: 4, reps: 5, unit: 'reps', rest: 150 };
  if (['Glutes', 'Shoulders'].includes(muscle) && BUILDS[build].emphasis.includes(muscle)) return { sets: 4, reps: 12, unit: 'reps', rest: 60 };
  return { sets: BUILDS[build].emphasis.includes(muscle) ? 4 : 3, reps: teen ? 10 : 8, unit: 'reps', rest: 90 };
}

/** The built-in planner: same inputs, no AI. Returns { title, summary, notes, days:[{title, exercises}] }. */
export function localPlan(profile, library) {
  const build = BUILDS[profile.build] ? profile.build : 'toned';
  const info = BUILDS[build];
  const pool = usableExercises(library, profile.equipment, profile.avoid || []);
  const perDay = { 30: 4, 45: 5, 60: 6 }[profile.minutes] || 5;
  const levels = LEVEL_ORDER[profile.experience] || LEVEL_ORDER.beginner;
  const ranked = muscle => pool.filter(item => item.muscle === muscle || (muscle === 'Back' && item.muscle === 'Upper back'))
    .sort((a, b) => levels.indexOf(a.difficulty) - levels.indexOf(b.difficulty) || a.name.localeCompare(b.name));
  const pick = (muscles, variant, used) => muscles.map(muscle => {
    const options = ranked(muscle).filter(item => !used.has(item.id));
    const item = options[variant % Math.max(1, options.length)] || options[0];
    if (!item) return null;
    used.add(item.id);
    return { id: item.id, ...prescription(build, muscle, profile.age), why: `${muscle}${info.emphasis.includes(muscle) ? ', a focus for your goal' : ''}.` };
  }).filter(Boolean);
  const count = Math.max(2, Math.min(6, Number(profile.days) || 3));
  const upper = info.slots.filter(muscle => UPPER.includes(muscle));
  const lower = info.slots.filter(muscle => !UPPER.includes(muscle));
  const pad = (list, extra) => [...list, ...extra].slice(0, perDay);
  let layout;
  if (count <= 3) layout = Array.from({ length: count }, (_, index) => ({ title: `Full body ${'ABC'[index]}`, muscles: info.slots.slice(0, perDay), variant: index }));
  else {
    layout = [
      { title: 'Upper A', muscles: pad(upper, info.emphasis), variant: 0 }, { title: 'Lower A', muscles: pad(lower, ['Core']), variant: 0 },
      { title: 'Upper B', muscles: pad(upper, info.emphasis), variant: 1 }, { title: 'Lower B', muscles: pad(lower, ['Core']), variant: 1 },
      { title: `${info.label} focus`, muscles: pad([...info.emphasis, ...info.emphasis, 'Core'], ['Cardio']), variant: 2 },
      { title: 'Full body', muscles: info.slots.slice(0, perDay), variant: 2 }
    ].slice(0, count);
  }
  const days = layout.map(day => ({ title: day.title, exercises: pick(day.muscles, day.variant, new Set()) })).filter(day => day.exercises.length);
  const teen = profile.age === 'under-16' || profile.age === '16-17';
  return {
    title: `${info.label} plan · ${count} days`,
    summary: `${count} sessions a week, about ${profile.minutes} minutes each, with extra work for ${info.emphasis.join(' and ').toLowerCase()}.`,
    notes: [
      teen ? 'Under 18: learn each movement with light weight first and skip max-effort lifts.' : 'Add a little weight or one rep when every set feels solid.',
      'Sleep and protein from normal meals matter as much as the plan.',
      'Bone structure (shoulder and hip width) is genetic; training changes your proportions over months, not weeks.'
    ],
    days,
    source: 'local'
  };
}

export function describeProfile(profile) {
  const ages = { 'under-16': 'under 16', '16-17': '16 to 17', '18-29': '18 to 29', '30+': '30 or older' };
  return [
    `Goal build: ${profile.build} (${BUILDS[profile.build]?.blurb || ''})`,
    `Age: ${ages[profile.age] || 'not given'}. Height: ${profile.height || 'not given'}. Weight: ${profile.weight || 'not given'}.`,
    `Experience: ${profile.experience}. Equipment: ${profile.equipment}. Days per week: ${profile.days}. Minutes per session: ${profile.minutes}.${profile.avoid?.length ? ` Go easy on: ${profile.avoid.join(', ')} (avoid exercises that load these joints).` : ''}`
  ].join('\n');
}

async function aiPlan(profile, library) {
  if (!supabaseConfigured || aiLocked()) return null;
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const pool = usableExercises(library, profile.equipment, profile.avoid || []);
    const catalog = pool.map(item => `${item.id} | ${item.muscle} | ${item.equipment}`).join('\n');
    const { data, error } = await supabase.functions.invoke('nadir-coach', { body: { task: 'plan', profile: describeProfile(profile), catalog } });
    if (error || !Array.isArray(data?.days)) return null;
    // Keep only exercises that exist in the library and fit the equipment.
    const ids = new Set(pool.map(item => item.id));
    const days = data.days.map(day => ({ title: day.title, exercises: day.exercises.filter(item => ids.has(item.id)) })).filter(day => day.exercises.length >= 2);
    return days.length ? { ...data, days, source: 'ai' } : null;
  } catch {
    return null;
  }
}

/** Turns a plan into the program shape the workout coach equips into the weekly plan. */
export function toProgram(plan, daysPerWeek) {
  const weekdays = defaultDays(plan.days.length);
  return {
    id: `goal-${Date.now()}`, title: plan.title, description: plan.summary,
    parts: plan.days.map((day, index) => ({ title: day.title, days: [weekdays[index] ?? index], exercises: day.exercises.map(item => [item.id, item.sets, item.reps, item.unit, item.rest, item.why || '']) }))
  };
}

/** The "Plan for my goal" card. `equip(program)` hands the result to the workout coach. */
export function mountBuildPlanner({ container, getLibrary, equip }) {
  if (!container) return;
  const state = getState();
  const saved = state.buildProfile || {};
  const field = (id, label, control) => h('div', { class: 'planner-field' }, h('label', { for: id }, label), control);
  const select = (id, options, value) => {
    const element = h('select', { id }, ...options.map(([key, label]) => h('option', { value: key }, label)));
    element.value = value;
    return element;
  };
  const build = h('div', { class: 'build-options', role: 'radiogroup', 'aria-label': 'Goal build' }, ...Object.entries(BUILDS).map(([key, info]) => {
    const input = h('input', { type: 'radio', name: 'goal-build', value: key, id: `build-${key}`, ...((saved.build || 'v-taper') === key ? { checked: '' } : {}) });
    return h('label', { class: 'build-option', for: `build-${key}` }, input, h('strong', {}, info.label), h('small', {}, info.blurb));
  }));
  const age = select('plan-age', [['under-16', 'Under 16'], ['16-17', '16–17'], ['18-29', '18–29'], ['30+', '30+']], saved.age || '16-17');
  const height = h('input', { type: 'text', id: 'plan-height', maxlength: '12', placeholder: 'e.g. 5\'10" or 178 cm', value: saved.height || '' });
  const weight = h('input', { type: 'text', id: 'plan-weight', maxlength: '12', placeholder: 'e.g. 150 lb or 68 kg', value: saved.weight || '' });
  const days = select('plan-days', [2, 3, 4, 5, 6].map(count => [String(count), `${count} days`]), String(saved.days || state.workoutDays || 3));
  const minutes = select('plan-minutes', [['30', '30 min'], ['45', '45 min'], ['60', '60 min']], String(saved.minutes || 45));
  const status = h('p', { class: 'field-note', 'aria-live': 'polite' });
  const make = h('button', { type: 'submit' }, 'Build my plan');
  const result = h('div', { class: 'planner-result', 'data-plan-result': '' });
  const form = h('form', { class: 'build-planner' },
    h('fieldset', {}, h('legend', {}, 'What are you training for?'), build),
    h('div', { class: 'planner-grid' }, field('plan-age', 'Age', age), field('plan-height', 'Height', height), field('plan-weight', 'Weight', weight), field('plan-days', 'Days a week', days), field('plan-minutes', 'Per session', minutes)),
    h('p', { class: 'field-note' }, `Uses your fitness level (${state.workoutExperience}) and equipment (${state.workoutPrefs.equipment}) from Settings. Height and weight are optional; they stay on this device unless you’re signed in and the coach AI writes the plan (never sent to Google).`),
    make, status);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const profile = {
      build: form.querySelector('input[name="goal-build"]:checked')?.value || 'toned', age: age.value,
      height: height.value.trim().slice(0, 12), weight: weight.value.trim().slice(0, 12), days: Number(days.value), minutes: Number(minutes.value),
      experience: getState().workoutExperience, equipment: getState().workoutPrefs.equipment, avoid: getState().workoutPrefs.avoid || []
    };
    update(draft => { draft.buildProfile = { build: profile.build, age: profile.age, height: profile.height, weight: profile.weight, days: profile.days, minutes: profile.minutes }; });
    make.disabled = true; make.setAttribute('aria-busy', 'true');
    status.textContent = 'Building your plan…';
    const library = getLibrary();
    const plan = (await aiPlan(profile, library)) || localPlan(profile, library);
    make.disabled = false; make.removeAttribute('aria-busy');
    status.textContent = plan.source === 'ai' ? 'Written by the coach AI from your answers.' : supabaseConfigured ? 'Built on this device (sign in for an AI-written plan).' : 'Built on this device from your answers.';
    showPlan(plan);
  });

  function showPlan(plan) {
    const name = id => getLibrary().find(item => item.id === id)?.name || id;
    const use = h('button', { type: 'button' }, 'Use this plan');
    use.addEventListener('click', () => equip(toProgram(plan)));
    result.replaceChildren(
      h('h3', {}, plan.title), h('p', {}, plan.summary),
      ...plan.days.map(day => h('details', { class: 'planner-day' }, h('summary', {}, `${day.title} · ${day.exercises.length} exercises`),
        h('ul', {}, ...day.exercises.map(item => h('li', {}, h('strong', {}, name(item.id)), ` ${item.sets} × ${item.reps}${item.unit === 'seconds' ? ' sec' : ''}`, item.why ? h('small', {}, item.why) : null))))),
      plan.notes?.length ? h('ul', { class: 'planner-notes' }, ...plan.notes.map(note => h('li', {}, note))) : null,
      use);
    result.querySelector('details')?.setAttribute('open', '');
    toast('Plan ready. Check it, then tap “Use this plan”.');
  }

  container.replaceChildren(
    h('div', { class: 'section-heading' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Built for your goal'), h('h2', { id: 'planner-title' }, 'Plan for my goal'))),
    h('p', {}, 'Pick the build you’re working toward and get a week of training that puts extra work where it counts.'),
    form, result,
    h('p', { class: 'field-note' }, 'General fitness guidance, not medical advice. Your frame is set by genetics; training shapes what’s on it.'));
}
