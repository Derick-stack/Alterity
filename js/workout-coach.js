import { CRISIS_ACTIONS, CRISIS_TEXT, isCrisis } from './crisis.js';
import { getDayKey, getState, update } from './store.js';
import { jointSafe } from './joints.js';
import { $, confirmDialog, h, toast } from './ui.js';
import { TODAY_ONLY, clearDraft, keepDraft, saveDraft } from './drafts.js';
import { MUSCLE_GROUPS, WEEKDAYS, bodyTrouble, equipmentSwaps, parseRoutineText, programsNamed, wantsToStart, weeklyPlan, workoutForDay } from './workout-plan.js';

// The workout coach on the Workouts page. It runs in the browser: it reads pasted routines,
// answers "what's my workout today?", equips programs into the weekly plan, browses muscle
// groups and swaps exercises for the equipment you have. Every card it shows can be answered in
// words ("save it", "start", "no"), and pain or feeling unwell comes before any exercise.

const HISTORY_KEY = 'lassitude-workout-coach';
const CHIPS = [['today', 'What’s my workout today?'], ['week', 'Show my week'], ['paste', 'Paste my plan'], ['equip', 'Equip a program'], ['dumbbells', 'Dumbbells only'], ['bodyweight', 'No equipment']];
const EQUIPMENT = { gym: 'Full gym', dumbbells: 'Dumbbells only', bodyweight: 'No equipment' };
const SHORT_DAY = day => WEEKDAYS[day].slice(0, 3);

// Meridian's own readers: what people answer a card with, and real help when someone isn't safe. They come with the
// first tap in the box, so the page opens as quickly as before.
let reading = null;
const readers = () => (reading ||= Promise.all([import('./meridian-talk.js'), import('./safety.js'), import('./commands.js')])
  .then(([talk, safety, commands]) => ({ aboutCard: talk.aboutCard, safetyReply: safety.safetyReply, stillHere: safety.stillHere, mayNeedHelp: commands.mayNeedHelp }))
  .catch(() => { reading = null; return null; }));

const REST_OK = 'Good call. Rest is when you get stronger.';
const TAKE_CARE = 'Take it easy today. If it comes back or gets worse, stop and get help. Your plan will be here when you’re ready.';
const CHANGES_IT = /^(?:(?:no|nah|actually|wait|ok) )*(?:(?:make|move|change|switch|put) (?:it|that|them|the|my)|it'?s (?!ok|fine|good)|should be|i meant|not (?!bad|sure|now|yet)|(?:sun|mon|tues|wednes|thurs|fri|satur)day not)\b|^(?:no|nah|actually|wait)(?: on)? (?:sun|mon|tues|wednes|thurs|fri|satur)day\b/;
const STILL_GOING = { text: 'OK. Your other workout is still going, at the top of this page.' };
const NOTHING_MORE = { text: '' }; // the change itself already said what happened

const loadHistory = () => { try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').slice(-30); } catch { return []; } };
const saveHistory = history => { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-30))); } catch { /* optional */ } };

// Puts a small heading row before each new section ("Abs", "Superset A") inside one day's list.
function sectioned(exercises, renderItem) {
  let last = '';
  return exercises.flatMap(item => {
    const rows = [];
    if (item.section && item.section !== last) rows.push(h('li', { class: 'plan-part' }, item.section));
    last = item.section || last;
    rows.push(renderItem(item));
    return rows;
  });
}

export function initWorkoutCoach({ getLibrary, programs, startRoutine, showGroup, onPlanChanged, quickStart }) {
  const log = $('#coach-log');
  const input = $('#coach-input');
  const form = $('#coach-form');
  let history = loadHistory();
  // The newest reply that can be answered in words, and whether it's what was just said: { button, title, yes, no, done… }.
  let card = null;
  let near = false;
  let takeBack = null; // undoes the last change to the plan

  const name = item => item.name || getLibrary().find(entry => entry.id === item.id)?.name || item.id;
  const activeRoutines = () => getState().workoutRoutines.filter(routine => routine.active !== false && routine.exercises.length);
  const prescription = item => `${item.sets} × ${item.repRange || item.reps}${item.unit === 'seconds' ? ' sec' : ''}`;
  const restLabel = seconds => seconds >= 60 ? `${Math.round(seconds / 30) / 2} min` : `${seconds} sec`;
  const range = values => { const min = Math.min(...values); const max = Math.max(...values); return min === max ? `${min}` : `${min}–${max}`; };

  // ---------- Weekly plan ----------
  function planTable(routines, { compact = false, interactive = true, startToday = true } = {}) {
    const plan = weeklyPlan(routines);
    const today = new Date().getDay();
    const shown = compact ? 3 : 4;
    const rows = plan.map(({ day, type, sessions }) => {
      const isToday = day === today;
      const label = h('th', { scope: 'row' }, h('span', { class: 'plan-day' }, compact ? SHORT_DAY(day) : WEEKDAYS[day]), isToday ? h('span', { class: 'today-tag' }, 'Today') : null);
      if (type !== 'train') {
        return h('tr', { class: `plan-${type}${isToday ? ' is-today' : ''}` }, label,
          h('td', {}, type === 'recovery' ? h('strong', {}, '🧘 Active recovery') : h('strong', {}, '💤 Rest day'), h('span', { class: 'plan-ex' }, type === 'recovery' ? 'Light walk and stretching' : 'Sleep, water and recovery')),
          h('td', { class: 'plan-time' }, type === 'recovery' ? '20–30 min' : '—'));
      }
      const exercises = sessions.flatMap(session => session.exercises);
      const rests = exercises.map(item => item.rest);
      const reps = [...new Set(exercises.map(item => item.repRange || `${item.reps}${item.unit === 'seconds' ? 's' : ''}`))];
      const starts = isToday && startToday;
      const start = interactive ? h('button', { type: 'button', class: starts ? 'small-btn' : 'ghost small-btn', 'aria-label': `${starts ? 'Start' : 'Preview'} ${WEEKDAYS[day]}’s workout` }, starts ? 'Start' : 'Preview') : null;
      start?.addEventListener('click', () => (starts ? startRoutine(sessions[0].id) : reply(dayCard(day))));
      return h('tr', { class: `plan-train${isToday ? ' is-today' : ''}` }, label,
        h('td', {},
          h('strong', {}, sessions.map(session => session.title).join(' + ')),
          h('span', { class: 'plan-ex' }, exercises.slice(0, shown).map(name).join(' · ') + (exercises.length > shown ? ` +${exercises.length - shown} more` : '')),
          h('span', { class: 'plan-meta' }, `${range(exercises.map(item => item.sets))} sets × ${reps.slice(0, 2).join(', ')}${reps.length > 2 ? '…' : ''} reps · rest ${restLabel(Math.min(...rests))}${Math.min(...rests) !== Math.max(...rests) ? `–${restLabel(Math.max(...rests))}` : ''}`)),
        h('td', { class: 'plan-time' }, start));
    });
    return h('div', { class: 'plan-table-wrap' }, h('table', { class: `plan-table${compact ? ' is-compact' : ''}` },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Day'), h('th', { scope: 'col' }, 'Workout'), h('th', { scope: 'col', class: 'plan-time' }, h('span', { class: 'sr' }, 'Start')))),
      h('tbody', {}, rows)));
  }

  function planSummary(routines) {
    const plan = weeklyPlan(routines).filter(day => day.type === 'train');
    return { days: plan.length, schedule: plan.map(day => `${SHORT_DAY(day.day)} (${day.sessions.map(session => session.title).join(' + ')})`).join(', ') };
  }

  function renderWeek() {
    const routines = activeRoutines();
    const box = $('#week-plan');
    if (!routines.length) {
      // Trained already today? Then the next step isn't another workout, it's a plan for the week.
      if (getState().workoutSessions.some(item => item.date === getDayKey())) {
        box.replaceChildren(h('div', { class: 'week-empty' },
          h('p', { class: 'week-empty-title' }, '✓ Workout done today'),
          h('p', {}, 'Want your week planned for you? Equip a ready-made program, or paste the routine you follow.'),
          h('div', { class: 'coach-actions' }, actionButton('Equip a program', () => reply(programCard())), actionButton('Paste my plan', () => startPaste(), 'ghost'), actionButton('Start another workout', () => quickStart?.(), 'ghost'))));
        return;
      }
      box.replaceChildren(h('div', { class: 'week-empty' },
        h('p', { class: 'week-empty-title' }, 'No plan equipped yet'),
        h('p', {}, `Start a short full-body workout for ${EQUIPMENT[getState().workoutPrefs.equipment].toLowerCase()} right now. To plan your week, paste the routine you follow or equip a ready-made program.`),
        h('div', { class: 'coach-actions' }, actionButton('Start today’s workout', () => quickStart?.()), actionButton('Paste my plan', () => startPaste(), 'ghost'), actionButton('Equip a program', () => reply(programCard()), 'ghost'), h('a', { class: 'btn ghost-btn small-btn', href: '#goal-plan' }, 'Make me a plan'))));
      return;
    }
    // What you came for is on top: today's workout with its Start button. The seven days fold away on a phone.
    const days = planSummary(routines).days;
    const week = h('details', { class: 'week-fold', ...(weekOpen ? { open: '' } : {}) }, h('summary', { class: 'week-summary' }, `Your whole week: ${days} training day${days === 1 ? '' : 's'}`), planTable(routines, { startToday: false }));
    week.addEventListener('toggle', () => { weekOpen = week.open; });
    box.replaceChildren(todayCard(routines), week);
  }

  let weekOpen = typeof matchMedia !== 'function' || matchMedia('(min-width:981px)').matches;
  function todayCard(routines) {
    const plan = weeklyPlan(routines);
    const day = new Date().getDay();
    const { type, sessions } = plan.find(item => item.day === day);
    if (type === 'train') {
      // Done already? Then it says so and stops asking. With two on one day, Start is for the one that's left.
      const finished = new Set(getState().workoutSessions.filter(item => item.date === getDayKey()).map(item => item.routineId));
      const left = sessions.filter(session => !finished.has(session.id));
      const did = sessions.length - left.length;
      const exercises = (left.length ? left : sessions).flatMap(session => session.exercises);
      const start = h('button', { type: 'button', class: left.length ? 'plan-start' : 'ghost' }, left.length ? 'Start' : 'Do it again');
      start.addEventListener('click', () => startRoutine((left[0] || sessions[0]).id));
      return h('div', { class: 'plan-today' }, h('div', {},
        h('p', { class: 'eyebrow' }, !left.length ? '✓ Done today' : did ? `Today · ${did} of ${sessions.length} done` : 'Today'), h('h3', {}, (left.length ? left : sessions).map(session => session.title).join(' + ')),
        h('p', { class: 'plan-ex' }, `${exercises.length} exercise${exercises.length === 1 ? '' : 's'}: ${exercises.slice(0, 4).map(name).join(', ')}${exercises.length > 4 ? ` and ${exercises.length - 4} more` : ''}`)), start);
    }
    const next = [1, 2, 3, 4, 5, 6, 7].map(offset => plan.find(item => item.day === (day + offset) % 7)).find(item => item.type === 'train');
    const look = next ? h('button', { type: 'button', class: 'ghost small-btn' }, `Preview ${WEEKDAYS[next.day]}`) : null;
    look?.addEventListener('click', () => reply(dayCard(next.day)));
    return h('div', { class: 'plan-today' }, h('div', {},
      h('p', { class: 'eyebrow' }, 'Today'), h('h3', {}, type === 'recovery' ? 'Active recovery' : 'Rest day'),
      h('p', { class: 'plan-ex' }, `${type === 'recovery' ? 'A light walk and stretching, 20 to 30 minutes.' : 'Sleep, water and recovery.'}${next ? ` Next: ${next.sessions[0].title} on ${WEEKDAYS[next.day]}.` : ''}`)), look);
  }

  // ---------- Coach replies ----------
  function actionButton(label, onClick, style = '') {
    const button = h('button', { type: 'button', class: `${style} small-btn` }, label);
    button.addEventListener('click', onClick);
    return button;
  }

  function dayCard(day) {
    const plan = weeklyPlan(activeRoutines());
    const entry = plan.find(item => item.day === day);
    const when = day === new Date().getDay() ? 'today' : WEEKDAYS[day];
    if (!activeRoutines().length) return { text: 'You don’t have a plan equipped yet. Paste your routine or equip a program and I’ll schedule it for you.', node: h('div', { class: 'coach-actions' }, actionButton('Paste my plan', startPaste), actionButton('Equip a program', () => reply(programCard()), 'ghost')) };
    // The same words Meridian uses for this question (workoutForDay), with buttons and the full list here.
    const shared = workoutForDay(getState().workoutRoutines, day, { nameOf: name });
    if (shared && entry.type !== 'train') {
      const next = shared.next;
      const look = next ? actionButton(`Preview ${WEEKDAYS[next.day]}`, () => reply(dayCard(next.day)), 'ghost') : null;
      return { text: shared.text, node: look ? h('div', { class: 'coach-actions' }, look) : null, card: look ? { button: look, title: next.title || '', yes: () => dayCard(next.day), no: REST_OK } : null };
    }
    if (entry.type !== 'train') {
      const next = [1, 2, 3, 4, 5, 6, 7].map(offset => plan.find(item => item.day === (day + offset) % 7)).find(item => item.type === 'train');
      return {
        text: `${capitalize(when)} is ${entry.type === 'recovery' ? 'an active recovery day' : 'a rest day'}. ${entry.type === 'recovery' ? 'Take a 20–30 minute walk and stretch.' : 'Rest, hydrate and sleep well. Recovery is where you get stronger.'}${next ? ` Next up: ${next.sessions[0].title} on ${WEEKDAYS[next.day]}.` : ''}`,
        node: next ? h('div', { class: 'coach-actions' }, actionButton(`Preview ${WEEKDAYS[next.day]}`, () => reply(dayCard(next.day)), 'ghost')) : null
      };
    }
    const session = entry.sessions[0];
    const start = actionButton(day === new Date().getDay() ? 'Start this workout' : 'Start it now', () => startRoutine(session.id));
    const list = h('ol', { class: 'coach-exercises' }, sectioned(session.exercises, item => h('li', {}, h('strong', {}, name(item)), h('span', {}, `${prescription(item)} · rest ${restLabel(item.rest)}`))));
    return {
      text: shared?.text || `${capitalize(when)}: ${entry.sessions.map(item => item.title).join(' + ')}, ${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}.`,
      node: h('div', {}, list, h('div', { class: 'coach-actions' }, start, actionButton('Dumbbells only', () => reply(swapCard('dumbbells')), 'ghost'), actionButton('No equipment', () => reply(swapCard('bodyweight')), 'ghost'))),
      card: startCard(start, session)
    };
  }

  /** What a Start button's card answers to. */
  const startCard = (button, session) => ({ button, title: session.title, starts: true, yes: () => begin(session), no: 'OK. Say “start” when you’re ready.' });

  /** Starts a workout and says so. False when another one is still going and stays open. */
  async function begin(session) {
    if (await startRoutine(session.id) === false) return false;
    return { text: `Started ${session.title}. Every set you log is saved as you go.` };
  }

  /** "Start my workout": today's, or what to do instead when there isn't one. */
  function startToday() {
    const routines = activeRoutines();
    if (!routines.length) {
      const now = actionButton('Start it now', () => quickStart?.());
      return {
        text: `You don’t have a plan yet. I can start a short full-body workout for ${EQUIPMENT[getState().workoutPrefs.equipment].toLowerCase()} right now, or you can plan your week first.`,
        node: h('div', { class: 'coach-actions' }, now, actionButton('Equip a program', () => reply(programCard()), 'ghost'), actionButton('Paste my plan', startPaste, 'ghost')),
        card: { button: now, title: 'workout', starts: true, yes: async () => (await quickStart?.() === false ? false : { text: 'Started. Every set you log is saved as you go.' }), no: 'OK. Say “start” when you’re ready.' }
      };
    }
    const plan = weeklyPlan(routines);
    const day = new Date().getDay();
    const { type, sessions } = plan.find(item => item.day === day);
    if (type === 'train') {
      const finished = new Set(getState().workoutSessions.filter(item => item.date === getDayKey()).map(item => item.routineId));
      const left = sessions.find(session => !finished.has(session.id));
      if (left) return begin(left);
      const again = actionButton('Do it again', () => startRoutine(sessions[0].id), 'ghost');
      return { text: `You finished ${sessions.map(session => session.title).join(' + ')} today already. Nice work! Rest up, or do it again.`, node: h('div', { class: 'coach-actions' }, again), card: { ...startCard(again, sessions[0]), no: REST_OK } };
    }
    const next = [1, 2, 3, 4, 5, 6, 7].map(offset => plan.find(item => item.day === (day + offset) % 7)).find(item => item.type === 'train');
    const session = next?.sessions[0] || routines[0];
    const go = actionButton(`Start ${session.title}`, () => startRoutine(session.id));
    return {
      text: `Today is ${type === 'recovery' ? 'an active recovery day' : 'a rest day'}.${next ? ` Next up: ${session.title} on ${WEEKDAYS[next.day]}.` : ''} Want to train anyway?`,
      node: h('div', { class: 'coach-actions' }, go, next ? actionButton(`Preview ${WEEKDAYS[next.day]}`, () => reply(dayCard(next.day)), 'ghost') : null),
      card: { ...startCard(go, session), no: REST_OK }
    };
  }

  function weekCard() {
    const routines = activeRoutines();
    if (!routines.length) return dayCard(new Date().getDay());
    const summary = planSummary(routines);
    return { text: `📅 Your week: ${summary.days} training days. ${summary.schedule}.`, node: planTable(routines, { compact: true }) };
  }

  function programCard() {
    return {
      text: 'Pick a program to equip. I’ll schedule the days, add rest days and set sets, reps and rest for you.',
      node: h('div', { class: 'coach-programs' }, programs.map(program => {
        const routines = program.parts.map(part => ({ title: part.title, days: part.days, exercises: part.exercises.map(([id, sets, reps, unit = 'reps', rest = unit === 'seconds' ? 20 : 90, notes = '']) => ({ id, sets, reps, unit, rest, notes })) }));
        const days = [...new Set(program.parts.flatMap(part => part.days))].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
        return h('article', { class: 'coach-program' }, h('strong', {}, program.title), h('span', {}, `${days.map(SHORT_DAY).join(' · ')} · ${routines.length} workout${routines.length === 1 ? '' : 's'}`), h('p', {}, program.description), actionButton('Equip', () => equipRoutines(program.title, routines.map(routine => ({ ...routine, programId: program.id })))));
      })),
      card: { many: programs, title: '', no: 'OK, your week stays as it is.' }
    };
  }

  function swapCard(equipment) {
    update(state => { state.workoutPrefs.equipment = equipment; });
    syncEquipmentSelect();
    const swaps = equipmentSwaps(activeRoutines(), getLibrary(), equipment);
    if (!activeRoutines().length) return { text: `Got it: ${EQUIPMENT[equipment].toLowerCase()}. Equip a program or paste your plan and I’ll only suggest exercises you can do.`, node: h('div', { class: 'coach-actions' }, actionButton('Equip a program', () => reply(programCard()))) };
    if (!swaps.length) return { text: `Good news: everything in your plan already works with ${EQUIPMENT[equipment].toLowerCase()}.` };
    const label = `Apply ${swaps.length} swap${swaps.length === 1 ? '' : 's'}`;
    const apply = actionButton(label, () => {
      const before = copyOfPlan();
      update(state => swaps.forEach(swap => {
        const routine = state.workoutRoutines.find(item => item.id === swap.routineId);
        const item = routine?.exercises[swap.index];
        if (item) Object.assign(item, { id: swap.to.id, name: swap.to.name, weight: 0 });
      }));
      rememberPlan(before, apply, label);
      apply.disabled = true;
      apply.textContent = 'Swapped ✓';
      onPlanChanged();
      say('assistant', `Saved to your workout section! ${swaps.length} exercise${swaps.length === 1 ? '' : 's'} swapped for ${EQUIPMENT[equipment].toLowerCase()}.`);
    });
    return {
      text: `Here’s your plan with ${EQUIPMENT[equipment].toLowerCase()}. Same muscles, different tools:`,
      node: h('div', {}, h('ul', { class: 'coach-swaps' }, swaps.map(swap => h('li', {}, h('span', {}, swap.from.name), h('span', { 'aria-hidden': 'true' }, '→'), h('strong', {}, swap.to.name)))), h('div', { class: 'coach-actions' }, apply)),
      card: { button: apply, title: 'swaps', yes: () => { apply.click(); }, no: 'OK, your plan stays as it is.', done: 'Those are swapped already.' }
    };
  }

  function groupCard(group) {
    const equipment = getState().workoutPrefs.equipment;
    const allowed = equipment === 'bodyweight' ? ['Bodyweight', 'Wall', 'Outdoors'] : equipment === 'dumbbells' ? ['Dumbbell', 'Bodyweight', 'Bench', 'Wall'] : null;
    // Lead with the tool the person chose (dumbbells first when "Dumbbells only"), then mix difficulty.
    const avoid = getState().workoutPrefs.avoid || [];
    const picks = getLibrary().filter(exercise => group.muscles.includes(exercise.muscle) && (!allowed || allowed.includes(exercise.equipment)) && jointSafe(exercise, avoid))
      .sort((a, b) => Number(Boolean(allowed) && b.equipment === allowed[0]) - Number(Boolean(allowed) && a.equipment === allowed[0]) || ['Beginner', 'Intermediate', 'Advanced'].indexOf(a.difficulty) - ['Beginner', 'Intermediate', 'Advanced'].indexOf(b.difficulty))
      .slice(0, 6);
    return {
      text: `${group.icon} ${group.label}${allowed ? ` (${EQUIPMENT[equipment].toLowerCase()})` : ''}: good options to build around.`,
      node: h('div', {}, h('ul', { class: 'coach-exercises' }, picks.map(exercise => h('li', {}, h('strong', {}, exercise.name), h('span', {}, `${exercise.equipment} · ${exercise.difficulty}`)))), h('div', { class: 'coach-actions' }, actionButton(`See all ${group.label.toLowerCase()} exercises`, () => showGroup(group.id), 'ghost')))
    };
  }

  function importCard(text) {
    const parsed = parseRoutineText(text, getLibrary());
    if (!parsed.routines.length) return { text: 'I couldn’t find exercises in that. Try one exercise per line, like “Bench press 3x10”, with day names or “Day 1” above each workout.' };
    const routines = parsed.routines.map(routine => ({ ...routine, id: `preview-${Math.random()}` }));
    const custom = [...new Set(parsed.unmatched)];
    const equip = () => equipRoutines('your plan', parsed.routines.map(routine => ({ ...routine, programId: 'imported' })), save);
    const save = actionButton('Save to my week', equip);
    const summary = planSummary(routines);
    return {
      text: `I read ${routines.length} workout${routines.length === 1 ? '' : 's'}: ${summary.schedule}. Rest days are planned in. Check it, then tap “Save to my week” or say “yes”.`,
      node: h('div', {}, planTable(routines, { compact: true, interactive: false }),
        custom.length ? h('p', { class: 'coach-note' }, `Added as your own exercises: ${custom.join(', ')}.`) : null,
        h('div', { class: 'coach-actions' }, save)),
      card: {
        button: save, title: 'plan', yes: async () => (await equip() ? undefined : false),
        no: 'OK, your week stays as it is.', done: 'It’s in your week already, at the top of this page.',
        edit: () => { input.value = text; fitRows(); saveDraft('workout-coach', text); input.focus(); return { text: 'Your plan is back in the box. Change what’s wrong, then send it again.' }; }
      }
    };
  }

  // ---------- Hurt, sore or unwell ----------
  function careCard({ kind, part, joint }) {
    const call = CRISIS_ACTIONS.find(action => action.href === 'tel:911') || { label: 'Call 911', href: 'tel:911' };
    const calm = { care: kind, title: '', yes: () => ({ text: TAKE_CARE }), no: TAKE_CARE, thanks: TAKE_CARE };
    if (kind === 'unwell') return { text: 'Stop now, and sit or lie down. Take slow breaths, sip some water, and tell someone near you. Don’t train again today.\n\nCall 911 if you faint, your chest hurts or you can’t catch your breath. If it isn’t better in a few minutes, get medical help.', actions: [call], card: calm };
    if (kind === 'sore') return { text: `${part ? `Give your ${part} a break today. ` : ''}Rest days are when muscles rebuild: aim for 7–9 hours of sleep, drink water, and keep moving lightly, like a 20–30 minute walk and gentle stretching. Train a sore muscle again once it feels mostly normal.\n\nIf it’s a sharp pain, swollen or getting worse, tell a parent, your trainer or a doctor.` };
    if (part === 'chest') return { text: 'Stop for today. If it feels tight or heavy, spreads to your arm, neck or jaw, or you’re short of breath or dizzy, call 911 now.\n\nIf it’s the muscle, and it hurts when you press on it or move it, rest it. See a doctor if it isn’t better in a few days.', actions: [call], card: calm };
    const them = /(?:s|feet|calves)$/.test(part) && part !== 'abs' ? 'them' : 'it';
    const text = `Sorry about ${part ? `your ${part}` : 'that'}. Stop anything that makes ${them} hurt, and don’t train through it. See a doctor or your trainer if it’s sharp, swollen, or still there in a few days.`;
    if (!joint || (getState().workoutPrefs.avoid || []).includes(joint)) return { text: `${text}${joint ? ` Exercises that are hard on your ${part} are already left out of what I suggest.` : ''}`, card: calm };
    const goEasy = () => {
      update(state => { state.workoutPrefs = { ...state.workoutPrefs, avoid: [...new Set([...(state.workoutPrefs.avoid || []), joint])] }; });
      easy.disabled = true;
      return { text: `OK, I’ll leave out what’s hard on your ${part} when I suggest exercises or build a plan. The plan you have stays as it is, so skip anything that hurts. Change this any time in Settings.`, actions: [{ label: 'Open Settings', href: 'settings.html#avoid-joints' }] };
    };
    const easy = actionButton(`Go easy on my ${part}`, () => reply(goEasy(), { about: true }));
    return { text: `${text} Until then, I can leave out exercises that are hard on ${them}.`, node: h('div', { class: 'coach-actions' }, easy), card: { button: easy, title: part, care: kind, yes: goEasy, no: TAKE_CARE, thanks: TAKE_CARE, done: `I’m leaving out what’s hard on your ${part} already.` } };
  }

  async function equipRoutines(label, routines, button) {
    const current = activeRoutines();
    // Show what will be scheduled before anything changes.
    const names = id => getLibrary().find(exercise => exercise.id === id)?.name || id;
    const preview = h('div', { class: 'equip-preview' }, routines.map(routine => h('section', {},
      h('h3', {}, `${routine.title} · ${routine.days.map(SHORT_DAY).join(', ')}`),
      h('ol', {}, sectioned(routine.exercises, item => h('li', {}, `${item.name || names(item.id)} · ${item.sets} × ${item.reps}${item.unit === 'seconds' ? ' sec' : ''}`))))));
    const workouts = routines.length;
    const days = new Set(routines.flatMap(routine => routine.days)).size;
    const ok = await confirmDialog({
      title: `Equip ${label}?`,
      message: `${workouts > 1 ? `${workouts} different workouts` : 'One workout'} on ${days} day${days === 1 ? '' : 's'} a week.${current.length ? ' This replaces your current weekly plan; your old routines stay saved in the routine builder.' : ''}`,
      confirmLabel: current.length ? 'Replace plan' : 'Equip plan',
      body: preview
    });
    if (!ok) return false;
    const before = copyOfPlan();
    update(state => {
      state.workoutRoutines.forEach(routine => { routine.active = false; });
      state.workoutRoutines.push(...routines.map(routine => ({
        id: `routine-${crypto.randomUUID()}`, title: routine.title, days: routine.days, active: true, programId: routine.programId,
        exercises: routine.exercises.map(item => ({ id: item.id, name: item.name || '', sets: item.sets, reps: item.reps, repRange: item.repRange || '', unit: item.unit || 'reps', weight: item.weight || 0, rest: item.rest ?? 90, notes: item.notes || '', section: item.section || '' }))
      })));
    });
    rememberPlan(before, button, 'Save to my week');
    if (button) { button.disabled = true; button.textContent = 'Saved ✓'; }
    card = { button, title: 'plan', over: 'yes', yes: async () => (await equipRoutines(label, routines, button) ? undefined : false), no: 'OK, your week stays as it is.', done: 'It’s in your week already, at the top of this page.' };
    near = true;
    onPlanChanged();
    say('assistant', `Equipped to your weekly plan! ${capitalize(label)} is scheduled with rest days.`);
    toast('Equipped to your weekly plan!', { actionLabel: 'Undo', duration: 5000, onAction: () => { const back = undoPlan(); if (back) reply(back); } });
    $('#plan').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  // "Undo" puts the plan back as it was before the last change here, unless you've changed it since.
  const copyOfPlan = () => JSON.stringify(getState().workoutRoutines);
  function rememberPlan(before, button, label) {
    const after = copyOfPlan();
    takeBack = () => {
      if (copyOfPlan() !== after) return { text: 'Your plan has changed since then, so I left it as it is. You can change it under Routines on this page.' };
      update(state => { state.workoutRoutines = JSON.parse(before); });
      if (button) { button.disabled = false; button.textContent = label; }
      onPlanChanged();
      return { text: 'Undone. Your plan is back to how it was.', about: true };
    };
  }
  function undoPlan() { const back = takeBack?.(); takeBack = null; if (back && card) card.over = ''; return back || null; }

  // ---------- Conversation ----------
  const links = actions => h('div', { class: 'nadir-actions' }, ...actions.map(action => h('a', { class: 'nadir-action', href: action.href }, action.label)));
  const realHelp = (text, actions, kind) => ({ text, actions, safety: kind });

  /** What was serious just before this message, so "i did it" or "no" isn't read as small talk. */
  function seriousBefore() {
    const kindOf = item => (item?.role !== 'assistant' ? '' : item.safety || (item.text === CRISIS_TEXT ? 'crisis' : ''));
    const last = history.at(-2);
    if (kindOf(last)) return { kind: kindOf(last), actions: last.actions || [], before: last.text };
    return history.slice(-9, -1).some(item => kindOf(item) === 'crisis' && Date.now() - item.at < 30 * 60000) ? { kind: 'crisis', danger: true } : null;
  }

  /** "Yes", "save it", "nvm", "did you save it?", "wrong day": answers about the newest card, or small talk without one. */
  async function answerCard(text, read) {
    const label = card?.button?.textContent || '';
    const plain = text.toLowerCase().replace(/[.!,]+/g, '').trim();
    const said = read ? read.aboutCard(text, { button: label, title: card?.title || '' }) : /^(?:y|yes|yeah|yep|ok|okay|confirm|save(?: it)?|apply(?: it)?)$/.test(plain) ? { does: 'yes' } : /^(?:no|nah|nope|cancel)$/.test(plain) ? { does: 'no' } : null;
    // "No, Thursday", "make it 5 sets": the plan it read needs a change, so it's put back in the box.
    if (!said) return near && card?.edit && card.over !== 'yes' && CHANGES_IT.test(plain.replace(/[\u2018\u2019]/g, "'")) ? { ...card.edit(), about: true } : null;
    const { does, clear, weak } = said;
    // "OK" is about what's right above it. "Confirm" and "save it" find the newest card, also a few messages later.
    const about = card && (near || clear) ? card : null;
    if (does === 'thanks') return { text: about?.thanks || 'Any time!', about: near };
    if (does === 'wait') return { text: 'Take your time. I’m here when you’re ready.', about: near };
    if (!about) {
      if (does === 'yes') return { text: 'What would you like to do? Say “start” to train now, “show my week”, or paste a plan.' };
      if (does === 'no') return { text: 'OK. I’m here when you need me.' };
      if (does === 'check') return { text: 'Nice work! Workouts you do with Start are saved in your History on their own.' };
      return null;
    }
    const over = about.over === 'yes' || about.button?.disabled;
    const tap = about.many ? 'Tap Equip under the one you want, or say its name, like “Push / Pull / Legs”.' : `Tap “${label}”, or just say “yes”.`;
    if (about.care && !about.button) return { text: TAKE_CARE, about: true };
    if (does === 'no') { if (over) return { text: about.care ? about.no : takeBack ? 'It’s done already. Say “undo” to put your plan back how it was.' : 'OK. I’m here when you need me.', about: true }; about.over = 'no'; return { text: about.no, about: true }; }
    if (does === 'check' && about.starts && !clear) return { text: 'Nice work! Workouts you do with Start are saved in your History on their own.' };
    if (does === 'check') return { text: over ? about.done || 'Yes, that’s done.' : `Not yet. ${tap}`, about: true };
    if (does === 'how') return { text: over ? about.done || 'That’s done already.' : tap, about: true };
    if (does === 'where') return over ? weekCard() : { text: `It’s right above. ${tap}`, about: true };
    if (does === 'edit') return about.edit && !over ? { ...about.edit(), about: true } : { text: 'Tell me what you’d like instead, or change it under Routines on this page.', about: true };
    if (about.many) return { text: `Which one? ${tap}`, about: true };
    if (over) return { text: about.done || 'That’s done already.', about: true };
    if (weak && about.starts) return { text: `Say “start” when you’re ready, or tap “${label}”.`, about: true }; // "ok" isn't "go"
    const answer = await about.yes();
    if (answer === false) return { text: `OK, nothing changed. ${tap}`, about: true };
    about.over = 'yes';
    return answer ? { ...answer, about: !answer.card } : NOTHING_MORE;
  }

  async function respond(text, read) {
    // Before anything else: someone in danger gets real help at once.
    if (isCrisis(text) || read?.mayNeedHelp(text)) return realHelp(CRISIS_TEXT, CRISIS_ACTIONS, 'crisis');
    const danger = read?.safetyReply(text);
    if (danger) return realHelp(danger.text, danger.actions, danger.id);
    const before = seriousBefore();
    const next = before && read?.stillHere(text, before);
    if (next) return realHelp(next.text, next.actions, next.safety || '');
    const lower = text.toLowerCase();
    const lines = text.split('\n').filter(line => line.trim());
    if (lines.length >= 2 && (/\d\s*[x×*]\s*\d|\d+\s*sets?\b|\d+\s*reps?\b/i.test(text) || lines.length >= 4)) return importCard(text);
    const trouble = bodyTrouble(text);
    if (trouble) return careCard(trouble);
    if (/^(?:please |can you )?(?:undo|take (?:it|that|this) back|put (?:it|that|my plan) back)(?: (?:it|that|this|please))*[.!?]*$/.test(lower.trim())) return undoPlan() || { text: 'There’s nothing to undo here. You can change your plan under Routines on this page.' };
    // A program by its name or its place in the list; the "Dumbbells only" chip is about equipment.
    const listed = near && Boolean(card?.many);
    if (!CHIPS.some(([, label]) => label.toLowerCase() === lower.trim()) && (listed || /\b(?:equip|program)\b/.test(lower))) {
      const named = programsNamed(text, programs, { listed });
      if (named.length === 1) return await equipProgram(named[0]) ? NOTHING_MORE : { text: 'OK, nothing changed. Pick another one, or paste your own plan.', about: true };
      if (named.length > 1) return { ...programCard(), text: `Which one: ${named.map(program => `“${program.title}”`).join(' or ')}?` };
    }
    // "Start it" under Thursday's workout is that one; after feeling dizzy, not yet.
    if (wantsToStart(text)) {
      if (near && card?.care === 'unwell') return { text: 'Not yet. Wait until you feel completely normal, and skip today if you’re not sure. Your plan will still be here.', about: true };
      if (near && card?.care) return { text: 'Skip anything that makes it hurt, and stop if it gets worse. Ready? Say “start” once more.' };
      if (near && card?.starts && !/today/.test(lower)) return await card.yes() || STILL_GOING;
      // "Let's do it" under a plan it read is a yes to that plan.
      if (!(near && card && read?.aboutCard(text, { button: card.button?.textContent || '', title: card.title })?.does === 'yes')) return await startToday() || STILL_GOING;
    }
    const answer = await answerCard(text, read);
    if (answer) return answer;
    if (/^(?:hi+|hello+|hey+|yo+|sup|hola|what'?s up|good (?:morning|afternoon|evening))(?: (?:coach|there|bro))?[.!?]*$/.test(lower.trim().replace(/[\u2018\u2019]/g, "'"))) { const today = activeRoutines().length ? dayCard(new Date().getDay()) : null; return today ? { ...today, text: `Hi! ${today.text}` } : { text: 'Hi! Paste the routine you already follow, or equip a program. Or say “start” for a short full-body workout right now.' }; }
    if (/dumbbell/.test(lower)) return swapCard('dumbbells');
    if (/no (gym|equipment|weights)|bodyweight|body weight|at home|home workout/.test(lower)) return swapCard('bodyweight');
    if (/full gym|gym access/.test(lower)) { update(state => { state.workoutPrefs.equipment = 'gym'; }); syncEquipmentSelect(); return { text: 'Full gym it is. I’ll suggest any equipment from now on.' }; }
    if (/tomorrow/.test(lower)) return dayCard((new Date().getDay() + 1) % 7);
    const named = WEEKDAYS.findIndex(day => lower.includes(day.toLowerCase()) || new RegExp(`\\b${day.slice(0, 3).toLowerCase()}\\b`).test(lower));
    if (named >= 0) return dayCard(named);
    if (/today|workout now|what.*(do|train)|what'?s my workout/.test(lower)) return dayCard(new Date().getDay());
    if (/week|plan|schedule|split/.test(lower) && !/equip|new|program/.test(lower)) return weekCard();
    if (/equip|program|routine|suggest|recommend|beginner|start/.test(lower)) return programCard();
    const group = MUSCLE_GROUPS.find(item => new RegExp(`\\b(${[item.id, item.label.toLowerCase(), ...item.muscles.map(muscle => muscle.toLowerCase())].join('|').replace(/ & /g, '|')}|${item.id === 'arms' ? 'arms?\\b|bicep|tricep' : item.id === 'legs' ? 'quad|hamstring|glute|calf|calves|leg' : item.id === 'core' ? 'abs|ab\\b' : item.id === 'back' ? 'lats?' : item.id === 'shoulders' ? 'shoulder|delts?' : item.id})`).test(lower));
    if (group) return groupCard(group);
    if (/how long|duration|minutes|time/.test(lower)) {
      const routines = activeRoutines();
      // Real times only: each guided workout is timed from Start to Finish, warm-up and rests included.
      const timed = getState().workoutSessions.slice(0, 5).map(item => `${item.title} ${Math.max(1, Math.round(item.durationSeconds / 60))} min`);
      return timed.length
        ? { text: `Your last ${timed.length === 1 ? 'workout' : `${timed.length} workouts`}, timed from Start to Finish with warm-up and rests: ${timed.join(', ')}.` }
        : routines.length ? { text: 'I don’t guess. Start a workout and I’ll time all of it, warm-up and rests included, and show you exactly how long it took when you finish.' } : programCard();
    }
    if (/rest|recover|sore|tired/.test(lower)) return { text: 'Rest days are when muscles rebuild. Aim for 7–9 hours of sleep, drink water, and keep moving lightly: a 20–30 minute walk and gentle stretching. Train a sore muscle again once it feels mostly normal.' };
    return { text: 'I can show today’s workout or your week, start it, equip a program, read a plan you paste, find exercises by muscle, or swap them for the equipment you have. For anything else, ask Meridian.', actions: [{ label: 'Ask Meridian', href: 'index.html#nadir' }] };
  }

  function render(item, node) {
    const bubble = h('div', { class: `coach-msg ${item.role === 'user' ? 'coach-user' : 'coach-bot'}` });
    item.text.split('\n').slice(0, item.role === 'user' ? 6 : 99).forEach((line, index) => { if (index) bubble.append(h('br')); bubble.append(line); });
    if (item.role === 'user' && item.text.split('\n').length > 6) bubble.append(h('br'), `… ${item.text.split('\n').length - 6} more lines`);
    if (node) bubble.append(node);
    if (item.actions?.length) bubble.append(links(item.actions));
    if (getState().appPrefs.chatTimestamps && item.at) bubble.append(h('time', { class: 'nadir-time' }, new Date(item.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    log.append(bubble);
  }
  const toEnd = () => { log.scrollTop = log.scrollHeight; };
  // A long answer starts at its first line. Real help shows its end: that's where the button to call is.
  const showNewest = item => {
    const newest = log.lastElementChild;
    if (item.role === 'user' || item.safety || newest.offsetHeight <= log.clientHeight) toEnd();
    else log.scrollTop += newest.getBoundingClientRect().top - log.getBoundingClientRect().top - 8;
  };
  function say(role, text, node, { actions, safety } = {}) {
    const item = { role, text, at: Date.now(), ...(actions?.length ? { actions } : {}), ...(safety ? { safety } : {}) };
    history.push(item);
    saveHistory(history);
    render(item, node);
    showNewest(item);
  }
  /** `about`: it answers the card above, which stays the one you're talking about. */
  function reply(result, { about = result.about } = {}) {
    if (result === NOTHING_MORE) return;
    say('assistant', result.text, result.node, result);
    if (result.card) { card = result.card; near = true; } else if (!about) near = false;
  }
  async function ask(text) {
    if (!text.trim()) return;
    say('user', text.trim());
    const typing = h('div', { class: 'ai-typing-indicator', role: 'status', 'aria-label': 'Coach is typing' }, h('span', { class: 'dot' }), h('span', { class: 'dot' }), h('span', { class: 'dot' }));
    log.append(typing);
    log.scrollTop = log.scrollHeight;
    const [read] = await Promise.all([readers(), new Promise(done => { window.setTimeout(done, 300); })]);
    typing.remove();
    reply(await respond(text, read));
  }
  function startPaste() {
    input.value = '';
    input.placeholder = 'Paste your routine here, for example:\nMonday - Push\nBench press 4x8\nOverhead press 3x10\nWednesday: rest';
    input.rows = 6;
    input.focus();
    $('#coach').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function syncEquipmentSelect() { $('#coach-equipment').value = getState().workoutPrefs.equipment; }

  CHIPS.forEach(([id, label]) => {
    const chip = h('button', { type: 'button', class: 'nadir-chip' }, label);
    chip.addEventListener('click', () => {
      if (id === 'paste') { startPaste(); return; }
      if (id === 'equip') { say('user', label); reply(programCard()); return; }
      ask(label);
    });
    $('#coach-chips').append(chip);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value;
    input.value = '';
    input.rows = 1;
    input.placeholder = 'Ask, or paste a plan…';
    clearDraft('workout-coach');
    ask(text);
  });
  input.addEventListener('focus', () => { void readers(); }, { once: true });
  const fitRows = () => { input.rows = Math.min(8, Math.max(1, input.value.split('\n').length)); };
  input.addEventListener('input', fitRows);
  if (keepDraft(input, 'workout-coach', { keep: TODAY_ONLY })) fitRows();
  input.addEventListener('paste', () => window.setTimeout(() => { if (input.value.includes('\n')) { input.rows = 6; $('#coach-hint').textContent = 'Press Send and I’ll organize this into your week.'; } }, 0));
  $('#coach-equipment').addEventListener('change', event => {
    update(state => { state.workoutPrefs.equipment = event.target.value; });
    if (event.target.value !== 'gym' && activeRoutines().length) { say('user', EQUIPMENT[event.target.value]); reply(swapCard(event.target.value)); }
    else toast(`Equipment: ${EQUIPMENT[event.target.value]}`);
  });
  $('#coach-clear').addEventListener('click', () => { history = []; card = null; saveHistory(history); log.replaceChildren(); greet(); });
  syncEquipmentSelect();

  function greet() {
    const plan = activeRoutines();
    const today = weeklyPlan(plan).find(item => item.day === new Date().getDay());
    reply(plan.length
      ? { text: today.type === 'train' ? `Today is ${today.sessions[0].title}. Ask me anything about your plan.` : `Today is ${today.type === 'recovery' ? 'an active recovery day' : 'a rest day'}. Ask me about your week, or swap exercises for the equipment you have.` }
      : { text: 'Hi! I’m your workout coach. Paste the routine you already follow and I’ll organize it into your week, or equip one of the programs below.' });
  }
  if (history.length) { history.forEach(item => render(item)); toEnd(); } else greet();

  /** A plan it read that you haven't answered yet gets its button back when you return. (Needs the exercise list.) */
  function pickUp() {
    const [asked, last] = history.slice(-2);
    if (card || last?.role !== 'assistant' || asked?.role !== 'user' || !asked.text.includes('\n')) return;
    const waiting = importCard(asked.text);
    if (!waiting.card || waiting.text !== last.text) return;
    log.lastElementChild?.remove();
    render(last, waiting.node);
    ({ card } = waiting);
    near = true;
    toEnd();
  }

  function equipProgram(program) {
    const routines = program.parts.map(part => ({ title: part.title, days: part.days, programId: program.id, exercises: part.exercises.map(([id, sets, reps, unit = 'reps', rest = unit === 'seconds' ? 20 : 90, notes = '']) => ({ id, sets, reps, unit, rest, notes })) }));
    return equipRoutines(program.title, routines);
  }

  return { renderWeek, equipProgram, pickUp };
}

const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
