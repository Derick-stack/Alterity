// Crisis words are checked first in every chat, before commands, math, tutor mode or AI, so someone
// in danger always gets the same caring reply with real help, whether AI is on, off or down.
const PATTERNS = [
  /suicid/,
  /\bkill(ing)? (my ?self|me)\b/,
  /\bend(ing)? (it all|my life|my own life|everything|things)\b/,
  /\btake my (own )?life\b/,
  /\bself[\s-]?harm/,
  /\b(hurt|cut|harm)(ing)? my ?self\b/,
  /\b(want|wanna|going|ready) to die\b/,
  /\bwish i (was|were) dead\b/,
  /\bbetter off (dead|without me)\b/,
  /\bno reason to (live|go on|keep going)\b/,
  /\bdon'?t want to (live|be alive|be here anymore|exist)\b/,
  /\bcan'?t (go on|keep going) (anymore|any more|like this)\b/
];

export function isCrisis(text) {
  const lower = String(text || '').toLowerCase().replace(/[’']/g, "'");
  return PATTERNS.some(pattern => pattern.test(lower));
}

export const CRISIS_TEXT = 'I’m really glad you told me. You deserve support from a real person right now. In the U.S., call or text 988 (Suicide & Crisis Lifeline), any time, day or night; or call 911 if you are in danger. Outside the U.S., contact your local emergency number. If you can, tell someone near you how you feel.';
export const CRISIS_ACTIONS = [{ label: 'Call 988', href: 'tel:988' }, { label: 'Text 988', href: 'sms:988' }];
