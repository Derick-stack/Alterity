// Saving sets from chat: "I benched 135 for 5", "squat 225 3x5", "3 sets of 10 push-ups", "45 second plank".
// They go into today's training history (the same place Workouts keeps your sets), so personal records count them.
// No AI, nothing sent, and nothing is saved until you confirm.
import { bestSet, compareScores, describeBest, formatSet, weightUnit } from './fitness.js';
import { getDayKey, update } from './store.js';

const LB_PER_KG = 2.20462;
// What people call them → the exercise in the library (data/exercises.json): pattern, id, name, muscle, and 'w' when it
// needs a weight, or 's' when it's held for seconds. The more exact names come first.
const LIFTS = [
  [/\b(?:db|dumbbell)\s+bench(?:\s+press)?\b/, 'db-bench-press', 'Dumbbell bench press', 'Chest', 'w'],
  [/\bincline\s+(?:db\s+|dumbbell\s+)?(?:bench(?:\s+press)?|press)\b/, 'incline-db-press', 'Incline dumbbell press', 'Chest', 'w'],
  [/\bclose[- ]grip\s+bench(?:\s+press)?\b/, 'close-bench', 'Close-grip bench press', 'Triceps', 'w'],
  [/\bbench(?:ed|ing)?(?:\s+press(?:ed)?)?\b|\bbp\b/, 'barbell-bench-press', 'Barbell bench press', 'Chest', 'w'],
  [/\b(?:db|dumbbell)?\s*(?:chest\s+)?(?:fly(?:es|s)?|flies)\b/, 'db-chest-fly', 'Dumbbell chest fly', 'Chest', 'w'],
  [/\bfront\s+squat(?:s|ted)?\b/, 'front-squat', 'Barbell front squat', 'Quadriceps', 'w'],
  [/\bgoblet\s+squat(?:s|ted)?\b/, 'goblet-squat', 'Goblet squat', 'Quadriceps', 'w'],
  [/\b(?:bulgarian\s+)?split\s+squats?\b|\bbulgarians\b/, 'bulgarian-split', 'Bulgarian split squat', 'Quadriceps', ''],
  [/\b(?:back\s+)?squat(?:s|ted|ting)?\b/, 'back-squat', 'Barbell back squat', 'Quadriceps', ''],
  [/\b(?:rdl|romanian deadlift)s?\b/, 'barbell-rdl', 'Barbell Romanian deadlift', 'Hamstrings', 'w'],
  [/\bdead ?lift(?:s|ed|ing)?\b|\bdl\b/, 'deadlift', 'Conventional deadlift', 'Back', 'w'],
  [/\b(?:db|dumbbell)\s+(?:shoulder|overhead)\s+press\b/, 'seated-db-press', 'Seated dumbbell shoulder press', 'Shoulders', 'w'],
  [/\b(?:overhead|military|shoulder)\s+press(?:ed)?\b|\bohp\b/, 'overhead-press', 'Standing barbell overhead press', 'Shoulders', 'w'],
  [/\b(?:lateral|side)\s+raises?\b/, 'lateral-raise', 'Dumbbell lateral raise', 'Shoulders', 'w'],
  [/\bfront\s+raises?\b/, 'front-raise', 'Dumbbell front raise', 'Shoulders', 'w'],
  [/\bface\s+pulls?\b/, 'face-pull', 'Cable face pull', 'Upper back', 'w'],
  [/\bshrugs?\b/, 'db-shrug', 'Dumbbell shrug', 'Trapezius', 'w'],
  [/\b(?:leg|hamstring)\s+curls?\b/, 'hamstring-curl', 'Lying hamstring curl', 'Hamstrings', 'w'],
  [/\bhammer\s+curls?\b/, 'hammer-curl', 'Hammer curl', 'Biceps', 'w'],
  [/\bbarbell\s+curls?\b/, 'barbell-curl', 'Barbell curl', 'Biceps', 'w'],
  [/\bpreacher\s+curls?\b/, 'preacher-curl', 'Preacher curl', 'Biceps', 'w'],
  [/\b(?:db\s+|dumbbell\s+|bicep(?:s)?\s+)?curl(?:s|ed)?\b/, 'db-curl', 'Dumbbell biceps curl', 'Biceps', 'w'],
  [/\b(?:tri(?:cep)?s?\s+|rope\s+|cable\s+)?push ?downs?\b/, 'triceps-pushdown', 'Cable triceps pushdown', 'Triceps', 'w'],
  [/\bskull ?crushers?\b/, 'lying-triceps', 'Lying triceps extension', 'Triceps', 'w'],
  [/\b(?:lat\s+)?pull ?downs?\b/, 'lat-pulldown-wide', 'Wide-grip lat pulldown', 'Back', 'w'],
  [/\b(?:seated\s+)?cable\s+rows?\b|\bseated\s+rows?\b/, 'seated-cable-row', 'Seated cable row', 'Back', 'w'],
  [/\b(?:db|dumbbell|(?:one|single)[- ]arm)\s+rows?\b/, 'one-arm-db-row', 'Single-arm dumbbell row', 'Back', 'w'],
  [/\b(?:barbell\s+|bent[- ]over\s+)?rows?\b/, 'barbell-row', 'Bent-over barbell row', 'Back', 'w'],
  [/\bpull[- ]?ups?\b/, 'pull-up', 'Pull-up', 'Back', ''],
  [/\bchin[- ]?ups?\b/, 'chin-up', 'Chin-up', 'Back', ''],
  [/\bpush[- ]?ups?\b/, 'push-up', 'Push-up', 'Chest', ''],
  [/\bdips?\b/, 'dip-chest', 'Forward-lean dip', 'Chest', ''],
  [/\blunges?\b/, 'walking-lunge', 'Walking lunge', 'Quadriceps', ''],
  [/\bstep[- ]?ups?\b/, 'step-up', 'Dumbbell step-up', 'Quadriceps', ''],
  [/\bleg\s+press(?:ed)?\b/, 'leg-press', 'Leg press', 'Quadriceps', 'w'],
  [/\bleg\s+extensions?\b/, 'leg-extension', 'Leg extension', 'Quadriceps', 'w'],
  [/\bhip\s+thrusts?\b/, 'hip-thrust', 'Barbell hip thrust', 'Glutes', ''],
  [/\bglute\s+bridges?\b/, 'glute-bridge', 'Glute bridge', 'Glutes', ''],
  [/\b(?:standing\s+)?cal(?:f|ves)\s+raises?\b/, 'standing-calf-raise', 'Standing calf raise', 'Calves', ''],
  [/\b(?:kettlebell|kb)\s+swings?\b/, 'kettlebell-swing', 'Kettlebell swing', 'Glutes', 'w'],
  [/\bbicycle\s+crunch(?:es)?\b/, 'bicycle-crunch', 'Bicycle crunch', 'Core', ''],
  [/\bcrunch(?:es)?\b/, 'crunch', 'Abdominal crunch', 'Core', ''],
  [/\bsit[- ]?ups?\b/, 'custom-sit-up', 'Sit-up', 'Core', ''],
  [/\bmountain\s+climbers?\b/, 'mountain-climber', 'Mountain climber', 'Core', ''],
  [/\bburpees?\b/, 'custom-burpee', 'Burpee', 'Cardio', ''],
  [/\bjumping\s+jacks?\b/, 'jumping-jack', 'Jumping jack', 'Cardio', ''],
  [/\bside\s+planks?\b/, 'side-plank', 'Side plank', 'Core', 's'],
  [/\bplank(?:s|ed)?\b/, 'plank', 'Forearm plank', 'Core', 's'],
  [/\bwall\s+sits?\b/, 'wall-sit', 'Wall sit', 'Quadriceps', 's']
];
const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, fifty: 50 };
// Not something you did: a question, a request, a plan, somebody else, or something that hurt.
const ASKS = /\?|^(?:so\s+)?(?:how|what|whats|what's|why|when|where|who|which|is|are|am|do|does|can|could|should|would|will|teach|show|give|make|create|explain|if|warm|tell|help|find|build|design|plan|suggest|recommend|add a habit|remind)\b/;
const NOT_DONE = /\b(?:can't|cant|can’t|cannot|can|couldn't|couldnt|didn't|didnt|want|wanna|need|trying|tryna|try|will|gonna|going to|about to|hope|wish|if|when|should|goal|plan|habit|every ?day|daily|a day|per day|tomorrow|next|later|yet|challenge|routine|program|hurts?|hurting|remind|ticket|seat|chips?|coach|trainer|he|she|they|we|someone|people|my (?:friend|brother|sister|dad|mom|teammate|buddy|cousin|boyfriend|girlfriend|bro|son|daughter|uncle|teacher)|max is|to my (?:list|to))\b/;

/** What was said, as { id, name, muscle, unit, sets: [{ reps, weight (kg), unit }] }, { ask: weight } when only the reps are missing, or null. */
export function readSets(said, unit = weightUnit()) {
  const text = String(said || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
  if (text.length > 90 || ASKS.test(text) || NOT_DONE.test(text)) return null;
  const record = /\b(?:new|hit|got)\b.*\b(?:pr|pb|max|1rm|best|record)\b|\b(?:pr|pb|1rm)\b/.test(text);
  if (/\b(?:max|best|record)\b/.test(text) && !record) return null;
  const lift = LIFTS.find(([pattern]) => pattern.test(text));
  if (!lift) return null;
  let [pattern, id, name, muscle, kind] = lift;
  // The numbers, without the exercise's own words: "i benched 135 for 5" → "i 135 for 5".
  const rest = ` ${text.replace(pattern, ' ').replace(/\b(?:one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|fifty)\b/g, word => WORD_NUMBERS[word]).replace(/(\d)\s*x\s*(?=\d)/g, '$1x').replace(/\s+/g, ' ')} `;
  const saidUnit = /\d\s*(?:kgs?|kilos?)\b/.test(rest) ? 'kg' : /\d\s*(?:lbs?|pounds?)\b/.test(rest) ? 'lb' : unit;
  const toKg = value => (saidUnit === 'lb' ? Math.round((value / LB_PER_KG) * 100) / 100 : value);
  const W = '(\\d{1,4}(?:\\.\\d+)?)\\s*(?:kgs?|kilos?|lbs?|pounds?|s)?';
  let weight = 0; let reps = 0; let sets = 1; let match;
  if (kind === 's') {
    // "45 second plank", "plank for 2 minutes", "plank 1:30", "3x45 second planks"
    const clock = /\b(\d{1,2}):(\d{2})\b/.exec(rest); const minutes = /\b(\d{1,2}(?:\.\d)?)\s*min(?:ute)?s?\b/.exec(rest); const seconds = /\b(\d{1,3})\s*(?:sec(?:ond)?s?|s)\b/.exec(rest);
    const times = /\b(\d{1,2})(?:x| sets? (?:of )?)(?=\d)/.exec(rest);
    reps = (clock ? Number(clock[1]) * 60 + Number(clock[2]) : 0) || (minutes ? Number(minutes[1]) * 60 : 0) + (seconds ? Number(seconds[1]) : 0);
    if (times) sets = Number(times[1]);
  } else {
    const at = new RegExp(`\\b(?:at|with|@|of)\\s*${W}\\b`).exec(rest.replace(/\bsets? of\b/g, 'sets'));
    if ((match = /\b(\d{1,4})x(\d{1,3})x(\d{1,4})\b/.exec(rest))) {
      // "135x5x3" is weight × reps × sets; "3x5x225" is sets × reps × weight.
      const [first, second, third] = match.slice(1).map(Number);
      if (third > 20 && first <= 12) [sets, reps, weight] = [first, second, third]; else [weight, reps, sets] = [first, second, third];
    } else if ((match = /\b(\d{1,2}) sets? (?:of )?(\d{1,3})\b/.exec(rest))) {
      [sets, reps] = [Number(match[1]), Number(match[2])];
      const before = new RegExp(`\\b${W}\\s+$`).exec(rest.slice(0, match.index)); weight = Number(before?.[1] || at?.[1] || 0);
    } else if ((match = /\b(\d{1,2}) sets?\b/.exec(rest))) return { id, name, howMany: Number(match[1]) }; // "3 sets of squats": how many in each?
    else if ((match = /\b(\d{1,3}(?:\.\d+)?)x(\d{1,3})\b/.exec(rest))) {
      const [first, second] = [Number(match[1]), Number(match[2])];
      if (first > 12) [weight, reps] = [first, second]; // "135x5"
      else { [sets, reps] = [first, second]; const before = new RegExp(`\\b${W}\\s+$`).exec(rest.slice(0, match.index)); const after = new RegExp(`^\\s+${W}\\b`).exec(rest.slice(match.index + match[0].length)); weight = Number(before?.[1] || at?.[1] || after?.[1] || 0); }
    } else if ((match = new RegExp(`\\b${W}\\s*for\\s+(\\d{1,3})\\b(?!\\s*(?:min|sec|hour))`).exec(rest))) [weight, reps] = [Number(match[1]), Number(match[2])];
    else if ((match = /\b(\d{1,3}) reps?\b/.exec(rest))) { reps = Number(match[1]); weight = Number(at?.[1] || new RegExp(`\\b${W}\\s+$`).exec(rest.slice(0, match.index))?.[1] || 0); }
    else if ((match = new RegExp(`\\b${W}(?=\\s)`).exec(rest))) {
      const number = Number(match[1]);
      if (kind === 'w' || (id === 'back-squat' && number > 60) || /\d\s*(?:kgs?|kilos?|lbs?|pounds?)\b/.test(rest)) { weight = number; if (record || /\bhit\b/.test(rest)) reps = 1; } else reps = number;
    }
  }
  // Squats without a weight are bodyweight squats.
  if (id === 'back-squat' && !weight) [id, name] = ['squat', 'Bodyweight squat'];
  if (weight > 1500 || sets < 1 || sets > 12 || reps > (kind === 's' ? 3600 : 300)) return null;
  if (weight && !reps) return { id, name, ask: weight, askUnit: saidUnit };
  if (!(reps > 0) || (kind === 'w' && !weight)) return null;
  const setUnit = kind === 's' ? 'seconds' : 'reps';
  return { id, name, muscle, unit: setUnit, sets: Array.from({ length: sets }, () => ({ reps, weight: toKg(weight), unit: setUnit })) };
}

/** A card that saves those sets in today's training (one "Logged in chat" session per day). */
export function setsProposal(said, now, state) {
  const read = readSets(said);
  const links = [{ label: 'Open Workouts', href: 'workouts.html' }];
  if (read?.ask) return { kind: 'show', text: `Nice! How many reps at ${read.ask} ${read.askUnit}? Say it like “${/bench/.test(read.id) ? 'bench' : read.name.toLowerCase()} ${read.ask} for 5” and I’ll save the set.`, links };
  if (read?.howMany) { const what = /squat/.test(read.id) ? 'squats' : `${read.name.toLowerCase()}s`.replace(/ss$/, 's'); return { kind: 'show', text: `${read.howMany} sets of ${what}, nice! How many in each? Say it like “${read.howMany} sets of 10 ${what}” and I’ll save them.`, links }; }
  if (!read) {
    // "I did bench, squat and deadlift today": a few lifts and no numbers.
    const text = String(said || '').toLowerCase();
    const named = LIFTS.filter(([pattern]) => pattern.test(text)).length;
    if (named < 2 || /\d/.test(text) || ASKS.test(text) || NOT_DONE.test(text) || !/\b(?:did|hit|trained|finished|just)\b/.test(text)) return null;
    return { kind: 'show', text: 'Nice work! Tell me each one with its numbers, like “bench 135 for 5”, and I’ll save your sets. To count today as a workout, say “I worked out for 45 minutes”.', links };
  }
  const previous = bestSet(state.workoutSessions.flatMap(session => session.exercises || []).filter(item => item.id === read.id).flatMap(item => item.sets || []));
  const current = bestSet(read.sets);
  const record = current && previous && compareScores(current.score, previous.score) > 0;
  const what = `${read.sets.length > 1 ? `${read.sets.length} sets of ` : ''}${formatSet(read.sets[0])}`;
  const day = getDayKey(now);
  return {
    kind: 'sets', confirm: 'Save the set' + (read.sets.length > 1 ? 's' : ''), href: 'workouts.html#history',
    summary: `Save ${read.name}: ${what}, in today’s training.${record ? ` That beats your best (${describeBest(previous.set)}).` : !previous ? ' Your first one: it’s your record to beat.' : ''}`,
    apply() {
      const id = `session-chat-${day}`;
      let added = false;
      update(draft => {
        let session = draft.workoutSessions.find(item => item.id === id);
        if (!session) { session = { id, title: 'Logged in chat', date: day, startedAt: Date.now(), finishedAt: Date.now(), durationSeconds: 0, volume: 0, prs: [], exercises: [], source: 'meridian' }; draft.workoutSessions.unshift(session); added = true; }
        let exercise = session.exercises.find(item => item.id === read.id);
        if (!exercise) { exercise = { id: read.id, name: read.name, muscle: read.muscle, unit: read.unit, sets: [] }; session.exercises.push(exercise); }
        exercise.sets.push(...read.sets.map(set => ({ ...set })));
        session.volume = session.exercises.reduce((sum, item) => sum + item.sets.reduce((total, set) => total + set.reps * set.weight, 0), 0);
        if (record) session.prs = [...new Set([...(session.prs || []), `${read.name} (${describeBest(current.set)})`])];
        session.finishedAt = Date.now();
      });
      const count = read.sets.length;
      return {
        text: `Saved: ${read.name}, ${what}.${record ? ' New personal best! 🎉' : ''} It’s in your training history. To count today as a workout, say “I worked out for 30 minutes”.`,
        undo: () => update(draft => {
          const session = draft.workoutSessions.find(item => item.id === id);
          const exercise = session?.exercises.find(item => item.id === read.id);
          if (exercise) exercise.sets.splice(exercise.sets.length - count, count);
          if (session) session.exercises = session.exercises.filter(item => item.sets.length);
          if (session && (added || !session.exercises.length) && !session.exercises.length) draft.workoutSessions = draft.workoutSessions.filter(item => item.id !== id);
        })
      };
    }
  };
}
