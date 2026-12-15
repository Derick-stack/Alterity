import { getState } from './store.js';

// Weights are always stored in kilograms; these helpers show and read them in the unit the person chose.
const LB_PER_KG = 2.20462;

export const weightUnit = () => (getState().workoutPrefs?.unit === 'lb' ? 'lb' : 'kg');

export function toDisplayWeight(kg) {
  const value = weightUnit() === 'lb' ? Number(kg) * LB_PER_KG : Number(kg);
  return Math.round((Number.isFinite(value) ? value : 0) * 2) / 2;
}

export function fromDisplayWeight(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return weightUnit() === 'lb' ? Math.round((number / LB_PER_KG) * 100) / 100 : number;
}

export function formatWeight(kg) {
  return `${toDisplayWeight(kg).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${weightUnit()}`;
}

export function formatVolume(kg) {
  const value = weightUnit() === 'lb' ? Number(kg) * LB_PER_KG : Number(kg);
  return `${Math.round(value).toLocaleString()} ${weightUnit()}`;
}

export function formatSet(set) {
  const amount = `${set.reps} ${set.unit === 'seconds' ? 'sec' : 'reps'}`;
  return Number(set.weight) > 0 ? `${formatWeight(set.weight)} × ${amount}` : `${amount} (bodyweight)`;
}

// A personal best: the heaviest weight × reps for loaded sets, otherwise the most reps
// (or longest hold) in one set, so bodyweight training counts too.
export function setScore(set) {
  return Number(set.weight) > 0 ? { kind: 'weighted', value: set.reps * set.weight } : { kind: set.unit === 'seconds' ? 'hold' : 'reps', value: set.reps };
}

export function bestSet(sets = []) {
  let best = null;
  for (const set of sets) {
    const score = setScore(set);
    if (!best || compareScores(score, best.score) > 0) best = { set, score };
  }
  return best;
}

export function compareScores(a, b) {
  // Any weighted set outranks a bodyweight one; within a kind, the higher value wins.
  const rank = kind => (kind === 'weighted' ? 1 : 0);
  if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
  return a.value - b.value;
}

export function describeBest(set) {
  if (Number(set.weight) > 0) return `${formatWeight(set.weight)} × ${set.reps}`;
  return set.unit === 'seconds' ? `${set.reps} sec hold` : `${set.reps} reps`;
}

export const EQUIPMENT_LABELS = { bodyweight: 'Bodyweight only', dumbbells: 'Dumbbells', gym: 'Full gym' };

export const WARM_UP = [
  'March or jog in place (30 seconds)',
  'Arm circles, forward and back (20 seconds)',
  'Hip hinges: hands on hips, push hips back (10 reps)',
  'Slow bodyweight squats to a comfortable depth (10 reps)',
  'Gentle torso twists (20 seconds)'
];

// Short, general form cues for common movement patterns, matched on the exercise id or name.
const CUES = [
  [/plank/, ['Elbows under shoulders', 'Squeeze glutes and brace your stomach', 'Keep a straight line from head to heels; don’t let hips sag']],
  [/push-?up/, ['Hands just wider than shoulders', 'Body in one straight line; brace your core', 'Lower with control until your chest is near the floor (knees down is fine)']],
  [/deadlift|rdl|hinge|good-morning/, ['Push your hips back, keep a soft bend in the knees', 'Keep your back flat and the weight close to your legs', 'Stand tall by squeezing your glutes, not leaning back']],
  [/squat/, ['Feet about shoulder-width, toes slightly out', 'Sit hips back and down; knees follow your toes', 'Chest up, heels down; stop at a depth that feels comfortable']],
  [/lunge|split-squat|step-up/, ['Take a long enough step that your front heel stays down', 'Lower straight down; front knee tracks over your toes', 'Keep your torso upright and core braced']],
  [/bridge|hip-thrust/, ['Feet flat, about hip-width apart', 'Press through your heels and squeeze glutes at the top', 'Don’t arch your lower back; ribs stay down']],
  [/row|pulldown|pull-up|chin-up/, ['Start by pulling your shoulders down and back', 'Lead with your elbows', 'Control the weight on the way back; no swinging']],
  [/press|bench|dip/, ['Wrists stacked over elbows', 'Keep shoulder blades set; don’t shrug', 'Lower under control and press without locking out hard']],
  [/curl/, ['Keep elbows by your sides', 'Lift without swinging your body', 'Lower slowly']],
  [/jumping-jack|burpee|mountain|high-knee|skater|jump/, ['Land softly through the balls of your feet', 'Keep a pace you can sustain with good form', 'Step instead of jumping if you need low impact']]
];

export function formCues(exercise) {
  const key = `${exercise?.id || ''} ${exercise?.name || ''}`.toLowerCase();
  const match = CUES.find(([pattern]) => pattern.test(key));
  return match ? match[1] : [];
}
