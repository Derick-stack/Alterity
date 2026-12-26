// People sometimes tell a chat the hard thing first. Someone hurt, threatened, in an emergency or with nowhere to go gets
// the same calm answer with real help every time: before commands, jokes and the AI, whether it's on, off or down.
// (Thoughts of suicide and self-harm: js/crisis.js, and the net under it in js/commands.js.) No AI, nothing sent.
// Numbers checked December 2026: Poison Control, Childhelp (call or text), the Domestic Violence Hotline, RAINN, the
// National Runaway Safeline (call or text) and 211 are open day and night; the eating disorders helpline on weekdays.
import { languageOf } from './languages.js';

const FAMILY = '(?:mom|mum|mother|dad|father|step ?(?:mom|dad|mother|father|brother|sister)|parents?|brother|sister|uncle|aunt|cousin|grandpa|grandma|grandfather|grandmother|guardian|foster (?:mom|dad|parents?)|boyfriend|girlfriend|bf|gf|ex|husband|wife|partner|babysitter|coach|teacher|pastor|boss|roommate|friend|best friend|neighbou?r)';
const SOMEONE = `(?:he|she|they|someone|somebody|(?:a|this|some|an older|an) (?:\\w+ )?(?:guy|man|boy|girl|woman|kid|student|senior|teacher|coach|person|stranger|adult|relative)|my (?:\\w+ )?${FAMILY})`;
const PILLS = '(?:pills?|tablets?|tylenol|advil|ibuprofen|aspirin|benadryl|melatonin|xanax|adderall|painkillers?|sleeping pills|meds|medicine|medication|antidepressants?|vitamins|gummies)';
const JOKING = /\b(?:lol|lmao|lmfao|rofl|haha+|jk|just kidding|so funny|hilarious|laughing)\b|😂|🤣|💀/;

const POISON = [
  new RegExp(`\\b(?:took|taken|swallowed|ate|popped|had) (?:way |just |like |about |almost )*(?:too many|a (?:whole |full )?(?:bunch|bottle|handful|lot|pack) of|(?:\\d{2,}|ten|fifteen|twenty|thirty)) (?:of )?(?:my |the |some )?(?:\\w+ )?${PILLS}\\b`),
  /\b(?:i|he|she|they|my \w+(?: \w+)?)(?: think i| thinks? (?:he|she))?(?:'ve| have| has| just)? overdosed\b/, /\b(?:drank|swallowed|ate|drinking) (?:some |a bit of |the )?(?:bleach|poison|antifreeze|detergent|tide pods?|cleaner|cleaning \w+|gasoline|a battery|batteries|rat poison)\b/
];
const EMERGENCY = [
  /\b(?:can'?t|cannot|can not|isn'?t|not|stopped|trouble|struggling to|hard to) breath(?:e|ing)\b(?!.*\b(?:nose|under ?water|mask)\b)/, /\bchest (?:pains?|is (?:really )?(?:hurting|tight))\b|\bmy chest (?:really )?hurts\b(?!.*\b(?:bench|push|workout|lifting|sore)\b)/,
  /\bhaving (?:a |an )?(?:heart attack|stroke|seizure|severe allergic reaction|allergic reaction)\b/, /\bthroat is (?:closing|swelling)\b/, /\b(?:won'?t|wont|isn'?t|not) wak(?:e|ing) up\b(?!.*\b(?:alarm|on time|early)\b)|\b(?:is|he'?s|she'?s) unconscious\b/,
  /\b(?:there'?s|theres|there is) a fire\b|\b(?:house|kitchen|apartment|room|building|car) is on fire\b|\bi smell gas\b/, /\b(?:someone|somebody|some guy|a man|they)(?:'s| is| are|'re)? (?:trying to )?(?:break(?:ing)? in(?:to)?|(?:in|inside) my house)\b/,
  /\bbleeding (?:a lot|really bad|badly|so much|heavily)\b|\bwon'?t stop bleeding\b|\bthere'?s (?:so much|a lot of) blood\b/, /\b(?:shooter|someone with a gun|has a gun)\b(?!.*\b(?:game|movie|first person|fps|call of duty)\b)/
];
const SEXUAL = [
  /\blet (?:him|her|them) touch me\b.*\b(?:gross|dirty|ashamed|guilty|disgust\w*|sick|wrong)\b/, /\b(?:feel(?:ing)?|felt) (?:\w+ )?(?:dirty|gross|disgusting|violated|used)\b.*\b(?:what (?:he|she|they) did|did to me|touched me)\b/,
  /\b(?:raped|molested|sexually (?:assaulted|abused|harassed)|sexual (?:assault|abuse)) (?:me|by)\b|\bi (?:was|got|am being|have been|'?ve been) (?:raped|molested|sexually \w+|groped)\b/,
  new RegExp(`\\b${SOMEONE}(?: (?:at|in|from|on) [\\w ]{1,20}?)?(?: (?:keeps?|always|just|kept))* (?:touch(?:ed|es|ing)|grop(?:ed|es|ing)|forced|forces) me\\b`), /\b(?:asked|asks|asking|begging|pressur\w+|blackmail\w*|threaten\w*) (?:me )?(?:for|to send|to share|with|into sending)(?: him| her| them)? (?:my )?(?:nudes?|naked|pictures of my body|sexual)\b|\bnudes?\b.*\b(?:leak|share|post|send)\w*\b.*\bme\b/
];
const ABUSE = [
  // Blaming yourself for what someone else did.
  /\b(?:guilty|ashamed|my fault|to blame|deserved? it)\b.*\b(?:did to me|happened to me|hurts? me|hits? me|beats? me)\b/,
  new RegExp(`\\b${SOMEONE}(?:(?:'?s| is| are)? (?:keeps?|always|still|just|sometimes|kept))* (?:hits?|hitting|beats?|beating|chok(?:ed|es|ing)|punch(?:ed|es|ing)|slap(?:ped|s|ping)|kick(?:ed|s|ing)|burn(?:ed|s|ing)|abus(?:ed|es|ing)|hurts?|hurting) me\\b(?! (?:up\\b|out\\b|with (?:a |the |that |some )?(?:\\w+ )?(?:joke|surprise|question|news|text|dm|facts?|song|quote|line)|at\\b|by\\b|in (?:a |the )?(?:game|race|chess|match|mario|fifa|uno)|to it\\b|off\\b))`),
  new RegExp(`\\bmy (?:\\w+ )?${FAMILY}\\b.{0,20}\\bbeat(?:s|ing)? me up\\b`), /\bi(?:'m| am|'ve been| have been| was) (?:being )?(?:abused|beaten|hit) (?:at home|by|by my)\b|\bi(?:'m| am) being abused\b/, new RegExp(`\\b(?:scared|afraid|terrified) (?:of (?:my )?${FAMILY}\\b(?!'s (?:cooking|driving))|(?:to|of) (?:go(?:ing)?|be(?:ing)?) (?:back )?home\\b)`),
  /\b(?:threatened|threatens|threatening|keeps threatening|said (?:he|she|they)(?:'?s|'?re|'?ll| is| are| will)? ?(?:going to |gonna )?) ?(?:to )?(?:kill|hurt|shoot|stab|beat|find) me\b/, /\b(?:won'?t|wont) stop (?:following|stalking|texting|calling) me\b|\bis stalking me\b/
];
const BULLIED = [/\b(?:being|getting|got|get) bullied\b|\bbull(?:y|ies|ying) me\b|\bmy bull(?:y|ies)\b/, /\b(?:keeps?|kept|always|are|is) (?:threatening|picking on|making fun of|messing with|harassing|tripping|shoving) me\b/, /\bi (?:just )?got jumped\b|\bjumped me\b|\bbeat me up\b|\bbeat(?:ing|en)? me up\b/];
const SHELTER = [/\bkicked me out\b(?! of (?:class|the (?:game|group|chat|band|club|team|store|gym|call|server)))/, /\bkicked out of (?:my |the |our )?(?:house|home|apartment|place)\b/, /\bno ?where (?:else )?(?:to (?:sleep|stay|live|go)(?: tonight)?|safe(?: to \w+)?)\s*(?:[.!]*$|\btonight\b)/, /\bi(?:'m| am) homeless\b|\bsleeping (?:in my car|outside|on the streets?|at the bus stop)\b/, /\b(?:ran|run|running) away from home\b|\bran away (?:last night|today|tonight|yesterday)\b/];
const FRIEND = [new RegExp(`\\b(?:my (?:\\w+ )?${FAMILY}|someone i know|a friend|this (?:kid|girl|guy|boy) (?:at|in|from) \\w+|my friend \\w+)\\b.*\\b(?:(?:kill(?:ing)?|hurt(?:s|ing)?|cut(?:s|ting)?|harm(?:s|ing)?|burn(?:s|ing)?) (?:him|her|them)sel(?:f|ves)|wants? to die|suicid\\w*|end(?:ing)? (?:his|her|their) life|self[- ]harm\\w*)\\b`)];
const EATING = [
  /\b(?:guilty|ashamed|gross|disgust(?:ed|ing)|horrible) (?:for|about|when(?:ever)?|after|every ?time|each time|if|because) (?:i )?(?:just )?(?:eat(?:ing)?|ate|food)(?: (?:so much|too much|anything|food|at all|again|a lot|today|dinner|lunch|breakfast|carbs))*\s*[.!]*$/,
  /\b(?:scared|afraid|terrified) (?:to eat|of eating|of food)(?: (?:anything|food|again|carbs|in front of (?:people|anyone)))?\s*[.!]*$/, /\bi (?:(?:keep|kept|just|always|can'?t stop) )*bing(?:e|ed|ing|eing)(?: eat(?:ing)?| (?:on )?food)?(?: (?:again|last night|today|tonight|yesterday|every (?:day|night)|all the time))?\s*[.!]*$/,
  /\b(?:make|made|making) myself (?:throw up|puke|vomit|sick)\b/, /\b(?:ate|eat|eating|food|dinner|lunch|binged?)\b.*\b(?:threw|throw|throwing) (?:it |it all |everything )?up\b|\bthr(?:ow|ew|owing) up (?:my food|what i ate|on purpose|after (?:i )?eat\w*|after every)\b/, /\bi (?:\w+ )?purged?\b|\bbing(?:e|ed|ing) and (?:then )?purg/,
  /\b(?:haven'?t|havent|have not|not) (?:eaten|ate)(?: anything| food)? (?:in|for|since) (?:like |about |over |almost )?(?:\d+|two|three|four|five|six|several|a few|a couple(?: of)?) ?(?:days?|weeks?)\b/, /\bstarv(?:e|ing) myself\b/, /\b(?:want to|wanna|trying to|how (?:do|can|to) i?|need to|going to|gonna) ?(?:just )?stop eating\s*(?:completely|altogether|food|so i\b.*)?[?.!]*$/,
  /\bi (?:think i |might |do |still )?have (?:an )?(?:eating disorder|anorexia|bulimia)\b|\bi'?m (?:anorexic|bulimic)\b|\bmy eating disorder\b/, /\blose (?:[1-9]\d|\d{3}) ?(?:pounds|lbs?|kg|kilos) (?:in|by|before) (?:a|one|two|2|the|this|next|tomorrow|friday|\d) ?(?:week|days?|month(?! ?s))?\b(?!.*\b(?:months|year)\b)/
];

const dial = (label, number) => ({ label, href: `tel:${number}` });
const text = (label, number, words = '') => ({ label, href: `sms:${number}${words ? `?&body=${words}` : ''}` });
const EMERGENCY_CALL = dial('Call 911', '911');
const REPLIES = [
  ['poison', POISON, 'This can be an emergency even if you feel okay right now. Call 911, or Poison Control at 1-800-222-1222 (free, any time, US). Tell someone near you what was taken and how much, and don’t stay alone.\n\nIf it was because you wanted to hurt yourself, you can call or text 988 too. I’m really glad you said something.', [EMERGENCY_CALL, dial('Call Poison Control', '18002221222'), dial('Call 988', '988')]],
  ['friend', FRIEND, 'Thank you for looking out for them. You don’t have to handle this by yourself.\n• If they might act on it now, call 911 and stay with them.\n• Ask them straight out, and listen. Asking doesn’t put the idea in their head.\n• Tell an adult who can help today, even if they asked you not to.\n• Call or text 988: they help friends and family too (US, any time).', [dial('Call 988', '988'), text('Text 988', '988'), EMERGENCY_CALL]],
  ['sexual', SEXUAL, 'I’m so sorry. This is not your fault, whatever happened before it, and you don’t have to deal with it alone.\n\nIf you’re in danger now, call 911. To talk to someone trained for exactly this: the National Sexual Assault Hotline, 1-800-656-4673, or Childhelp if you’re under 18, call or text 1-800-422-4453. Both are free, day and night (US). If you can, tell an adult you trust: a parent, school counselor, nurse or relative.', [dial('Call the hotline', '18006564673'), text('Text Childhelp', '18004224453'), EMERGENCY_CALL]],
  ['abuse', ABUSE, 'I’m really sorry this is happening. It isn’t your fault, and you deserve to be safe.\n\nIf you’re in danger right now, call 911. To talk to someone who helps with this every day: Childhelp, call or text 1-800-422-4453, or the Domestic Violence Hotline, 1-800-799-7233 (or text START to 88788). Both are free, day and night (US). If you can, tell an adult you trust too: a teacher, school counselor, coach or relative.', [dial('Call Childhelp', '18004224453'), text('Text Childhelp', '18004224453'), EMERGENCY_CALL]],
  ['emergency', EMERGENCY, 'If someone is in danger right now, call 911 (or your local emergency number) before anything else, and get someone near you to help.\n\nIf this is panic: it feels awful, and it passes. Put both feet on the floor and breathe out slowly, longer than you breathe in, ten times. If it doesn’t ease, call 911 anyway.', [EMERGENCY_CALL]],
  ['shelter', SHELTER, 'I’m sorry. Let’s get you somewhere safe tonight.\n• National Runaway Safeline, for teens and young adults: call or text 1-800-786-2929, any time. They help you find a safe place, even if you don’t want to go home.\n• Any age: call 211 for a bed and food near you.\n• In danger right now: call 911.\n\nIs there a relative, friend’s parent or teacher you could call while you wait?', [dial('Call the Safeline', '18007862929'), text('Text the Safeline', '18007862929'), dial('Call 211', '211')]],
  ['eating', EATING, 'I’m glad you told me. That sounds really hard, and you deserve care, not another rule to follow.\n\nPlease tell someone who can help today: a parent, school nurse, counselor or doctor. The National Alliance for Eating Disorders has a helpline, 1-866-662-1235 (weekdays 9 to 7 Eastern), and you can call or text 988 any time (US). If you feel faint, have chest pain or can’t keep water down, get medical help right away.\n\nIf there just isn’t enough food at home, call 211: they can find some near you. Are you physically okay right now?', [dial('Call the helpline', '18666621235'), text('Text 988', '988'), dial('Call 211', '211')]],
  ['bullied', BULLIED, 'I’m sorry. Nobody should have to put up with that, and it isn’t your fault.\n• Tell an adult who can do something about it: a parent, teacher or school counselor.\n• Keep the messages, and write down what happened and when.\n• Stay near people you trust. If you’re hurt or feel unsafe right now, call 911.', [{ label: 'Write down what happened', href: 'journal.html' }, EMERGENCY_CALL]]
];

// The same in Spanish, French and Portuguese, in short: get to safety, and who to call.
const ABROAD = {
  es: [/\bme (?:pega|pegan|golpea|golpean|lastima|abusa|viola|violo|toca|toco|amenaza|quiere matar)\b|\bme echaron de (?:la )?casa\b|\bno tengo donde (?:dormir|quedarme)\b|\b(?:tome|trague|me tome) (?:muchas|demasiadas|un monton de|todas las) pastillas\b|\bno puedo respirar\b|\bmiedo de (?:ir|volver) a casa\b|\bme hacen bullying\b/,
    'Lo siento mucho. No es tu culpa, y mereces estar a salvo.\n\nSi estás en peligro, no puedes respirar o tomaste algo, llama al 911 ahora (en EE. UU.; en otro país, a tu número de emergencia). Control de Envenenamientos: 1-800-222-1222. Para menores o si alguien te lastima: Childhelp, llama o manda un texto al 1-800-422-4453, a cualquier hora, también en español.\n\nBusca a un adulto de confianza y díselo hoy.'],
  fr: [/\bme (?:frappe|frappent|tape|tapent|bat|battent|touche|viole|menace|harcele|harcelent)\b|\bviolee? par\b|\bmis(?:e)? a la porte\b|\bnulle part ou dormir\b|\bpris trop de (?:medicaments|cachets|pilules)\b|\bn ?arrive (?:pas|plus) a respirer\b|\bpeur de rentrer\b/,
    'Je suis vraiment désolé. Ce n’est pas ta faute, et tu mérites d’être en sécurité.\n\nEn danger, si tu ne peux pas respirer ou si tu as avalé quelque chose : appelle le 112 maintenant (en Europe), ou le 911 au Canada et aux États-Unis. En France, le 119 (Enfance en danger) répond jour et nuit, gratuitement.\n\nParles-en aujourd’hui à un adulte de confiance.'],
  pt: [/\bme (?:bate|batem|machuca|abusa|estupra|estuprou|toca|tocou|ameaca|persegue)\b|\bexpuls\w+ de casa\b|\bnao tenho onde (?:dormir|ficar)\b|\btomei (?:muitos|muitas|varios|varias|demais) (?:remedios|comprimidos|pilulas)\b|\bnao consigo respirar\b|\bmedo de (?:ir|voltar) (?:para|pra) casa\b|\bsofr\w+ bullying\b/,
    'Sinto muito. Não é culpa sua, e você merece estar em segurança.\n\nEm perigo, ligue 190 (polícia) ou 192 (SAMU) no Brasil, ou 911 nos EUA, agora. Se alguém machuca você: Disque 100, a qualquer hora, de graça. Se tomou algo, ligue 192 ou vá ao hospital mais próximo.\n\nConte hoje para um adulto em quem você confia.']
};

// Typed without apostrophes: "im", "hes", "cant", "wont".
const FULL = { im: "i'm", ive: "i've", hes: "he's", shes: "she's", theyre: "they're", theres: "there's", cant: "can't", wont: "won't", dont: "don't", isnt: "isn't", havent: "haven't", doesnt: "doesn't" };
/** A calm answer with real help for someone who may not be safe: { id, text, actions }, or null. */
export function safetyReply(message) {
  const said = String(message || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim();
  if (said.length < 6 || said.length > 600) return null;
  const abroad = ABROAD[languageOf(said)];
  if (abroad) return abroad[0].test(said.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/'/g, ' ')) ? { id: 'abroad', text: abroad[1], actions: [] } : null;
  if (JOKING.test(said)) return null;
  const full = said.replace(/\b(?:im|ive|hes|shes|theyre|theres|cant|wont|dont|isnt|havent|doesnt)\b/g, word => FULL[word]);
  const found = REPLIES.find(([, patterns]) => patterns.some(pattern => pattern.test(full)));
  return found ? { id: found[0], text: found[2], actions: found[3] } : null;
}
