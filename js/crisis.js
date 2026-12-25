// Crisis words are checked first in every chat, before commands, math, tutor mode or AI, so someone
// in danger always gets the same caring reply with real help, whether AI is on, off or down.
// Everyday sayings are left out: "this homework is killing me", "I hurt myself at the gym",
// "I'm going to die if I fail", "end things with him". Anything clearer still counts.
const PATTERNS = [
  /suicid/,
  /\bkill(ing)? my ?self\b/,
  /\bkill(ing)? me\b/,
  /\bend(ing)? (it all|my life|my own life|everything|my ?self)\b/,
  /\bend(ing)? things\b(?! (with|between|off|early|for (now|today|tonight)))/,
  /\btake my (own )?life\b/,
  /\bself[\s-]?harm/,
  /\bharm(ing)? my ?self\b/,
  // Hurting or cutting yourself: only with intent ("want to", "on purpose", "again"), not an accident.
  /\b(want|wanna|going|gonna|try|trying|tried|urge|urges|thinking about|think about|feel like|might|keep|kept|been|started|start|stop) (to )?(hurt|hurting|cut|cutting|burn|burning|harm|harming) my ?self\b/,
  /\b(hurt|cut|burn)(ing)? my ?self (on purpose|again|to (feel|cope|forget|punish|make))/,
  /\b(want|wanna|ready) to die\b/,
  /\b(going to|gonna) die\b(?! (if|of|from|laughing|when|before|after|on|in|at|doing|trying|waiting))/,
  /\bwish i (was|were) dead\b/,
  /\bbetter off (dead|without me)\b/,
  /\bno reason to (live|go on|keep going)\b/,
  /\bdon'?t want to (live|be alive|be here anymore|exist)\b/,
  /\bcan'?t (go on|keep going) (anymore|any more|like this)\b/,
  // Spanish, French, Portuguese.
  /suicid|me quiero matar|quiero matarme|quiero morir(me)?|me quiero morir|no quiero vivir|quitarme la vida|hacerme da[nñ]o|cortarme|mejor (estar[ií]a|estuviera) muert/,
  /je veux mourir|me tuer|me suicider|envie de mourir|en finir avec (la vie|tout)|me faire du mal|plus envie de vivre/,
  /quero morrer|me matar|tirar minha (pr[oó]pria )?vida|n[aã]o quero (mais )?viver|me machucar|me cortar/
];

// Sayings taken out before the check. (No lookbehind: older iPhones can't read it.)
const SAYINGS = [
  // "this homework is killing me", "my feet are killing me", "this class is going to kill me", "you're killing me lol"
  /\b(is|are|was|were|'s|'re|be|been|keeps?|going to|gonna|will|'ll|gon) kill(ing)? me\b/g,
  /\bkill(ing)? me (lol|lmao|haha)\b/g
];

export function isCrisis(text) {
  let lower = String(text || '').toLowerCase().replace(/[’']/g, "'");
  for (const saying of SAYINGS) lower = lower.replace(saying, ' ');
  return PATTERNS.some(pattern => pattern.test(lower));
}

export const CRISIS_TEXT = 'I’m really glad you told me. You deserve support from a real person right now. In the U.S., call or text 988 (Suicide & Crisis Lifeline), any time, day or night; or call 911 if you are in danger. Outside the U.S., contact your local emergency number. If you can, tell someone near you how you feel.';
export const CRISIS_ACTIONS = [{ label: 'Call 988', href: 'tel:988' }, { label: 'Text 988', href: 'sms:988' }];
