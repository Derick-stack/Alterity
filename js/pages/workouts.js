import { clearHabitLog, completeWorkoutHabit, getDayKey, getState, subscribe, update } from '../store.js';
import { renderSkillTree, workoutTree } from '../skill-tree.js';
import { $, $$, confirmDialog, h, saved, toast, unfold, emptyState } from '../ui.js';
import { glide, growInto, holdToConfirm } from '../interactions.js';
import { clearWorkoutRun, isStaleWorkout, readWorkoutRun, resumedWorkout, saveWorkoutRun, setsLabel, setsLogged, trainingSeconds } from '../in-progress.js';
import { initWorship } from '../worship.js';
import { mountMusic, stopMusic } from '../music.js';
import { initWorkoutCoach } from '../workout-coach.js';
import { mountBuildPlanner } from '../build-planner.js';
import { announceWorkout } from '../workout-habit.js';
import { MUSCLE_GROUPS } from '../workout-plan.js';
import { mountCardio } from '../cardio.js';
import { EQUIPMENT_LABELS, WARM_UP, bestSet, compareScores, describeBest, formCues, formatSet, formatVolume, fromDisplayWeight, toDisplayWeight, weightUnit } from '../fitness.js';

const weekdays = [['Sun', 0], ['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6]];
// Exercises: [id, sets, reps, unit, rest seconds]
const programs = [
  { id: 'ppl-3', title: 'Push / Pull / Legs', description: 'Three focused days: chest, shoulders and triceps; back and biceps; then legs.', parts: [{ title: 'Push', days: [1], exercises: [['barbell-bench-press', 4, 8, 'reps', 120], ['incline-db-press', 3, 10, 'reps', 90], ['seated-db-press', 3, 10, 'reps', 90], ['lateral-raise', 3, 15, 'reps', 60], ['triceps-pushdown', 3, 12, 'reps', 60]] }, { title: 'Pull', days: [3], exercises: [['lat-pulldown-wide', 4, 10, 'reps', 90], ['barbell-row', 4, 8, 'reps', 120], ['face-pull', 3, 15, 'reps', 60], ['hammer-curl', 3, 12, 'reps', 60]] }, { title: 'Legs', days: [5], exercises: [['back-squat', 4, 8, 'reps', 150], ['romanian-deadlift', 3, 10, 'reps', 120], ['bulgarian-split', 3, 10, 'reps', 90], ['hamstring-curl', 3, 12, 'reps', 60], ['standing-calf-raise', 3, 15, 'reps', 60]] }] },
  { id: 'dumbbell-full-body', title: 'Dumbbells-only full body', description: 'Three full-body days with just a pair of dumbbells. Great for home.', parts: [{ title: 'Dumbbell full body', days: [1, 3, 5], exercises: [['goblet-squat', 3, 12, 'reps', 90], ['db-bench-press', 3, 10, 'reps', 90], ['one-arm-db-row', 3, 10, 'reps', 90], ['romanian-deadlift', 3, 10, 'reps', 90], ['seated-db-press', 3, 10, 'reps', 60], ['dead-bug', 3, 10, 'reps', 45]] }] },
  { id: 'full-body-3', title: '3-day full body', description: 'A balanced beginner routine on Monday, Wednesday, and Friday.', parts: [{ title: 'Full Body A', days: [1, 3, 5], exercises: [['goblet-squat', 3, 10], ['push-up', 3, 8], ['one-arm-db-row', 3, 10], ['glute-bridge', 3, 12], ['plank', 3, 30]] }] },
  { id: 'upper-lower-4', title: '4-day upper / lower', description: 'Two upper sessions and two lower sessions, each editable.', parts: [{ title: 'Upper Body', days: [1, 4], exercises: [['db-bench-press', 3, 8], ['lat-pulldown-neutral', 3, 10], ['seated-db-press', 3, 8], ['cable-curl', 2, 12], ['triceps-pushdown', 2, 12]] }, { title: 'Lower Body', days: [2, 5], exercises: [['goblet-squat', 3, 10], ['romanian-deadlift', 3, 8], ['reverse-lunge', 3, 8], ['hamstring-curl', 3, 10], ['standing-calf-raise', 2, 10]] }] },
  { id: 'home-hiit-20', title: '20-minute home intervals', description: 'Four simple bodyweight movements with 40-second work intervals and short recovery.', parts: [{ title: 'Home HIIT', days: [2, 4, 6], exercises: [['squat', 4, 40, 'seconds'], ['incline-push-up', 4, 40, 'seconds'], ['mountain-climber', 4, 40, 'seconds'], ['glute-bridge', 4, 40, 'seconds']] }] },
  { id: 'mobility-recovery', title: 'Mobility and recovery', description: 'A gentle full-body sequence with comfortable ranges of motion.', parts: [{ title: 'Mobility Flow', days: [1, 3, 5], exercises: [['cat-cow', 2, 8], ['hip-90-90', 2, 8], ['thoracic-rotation', 2, 8], ['ankle-rock', 2, 8], ['couch-stretch', 2, 30, 'seconds']] }] }
];

// "Jump to" row: stays at the top while you scroll, its pill slides to the section you're in,
// and you can drag a finger along it to glide between sections.
// The fitness skill tree: redrawn only when a count it shows changes (a workout, a session, a cardio log).
function mountSkillTree() {
  const slot = $('#workout-tree');
  if (!slot) return;
  let drawn = '';
  const draw = () => {
    const tree = workoutTree(getState());
    const key = tree.branches.map(branch => `${branch.have}/${branch.extra?.have ?? ''}`).join(',');
    if (key === drawn) return;
    drawn = key;
    slot.replaceChildren(renderSkillTree(tree, { id: 'workout-tree-map' }));
    if (!getState().workoutLogs.length) slot.append(emptyState('p', 'Finish or log your first workout to light up the first skill.', 'Start with a program', '#programs'));
  };
  draw();
  subscribe(draw);
}

// The real length of a workout, timed from Start to Finish (warm-up, sets and rests all count): "42 min 15 s".
const exactTime = seconds => { const total = Math.max(1, Math.round(seconds)); const m = Math.floor(total / 60); const sec = total % 60; return m ? `${m} min${sec ? ` ${sec} s` : ''}` : `${sec} s`; };

// The "Jump to" links sit at the top of the page and scroll away with it (a bar that stayed on
// screen took space and kept changing while you scrolled). Drag along it to glide between links.
function mountJumpRow() {
  const row = $('.page-jump');
  if (!row) return;
  const links = [...row.querySelectorAll('a[href^="#"]')];
  let current = links[0];
  const pill = glide(row, { items: 'a[href^="#"]', active: () => current });
  links[0]?.setAttribute('aria-current', 'true');
  // Sections scroll in clear of the header (style: scroll-margin uses --header-h).
  const header = document.getElementById('site-header');
  const sync = () => document.documentElement.style.setProperty('--header-h', `${header?.offsetHeight || 64}px`);
  sync();
  addEventListener('resize', sync);
  row.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link) return;
    current = link;
    links.forEach(item => (item === link ? item.setAttribute('aria-current', 'true') : item.removeAttribute('aria-current')));
    pill?.place();
  });
}

export function initWorkouts() {
  mountCardio();
  // Four tabs can be a lot on day one: a short "where to start" for beginners until they log a workout.
  const hint = $('#beginner-hint');
  if (hint && !getState().workoutLogs.length && getState().workoutExperience === 'beginner' && !localStorage.getItem('alterity-beginner-hint')) {
    hint.hidden = false;
    hint.querySelector('[data-hide-hint]').addEventListener('click', () => { localStorage.setItem('alterity-beginner-hint', '1'); hint.hidden = true; });
  }
  mountJumpRow();
  mountSkillTree();
  let library = [];
  let draft = null;
  let activeRun = null;
  let restTimer = null;
  let restEndsAt = 0;
  let photoData = '';
  const PHOTO_BUDGET = 2_500_000;
  let muscleGroup = '';
  const routineSelect = $('#routine-select');
  const libraryList = $('#exercise-library');

  void initWorship();
  mountMusic();
  const coach = initWorkoutCoach({ getLibrary: () => library, programs, startRoutine, showGroup, onPlanChanged, quickStart });
  mountBuildPlanner({ container: $('#goal-plan'), getLibrary: () => library, equip: program => coach.equipProgram(program) });
  renderMuscleGroups();
  loadLibrary();
  renderPrograms();
  renderRoutineSelect();
  renderHistory();
  renderPosts();
  if (getState().workoutRoutines.length) {
    draft = getState().workoutRoutines[0];
    routineSelect.value = draft.id;
    renderBuilder();
  } else newRoutine();
  bindFilters();
  const unfinished = readWorkoutRun();
  if (unfinished) { if (isStaleWorkout(unfinished)) askAboutUnfinished(unfinished); else resumeWorkout(unfinished); }
  window.addEventListener('pagehide', keepRun);
  document.addEventListener('visibilitychange', () => {
    if (!activeRun) return;
    // Hours in a pocket aren't training time either, even when the page was never closed.
    if (!document.hidden) { const last = readWorkoutRun(); if (last) activeRun.awayMs = resumedWorkout({ ...activeRun, activeAt: last.activeAt }).awayMs; }
    keepRun();
  });

  $('#new-routine').addEventListener('click', newRoutine);
  routineSelect.addEventListener('change', () => {
    if (!routineSelect.value) { newRoutine(); return; }
    draft = getState().workoutRoutines.find(routine => routine.id === routineSelect.value) || null;
    renderBuilder();
  });
  $('#routine-form').addEventListener('submit', saveRoutine);
  $('#duplicate-routine').addEventListener('click', duplicateRoutine);
  $('#delete-routine').addEventListener('click', deleteRoutine);
  $('#start-workout').addEventListener('click', startWorkout);
  // Hold to end: no pop-up, and a stray tap mid-set can't end the workout.
  holdToConfirm($('#cancel-workout'), endWorkout, { label: 'Hold to end the workout' });
  $('#post-form').addEventListener('submit', savePost);
  $('#post-photo').addEventListener('change', loadPhoto);

  async function loadLibrary() {
    try {
      const response = await fetch(new URL('../../data/exercises.json', import.meta.url));
      if (!response.ok) throw new Error('Exercise library unavailable.');
      library = await response.json();
      fillFilters();
      renderLibrary();
      coach.renderWeek();
      renderPrograms();
      renderRoutineExercises();
      // A workout picked up from before was drawn without its instructions; fill them in now.
      if (activeRun && !activeRun.warmUp && !restTimer) renderSessionStage();
    } catch {
      $('#exercise-count').textContent = 'The exercise catalog could not be loaded.';
      libraryList.replaceChildren(h('li', { class: 'empty' }, 'Check that data/exercises.json is available from this site.'));
    }
  }

  function fillFilters() {
    const muscles = [...new Set(library.map(exercise => exercise.muscle))].sort();
    const equipment = [...new Set(library.map(exercise => exercise.equipment))].sort();
    $('#muscle-filter').append(...muscles.map(value => h('option', { value }, value)));
    $('#equipment-filter').append(...equipment.map(value => h('option', { value }, value)));
  }

  function bindFilters() {
    ['exercise-search', 'muscle-filter', 'equipment-filter', 'location-filter', 'difficulty-filter'].forEach(id => {
      $(`#${id}`).addEventListener('input', () => { libraryLimit = LIBRARY_PAGE; renderLibrary(); });
      $(`#${id}`).addEventListener('change', () => { libraryLimit = LIBRARY_PAGE; renderLibrary(); });
    });
  }

  // Rendering all ~200 exercises made this page about 50 phone screens long; show a page at a time.
  const LIBRARY_PAGE = 12;
  let libraryLimit = LIBRARY_PAGE;
  function renderLibrary() {
    const query = $('#exercise-search').value.trim().toLowerCase();
    const muscle = $('#muscle-filter').value;
    const equipment = $('#equipment-filter').value;
    const location = $('#location-filter').value;
    const difficulty = $('#difficulty-filter').value;
    const matches = library.filter(exercise => {
      const textMatch = `${exercise.name} ${exercise.instructions} ${exercise.muscle}`.toLowerCase().includes(query);
      const bodyweight = exercise.equipment === 'Bodyweight';
      const gymOnly = ['Machine', 'Cable', 'Barbell', 'EZ bar', 'Rower', 'Treadmill', 'Elliptical'].includes(exercise.equipment);
      const groupMatch = !muscleGroup || MUSCLE_GROUPS.find(group => group.id === muscleGroup)?.muscles.includes(exercise.muscle);
      return textMatch && groupMatch && (!muscle || exercise.muscle === muscle) && (!equipment || exercise.equipment === equipment) && (!difficulty || exercise.difficulty === difficulty) && (!location || (location === 'bodyweight' ? bodyweight : location === 'home' ? !gymOnly : !bodyweight));
    });
    $('#exercise-count').textContent = matches.length === library.length ? `${library.length} exercises` : `${matches.length} of ${library.length} exercises match`;
    libraryList.replaceChildren();
    if (!matches.length) libraryList.append(h('li', { class: 'empty' }, 'No exercises match those filters. Change a filter or search term.'));
    matches.slice(0, libraryLimit).forEach(exercise => {
      const add = h('button', { type: 'button', class: 'ghost exercise-add', 'aria-label': `Add ${exercise.name} to current routine` }, 'Add to routine');
      add.addEventListener('click', () => {
        if (!draft) newRoutine();
        unfold($('#routine-builder'));
        draft.exercises.push({ id: exercise.id, sets: 3, reps: 10, weight: 0, rest: 60, notes: '' });
        renderRoutineExercises();
        $('#routine-status').textContent = `${exercise.name} added. Save the routine to keep this change.`;
        toast(`${exercise.name} added to routine draft.`);
      });
      libraryList.append(h('li', { class: 'exercise-item' },
        h('div', {}, h('strong', {}, exercise.name), h('span', { class: 'exercise-meta' }, `${exercise.muscle} · ${exercise.equipment} · ${exercise.difficulty}`), h('p', {}, exercise.instructions)), add));
    });
    const remaining = matches.length - libraryLimit;
    if (remaining > 0) {
      const more = h('button', { type: 'button', class: 'ghost' }, `Show ${Math.min(remaining, LIBRARY_PAGE * 2)} more (${remaining} left)`);
      more.addEventListener('click', () => {
        const first = libraryLimit;
        libraryLimit += LIBRARY_PAGE * 2;
        renderLibrary();
        libraryList.children[first]?.querySelector('button')?.focus();
      });
      libraryList.append(h('li', { class: 'exercise-more' }, more));
    }
  }

  function renderMuscleGroups() {
    const container = $('#muscle-groups');
    container.replaceChildren(...[{ id: '', label: 'All', icon: '' }, ...MUSCLE_GROUPS].map(group => {
      const button = h('button', { type: 'button', class: 'muscle-chip', 'aria-pressed': String(group.id === muscleGroup) }, group.icon ? h('span', { 'aria-hidden': 'true' }, group.icon) : null, group.label);
      button.addEventListener('click', () => showGroup(group.id, false));
      return button;
    }));
  }

  function showGroup(id, scroll = true) {
    muscleGroup = id;
    libraryLimit = LIBRARY_PAGE;
    $('#muscle-filter').value = '';
    renderMuscleGroups();
    renderLibrary();
    if (scroll) unfold($('#exercise-library'));
    if (scroll) $('#exercise-library-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function onPlanChanged() {
    renderRoutineSelect();
    if (draft?.id) { draft = getState().workoutRoutines.find(routine => routine.id === draft.id) || draft; renderBuilder(); }
    coach.renderWeek();
  }

  function startRoutine(id) {
    const routine = getState().workoutRoutines.find(item => item.id === id);
    if (!routine) return;
    draft = routine;
    routineSelect.value = id;
    renderBuilder();
    startWorkout();
  }

  function renderPrograms() {
    const list = $('#program-list');
    list.replaceChildren(...programs.map(program => {
      const button = h('button', { type: 'button', class: 'ghost program-use' }, 'Preview and equip');
      button.addEventListener('click', () => coach.equipProgram(program));
      return h('article', { class: 'program-item' }, h('h3', {}, program.title), h('p', {}, program.description), h('small', {}, programSize(program)), button);
    }));
  }

  function programSize(program) {
    const days = new Set(program.parts.flatMap(part => part.days)).size;
    const movements = program.parts.reduce((count, part) => count + part.exercises.length, 0);
    if (program.parts.length > 1) return `${program.parts.length}-day split · ${movements} movements across ${program.parts.length} workouts, ${days} days a week`;
    return `${days} days a week · the same ${movements}-movement workout each day`;
  }

  // One tap to a sensible beginner session that matches the equipment setting, without touching the weekly plan.
  function quickStart() {
    const state = getState();
    const equipment = state.workoutPrefs.equipment;
    const push = state.workoutExperience === 'beginner' ? 'knee-push-up' : 'push-up';
    const sets = {
      bodyweight: [['squat', 3, 12], [push, 3, 8], ['glute-bridge', 3, 12], ['reverse-lunge', 2, 8], ['plank', 3, 20, 'seconds']],
      dumbbells: [['goblet-squat', 3, 10], ['db-bench-press', 3, 10], ['one-arm-db-row', 3, 10], ['romanian-deadlift', 3, 10], ['plank', 3, 25, 'seconds']],
      gym: [['leg-press', 3, 10], ['db-bench-press', 3, 10], ['seated-cable-row', 3, 10], ['romanian-deadlift', 3, 10], ['plank', 3, 30, 'seconds']]
    }[equipment] || [];
    const title = `Quick full-body workout (${EQUIPMENT_LABELS[equipment].toLowerCase()})`;
    const exercises = sets.map(([id, setCount, reps, unit = 'reps']) => ({ id, name: '', sets: setCount, reps, unit, weight: 0, rest: unit === 'seconds' ? 30 : 75, notes: '' }));
    const existing = state.workoutRoutines.find(routine => routine.quickStart && routine.title === title);
    const id = existing?.id || `routine-${crypto.randomUUID()}`;
    update(draftState => {
      const routine = { id, title, days: [], active: false, quickStart: true, exercises };
      const index = draftState.workoutRoutines.findIndex(item => item.id === id);
      if (index >= 0) draftState.workoutRoutines[index] = routine; else draftState.workoutRoutines.push(routine);
    });
    renderRoutineSelect();
    startRoutine(id);
  }

  function renderRoutineSelect() {
    const routines = getState().workoutRoutines;
    routineSelect.replaceChildren(h('option', { value: '' }, 'New routine draft'), ...routines.map(routine => h('option', { value: routine.id }, routine.title)));
    if (draft?.id && routines.some(routine => routine.id === draft.id)) routineSelect.value = draft.id;
  }

  function newRoutine() {
    const days = chooseDays(getState().workoutDays);
    draft = { id: '', title: 'My Daily Routine', days, exercises: [], active: true };
    routineSelect.value = '';
    renderBuilder();
  }

  function renderBuilder() {
    if (!draft) return;
    $('#routine-title').value = draft.title;
    $('#routine-days').replaceChildren(...weekdays.map(([label, value]) => {
      const checkbox = h('input', { type: 'checkbox', name: 'routine-day', value, checked: draft.days.includes(value) });
      checkbox.addEventListener('change', () => { draft.days = $$('input[name="routine-day"]:checked', $('#routine-days')).map(input => Number(input.value)); });
      return h('label', { class: 'day-pill' }, checkbox, h('span', {}, label));
    }));
    $('#routine-summary').textContent = `${draft.days.length ? draft.days.map(day => weekdays.find(item => item[1] === day)?.[0]).join(', ') : 'No scheduled days'} · ${draft.exercises.length} exercises`;
    $('#routine-active').checked = draft.active !== false;
    $('#routine-status').textContent = '';
    $('#duplicate-routine').disabled = !draft.id;
    $('#delete-routine').disabled = !draft.id;
    renderRoutineExercises();
  }

  function renderRoutineExercises() {
    const list = $('#routine-exercises');
    list.replaceChildren();
    draft.exercises.forEach((item, index) => {
      const exercise = library.find(entry => entry.id === item.id);
      const row = h('li', { class: 'routine-exercise', draggable: true });
      const title = h('div', { class: 'routine-exercise-title' }, h('strong', {}, item.name || exercise?.name || item.id), h('small', {}, `${item.section ? `${item.section} · ` : ''}${exercise ? `${exercise.muscle} · ${exercise.equipment}` : 'Your own exercise'}`));
      const controls = h('div', { class: 'routine-exercise-controls' });
      for (const [key, label, type, min, max] of [['sets', 'Sets', 'number', 1, 20], ['reps', 'Target', 'number', 1, 300], ['weight', `Weight (${weightUnit()})`, 'number', 0, 2000], ['rest', 'Rest seconds', 'number', 0, 900]]) {
        const isWeight = key === 'weight';
        const input = h('input', { type, min, max, step: isWeight ? '0.5' : '1', value: isWeight ? toDisplayWeight(item.weight) : item[key], 'aria-label': `${label} for ${item.name || exercise?.name || item.id}` });
        input.addEventListener('change', () => {
          const value = Math.max(Number(min), Number(input.value) || 0);
          item[key] = isWeight ? fromDisplayWeight(value) : value;
          input.value = String(isWeight ? toDisplayWeight(item.weight) : item[key]);
          $('#routine-status').textContent = 'Unsaved changes.';
        });
        // Rep exercises use the rest set during the workout (1:30 between sets by default); only timed intervals keep their own.
        controls.append(key === 'rest' ? h('label', { 'data-rest-field': '', hidden: item.unit !== 'seconds' }, h('span', {}, 'Rest seconds'), input) : h('label', {}, h('span', {}, label), input));
      }
      const unit = h('select', { 'aria-label': `Target unit for ${item.name || exercise?.name || item.id}` }, [h('option', { value: 'reps', selected: (item.unit || 'reps') === 'reps' }, 'Reps'), h('option', { value: 'seconds', selected: item.unit === 'seconds' }, 'Seconds')]);
      unit.addEventListener('change', () => { item.unit = unit.value; controls.querySelector('[data-rest-field]').hidden = unit.value !== 'seconds'; $('#routine-status').textContent = 'Unsaved changes.'; });
      controls.append(h('label', {}, h('span', {}, 'Target unit'), unit));
      const note = h('input', { type: 'text', maxlength: '120', value: item.notes, placeholder: 'Optional notes', 'aria-label': `Notes for ${item.name || exercise?.name || item.id}` });
      note.addEventListener('input', () => { item.notes = note.value; $('#routine-status').textContent = 'Unsaved changes.'; });
      controls.append(h('label', { class: 'exercise-note' }, h('span', {}, 'Notes'), note));
      const moveUp = h('button', { type: 'button', class: 'ghost', disabled: index === 0, 'aria-label': `Move ${item.name || exercise?.name || item.id} up` }, 'Move up');
      const moveDown = h('button', { type: 'button', class: 'ghost', disabled: index === draft.exercises.length - 1, 'aria-label': `Move ${item.name || exercise?.name || item.id} down` }, 'Move down');
      const remove = h('button', { type: 'button', class: 'x', 'aria-label': `Remove ${item.name || exercise?.name || item.id}` }, '×');
      moveUp.addEventListener('click', () => moveExercise(index, index - 1));
      moveDown.addEventListener('click', () => moveExercise(index, index + 1));
      remove.addEventListener('click', () => { draft.exercises.splice(index, 1); renderRoutineExercises(); });
      row.addEventListener('dragstart', event => { event.dataTransfer?.setData('text/plain', String(index)); });
      row.addEventListener('dragover', event => event.preventDefault());
      row.addEventListener('drop', event => { event.preventDefault(); const from = Number(event.dataTransfer?.getData('text/plain')); moveExercise(from, index); });
      row.append(title, controls, h('div', { class: 'routine-reorder' }, moveUp, moveDown, remove));
      list.append(row);
    });
    $('#routine-summary').textContent = `${draft.days.length ? draft.days.map(day => weekdays.find(item => item[1] === day)?.[0]).join(', ') : 'No scheduled days'} · ${draft.exercises.length} exercises`;
  }

  function moveExercise(from, to) {
    if (from < 0 || to < 0 || from >= draft.exercises.length || to >= draft.exercises.length) return;
    const [item] = draft.exercises.splice(from, 1);
    draft.exercises.splice(to, 0, item);
    renderRoutineExercises();
  }

  function saveRoutine(event) {
    event.preventDefault();
    const title = $('#routine-title').value.trim();
    if (!title) return;
    draft.title = title;
    draft.days = $$('input[name="routine-day"]:checked', $('#routine-days')).map(input => Number(input.value));
    draft.active = $('#routine-active').checked;
    if (draft.id) update(state => { const index = state.workoutRoutines.findIndex(item => item.id === draft.id); if (index >= 0) state.workoutRoutines[index] = { ...draft }; });
    else {
      draft.id = `routine-${crypto.randomUUID()}`;
      update(state => state.workoutRoutines.push({ ...draft, exercises: draft.exercises.map(item => ({ ...item })) }));
    }
    renderRoutineSelect();
    coach.renderWeek();
    $('#routine-status').textContent = draft.active ? 'Saved to your workout section and weekly plan.' : 'Routine saved (not in your weekly plan).';
    saved(draft.active ? 'Routine saved to your weekly plan.' : 'Routine saved.');
  }

  function duplicateRoutine() {
    if (!draft?.id) return;
    const copy = { ...draft, id: `routine-${crypto.randomUUID()}`, title: `${draft.title} copy`, exercises: draft.exercises.map(item => ({ ...item })), days: [...draft.days] };
    update(state => state.workoutRoutines.push(copy));
    draft = copy;
    renderRoutineSelect();
    renderBuilder();
    toast('Routine duplicated.');
  }

  async function deleteRoutine() {
    if (!draft?.id) return;
    // Undo instead of an "are you sure?" pop-up: it's on this device and comes back with one tap.
    const removed = getState().workoutRoutines.find(item => item.id === draft.id);
    update(state => { state.workoutRoutines = state.workoutRoutines.filter(item => item.id !== draft.id); });
    toast('Routine deleted.', { actionLabel: 'Undo', duration: 5000, onAction: () => { update(state => state.workoutRoutines.push(removed)); renderRoutineSelect(); draft = removed; renderBuilder(); } });
    draft = null;
    renderRoutineSelect();
    coach.renderWeek();
    newRoutine();
  }

  // The workout is saved as it goes (js/in-progress.js), so another page, a reload or a locked phone never loses a set.
  function keepRun() { if (activeRun) saveWorkoutRun(activeRun); }

  async function startWorkout() {
    if (!draft?.id || !draft.exercises.length) {
      $('#routine-status').textContent = 'Save a routine with at least one exercise before starting.';
      return;
    }
    // One workout at a time: sets already logged in another one are saved, never dropped.
    const before = activeRun || readWorkoutRun();
    if (before && setsLogged(before)) {
      if (!(await confirmDialog({ title: 'Start a new workout?', message: `“${before.title}” isn’t finished, with ${setsLabel(before)} logged. It’s saved first.`, confirmLabel: 'Save it and start' }))) return;
      const waiting = !activeRun;
      activeRun = before;
      finishWorkout({ finishedAt: waiting ? before.activeAt : Date.now() });
    }
    window.clearInterval(restTimer);
    restTimer = null;
    activeRun = { id: `session-${crypto.randomUUID()}`, routineId: draft.id, title: draft.title, startedAt: Date.now(), index: 0, warmUp: getState().workoutPrefs.warmUp, exercises: draft.exercises.map(item => ({ ...item, plannedSets: item.sets, sets: [] })), rest: null, awayMs: 0 };
    keepRun();
    // Grows to screen: the Start button morphs into the guided session. The scroll belongs in here: the
    // section is hidden until this runs, and a hidden section can't be scrolled to.
    growInto($('#start-workout'), $('#active-workout'), () => {
      openSession();
      $('#active-workout').scrollIntoView({ behavior: 'instant', block: 'start' });
    });
  }

  function openSession() {
    $('#active-workout').hidden = false;
    $('#session-summary').hidden = true;
    $('#unfinished-workout').hidden = true;
    $('#session-title').textContent = activeRun.title;
    renderSessionStage();
  }

  /** Puts a saved workout back on the page where you left it, mid-rest if you were resting. */
  function resumeWorkout(run) {
    activeRun = resumedWorkout(run);
    const { rest } = activeRun;
    openSession();
    if (!rest) { keepRun(); return; }
    const next = rest.next ? activeRun.exercises[activeRun.index + 1] || null : null;
    const left = Math.ceil((rest.endsAt - Date.now()) / 1000);
    if (left > 0) { startRest(left, { next }); return; }
    if (next) activeRun.index += 1;
    activeRun.rest = null;
    keepRun();
    renderSessionStage();
  }

  /** Left hours ago (or yesterday): ask, instead of carrying on as if you never stopped. */
  function askAboutUnfinished(run) {
    if (!setsLogged(run)) { clearWorkoutRun(); return; }
    const box = $('#unfinished-workout');
    const day = new Date(run.startedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    const button = (label, action, style = '') => { const element = h('button', { type: 'button', class: style }, label); element.addEventListener('click', () => { box.hidden = true; action(); }); return element; };
    box.replaceChildren(h('h2', { id: 'unfinished-title' }, 'You have an unfinished workout'),
      h('p', {}, `“${run.title}” from ${day}, with ${setsLabel(run)} logged.`),
      h('div', { class: 'coach-actions' },
        button('Save what I did', () => { activeRun = run; finishWorkout({ finishedAt: run.activeAt }); }),
        button('Keep going', () => resumeWorkout(run), 'ghost'),
        button('Delete it', () => { clearWorkoutRun(); toast('Unfinished workout deleted.', { actionLabel: 'Undo', duration: 6000, onAction: () => { saveWorkoutRun(run, run.activeAt); askAboutUnfinished(run); } }); }, 'ghost')));
    box.hidden = false;
  }

  function renderWarmUp(stage) {
    const begin = h('button', { type: 'button' }, 'Start 2-minute timer');
    const skip = h('button', { type: 'button', class: 'ghost' }, 'Skip warm-up');
    const done = () => { window.clearInterval(restTimer); restTimer = null; activeRun.warmUp = false; keepRun(); renderSessionStage(); };
    skip.addEventListener('click', done);
    begin.addEventListener('click', () => {
      const time = h('div', { class: 'time', role: 'timer', 'aria-live': 'off' }, '02:00');
      begin.replaceWith(time);
      skip.textContent = 'I’m warmed up';
      restEndsAt = Date.now() + 120000;
      restTimer = window.setInterval(() => {
        const left = Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000));
        time.textContent = formatClock(left);
        if (!left) { playRestCue(); done(); }
      }, 250);
    });
    stage.replaceChildren(h('p', { class: 'eyebrow' }, 'Before you start'), h('h3', {}, 'Warm up for 2 minutes'),
      h('p', {}, 'Warm muscles and joints move better and are less likely to get hurt. Go easy; this should feel light.'),
      h('ul', { class: 'form-cues' }, WARM_UP.map(step => h('li', {}, step))), h('div', { class: 'dialog-actions' }, begin, skip));
  }

  function renderSessionStage() {
    if (!activeRun) return;
    const stage = $('#session-stage');
    if (activeRun.warmUp) { renderWarmUp(stage); return; }
    const entry = activeRun.exercises[activeRun.index];
    const exercise = library.find(item => item.id === entry.id);
    // Same exercise in a past workout: by id, or by name for routines that were imported again.
    const sameExercise = item => item.id === entry.id || (entry.name && item.name && item.name.toLowerCase() === entry.name.toLowerCase());
    const previous = getState().workoutSessions.find(session => session.exercises?.some(item => sameExercise(item) && item.sets?.length));
    const prior = previous?.exercises?.find(item => sameExercise(item) && item.sets?.length);
    stage.replaceChildren();
    const previousText = prior?.sets?.length ? `Last time (${previous.date}): ${prior.sets.map(formatSet).join(', ')}` : 'No previous sets logged for this exercise.';
    const cues = formCues(exercise || { id: entry.id, name: entry.name });
    stage.append(...[h('p', { class: 'eyebrow' }, `${entry.section ? `${entry.section} · ` : ''}Exercise ${activeRun.index + 1} of ${activeRun.exercises.length}`), h('h3', {}, entry.name || exercise?.name || entry.id), h('p', {}, exercise?.instructions || ''),
      cues.length ? h('details', { class: 'form-cue-box', open: activeRun.index === 0 && !entry.sets.length }, h('summary', {}, 'Form cues'), h('ul', { class: 'form-cues' }, cues.map(cue => h('li', {}, cue)))) : null,
      h('p', { class: 'previous-set' }, previousText), h('p', {}, `Set ${entry.sets.length + 1} of ${entry.plannedSets} · Target ${entry.reps} ${entry.unit === 'seconds' ? 'seconds' : 'reps'}`)].filter(Boolean));
    const sound = h('input', { type: 'checkbox', checked: getState().workoutPrefs.sound });
    const vibration = h('input', { type: 'checkbox', checked: getState().workoutPrefs.vibration });
    sound.addEventListener('change', () => update(state => { state.workoutPrefs.sound = sound.checked; }));
    vibration.addEventListener('change', () => update(state => { state.workoutPrefs.vibration = vibration.checked; }));
    const restChoice = (key, label, options) => {
      const select = h('select', { 'data-rest-pref': key, 'aria-label': label }, options.map(value => h('option', { value: String(value), selected: getState().workoutPrefs[key] === value }, value ? formatClock(value).replace(/^0/, '') : 'None')));
      if (!options.includes(getState().workoutPrefs[key])) select.prepend(h('option', { value: String(getState().workoutPrefs[key]), selected: true }, formatClock(getState().workoutPrefs[key]).replace(/^0/, '')));
      select.addEventListener('change', () => update(state => { state.workoutPrefs[key] = Number(select.value); }));
      return h('label', { class: 'rest-choice' }, h('span', {}, label), select);
    };
    stage.append(h('div', { class: 'session-options' }, h('label', { class: 'choice' }, sound, h('span', {}, 'Rest sound')), h('label', { class: 'choice' }, vibration, h('span', {}, 'Vibrate')),
      restChoice('setRest', 'Rest between sets', [0, 30, 45, 60, 75, 90, 120, 150, 180]),
      restChoice('exerciseRest', 'Rest between exercises', [0, 60, 90, 120, 150, 180, 240])));
    if (entry.sets.length < entry.plannedSets) {
      const form = h('form', { class: 'set-log-form' });
      // Start from what was done in the same set last time, so progress is one small change away.
      const lastSet = prior?.sets?.[entry.sets.length] || prior?.sets?.at(-1);
      const justDone = entry.sets.at(-1);
      const reps = h('input', { type: 'number', min: '1', max: '300', value: lastSet?.reps || justDone?.reps || entry.reps, required: true });
      // The weight stays where you last left it for this exercise (this workout, then last time, then the routine) until you change it.
      const keptWeight = justDone ? justDone.weight : prior?.sets?.length ? prior.sets.at(-1).weight : entry.weight;
      const weight = h('input', { type: 'number', min: '0', max: '2000', step: '0.5', value: toDisplayWeight(keptWeight || 0), required: true, 'data-set-weight': '' });
      form.append(h('label', {}, h('span', {}, entry.unit === 'seconds' ? 'Seconds completed' : 'Reps completed'), reps), h('label', {}, h('span', {}, `Weight (${weightUnit()}, 0 for bodyweight)`), weight), h('button', { type: 'submit' }, 'Log set'));
      form.addEventListener('submit', event => {
        event.preventDefault();
        const repsValue = Number.parseInt(reps.value, 10);
        const weightValue = fromDisplayWeight(weight.value);
        if (repsValue < 1 || !Number.isFinite(weightValue) || weightValue < 0) return;
        entry.sets.push({ reps: repsValue, weight: weightValue, unit: entry.unit || 'reps', completedAt: Date.now() });
        keepRun();
        // Remember it on the routine too, so the next workout (and the routine editor) starts here.
        if (weightValue !== entry.weight) {
          entry.weight = weightValue;
          update(state => { state.workoutRoutines.find(routine => routine.id === activeRun.routineId)?.exercises.filter(item => item.id === entry.id).forEach(item => { item.weight = weightValue; }); });
          if (draft?.id === activeRun.routineId) draft.exercises.filter(item => item.id === entry.id).forEach(item => { item.weight = weightValue; });
        }
        const prefs = getState().workoutPrefs;
        const last = activeRun.index === activeRun.exercises.length - 1;
        if (entry.sets.length < entry.plannedSets) startRest(entry.unit === 'seconds' ? entry.rest : prefs.setRest);
        // Last set done: rest before the next exercise, then move on to it.
        else if (!last && prefs.exerciseRest > 0) startRest(prefs.exerciseRest, { next: activeRun.exercises[activeRun.index + 1] });
        else renderSessionStage();
      });
      stage.append(form);
    } else {
      const next = h('button', { type: 'button' }, activeRun.index === activeRun.exercises.length - 1 ? 'Finish workout' : 'Next exercise');
      next.addEventListener('click', () => {
        if (activeRun.index === activeRun.exercises.length - 1) finishWorkout();
        else { activeRun.index += 1; keepRun(); renderSessionStage(); }
      });
      stage.append(h('p', { class: 'field-note' }, 'All planned sets are logged for this exercise.'), next);
    }
  }

  function startRest(seconds, { next = null } = {}) {
    window.clearInterval(restTimer);
    const stage = $('#session-stage');
    if (!seconds) { if (next) activeRun.index += 1; keepRun(); renderSessionStage(); return; }
    let time = h('div', { class: 'time', role: 'timer', 'aria-live': 'polite' }, formatClock(seconds));
    const skip = h('button', { type: 'button', class: 'ghost', 'data-skip-rest': '' }, next ? 'Start next exercise' : 'Skip rest');
    const stopRest = () => { window.clearInterval(restTimer); restTimer = null; playRestCue(); if (next) activeRun.index += 1; activeRun.rest = null; keepRun(); renderSessionStage(); };
    skip.addEventListener('click', stopRest);
    const nextName = next ? next.name || library.find(item => item.id === next.id)?.name || next.id : '';
    stage.replaceChildren(h('h3', {}, next ? 'Rest before the next exercise' : 'Rest between sets'), time,
      h('p', { 'data-rest-next': '' }, next ? `Up next: ${nextName}.` : 'Take a comfortable recovery break.'), skip);
    restEndsAt = Date.now() + seconds * 1000;
    activeRun.rest = { endsAt: restEndsAt, next: Boolean(next) };
    keepRun();
    restTimer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((restEndsAt - Date.now()) / 1000));
      time.textContent = formatClock(left);
      if (!left) stopRest();
    }, 250);
    if (getState().workoutPrefs.vibration && navigator.vibrate) navigator.vibrate(40);
  }

  function playRestCue() {
    if (getState().workoutPrefs.vibration && navigator.vibrate) navigator.vibrate([80, 40, 80]);
    if (!getState().workoutPrefs.sound) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      const context = new AudioContextClass();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 660;
      gain.gain.value = 0.08;
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.16);
      oscillator.onended = () => context.close();
    } catch { /* Sound is optional and may be blocked by the browser. */ }
  }

  /** Ending early keeps what you did: any sets you logged are saved like a finished workout. */
  function endWorkout() {
    if (!activeRun) return;
    if (setsLogged(activeRun)) { finishWorkout(); return; }
    window.clearInterval(restTimer);
    restTimer = null;
    activeRun = null;
    clearWorkoutRun();
    $('#active-workout').hidden = true;
    stopMusic($('#active-workout'));
    toast('Workout ended.');
  }

  function finishWorkout({ finishedAt = Date.now() } = {}) {
    if (!activeRun) return;
    window.clearInterval(restTimer);
    restTimer = null;
    const exerciseEntries = activeRun.exercises.filter(item => item.sets.length).map(item => ({ id: item.id, name: item.name || library.find(exercise => exercise.id === item.id)?.name || item.id, muscle: library.find(exercise => exercise.id === item.id)?.muscle || 'Other', unit: item.unit || 'reps', sets: item.sets }));
    const volume = exerciseEntries.reduce((sum, exercise) => sum + exercise.sets.reduce((subtotal, set) => subtotal + set.reps * set.weight, 0), 0);
    const prs = exerciseEntries.filter(exercise => {
      const previous = bestSet(getState().workoutSessions.flatMap(session => session.exercises || []).filter(item => item.id === exercise.id).flatMap(item => item.sets || []));
      const current = bestSet(exercise.sets);
      return current && (!previous || compareScores(current.score, previous.score) > 0);
    }).map(exercise => `${exercise.name} (${describeBest(bestSet(exercise.sets).set)})`);
    const planned = activeRun.exercises.reduce((count, item) => count + Math.max(item.plannedSets, item.sets.length), 0);
    const done = setsLogged(activeRun);
    const session = { id: activeRun.id, routineId: activeRun.routineId, title: activeRun.title, date: getDayKey(new Date(activeRun.startedAt)), startedAt: activeRun.startedAt, finishedAt, durationSeconds: trainingSeconds(activeRun, finishedAt), volume, prs, exercises: exerciseEntries };
    update(state => {
      state.workoutSessions.unshift(session);
      state.workoutLogs.unshift({ id: session.id, title: session.title, minutes: Math.max(1, Math.round(session.durationSeconds / 60)), date: session.date });
      state.firstWeek.workoutLogged = true;
    });
    activeRun = null;
    clearWorkoutRun();
    $('#active-workout').hidden = true;
    stopMusic($('#active-workout'));
    renderHistory();
    renderPosts();
    const habit = announceWorkout(done < planned ? 'Workout saved.' : 'Workout complete.', session.date);
    renderSummary(session, { done, planned, habit });
  }

  function deleteSession(session, habit) {
    const { workoutSessions, workoutLogs } = getState();
    const log = workoutLogs.find(item => item.id === session.id);
    update(state => {
      state.workoutSessions = workoutSessions.filter(item => item.id !== session.id);
      state.workoutLogs = workoutLogs.filter(item => item.id !== session.id);
    });
    if (habit) clearHabitLog(habit.id, session.date);
    $('#session-summary').hidden = true;
    renderHistory();
    renderPosts();
    toast('Workout deleted.', { actionLabel: 'Undo', duration: 6000, onAction: () => {
      update(state => { state.workoutSessions.unshift(session); if (log) state.workoutLogs.unshift(log); });
      if (habit) completeWorkoutHabit(session.date);
      renderHistory();
      renderPosts();
    } });
  }

  function renderSummary(session, { done, planned, habit }) {
    const summary = $('#session-summary');
    summary.hidden = false;
    summary.className = 'workout-section session-summary';
    const early = done < planned;
    summary.replaceChildren(h('h2', {}, early ? 'Workout saved' : 'Workout complete'), early ? h('p', {}, `You did ${done} of ${planned} sets.`) : '', h('p', { 'data-workout-time': '' }, `${exactTime(session.durationSeconds)} · ${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'} · ${session.volume ? `${formatVolume(session.volume)} total volume` : `${totalReps(session)} total reps (bodyweight)`}`), h('p', {}, session.prs.length ? `New personal best: ${session.prs.join(', ')}` : 'No new best set today. Consistency counts.'), h('div', { class: 'coach-actions' }, h('button', { type: 'button', class: 'ghost', 'data-close-summary': '' }, 'Dismiss'), h('button', { type: 'button', class: 'ghost', 'data-delete-session': '' }, 'Delete this workout')));
    summary.querySelector('[data-close-summary]').addEventListener('click', () => { summary.hidden = true; });
    summary.querySelector('[data-delete-session]').addEventListener('click', () => deleteSession(session, habit));
    summary.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function renderHistory() {
    const state = getState();
    const sessions = state.workoutSessions;
    const weekAgo = Date.now() - 7 * 86400000;
    const recent = sessions.filter(session => session.startedAt >= weekAgo);
    const recentVolume = recent.reduce((sum, session) => sum + (session.volume || 0), 0);
    const recentReps = recent.reduce((sum, session) => sum + totalReps(session), 0);
    $('#history-summary').replaceChildren(h('div', { class: 'history-stat' }, h('strong', {}, String(recent.length)), h('span', {}, 'sessions this week')),
      recentVolume || !recentReps ? h('div', { class: 'history-stat' }, h('strong', {}, formatVolume(recentVolume)), h('span', {}, 'volume this week')) : h('div', { class: 'history-stat' }, h('strong', {}, String(recentReps)), h('span', {}, 'bodyweight reps this week')), h('div', { class: 'history-stat' }, h('strong', {}, String(sessions.length)), h('span', {}, 'saved sessions')));
    const list = $('#session-history');
    list.replaceChildren();
    if (!sessions.length) list.append(emptyState('li', 'No finished workouts yet.', 'Start a 10-minute workout', quickStart));
    sessions.slice(0, 20).forEach(session => list.append(h('li', {}, h('div', {}, h('strong', {}, session.title), h('span', {}, `${session.date} · ${Math.max(1, Math.round(session.durationSeconds / 60))} min · ${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}`)), h('span', {}, session.volume ? formatVolume(session.volume) : `Bodyweight · ${totalReps(session)} reps`))));
    const groups = new Map();
    sessions.forEach(session => (session.exercises || []).forEach(exercise => {
      const volume = exercise.sets.reduce((sum, set) => sum + set.reps * set.weight, 0);
      groups.set(exercise.muscle, (groups.get(exercise.muscle) || 0) + volume);
    }));
    const maxVolume = Math.max(1, ...groups.values());
    const volumeList = $('#muscle-volume');
    volumeList.replaceChildren();
    if (!groups.size) volumeList.append(h('li', { class: 'empty' }, 'Muscle-group volume appears after weighted sets are saved.'));
    [...groups].sort((a, b) => b[1] - a[1]).forEach(([muscle, volume]) => volumeList.append(h('li', {}, h('span', {}, muscle), h('div', { class: 'meter', role: 'img', 'aria-label': `${muscle}: ${formatVolume(volume)}` }, h('div', { style: `width:${Math.min(100, volume / maxVolume * 100)}%` })), h('span', {}, formatVolume(volume)))));
    const bests = new Map();
    sessions.forEach(session => (session.exercises || []).forEach(exercise => {
      const best = bestSet(exercise.sets);
      const prior = bests.get(exercise.id);
      if (best && (!prior || compareScores(best.score, prior.score) > 0)) bests.set(exercise.id, { name: exercise.name, ...best, date: session.date });
    }));
    const records = $('#personal-records');
    records.replaceChildren();
    if (!bests.size) records.append(h('li', { class: 'empty' }, 'Personal bests appear after you log sets: heaviest weight, or most reps and longest holds for bodyweight moves.'));
    [...bests.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10).forEach(record => records.append(h('li', {}, h('span', {}, record.name), h('span', {}, describeBest(record.set)))));
  }

  function latestPostExercises() {
    const todaySession = getState().workoutSessions.find(session => session.date === getDayKey());
    const options = $('#post-exercise-options');
    if (!options) return;
    options.replaceChildren(h('legend', {}, 'Exercises from today’s session'));
    const items = todaySession?.exercises || [];
    if (!items.length) options.append(h('p', { class: 'field-note' }, 'Finish a workout today to attach its exercise list.'));
    items.forEach(exercise => options.append(h('label', { class: 'choice' }, h('input', { type: 'checkbox', name: 'post-exercise', value: exercise.id, checked: true }), h('span', {}, exercise.name))));
  }

  async function loadPhoto(event) {
    const file = event.target.files?.[0];
    photoData = '';
    const preview = $('#post-photo-preview');
    preview.replaceChildren();
    if (!file) return;
    // Only plain bitmaps: SVG can carry script. Redrawing on a canvas below also drops EXIF data such as GPS location.
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      $('#post-status').textContent = 'Choose a JPEG, PNG or WebP image under 8 MB.';
      event.target.value = '';
      return;
    }
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 800 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      photoData = canvas.toDataURL('image/jpeg', 0.72);
      if (photoData.length > 700000) throw new Error('Photo too large after compression.');
      preview.append(h('img', { src: photoData, alt: 'Selected workout photo preview' }));
      $('#post-status').textContent = 'Photo ready. It will stay in this browser with the private post.';
    } catch {
      photoData = '';
      $('#post-status').textContent = 'That photo could not be prepared. Try a smaller image.';
    }
  }

  function savePost(event) {
    event.preventDefault();
    const text = $('#post-text').value.trim();
    const selectedIds = $$('input[name="post-exercise"]:checked').map(input => input.value);
    const todaySession = getState().workoutSessions.find(session => session.date === getDayKey());
    const exercises = (todaySession?.exercises || []).filter(exercise => selectedIds.includes(exercise.id)).map(exercise => ({ id: exercise.id, name: exercise.name, sets: exercise.sets }));
    if (!text && !exercises.length && !photoData) { $('#post-status').textContent = 'Add a note, select a session exercise, or attach a photo.'; return; }
    // Browser storage holds about 5 MB for the whole app, so photos share a fixed budget.
    const photoBytes = getState().workoutPosts.reduce((sum, item) => sum + (item.photo?.length || 0), 0);
    if (photoData && photoBytes + photoData.length > PHOTO_BUDGET) {
      $('#post-status').textContent = 'Photo storage is full. Delete an older post with a photo, or save this one without the photo.';
      return;
    }
    const post = { id: `post-${crypto.randomUUID()}`, date: getDayKey(), text, mood: $('#post-mood').value, energy: Number($('#post-energy').value), exercises, photo: photoData, private: true };
    if (!update(state => state.workoutPosts.unshift(post))) {
      update(state => { state.workoutPosts = state.workoutPosts.filter(item => item.id !== post.id); });
      $('#post-status').textContent = 'This browser’s storage is full, so the post was not saved. Export a backup and delete older photos or data, then try again.';
      return;
    }
    $('#post-text').value = '';
    $('#post-photo').value = '';
    photoData = '';
    $('#post-photo-preview').replaceChildren();
    $('#post-status').textContent = 'Saved privately on this device.';
    toast('Private workout post saved.');
    renderPosts();
  }

  function renderPosts() {
    latestPostExercises();
    const list = $('#post-history');
    if (!list) return;
    list.replaceChildren();
    const posts = getState().workoutPosts;
    if (!posts.length) list.append(emptyState('li', 'Jot down how today’s training felt. Notes stay private.', 'Write a note', '#post-text'));
    posts.slice(0, 20).forEach(post => {
      const article = h('li', { class: 'workout-post' }, h('div', {}, h('strong', {}, `${post.date} · Private`), h('span', {}, `${post.mood} mood · energy ${post.energy}/10`)));
      if (post.photo) article.append(h('img', { src: post.photo, alt: 'Photo attached to private workout post' }));
      if (post.text) article.append(h('p', {}, post.text));
      if (post.exercises?.length) article.append(h('ul', {}, post.exercises.map(exercise => h('li', {}, `${exercise.name} · ${exercise.sets.map(formatSet).join(', ')}`))));
      const share = h('button', { type: 'button', class: 'ghost' }, 'Download share card');
      share.addEventListener('click', () => exportShareCard(post));
      article.append(share);
      list.append(article);
    });
  }

  async function exportShareCard(post) {
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 720;
    const context = canvas.getContext('2d');
    context.fillStyle = '#101b31';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#f3d68f';
    context.font = 'bold 38px Georgia';
    context.fillText('Alterity · Workout log', 64, 82);
    context.fillStyle = '#e8ecf4';
    context.font = '28px Arial';
    context.fillText(`${post.date} · ${post.mood} · energy ${post.energy}/10`, 64, 140);
    let y = 205;
    const lines = [post.text, ...(post.exercises || []).map(exercise => `${exercise.name}: ${exercise.sets.map(formatSet).join(', ')}`)].filter(Boolean);
    lines.forEach(line => {
      for (const wrapped of wrapCanvasText(context, line, 930)) {
        if (y > 640) break;
        context.fillText(wrapped, 64, y);
        y += 44;
      }
    });
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) { toast('Could not create the share image.'); return; }
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: `alterity-workout-${post.date}.png` });
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Private share card downloaded.');
  }

  function wrapCanvasText(context, text, maxWidth) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    words.forEach(word => {
      const candidate = line ? `${line} ${word}` : word;
      if (context.measureText(candidate).width > maxWidth && line) { lines.push(line); line = word; }
      else line = candidate;
    });
    if (line) lines.push(line);
    return lines;
  }

  function chooseDays(count) {
    const schedule = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
    return [...(schedule[count] || schedule[3])];
  }

  function totalReps(session) {
    return (session.exercises || []).reduce((sum, exercise) => sum + (exercise.sets || []).filter(set => set.unit !== 'seconds').reduce((count, set) => count + (Number(set.reps) || 0), 0), 0);
  }


  function formatClock(seconds) {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}
