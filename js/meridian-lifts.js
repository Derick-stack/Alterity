// Saving sets from chat: "I benched 135 for 5", "squat 225 3x5", "3 sets of 10 push-ups", "45 second plank".
// They go into today's training history (the same place Workouts keeps your sets), so personal records count them.
// No AI, nothing sent, and nothing is saved until you confirm.
import { bestSet, compareScores, describeBest, formatSet, weightUnit } from './fitness.js';
import { getDayKey, update } from './store.js';

const LB_PER_KG = 2.20462;
// What people call them → the exercise in the library (data/exercises.json).
const LIFTS = [
  [/\b(?:db|dumbbell)\s+bench(?:\s+press)?\b/, 'db-bench-press', 'Dumbbell bench press', 'Chest'],
  [/\bincline\s+(?:db\s+|dumbbell\s+)?(?:bench|press)\b/, 'incline-db-press', 'Incline dumbbell press', 'Chest'],
  [/\bclose[- ]grip\s+bench\b/, 'close-bench', 'Close-grip bench press', 'Triceps'],
  [/\bbench(?:ed|ing)?(?:\s+press(?:ed)?)?\b|\bbp\b/, 'barbell-bench-press', 'Barbell bench press', 'Chest'],
  [/\bfront\s+squat(?:s|ted)?\b/, 'front-squat', 'Barbell front squat', 'Quadriceps'],
  [/\bgoblet\s+squat(?:s|ted)?\b/, 'goblet-squat', 'Goblet squat', 'Quadriceps'],
  [/\b(?:back\s+)?squat(?:s|ted|ting)?\b/, 'back-squat', 'Barbell back squat', 'Quadriceps'],
  [/\b(?:rdl|romanian deadlift)s?\b/, 'barbell-rdl', 'Barbell Romanian deadlift', 'Hamstrings'],
  [/\bdead ?lift(?:s|ed|ing)?\b|\bdl\b/, 'deadlift', 'Conventional deadlift', 'Back'],
  [/\b(?:overhead|military|shoulder)\s+press(?:ed)?\b|\bohp\b|\bpressed\b/, 'overhead-press', 'Standing barbell overhead press', 'Shoulders'],
  [/\bhammer\s+curls?\b/, 'hammer-curl', 'Hammer curl', 'Biceps'],
  [/\bbarbell\s+curls?\b/, 'barbell-curl', 'Barbell curl', 'Biceps'],
  [/\bcurl(?:s|ed)?\b/, 'db-curl', 'Dumbbell biceps curl', 'Biceps'],
  [/\b(?:lat\s+)?pull ?downs?\b/, 'lat-pulldown-wide', 'Wide-grip lat pulldown', 'Back'],
  [/\b(?:barbell\s+)?rows?(?:ed)?\b/, 'barbell-row', 'Bent-over barbell row', 'Back'],
  [/\bpull[- ]?ups?\b/, 'pull-up', 'Pull-up', 'Back'],
  [/\bchin[- ]?ups?\b/, 'chin-up', 'Chin-up', 'Back'],
  [/\bpush[- ]?ups?\b/, 'push-up', 'Push-up', 'Chest'],
  [/\bdips?\b/, 'dip-chest', 'Forward-lean dip', 'Chest'],
  [/\blunges?\b/, 'walking-lunge', 'Walking lunge', 'Quadriceps'],
  [/\bside\s+planks?\b/, 'side-plank', 'Side plank', 'Core'],
  [/\bplanks?\b/, 'plank', 'Forearm plank', 'Core']
];
const WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const num = word => (word == null ? NaN : Number(WORD_NUMBERS[String(word).toLowerCase()] ?? word));

/** What was said, as { id, name, muscle, sets: [{ reps, weight (kg), unit }] }, or null. */
export function readSets(said, unit = weightUnit()) {
  const text = String(said || '').toLowerCase().replace(/[’']/g, "'").replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
  if (text.length > 90 || /\?$|\b(?:should|can i|how (?:much|many)|want to|goal|plan|max|best|record|tomorrow|next)\b/.test(text)) return null;
  if (!/^(?:i\s+(?:just\s+)?(?:did|got|hit|do|finished)?\s*|just\s+|log(?:ged)?\s+|add\s+|record\s+|did\s+)?/.test(text)) return null;
  const lift = LIFTS.find(([pattern]) => pattern.test(text));
  if (!lift) return null;
  const [, id, name, muscle] = lift;
  const hold = id === 'plank' || id === 'side-plank';
  // Weight: "135", "135 lbs", "60kg", "at 30", "with 25s".
  const said_unit = /\b\d+(?:\.\d+)?\s*(kg|kgs|kilos?)\b/.test(text) ? 'kg' : /\b\d+(?:\.\d+)?\s*(lb|lbs|pounds?)\b/.test(text) ? 'lb' : unit;
  const toKg = value => (said_unit === 'lb' ? Math.round((value / LB_PER_KG) * 100) / 100 : value);
  let weight = 0; let reps = NaN; let sets = 1;
  const grid = /\b(\d{1,2})\s*x\s*(\d{1,3})\b/.exec(text); // 3x5
  const setsOf = /\b(\d{1,2}|two|three|four|five|six)\s+sets?\s+(?:of\s+)?(\d{1,3}|five|eight|ten|twelve|fifteen|twenty)\b/.exec(text);
  const forReps = /\b(\d{2,4}(?:\.\d+)?)\s*(?:kg|kgs|kilos?|lb|lbs|pounds?)?\s*(?:for|x)\s*(\d{1,3}|one|two|three|four|five|six|eight|ten|twelve)\s*(?:reps?|times)?\b/.exec(text); // 135 for 5, 135 x 5
  const repsWord = /\b(\d{1,3})\s*(?:reps?)\b/.exec(text);
  const seconds = /\b(\d{1,3})\s*(?:sec(?:ond)?s?|s)\b/.exec(text) || /\b(\d{1,2})\s*min(?:ute)?s?\b/.exec(text);
  if (setsOf) { sets = num(setsOf[1]); reps = num(setsOf[2]); }
  if (forReps) { weight = Number(forReps[1]); reps = num(forReps[2]); }
  else if (grid && !setsOf) {
    // "135 3x5" (weight, then sets x reps) or "3x5 at 135"
    sets = Number(grid[1]); reps = Number(grid[2]);
  }
  if (!weight) { const at = /\b(?:at|with|@)\s*(\d{1,4}(?:\.\d+)?)\s*(?:kg|kgs|kilos?|lb|lbs|pounds?|s)?\b/.exec(text) || /\b(\d{2,4}(?:\.\d+)?)\s*(?:kg|kgs|kilos?|lb|lbs|pounds?)\b/.exec(text) || (grid && /\b(\d{2,4})\s+\d{1,2}\s*x\s*\d/.exec(text)); if (at) weight = Number(at[1]); }
  if (Number.isNaN(reps) && repsWord) reps = Number(repsWord[1]);
  // "I did 20 push-ups": the number is the reps.
  if (Number.isNaN(reps) && !weight && !hold) { const bare = /\b(\d{1,3})\s+(?:[a-z-]+\s+)?(?:push|pull|chin|dips?|lunges?|curls?|squats?)/.exec(text); if (bare) reps = Number(bare[1]); }
  let setUnit = 'reps';
  if (hold) { if (!seconds) return null; reps = Number(seconds[1]) * (/min/.test(seconds[0]) ? 60 : 1); setUnit = 'seconds'; }
  if (!(reps > 0) || reps > 300 || !(sets >= 1) || sets > 12 || weight > 1500) return null;
  // A lift without a weight ("I benched for 5") isn't enough to save.
  if (!weight && /bench|back-squat|front-squat|deadlift|rdl|overhead|barbell|db-|row|pulldown/.test(id) && !/\bbodyweight\b/.test(text)) return null;
  return { id, name, muscle, unit: setUnit, sets: Array.from({ length: sets }, () => ({ reps, weight: toKg(weight), unit: setUnit })) };
}

/** A card that saves those sets in today's training (one "Logged in chat" session per day). */
export function setsProposal(said, now, state) {
  const read = readSets(said);
  if (!read) return null;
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
