// Workout plan helpers for the Workouts page coach: reading pasted routines,
// matching exercise names to the library, muscle groups, equipment swaps and
// weekly-plan estimates. Pure functions so they can be tested outside the browser.

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MUSCLE_GROUPS = [
  { id: 'chest', label: 'Chest', icon: '🏋️', muscles: ['Chest'] },
  { id: 'back', label: 'Back & Lats', icon: '🪵', muscles: ['Back', 'Upper back', 'Trapezius'] },
  { id: 'arms', label: 'Arms', icon: '🦾', muscles: ['Biceps', 'Triceps'] },
  { id: 'shoulders', label: 'Shoulders', icon: '🤸', muscles: ['Shoulders', 'Rotator cuff'] },
  { id: 'legs', label: 'Legs', icon: '🦵', muscles: ['Quadriceps', 'Hamstrings', 'Glutes', 'Calves'] },
  { id: 'core', label: 'Core & Abs', icon: '🎯', muscles: ['Core'] }
];
export const groupOf = muscle => MUSCLE_GROUPS.find(group => group.muscles.includes(muscle)) || null;

const DAY_PATTERN = /^(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?\b/i;
const DAY_INDEX = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const REST_WORDS = /\b(rest|off|recovery|recover|no training|day off)\b/i;
const SYNONYMS = [
  [/\bone[ -]arm(?:ed)?\b/g, 'single arm'], [/\bone[ -]leg(?:ged)?\b/g, 'single leg'], [/\bdb\b/g, 'dumbbell'], [/\bbb\b/g, 'barbell'], [/\bkb\b/g, 'kettlebell'], [/\bohp\b/g, 'overhead press'],
  [/\brdls?\b/g, 'romanian deadlift'], [/\bpull[ -]?ups?\b/g, 'pull-up'], [/\bchin[ -]?ups?\b/g, 'chin-up'], [/\bpush[ -]?ups?\b/g, 'push-up'],
  [/\bskull ?crushers?\b/g, 'lying triceps extension'], [/\bflyes\b/g, 'fly'], [/\bflies\b/g, 'fly'], [/\btricep\b/g, 'triceps'],
  [/\bbench\b(?! dip)(?!.*press)/g, 'bench press'], [/\blat pull ?downs?\b/g, 'lat pulldown'], [/\bpulldowns?\b/g, 'pulldown'],
  [/\bsit ?ups?\b/g, 'crunch'], [/\babs?\b/g, 'core'], [/\bjumping jacks?\b/g, 'jumping jack'], [/\bplanks?\b/g, 'plank'],
  [/\bhip thrusts?\b/g, 'hip thrust'], [/\bcalf raises?\b/g, 'calf raise'], [/\bleg curls?\b/g, 'hamstring curl'],
  [/\bwoodchoppers?\b/g, 'wood chop'], [/\bhanging leg raises?\b/g, 'hanging knee raise'], [/\bdips\b/g, 'dip'],
  [/\bbarbell squats?\b/g, 'barbell back squat']
];

const normalize = name => {
  let text = ` ${name.toLowerCase().replace(/['\u2018\u2019]/g, '').replace(/[^a-z0-9\s-]/g, ' ')} `;
  SYNONYMS.forEach(([pattern, replacement]) => { text = text.replace(pattern, replacement); });
  // Singularize: "raises" → "raise", "presses" → "press", "lunges" → "lunge".
  return text.replace(/-/g, ' ').split(/\s+/).filter(Boolean).map(word => word.length <= 3 ? word : /(?:sses|ches|shes|xes)$/.test(word) ? word.slice(0, -2) : word.endsWith('ies') ? `${word.slice(0, -3)}y` : /[^s]s$/.test(word) ? word.slice(0, -1) : word);
};

// Words that change which exercise it is. A pasted "Dumbbell reverse fly" is not a "Dumbbell chest fly",
// and "Dumbbell bent-over rows" is not a barbell row, so with strict matching every one of these words in
// the pasted name must also be in the library name (and the library may add only harmless ones).
const EQUIPMENT_WORDS = { dumbbell: 'Dumbbell', barbell: 'Barbell', kettlebell: 'Kettlebell', cable: 'Cable', machine: 'Machine', band: 'Band', smith: 'Machine' };
const MODIFIERS = new Set(['reverse', 'rear', 'front', 'lateral', 'incline', 'decline', 'chest', 'overhead', 'hammer', 'close', 'wide', 'narrow', 'diamond', 'side', 'romanian', 'bulgarian', 'goblet', 'sumo', 'single', 'sliding', 'hanging', 'bent', 'floor', 'split', 'jump', 'jumping', 'towel', 'russian', 'bicycle', 'mountain', 'spider', 'preacher', 'concentration', 'zottman', 'pike', 'archer', 'decline', 'clap', 'nordic', 'glute', 'hip', 'calf', 'leg', 'arm', 'deficit', 'pause', 'tempo', 'isometric', ...Object.keys(EQUIPMENT_WORDS)]);
const HARMLESS_EXTRAS = new Set(['bent', 'over', 'seated', 'standing', 'lying', 'supine', 'prone', 'half', 'kneeling', 'alternating', 'forearm', 'bodyweight', 'basic', 'classic', 'dumbbell', 'triceps', 'biceps']);

// What people call an exercise that the library lists under a longer name. Only the whole name counts: anything more
// ("dumbbell overhead press") goes through the matching below.
const ALSO_CALLED = {
  'overhead press': 'overhead-press', 'military press': 'overhead-press', 'strict press': 'overhead-press', 'barbell overhead press': 'overhead-press', 'standing press': 'overhead-press',
  'back squat': 'back-squat', 'bent over row': 'barbell-row', 'bent row': 'barbell-row', 'pendlay row': 'barbell-row',
  'face pull': 'face-pull', 'incline bench press': 'incline-barbell-press', 'incline press': 'incline-barbell-press', 'cable fly': 'cable-fly', 'cable crossover': 'cable-fly',
  'farmer walk': 'farmers-carry', 'farmer carry': 'farmers-carry', 'upright row': 'upright-row', 'russian twist': 'russian-twist',
  'burpee': 'burpee', 't bar row': 't-bar-row', 'tbar row': 't-bar-row', 'pec deck': 'pec-deck', 'pec fly': 'pec-deck', 'machine fly': 'pec-deck'
};

/** Finds the closest library exercise for a free-typed name, or null. With strict, it never swaps in a different exercise. */
export function matchExercise(name, library, { strict = false } = {}) {
  const words = normalize(name);
  if (!words.length) return null;
  const known = ALSO_CALLED[words.join(' ')];
  const called = known && library.find(exercise => exercise.id === known);
  if (called) return called;
  let best = null;
  let bestScore = 0;
  const named = words.filter(word => EQUIPMENT_WORDS[word]).map(word => EQUIPMENT_WORDS[word]);
  library.forEach(exercise => {
    const target = normalize(exercise.name);
    const shared = words.filter(word => target.includes(word)).length;
    if (!shared) return;
    if (strict) {
      if (words.some(word => MODIFIERS.has(word) && !target.includes(word))) return;
      if (target.some(word => MODIFIERS.has(word) && !words.includes(word) && !HARMLESS_EXTRAS.has(word))) return;
      if (named.length && !named.includes(exercise.equipment)) return;
      // Every main word of the pasted name has to be there ("Sliding leg curls" ≠ "Lying hamstring curl").
      if (words.filter(word => !HARMLESS_EXTRAS.has(word)).some(word => !target.includes(word))) return;
    }
    const score = shared / (new Set([...words, ...target]).size) + (target.join(' ') === words.join(' ') ? 1 : 0) + (exercise.equipment === 'Bodyweight' || exercise.equipment === 'Barbell' ? 0.01 : 0);
    if (score > bestScore) { bestScore = score; best = exercise; }
  });
  return bestScore >= (strict ? 0.34 : 0.45) ? best : null;
}

function parsePrescription(text) {
  const result = {};
  const sets = text.match(/(\d{1,2})\s*(?:x|×|\*|sets?\s*(?:of|x)?)\s*(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*(s|sec|secs|seconds|m|min|mins|minutes)?\b/i);
  if (sets) {
    result.sets = Number(sets[1]);
    result.reps = sets[3] ? Math.round((Number(sets[2]) + Number(sets[3])) / 2) : Number(sets[2]);
    result.repRange = sets[3] ? `${sets[2]}–${sets[3]}` : '';
    if (sets[4]) { result.unit = 'seconds'; if (/^m/i.test(sets[4])) result.reps *= 60; }
  } else {
    const reps = text.match(/(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?\s*(reps?|rep|s|sec|seconds|min|minutes)\b/i);
    if (reps) {
      result.sets = 1;
      result.reps = reps[2] ? Math.round((Number(reps[1]) + Number(reps[2])) / 2) : Number(reps[1]);
      if (reps[2] && !/^(s|sec|seconds|min|minutes)$/i.test(reps[3])) result.repRange = `${reps[1]}–${reps[2]}`;
      if (/^(s|sec|seconds)$/i.test(reps[3])) result.unit = 'seconds';
      if (/^min/i.test(reps[3])) { result.unit = 'seconds'; result.reps *= 60; }
    }
  }
  const rest = text.match(/(\d{1,3})\s*(s|sec|secs|seconds|m|min|mins|minutes)\s*rest|rest\s*(?:of\s*)?(\d{1,3})\s*(s|sec|secs|seconds|m|min|mins|minutes)?/i);
  if (rest) {
    const value = Number(rest[1] || rest[3]);
    const unit = rest[2] || rest[4] || 's';
    result.rest = /^m/i.test(unit) ? value * 60 : value;
  }
  const weight = text.match(/@?\s*(\d{1,3}(?:\.\d)?)\s*(kg|lbs?|pounds)\b/i);
  if (weight) result.weight = /kg/i.test(weight[2]) ? Number(weight[1]) : Math.round(Number(weight[1]) * 0.4536 * 2) / 2;
  return result;
}

// Removes sets, reps, times, weights and rest notes wherever they appear, leaving the exercise name.
const stripPrescription = line => line
  .replace(LIST_MARKER, '')
  .replace(/[(\[].*?[)\]]/g, ' ')
  .replace(/@?\s*\d+(?:\.\d)?\s*(?:kg|lbs?|pounds)\b/gi, ' ')
  .replace(/\d{1,2}\s*(?:x|×|\*)\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:s|sec|secs|seconds|m|min|mins|minutes)?\b/gi, ' ')
  .replace(/\d{1,2}\s*sets?\s*(?:of|x)?\s*\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:reps?|s|sec|secs|seconds|min|mins|minutes)?/gi, ' ')
  .replace(/\d{1,3}(?:\s*[-–]\s*\d{1,3})?\s*(?:reps?|s|sec|secs|seconds|m|min|mins|minutes)\b/gi, ' ')
  .replace(/\brest\b.*$/i, ' ')
  .replace(/\/\s*(?:leg|side|arm)\b/gi, ' ')
  .replace(/\b(?:each|per)\s+(?:leg|side|arm)\b/gi, ' ')
  .replace(/\beach\s*$/i, ' ')
  .replace(/(?:^|\s)[-–:—,]+(?=\s|$)|[-–:—,]+$/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const LIST_MARKER = /^\s*(?:[-*•▪◦]|\d+[.)]|[a-z][.)])\s+/i;

// Section headings inside one day: "Abs", "**Core**", "Triceps:", "Superset A", "Finisher", "Warm-up".
const SECTION_HEADING = /^(?:abs?|abdominals?|obliques?|core|chest|pecs?|back|lats?|biceps?|triceps?|arms?|shoulders?|delts?|traps?|legs?|quads?|quadriceps|hamstrings?|glutes?|calves|calf|forearms?|cardio|conditioning|hiit|mobility|stretch(?:ing)?|warm[ -]?ups?|cool[ -]?downs?|finishers?|accessor(?:y|ies)|supersets?|circuits?|giant sets?|main lifts?|strength|power|upper(?: body)?|lower(?: body)?|full body|push|pull)(?:\s+(?:work|section|finisher|block|circuit|superset|[a-z0-9]))*$/i;
const cleanHeading = text => text.replace(/[*_]/g, '').replace(/[:\-–—]+\s*$/, '').trim();
const titleCase = text => text.replace(/\b([a-z])/g, char => char.toUpperCase());

export function defaultDays(count) {
  return ({ 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] })[Math.max(1, Math.min(7, count))];
}

/**
 * Reads a pasted routine in almost any format and returns
 * { routines: [{ title, days, exercises }], restDays: [dayIndex], unmatched: [names] }.
 */
export function parseRoutineText(text, library) {
  const lines = text.replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean);
  const blocks = [];
  const restDays = [];
  let current = null;
  // fromDay: the block began with a weekday or "Day N", so muscle headings inside it are sections, not new days.
  const startBlock = (title, days = [], fromDay = false) => { current = { title, days, lines: [], fromDay, sections: [] }; blocks.push(current); section = ''; };
  let section = '';
  for (const raw of lines) {
    const line = raw.replace(/^#+\s*/, '').replace(/\*\*/g, '');
    const content = line.replace(LIST_MARKER, '');
    const dayMatch = content.match(DAY_PATTERN);
    const hasPrescription = /\d\s*[x×*]\s*\d|\d+\s*(?:sets?|reps?)\b|\d+\s*(?:s|sec|secs|seconds|min|mins|minutes)\b/i.test(content);
    const heading = cleanHeading(content);
    const isSection = SECTION_HEADING.test(heading) || (/[\/&+]/.test(heading) && heading.split(/\s*[\/&+]\s*/).every(part => SECTION_HEADING.test(part)));
    if (current?.fromDay && !dayMatch && !hasPrescription && isSection) {
      section = titleCase(heading.toLowerCase());
      if (!current.sections.includes(section)) current.sections.push(section);
      continue;
    }
    const looksLikeHeader = dayMatch || /^(day\s*\d+|day\s+[a-z]\b|week\s*\d+)/i.test(content) || (/:$/.test(content) && !hasPrescription) || (/^(push|pull|legs?|upper|lower|full body|arms|chest|back|shoulders|core|cardio)\b[^\d]*$/i.test(content) && content.split(/\s+/).length <= 6);
    if (looksLikeHeader && !(hasPrescription && !dayMatch)) {
      const days = [];
      if (dayMatch) {
        content.split(/[\/&,+]|\band\b/i).forEach(part => { const day = part.trim().match(DAY_PATTERN); if (day) days.push(DAY_INDEX[day[1].toLowerCase()]); });
      }
      const after = content.replace(/\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|rsday|urday|sday)?\b/gi, '').replace(/^[\s/&,+\-–:—]+/, '').replace(/^and\b\s*/i, '').replace(/:$/, '').trim();
      if (REST_WORDS.test(content) && !hasPrescription) { days.forEach(day => restDays.push(day)); current = null; continue; }
      const isDayHeader = Boolean(dayMatch) || /^(day\s*\d+|day\s+[a-z]\b)/i.test(content);
      if (dayMatch && hasPrescription) { startBlock(WEEKDAYS[days[0]], days, true); current.lines.push({ text: after, section }); continue; }
      const inlineExercises = after.includes(',') && after.split(',').length >= 2 && !/[()]/.test(after) && after.split(',').every(part => matchExercise(part, library));
      const dayTitle = cleanHeading(content.replace(/^(day\s*\d+|day\s+[a-z]\b)\s*[-–—:]*\s*/i, '')) || cleanHeading(content);
      startBlock(dayMatch ? (inlineExercises ? WEEKDAYS[days[0]] : after || WEEKDAYS[days[0]]) : isDayHeader ? dayTitle : cleanHeading(content), days, isDayHeader);
      if (inlineExercises) after.split(',').forEach(part => current.lines.push({ text: part.trim(), section }));
      continue;
    }
    // Before any day or heading, only keep lines that clearly are exercises (skips titles like "my gym plan").
    if (!current && !hasPrescription && !matchExercise(stripPrescription(content), library)) continue;
    // Coaching notes inside a day ("Keep this one lighter.", "Don't turn cardio into a contest 👍") aren't exercises.
    const sentence = /[.!?]$/.test(content) || /\p{Extended_Pictographic}/u.test(content) || content.split(/\s+/).length > 7;
    if (!hasPrescription && sentence) continue;
    if (!current) startBlock('My workout');
    current.lines.push({ text: content, section });
  }
  const unmatched = [];
  const routines = blocks.map(block => {
    const exercises = block.lines.map(({ text: line, section: lineSection }) => {
      const name = stripPrescription(line);
      if (!name || name.length < 3 || /^(warm ?up|cool ?down|notes?|stretch(ing)?)$/i.test(name) || /^\d/.test(name)) return null;
      const prescription = parsePrescription(line);
      let match = matchExercise(name, library, { strict: true });
      // A load means it isn't the bodyweight version ("Squats 5x5 @ 100kg" → barbell squat).
      if (match?.equipment === 'Bodyweight' && prescription.weight) match = matchExercise(`barbell ${name}`, library, { strict: true }) || matchExercise(`dumbbell ${name}`, library, { strict: true }) || match;
      if (!match) unmatched.push(name);
      const isTimed = prescription.unit === 'seconds' || (match && /plank|hold|walk|bike|rower|elliptical|jump rope|wall sit/i.test(match.name) && !prescription.reps);
      return {
        id: match ? match.id : `custom-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
        // Always the name as the person wrote it; the library match only adds instructions and muscles.
        name: name.replace(/^optional:\s*(.+)$/i, '$1 (optional)').replace(/^\w/, char => char.toUpperCase()),
        sets: prescription.sets || 3,
        reps: prescription.reps || (isTimed ? 30 : 10),
        repRange: prescription.repRange || '',
        unit: isTimed ? 'seconds' : 'reps',
        weight: prescription.weight || 0,
        rest: prescription.rest ?? (isTimed ? 30 : 90),
        notes: '',
        section: lineSection || ''
      };
    }).filter(Boolean);
    // "Monday" with Chest and Abs sections reads better as "Chest & Abs".
    const plainDay = !block.title || WEEKDAYS.includes(block.title);
    const title = (plainDay && block.sections.length ? block.sections.slice(0, 3).join(' & ') : block.title || 'Workout').replace(/^[a-z]/, char => char.toUpperCase());
    return { title, days: block.days, exercises };
  }).filter(routine => routine.exercises.length);
  // Blocks without weekdays ("Day 1", "Push") get spread across the week.
  const undated = routines.filter(routine => !routine.days.length);
  if (undated.length) {
    const taken = new Set([...routines.flatMap(routine => routine.days), ...restDays]);
    const preferred = defaultDays(undated.length).filter(day => !taken.has(day));
    const free = [1, 2, 3, 4, 5, 6, 0].filter(day => !taken.has(day) && !preferred.includes(day));
    undated.forEach(routine => { routine.days = [preferred.shift() ?? free.shift() ?? 1]; });
  }
  return { routines, restDays: [...new Set(restDays)], unmatched };
}

/** Estimated minutes for a routine: warm-up plus work and rest for every set. */
export function estimateMinutes(routine) {
  const seconds = routine.exercises.reduce((sum, item) => {
    const work = item.unit === 'seconds' ? item.reps : item.reps * 3.5;
    return sum + item.sets * work + Math.max(0, item.sets - 1) * (item.rest || 60) + 45;
  }, 0);
  return Math.max(10, Math.round((seconds / 60 + 5) / 5) * 5);
}

/** Builds the Monday-first weekly plan: training, active recovery and rest days. */
export function weeklyPlan(routines) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const active = routines.filter(routine => routine.active !== false && routine.exercises?.length);
  return order.map((day, position) => {
    const sessions = active.filter(routine => routine.days.includes(day));
    if (sessions.length) return { day, type: 'train', sessions };
    const prev = active.some(routine => routine.days.includes(order[(position + 6) % 7]));
    const next = active.some(routine => routine.days.includes(order[(position + 1) % 7]));
    return { day, type: prev && next ? 'recovery' : 'rest', sessions: [] };
  });
}

/** Suggests same-muscle replacements that fit the available equipment. */
export function equipmentSwaps(routines, library, equipment) {
  const allowed = equipment === 'bodyweight' ? ['Bodyweight', 'Wall', 'Outdoors'] : ['Dumbbell', 'Bodyweight', 'Bench', 'Wall', 'Outdoors'];
  const movement = name => (name.toLowerCase().match(/press|row|curl|squat|lunge|deadlift|raise|fly|pulldown|pull-up|push-up|extension|bridge|thrust|plank|crunch|dip|shrug|split|step/) || [''])[0];
  const swaps = [];
  routines.forEach(routine => routine.exercises.forEach((item, index) => {
    const exercise = library.find(entry => entry.id === item.id);
    if (!exercise || allowed.includes(exercise.equipment)) return;
    // With dumbbells available, prefer dumbbell versions over bodyweight ones.
    const candidates = library.filter(entry => entry.muscle === exercise.muscle && allowed.includes(entry.equipment) && entry.id !== exercise.id)
      .sort((a, b) => Number(b.equipment === allowed[0]) - Number(a.equipment === allowed[0]));
    const kind = movement(exercise.name);
    const used = new Set([...routine.exercises.map(entry => entry.id), ...swaps.filter(swap => swap.routineId === routine.id).map(swap => swap.to.id)]);
    const pick = candidates.find(entry => kind && movement(entry.name) === kind && !used.has(entry.id)) || candidates.find(entry => !used.has(entry.id)) || candidates[0];
    if (pick) swaps.push({ routineId: routine.id, index, from: exercise, to: pick });
  }));
  return swaps;
}

/**
 * The one answer to "what's my workout today?", used by Meridian and by the Workouts coach, so both
 * say the same thing. Reads your equipped routines (skipping any day you skipped on the calendar).
 * Returns null when no routine is equipped.
 */
export function workoutForDay(routines, day = new Date().getDay(), { now = new Date(), nameOf } = {}) {
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const isToday = day === now.getDay();
  const live = routines.filter(routine => routine.active !== false && routine.exercises?.length && !(isToday && (routine.skip || []).includes(dateKey)));
  if (!live.length) return null;
  const plan = weeklyPlan(live);
  const entry = plan.find(item => item.day === day);
  const when = isToday ? 'Today' : WEEKDAYS[day];
  const label = item => nameOf?.(item) || item.name || String(item.id || 'Exercise').replace(/[-_]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
  const sets = item => `${item.sets} × ${item.repRange || item.reps}${item.unit === 'seconds' ? ' sec' : ''}`;
  const rest = seconds => (seconds >= 60 ? `${Math.round(seconds / 30) / 2} min` : `${seconds} sec`);
  if (entry.type !== 'train') {
    const next = [1, 2, 3, 4, 5, 6, 7].map(offset => plan.find(item => item.day === (day + offset) % 7)).find(item => item.type === 'train');
    const text = `${when} is ${entry.type === 'recovery' ? 'an active recovery day: take a 20–30 minute walk and stretch' : 'a rest day: rest, drink water and sleep well. Recovery is when muscles grow'}.${next ? ` Next up: ${next.sessions.map(item => item.title).join(' + ')} on ${WEEKDAYS[next.day]}.` : ''}`;
    return { type: entry.type, text, lines: [], entry, next };
  }
  const session = entry.sessions[0];
  const lines = session.exercises.map(item => `${label(item)}: ${sets(item)} · rest ${rest(item.rest)}`);
  const text = `${when}: ${entry.sessions.map(item => item.title).join(' + ')}, ${session.exercises.length} exercise${session.exercises.length === 1 ? '' : 's'}.`;
  return { type: 'train', text, lines, entry, session };
}

/* ---------- What people say to the workout coach ---------- */
const plainSaid = text => String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
const START_WORDS = new Set("start starting begin ok okay yes yeah yep sure alright please hey coach can could you we i want need to like i'd i'll i'm im am would wanna gonna let's lets time just now today today's todays my the a it this that workout workouts work out training train session routine right then me go ready already".split(' '));
/** "Start", "start my workout", "let's go", "I'm ready": they want to train now. ("Start a program", "how do I start" don't.) */
export function wantsToStart(text) {
  const said = plainSaid(text); const words = said.split(' ');
  if (words.length > 10) return false;
  if (words.some(word => /^(?:start|starting|begin)$/.test(word)) && words.every(word => START_WORDS.has(word))) return true;
  return /^(?:(?:ok|okay|yes|yeah|alright) )*(?:let's|lets) (?:go|do (?:it|this)|train|work ?out)(?: (?:now|then|today))*$|^(?:i'?m |i am )?ready(?: (?:to (?:go|train|work ?out)|now))*$|^(?:(?:i|can|let|me|want|to|wanna|need|i'll) )*do (?:my|the|today's|todays) (?:work ?out|training|session)(?: (?:now|today))*$/.test(said);
}

const PICK_WORDS = new Set("the a an one ones program programs plan plans routine workout workouts please i i'll i'd want like would take let's lets do go with equip use give me pick choose start my that this for can you we and number option no yes ok okay get set up".split(' '));
const PLACES = [/^(?:first|1st|1|one)$/, /^(?:second|2nd|2|two)$/, /^(?:third|3rd|3|three)$/, /^(?:fourth|4th|4|four)$/, /^(?:fifth|5th|5|five)$/, /^(?:sixth|6th|6|six)$/];
const singular = word => (word.length > 3 ? word.replace(/s$/, '') : word);
/** The programs meant by "push pull legs", "the dumbbell one" or, with the list in view (`listed`), "the second one". */
export function programsNamed(text, programs, { listed = false } = {}) {
  const said = plainSaid(text);
  if (listed) {
    const place = said.match(/^(?:(?:i want|i'll take|give me|equip|pick|choose|yes|ok|the|number|option|program) )*(\w+)(?: (?:one|program|option|please))*$/)?.[1] || '';
    const index = place === 'last' ? programs.length - 1 : PLACES.findIndex(words => words.test(place));
    if (index >= 0 && programs[index]) return [programs[index]];
  }
  const words = said.split(' ').filter(word => word && !PICK_WORDS.has(word)).map(singular);
  if (!words.length || words.length > 6) return [];
  return programs.filter(program => { const own = new Set(`${plainSaid(program.title)} ${plainSaid(program.id)}`.split(' ').map(singular)); return words.every(word => own.has(word)); });
}

const PART = '(?:knees?|shoulders?|backs?|wrists?|ankles?|elbows?|hips?|neck|foot|feet|legs?|arms?|chest|hands?|fingers?|shins?|calf|calves|hamstrings?|groin|quads?|thighs?|toes?|heels?|ribs?|abs|stomach|side|muscles?|biceps?|triceps?|achilles)';
const UNWELL = /\b(?:dizzy|dizziness|light ?headed|faint(?:ing|ed)?|nause(?:a|ous|ated)|(?:throw(?:ing)?|threw) up|puk(?:e|ed|ing)|pass(?:ed|ing)? out|black(?:ed|ing)? out|see(?:ing)? (?:spots|stars)|overheat\w*|heat ?stroke|can'?t (?:catch my breath|breathe)|(?:short|out) of breath|heart (?:is |'s )?(?:racing|pounding|hurts?|beating (?:so |really |too )?(?:fast|hard))|feel(?:ing)? (?:really |so |very |kinda )?(?:sick|weak|shaky|unwell))\b/;
const HURTS = new RegExp(`\\b(?:hurts?|hurting|pains?|painful|injur\\w*|sprain\\w*|strain\\w*|swollen|swelling|throbbing|numb|tingling)\\b|\\b${PART}\\b.*\\b(?:ach(?:e|es|ing|y)|killing me|is tight|are tight|pop(?:ped|ping))\\b|\\b(?:pulled|tweaked|twisted|rolled|popped|tore|broke|messed up) (?:something|(?:my |a |the )?(?:(?:left|right|lower|upper) )?${PART})\\b`);
const NOT_HURT = /\bno pain no gain\b|\bhurts? (?:my |his |her )?feelings\b|\b(?:won't|wouldn't|doesn't|does it|will it|would it) hurt (?:to|if)\b|\b(?:avoid|prevent|without|risk of)\b.{0,20}\b(?:injur\w*|pain|hurt\w*)/;
/**
 * Someone unwell, hurt or sore, which comes before any exercise ("my back hurts" isn't a wish for back exercises):
 * { kind: 'unwell' | 'pain' | 'sore', part, joint }, or null. `joint`: what "Go easy on…" can leave out (js/joints.js).
 */
export function bodyTrouble(text) {
  const said = plainSaid(text);
  if (NOT_HURT.test(said)) return null;
  if (UNWELL.test(said)) return { kind: 'unwell', part: '', joint: '' };
  const found = new RegExp(`\\b${PART}\\b`).exec(said)?.[0] || '';
  const part = /^muscles?$/.test(found) ? '' : found;
  if (HURTS.test(said)) return { kind: 'pain', part, joint: { knee: 'knees', shoulder: 'shoulders', back: 'back', wrist: 'wrists' }[singular(part)] || '' };
  return /\b(?:sore|soreness|doms|stiff|tired|exhausted|worn out|fatigued?)\b/.test(said) ? { kind: 'sore', part, joint: '' } : null;
}
