// "Go easy on my knees / shoulders / lower back / wrists": exercises that usually load those joints
// are left out of suggested plans and the coach's picks. This is a simple name-based filter, not
// medical advice, so the page still says to check with a doctor or physio.
export const JOINTS = {
  knees: { label: 'Knees', pattern: /squat|lunge|jump|step-up|leg extension|pistol|burpee|box|skater|split|sprint|high knees|wall sit|leg press|sissy/i },
  shoulders: { label: 'Shoulders', pattern: /overhead|shoulder press|military|arnold|dip|handstand|upright row|snatch|push press|pike|behind|lateral raise|jerk/i },
  back: { label: 'Lower back', pattern: /deadlift|good morning|bent-over|swing|hyperextension|back extension|clean|superman|pull-through|barbell row|t-bar/i },
  wrists: { label: 'Wrists', pattern: /push-up|plank|burpee|mountain climber|bear crawl|handstand|front rack|wrist|clean|dip/i }
};

/** True when an exercise is fine for someone avoiding these joints. */
export function jointSafe(exercise, avoid = []) {
  const name = `${exercise?.name || ''} ${exercise?.id || ''}`;
  return !avoid.some(joint => JOINTS[joint]?.pattern.test(name));
}
