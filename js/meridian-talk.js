// More of the plain things people ask Meridian, answered on this device: "what's on my to do list", "what's my
// streak", "show me my notes", "what should I do today", "thanks", and what you say to a card ("confirm", "nvm",
// "wrong day"). No AI, nothing sent.
import { addDays, dateKey, occursOn } from './calendar-utils.js';
import { checkTask, clock, findTask } from './commands.js';
import { AREA_INFO, isDone } from './daily-three.js';
import { isScheduled } from './habit-utils.js';
import { getDayKey } from './store.js';
import { streakInfo } from './streak.js';
import { hoursText, logSleep, readHours, sleepWeek } from './sleep.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const to = (label, href) => ({ label, href });
const listOf = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);

/* ---------- What you say about a card ---------- */
// A card ("Add “Dentist” to your calendar…") is answered with its buttons or in words, and people say yes and no in a
// hundred ways: "yess", "ok nvm", "no wait add it", "confrim". A message made only of the words below is about the card;
// the last yes or no in it decides.
const IT = '(?:(?:the |my |this |that )?(?:event|reminder|card|change|goal|habit|button|appointment|plan|session|thing|one)|it|that|this|them|those|these|both|all)(?: all| of (?:it|them|those))?';
const LISTS = '(?:my |the )?(?:calendar|schedule|planner|week|goals?|habits?|reminders?|to-?do list|list|notes)';
const plainWords = text => String(text || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, '').replace(/[“”"«».,!;:…~*()¡¿?]+/g, ' ').replace(/(\p{Extended_Pictographic})/gu, ' $1 ').replace(/\s+/g, ' ').trim();

const YES = `yes (?:sir|ma'?am)|y(?:e+s+(?:i+r+)?|e+a+h*|e+h+|e+p+|u+p+|a+h*|a+s+|h|e|s|se)?|sure(?: thing)?|for sure|fs|of course|ofc|def(?:initely)?|absolutely|totally|exactly|correct|right|indeed|m+h+m+|uh[ -]?huh|i do|(?:that|it)'?s (?:right|correct)|s[ií]|oui|sim|claro|dale|vale|d'accord|pode ser|👍|✅|☑|✔|👌|💯|🙌|🆗`;
const FINE = `(?:o+k+)+(?:a+y+|ie|i|ey)?(?: ?do(?:key|kie))?|k+|al+right+y?|a+ight|cool+|great|perfect|awesome|amazing|nice+|(?:very |so )?good(?: to go)?|fine|bet+|sweet|(?:i )?(?:love|like) it|(?:it |that |this )?(?:looks|sounds|seems) (?:good|great|right|perfect|fine|correct|nice|awesome|cool|ok(?:ay)?)(?: (?:to|for) me)?|(?:it |that |this )?works(?: for me)?|lgtm|(?:that|it)'?ll (?:work|do)|(?:that|it)'?s (?:good|fine|great|perfect|ok(?:ay)?|cool|awesome|nice)(?: (?:with|by|for) me)?|(?:that|it)(?:'?d| would) be (?:great|good|nice|perfect|awesome)|(?:please|pls|plz|por favor|svp|s'il (?:te|vous) pla[iî]t)(?: do)?|i (?:guess|think|suppose)(?: so)?|why not|(?:i'?m )?ready|roger|100 ?%?`;
const NO = `no (?:thank you|thanks?|thx|ty|need)|(?:no+)+(?:pe*)?|n|nah+|naw+|nuh[ -]?uh|never ?mind(?: (?:it|that|then))?|nvm+|forget (?:it|that|about (?:it|that))|stop(?: it)?|i'?m (?:good|ok(?:ay)?|fine|all set)|(?:i )?changed? my mind|non(?: merci)?|n[ãa]o|not (?:that|this|it)|👎|❌|🚫|✖|🙅`;
const DONT = `(?:do not|don'?t|dnt)(?: (?:add|set|do|save|book|schedule|put|confirm|make|log|move|delete|remove|change|send|bother|worry))?(?: ${IT})?(?: (?:to|on|in|from|off) ${LISTS}| (?:in|on))?|i (?:do not|don'?t) want(?: (?:it|that|this|to))?|(?:reject|decline|discard|dismiss|abort)(?:ed)?(?: ${IT})?`;
const REMOVE = `clear (?:it|that|this)|(?:remove|delete|erase|scratch|scrap|drop|skip|trash|toss|ditch)(?: ${IT})?(?: (?:from|off) ${LISTS})?|(?:take|get) ${IT} (?:off|out)(?:(?: of)? ${LISTS})?|get rid of ${IT}`;
const CANCEL = '(?:cancel|cancle|cancell|cansel|cacnel|cancal|canel)(?:l?ed)?';
const WAIT = `wait+|hold (?:on|up)|hang on|(?:just )?(?:one|1|a) (?:sec(?:ond)?|min(?:ute)?|moment)|maybe(?: later)?|later|not (?:now|yet|sure)|idk|i don'?t know|dunno|let me (?:think|check|see)(?: about it)?|hm+|um+|uh+|lo+l+|lmao+|(?:ha)+h?|wow|omg|got it|makes sense|i see|(?:that|it)'?s (?:it|all)|all (?:good|set)|😂|🤣|😅|🤔|👀`;
const THANKS = `thank(?:s| you| u)(?: (?:so much|a lot|very much))?|thx|ty(?:sm)?|merci|gracias|obrigad[oa]|appreciate (?:it|that)|🙏`;
const JUST_WORDS = `(?:can|could|will|would) (?:you|u)|(?:you|u) can|i (?:want|need|'?d like|would like) to|to (?:that|it)|actually|just|now|then|so|well|oh+|ah+|hey|and|really|already|too|also|right now|for (?:me|now)|i said|i mean|meridian|bro|bruh|man|dude`;
const kinds = new Map();
function wordsFor(button, title) {
  const id = `${button}|${title}`;
  if (kinds.has(id)) return kinds.get(id);
  const literal = text => plainWords(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const removes = /^(?:delete|remove|skip|take|clear|drop)/i.test(button); const changes = /^(?:move|change|rename|edit)/i.test(button);
  const thing = title ? `(?:(?:the |my )?${literal(title)}(?: (?:appointment|event|reminder|one))?|${IT})` : IT;
  const doIt = `(?:i )?co(?:n|m)?f(?:ir|ri|er|or|r|i)?[mn]+(?:ed|s|e|er|a|ar|o)?(?: ${thing})?|(?:add|save|set|log|book|schedule|submit|send|apply|accept|approve|create|do|put|enter|record|lock|include|post|tap|click|press|hit)(?: ${thing})(?: (?:to|on|in|into|onto) ${LISTS}| (?:in|on|up|down|there|through))?|(?:add|save)(?: (?:to|on|in|into) ${LISTS})?|go(?: ahead| for it)?|submit|(?:i )?(?:approved?|accept(?:ed)?|agreed?)|proceed|finali[sz]e(?: it)?|i(?: want|'?d like| would like) (?:it|that|this)|(?:to|on|in|into|onto) ${LISTS}|tap|click|press|book|schedule|let'?s (?:do (?:it|that|this)|go)|make it (?:happen|so)|(?:all|both) of (?:them|it|those)|agr[eé]ga(?:lo|r)?|a[ñn](?:[aá]delo|ade|adir)|gu[aá]rda(?:lo|r)?|hazlo|conf[ií]rmalo|ajoute[rz]?(?:[ -]le)?|fais[ -]le|vas[ -]y|adicion(?:a|e|ar)|salv(?:a|e|ar)`;
  const keep = `(?:keep|leave) (?:it|that|this)(?: (?:alone|there|the same|as (?:it )?is|how it is))?`;
  const list = [
    ['yes!', [button && literal(button), /^set reminder/i.test(button) && 'remind me', removes && REMOVE, !removes && !changes && 'keep (?:it|that|this)', doIt]],
    ['yes', [YES]], ['fine', [FINE]], ['thanks', [THANKS]], ['wait', [removes && `${CANCEL} ${IT}`, WAIT]],
    ['no!', [keep, DONT, removes ? `${CANCEL}` : `${CANCEL}(?: ${IT})?|${REMOVE}`]], ['no', [NO]], ['', [JUST_WORDS]]
  ].map(([kind, parts]) => [kind, new RegExp(`^(?:${parts.filter(Boolean).join('|')})(?= |$)`, 'u')]);
  if (kinds.size > 30) kinds.clear();
  kinds.set(id, list);
  return list;
}

const DONE = 'added|saved|set|booked|logged|scheduled|confirmed|deleted|removed';
const ABOUT = [
  ['again', true, `redo(?: (?:it|that|this))?|(?:put|add|bring|get|set) (?:it|that|this) (?:back|again)(?: (?:(?:on|in|to) )?${LISTS})?|do (?:it|that) (?:again|over)|undo (?:the|that|my) undo|(?:put|bring|add) back`],
  ['again', false, '(?:(?:try|ask|do)(?: me)? )?again|once more|one more time'],
  ['edit', true, `(?:(?:how )?(?:can|could|may|do) (?:i|you|u|we) |(?:i )?(?:want|need|have|'?d like|would like) to |let me |lemme |i wanna )?(?:(?:edit|change|fix|modify|adjust|correct|update|switch) (?:${IT}|(?:the |its )?(?:time|day|date|name|title|details?)|something)|edit|change)(?: first| real quick)?`],
  ['edit', true, `(?:(?:that|it)(?:'?s| is) |this is |you got )?(?:the |a )?(?:wrong(?: (?:day|date|time|name|title|one|month|week|hour|event|appointment))?|incorrect)|you got (?:it|that|this) wrong|(?:the )?(?:day|date|time|name|title)(?:'?s| is) (?:wrong|off|incorrect|not right)|(?:(?:that|it)(?:'?s| is) not|this is not|(?:that|it|this) isn'?t) (?:right|correct|it|what i (?:said|meant|want(?:ed)?|asked(?: for)?))|not (?:that|this|the right) (?:day|time|date|one)|not (?:today|tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day|(?:at )?\\d{1,2}(?::\\d\\d)?(?: ?[ap]m)?)|(?:a )?(?:different|another|new) (?:day|time|date|name)`],
  ['check', true, `(?:did|have|has) (?:you|u|it|that|this|we)(?: just| already)? (?:add(?:ed)?|saved?|set|book(?:ed)?|log(?:ged)?|scheduled?|worked|work|go through|gone through|happen(?:ed)?|deleted?|removed?|confirm(?:ed)?|do|done|put|get (?:added|saved))(?: ${IT})?(?: (?:in|on|there|yet|now|already|off))?(?: (?:to|on|in|off|from) ${LISTS})?|(?:is|was|has) (?:it|that|this)(?: been)?(?: now| already| all)? (?:(?:${DONE})(?: (?:to|on|in|from) ${LISTS})?|(?:on|in|off) ${LISTS})(?: (?:yet|now|already))?|(?:you|u) (?:${DONE}) (?:it|that|this)|did (?:it|that) go in|is (?:it|that) (?:there|in)(?: (?:yet|now))?`],
  ['check', false, "(?:added|saved|booked)|nothing(?:'s| is)? (?:happen(?:s|ed|ing)?|chang(?:ed|ing)|work(?:s|ed|ing)?|sav(?:ed|ing))|(?:it|that|this|(?:the )?button)(?:'s not| (?:is|did|does|will|was) not| (?:is|did|does|wo|was)n'?t) (?:add(?:ed|ing)?|work(?:ed|ing)?|sav(?:e|ed|ing)|go(?:ing)? through|there|doing anything)(?: it)?|not working|(?:i )?(?:can'?t|cannot|couldn'?t) (?:click|tap|press|hit|confirm|add|save)(?: (?:it|that|the button))?|just did|done(?: it)?|did (?:it|that)|i(?:'?ve)?(?: just| already)? (?:did|done|tapped|clicked|pressed|hit|pushed|confirmed|said yes)(?: (?:it|that|this|yes|add|confirm|the button))?(?: already)?|is (?:it|that) (?:gone|done|finished)"],
  ['how', false, `how (?:do|can|should|would) (?:i|u|you|we) (?:confirm|add|save|accept|approve|do|set|say (?:yes|no)|answer|finish|submit|tap|press|book|cancel|undo|delete|remove|take back)(?: ${IT})?(?: (?:to|on|in) ${LISTS})?|(?:where|which) (?:do|can|should) i (?:tap|click|press|confirm|go|push|hit)(?: (?:it|that|yes))?(?: to (?:confirm|add|save)(?: it)?)?|where(?:'?s| is| are) (?:the|that|your) (?:confirm |add |save |yes )?(?:buttons?|card)|(?:there(?:'?s| is) no|no|i (?:do not|don'?t|can'?t|cannot) (?:see|find|have)(?: (?:a|the|any|that))?) (?:confirm |add |save |yes )?(?:buttons?|card)|what (?:does|do) (?:that|this|it|you) mean(?: by (?:that|this))?|what do i (?:do|say|tap|press|click)(?: (?:now|next|here))?|what now|now what|how|what|huh|what(?:'?s| is) (?:that|this)`],
  ['where', false, 'where(?:(?:\'?s| is) (?:it|that)(?: now)?| did (?:it|that) go)?|take me there|show (?:me(?: (?:it|that))?|it(?: to me)?|that)|open(?: (?:it|that))?|(?:let me|can i) see(?: (?:it|that))?|view it']
].map(([does, clear, words]) => [does, clear, new RegExp(`^(?:${words})$`)]);

/**
 * What a message says about a card (its `button` says "Add to calendar"; `title` is what it adds): { does, clear, weak }, or
 * null when it's about something else. `does`: yes, no, wait ("one sec"), thanks, check ("did you add it?"), how ("where
 * do I tap"), edit ("wrong day"), where ("show me") or again ("put it back"). `clear`: it can only be about a card
 * ("confirm", not "ok"), so it still counts when something else was said in between.
 */
export function aboutCard(text, { button = '', title = '' } = {}) {
  const said = plainWords(text);
  if (!said || said.length > 60) return null;
  const asks = /\?\s*$/.test(String(text));
  const list = wordsFor(button, title);
  // The card's own button, word for word, always presses it ("Change it" isn't a wish to edit the card).
  if (button && said === plainWords(button)) return { does: asks ? 'check' : 'yes', clear: true };
  const bare = said.replace(/^(?:(?:ok(?:ay)?|so|wait|oh|hey|um+|uh+(?! huh)|hm+|no|nah|yeah|yes|and|but|well|actually|please|pls|can you|could you|meridian) )+/, '').replace(/(?: (?:please|pls|plz|meridian|bro))+$/, '');
  if (/^(?:go|take me) to /.test(bare)) return null; // the way to a page
  const changesIt = /^(?:change|edit|fix)/i.test(button) && /\b(?:change|edit|fix) it$/.test(said);
  for (const [does, clear, words] of changesIt ? [] : ABOUT) if (words.test(said) || words.test(bare)) return { does, clear };
  if (changesIt) return { does: 'yes', clear: true };
  // Word by word, the longest one that fits each time.
  const found = [];
  for (let rest = said; rest;) {
    let best = null;
    for (const [kind, words] of list) { const length = words.exec(rest)?.[0].length || 0; if (length > (best?.length || 0)) best = { kind, length, words: rest.slice(0, length) }; }
    if (!best) return null;
    found.push(best);
    rest = rest.slice(best.length).trim();
  }
  const has = kind => found.some(item => item.kind === kind);
  const last = found.filter(item => /^(?:yes|no)/.test(item.kind)).at(-1)?.kind.replace('!', '');
  // "Actually yes", "wait, no": a change of mind is about the card too.
  const does = last || (has('thanks') ? 'thanks' : has('wait') ? 'wait' : has('fine') ? 'yes' : '');
  if (!does) return null;
  const clear = has(`${last}!`) || Boolean(last && /\b(?:actually|wait)\b|\bcanc(?:el|le) (?:it|that|this)\b/.test(said));
  const weak = does === 'yes' && !last; // "ok", "cool": yes to the card itself, not to a question about it
  return { does: asks && /^(?:yes|no)$/.test(does) && !/^(?:(?:ok(?:ay)?|yes|so|please) )*(?:can|could|will|would) (?:you|u) /.test(said) ? 'check' : does, clear, ...(weak ? { weak } : {}) };
}

function todoList(said, now, state) {
  if (!/^(?:what(?:'s| is|s)|show(?: me)?|see|list|read(?: me)?|check)\s+(?:on\s+|in\s+)?(?:my\s+|the\s+)?(?:to-?\s?dos?|tasks?)(?:\s+list)?(?:\s+(?:today|now))?\??$|^(?:what do i (?:still )?(?:have|need) to do|what(?:'s| is|s) (?:left )?on my (?:to-?\s?do|list))\??$|^(?:show(?: me)?|see|read(?: me)?|check)\s+my\s+list$/i.test(said)) return null;
  const open = (state.focusTasks || []).filter(task => !task.done);
  const links = [to('Open to-do list', 'focus.html#timer')];
  if (!open.length) return show('Your to-do list is empty. Add something with “add milk to my to do list”.', links);
  return show(`On your to-do list (${open.length}):\n${open.slice(0, 10).map(task => `• ${task.title}`).join('\n')}${open.length > 10 ? `\n…and ${open.length - 10} more.` : ''}`, links);
}

/** "Cross off essay", "finished my lab write-up": checks off the to-do with that name. */
function taskDone(said, now, state) {
  const off = /^(?:please\s+|can you\s+)?(?:check|cross|tick|mark)\s+off\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:on|from|off)\s+(?:my\s+|the\s+)?(?:to-?\s?do\s+)?list)?[.!]?$/i.exec(said) || /^(?:please\s+)?(?:check|cross|tick|mark)\s+(?:my\s+|the\s+)?(.+?)\s+(?:off(?:\s+(?:my\s+|the\s+)?(?:to-?\s?do\s+)?list)?|as done|done|as complete)[.!]?$/i.exec(said);
  const did = off ? null : /^(?:i(?:'m| am)?\s+)?(?:just\s+|already\s+)?(?:finished|did|completed|done(?:\s+with)?)\s+(?:my\s+|the\s+)?(.+?)[.!]?$/i.exec(said);
  const name = (off || did)?.[1];
  if (!name) return null;
  const found = findTask(name, state);
  if (!found) {
    // A habit of that name is for the habit reader; "I did my homework" isn't a request to change anything.
    const wanted = name.toLowerCase(); const open = (state.focusTasks || []).filter(task => !task.done);
    if (!off || state.habitDefinitions.some(habit => !habit.archived && habit.title.toLowerCase().split(/[^a-z0-9]+/).some(word => word.length > 3 && wanted.includes(word))) || /\b(?:pray\w*|faith|devotion\w*|bible|work ?out|water)\b/.test(wanted)) return null;
    return show(`I don’t see “${name}” on your to-do list or in your habits.${open.length ? ` On your list: ${listOf(open.slice(0, 4).map(task => task.title))}.` : ''}`, [to('Open to-do list', 'focus.html#timer')]);
  }
  return checkTask(found);
}

function streak(said, now, state) {
  if (!/^(?:what(?:'s| is|s)|how (?:long|big)(?: is)?|show(?: me)?|check)\s+(?:my\s+)?(?:current\s+)?(?:daily three\s+)?streak(?: at)?\??$|^how many days in a row\b.*\??$|^am i on a streak\??$/i.test(said)) return null;
  const { streak: days, saved } = streakInfo(state, now);
  const done = state.dailyPicks.filter(area => isDone(area, state, getDayKey(now))).length;
  const today = done === 3 ? ' Today counts already.' : ` Finish your Daily Three today (${done} of 3 done) to keep it going.`;
  return show(days ? `Your streak is ${days} ${days === 1 ? 'day' : 'days'} of finishing your Daily Three.${today}${saved.length ? ` (A missed day this month was forgiven.)` : ''}` : `No streak yet. Finish all three of your Daily Three today to start one (${done} of 3 done).`, [to('Open Today', 'index.html')]);
}

function notesList(said, now, state) {
  if (!/^(?:show(?: me)?|see|list|open|what are)\s+(?:all\s+)?(?:of\s+)?my\s+(?:recent\s+|latest\s+)?notes\??$/i.test(said)) return null;
  const notes = [...(state.studyNotes || [])].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const links = [to('Open Notes', 'focus.html#notes')];
  if (!notes.length) return show('You don’t have any notes yet. Say “add a note: …” to save one.', links);
  return show(`Your latest notes:\n${notes.slice(0, 6).map(note => `• ${note.title || 'Untitled'}${note.notebook && note.notebook !== 'General' ? ` (${note.notebook})` : ''}`).join('\n')}${notes.length > 6 ? `\nSearch them with “find my notes about …”.` : ''}`, links);
}

/** "What should I do today?": what's left of today, and what's next on the calendar. */
function whatNow(said, now, state, { talking = false } = {}) {
  // In the middle of talking about something (a breakup, an essay), "what should I do?" is about that.
  if (talking && !/\b(?:today|now|next|first|tonight|start)\b/i.test(said)) return null;
  if (!/^(?:so\s+)?what (?:should|do|can) i (?:do|work on|focus on)(?: (?:today|now|next|first|right now|tonight))?\??$|^what(?:'s| is) next\??$|^where do i start\??$/i.test(said)) return null;
  const day = getDayKey(now);
  const areas = state.dailyPicks.filter(area => !isDone(area, state, day)).map(area => AREA_INFO[area].label);
  const habits = state.habitDefinitions.filter(habit => !habit.archived && isScheduled(habit, now, state.habitLogs) && !state.habitLogs[day]?.[habit.id]).map(habit => habit.title);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const next = state.calendarEvents.filter(event => event.time && occursOn(event, now)).map(event => ({ event, at: Number(event.time.slice(0, 2)) * 60 + Number(event.time.slice(3)) })).filter(item => item.at >= minutes).sort((a, b) => a.at - b.at)[0];
  const soon = Object.entries(state.studyExams || {}).filter(([, date]) => date >= day && date <= dateKey(addDays(now, 7))).sort((a, b) => a[1].localeCompare(b[1]))[0];
  const lines = [];
  if (next) lines.push(`Next on your calendar: ${next.event.title} at ${clock(next.event.time)}.`);
  if (soon) { const away = Math.round((new Date(`${soon[1]}T12:00`) - new Date(`${day}T12:00`)) / 864e5); lines.push(`${soon[0]} is ${away === 0 ? 'today' : away === 1 ? 'tomorrow' : `in ${away} days`}: a short study session would help.`); }
  if (areas.length) lines.push(`Daily Three left: ${listOf(areas)}.`);
  if (habits.length) lines.push(`Habits left: ${listOf(habits.slice(0, 5))}${habits.length > 5 ? ` and ${habits.length - 5} more` : ''}.`);
  if (!lines.length) return show('You’re all caught up for today. Rest, or get ahead on something you care about.', [to('Open Today', 'index.html')]);
  const first = soon ? { label: `Study ${soon[0].replace(/\s+(?:test|quiz|exam|final|midterm)s?$/i, '')}`, ask: 'When can I study today?' } : areas[0] ? { label: `Do ${areas[0]}`, href: 'index.html' } : null;
  return show(`Here’s where you are:\n${lines.map(line => `• ${line}`).join('\n')}`, [...(first ? [first] : []), to('Open Today', 'index.html')]);
}

const one = list => list[Math.floor(Math.random() * list.length)];
const upTo = count => 1 + Math.floor(Math.random() * count);
/** Real chance, so it's done here and not by the AI: a coin, dice, a number, or picking between two things. */
function chance(said) {
  if (/^(?:please\s+|can you\s+)?(?:flip|toss)\s+(?:me\s+)?a\s+coin[.!?]*$|^heads or tails[?!.]*$/i.test(said)) return show(`${one(['Heads', 'Tails'])}.`, [{ label: 'Flip again', ask: 'Flip a coin' }]);
  const dice = /^(?:please\s+|can you\s+)?(?:roll|throw)\s+(?:me\s+)?(?:(an?|one|two|three|\d)\s+)?(?:(\d{1,2})[- ]sided\s+)?(?:dice|die|d(\d{1,3}))[.!?]*$/i.exec(said);
  if (dice) {
    const sides = Math.max(2, Math.min(100, Number(dice[2] || dice[3]) || 6)); const count = Math.max(1, Math.min(6, { two: 2, three: 3 }[(dice[1] || '').toLowerCase()] || Number(dice[1]) || 1));
    const rolls = Array.from({ length: count }, () => upTo(sides));
    return show(count === 1 ? `You rolled ${/^(?:8|11|18)$/.test(rolls[0]) ? 'an' : 'a'} ${rolls[0]}.` : `${listOf(rolls)}: ${rolls.reduce((sum, value) => sum + value, 0)} in all.`, [{ label: 'Roll again', ask: said }]);
  }
  const number = /^(?:please\s+)?(?:pick|choose|give me|think of|random)\s+(?:a\s+)?(?:random\s+)?number(?:\s+(?:between|from))?\s+(\d{1,6})\s*(?:and|to|-|–)\s*(\d{1,6})[.!?]*$/i.exec(said);
  if (number) { const [low, high] = [Number(number[1]), Number(number[2])].sort((a, b) => a - b); return show(`${low + upTo(high - low + 1) - 1}.`, [{ label: 'Another one', ask: said }]); }
  const either = /^(?:pick|choose)(?:\s+(?:one|for me|between|randomly))*\s*[:,]?\s+(.{1,40}?)\s+or\s+(.{1,40}?)[.!?]*$/i.exec(said) || /^(.{1,40}?)\s+or\s+(.{1,40}?),?\s+(?:you\s+(?:pick|choose|decide)|pick(?: one)?(?: for me)?)[.!?]*$/i.exec(said);
  if (either) return show(`${one([either[1], either[2]]).replace(/^./, letter => letter.toUpperCase())}.`, [{ label: 'Pick again', ask: said }]);
  return null;
}
const JOKES = [
  ['Why was the math book sad?', 'It had too many problems.'], ['Why did the scarecrow win an award?', 'He was outstanding in his field.'], ['What do you call a fish with no eyes?', 'A fsh.'], ['Why don’t scientists trust atoms?', 'They make up everything.'], ['What did the zero say to the eight?', 'Nice belt.'], ['Why can’t a bicycle stand on its own?', 'It’s two-tired.'],
  ['What do you call a bear with no teeth?', 'A gummy bear.'], ['Why did the student eat his homework?', 'His teacher said it was a piece of cake.'], ['What’s orange and sounds like a parrot?', 'A carrot.'], ['How does the ocean say hi?', 'It waves.']
];
const HOLIDAYS = { christmas: 'Merry Christmas', xmas: 'Merry Christmas', 'new year': 'Happy New Year', 'new years': 'Happy New Year', "new year's": 'Happy New Year' };
/** Small talk people open with. With the AI on, it answers these itself. */
function friendly(said, now, state, { ai = false } = {}) {
  if (ai) return null;
  if (/^(?:please\s+|can you\s+)?(?:tell|give)\s+(?:me\s+)?(?:a|another|one)\s+(?:funny\s+|good\s+|dad\s+|random\s+)?joke[.!?]*$|^(?:another )?jokes?(?: please)?[.!?]*$|^make me laugh[.!?]*$/i.test(said)) { const [setup, end] = one(JOKES); return show(`${setup}\n${end}`, [{ label: 'Another one', ask: 'Tell me a joke' }]); }
  const name = state.name ? `, ${state.name}` : '';
  if (/^(?:it'?s|its|today is|today'?s)\s+my\s+(?:\d{1,2}(?:st|nd|rd|th)\s+)?birthday(?:\s+today)?[.!?]*$|^my birthday is today[.!?]*$/i.test(said)) return show(`Happy birthday${name}! 🎂 I hope someone brings cake. Write down one good thing from this year while you’re at it.`, [to('Write it in my Journal', 'journal.html')]);
  const wish = /^(?:merry|happy|have a (?:great|happy|good|merry))\s+(christmas|xmas|new year'?s?|thanksgiving|easter|halloween|valentine'?s(?: day)?|hanukkah|kwanzaa|diwali|eid|mother'?s day|father'?s day|fourth of july|4th of july|st\.? patrick'?s day|friday|monday|weekend|holidays)(?:\s+(?:eve|meridian))?[.!?]*$/i.exec(said);
  if (wish) { const day = wish[1].toLowerCase(); const back = HOLIDAYS[day] || `Happy ${day.replace(/\b[a-z]/g, letter => letter.toUpperCase()).replace(/ Of /, ' of ')}`; return show(`${back} to you too${name}! 🎉${/year/.test(day) ? ' Want to set one goal for it?' : ''}`, /year/.test(day) ? [to('Set a goal', 'future.html')] : []); }
  return null;
}
/** "Read me Psalm 23", "open John 3": the chapter, to read. ("I read Psalm 23" logs it: js/meridian-logs.js.) */
const BOOKS = /^(?:genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|[12] ?samuel|[12] ?kings|[12] ?chronicles|ezra|nehemiah|esther|job|psalms?|proverbs|ecclesiastes|song of solomon|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|[12] ?corinthians|galatians|ephesians|philippians|colossians|[12] ?thessalonians|[12] ?timothy|titus|philemon|hebrews|james|[12] ?peter|[123] ?john|jude|revelation)$/i;
function chapter(said, now, state) {
  const match = /^(?:please\s+|can you\s+)?(?:read(?: me)?|open|show(?: me)?|pull up|find|look up|go to)\s+((?:[123]\s*)?[a-z]+(?: of [a-z]+)?)\s+(?:chapter\s+)?(\d{1,3})[.!?]*$/i.exec(said);
  if (!match || !BOOKS.test(match[1])) return null;
  const book = match[1].toLowerCase().replace(/^psalms$/, 'psalm').replace(/^([123])\s*/, '$1 ').replace(/\b[a-z]/g, letter => letter.toUpperCase()).replace(/ Of /, ' of ');
  const version = state.appPrefs?.bibleVersion || 'KJV';
  return show(`Here’s ${book} ${match[2]}. When you’ve read it, say “I read ${book} ${match[2]}” and I’ll check off Faith.`, [to(`Read it in ${version}`, `https://www.biblegateway.com/passage/?search=${encodeURIComponent(`${book} ${match[2]}`)}&version=${version}`)]);
}
function odds(said, now, state, { ai = false } = {}) {
  if (/^(?:please\s+)?(?:pause|resume|unpause|restart|continue)\s+(?:my |the )?(?:focus |study )?(?:timer|session|pomodoro)[.!]?$/i.test(said)) return show('The focus timer has its own Pause button. Here it is.', [to('Open the focus timer', 'focus.html#timer')]);
  if (/^i(?:'ve| have)?\s+(?:just\s+)?(?:did|finished|done|completed)\s+(?:all\s+)?(?:of\s+)?my\s+(?:homework|hw|assignments?|chores)[.!]*$/i.test(said)) return show('Nice, that’s done! To count the time, say “I studied for 30 minutes”.', [to('Open Study', 'focus.html#study')]);
  if (!ai && /\b(?:make|create|write|build|give)\b.*\b(?:study guide|cheat ?sheet)\b/i.test(said)) return show('Study guides are made in Study, from your own notes: add a note for the class (or snap a photo of one) and it turns into flashcards and a cheat sheet. Sign in and I can write one here too.', [to('Open Study', 'focus.html#study'), to('Add a note', 'focus.html#notes')]);
  return null;
}

function thanks(said, now, state, { ai = false } = {}) {
  // With the AI on, it answers (it knows what you're thanking it for).
  if (ai || !/^(?:ok(?:ay)?[,\s]+)?(?:thanks?(?: you)?|thank u|thx|ty|tysm|thanks so much|thank you so much|appreciate it|perfect,? thanks?|cool,? thanks?|got it,? thanks?)(?: meridian)?[.!]*$/i.test(said)) return null;
  return show('You’re welcome! Anything else?');
}

function habitList(said, now, state) {
  if (!/^(?:what(?:'s| is| are|s)|show(?: me)?|see|list)\s+(?:all\s+)?(?:of\s+)?my\s+(?:daily\s+)?habits\??$/i.test(said)) return null;
  const day = getDayKey(now);
  const habits = state.habitDefinitions.filter(habit => !habit.archived);
  if (!habits.length) return show('No habits yet. Try “add a habit: read 10 pages”.', [to('Open habits', 'habits.html')]);
  return show(`Your habits:\n${habits.slice(0, 12).map(habit => `• ${habit.title}${state.habitLogs[day]?.[habit.id]?.status === 'yes' ? ' ✓ today' : isScheduled(habit, now, state.habitLogs) ? '' : ' (not today)'}`).join('\n')}`, [to('Open habits', 'habits.html')]);
}

function water(said, now, state) {
  if (!/^(?:how much|how many(?: glasses of)?|what(?:'s| is|s))\s+(?:my\s+)?water(?:\s+(?:have i (?:had|drunk|drank)))?(?:\s+(?:today|so far))?(?:\s+(?:today|so far))?\??$|^how (?:much|many glasses of) water (?:have i|did i) (?:had|have|drink|drunk|drank)(?: today)?\??$/i.test(said)) return null;
  const glasses = Number(state.water?.[getDayKey(now)]) || 0;
  return show(`${glasses} of 8 glasses today.${glasses >= 8 ? ' Nice, that’s all of them.' : ' Say “I drank a glass of water” to add one.'}`, [to('Open water', 'progress.html#water')]);
}

function otherCalendar(said) {
  if (!/\b(?:google|apple|icloud|outlook|iphone|phone'?s?|other)\s+calendar\b/i.test(said) || !/\b(?:sync|add|connect|link|put|show|see|get|export|send|subscribe|share|into|in|on|to)\b/i.test(said) || /\bimport|from (?:my )?(?:google|apple|outlook)/i.test(said)) return null;
  return show('You can show your Alterity calendar in Google or Apple Calendar with a private link that keeps it up to date (one way: changes there don’t come back). Tap below, then “Add to Google Calendar” or “Add to Apple Calendar”.', [to('Get my calendar link', 'calendar.html#feed')]);
}

/** In this order, at the front of js/meridian-answers.js's readers. */
// "I slept 7 hours", "got 6 and a half hours of sleep last night", "slept 8h 30m": saved for this morning.
// "How did I sleep this week": the week's nights and average.
function sleep(said, now, state) {
  if (/^(?:how (?:did|have) i (?:been )?sle(?:pt|ep)|how much (?:did i sleep|sleep (?:did i get|have i (?:had|gotten|got)))|(?:what(?:'s| is|s)|show(?: me)?)\s+my\s+sleep)(?:\s+(?:this|last|the past)\s+(?:week|7 days|few nights))?(?:\s+(?:lately|recently))?\??$/i.test(said)) {
    const { nights, average, count } = sleepWeek(state, now);
    if (!count) return show('No sleep logged this week yet. Say “I slept 7 hours” in the morning.', [to('Open sleep', 'progress.html#sleep')]);
    const lines = nights.filter(night => night.hours).map(night => `• ${new Date(`${night.day}T12:00`).toLocaleDateString([], { weekday: 'long' })}: ${hoursText(night.hours)}`);
    return show(`Average ${hoursText(average)} over ${count} ${count === 1 ? 'night' : 'nights'}:\n${lines.join('\n')}`, [to('Open sleep', 'progress.html#sleep')]);
  }
  const match = /^(?:i\s+)?(?:slept|got|had)\s+(?:about\s+|around\s+|like\s+|only\s+|maybe\s+)?(.+?)(?:\s+(?:of\s+)?sleep)?(?:\s+(?:last night|tonight|today))?[.!]?$/i.exec(said);
  if (!match || (!/\bslept\b/i.test(said) && !/\bsleep\b/i.test(said))) return null;
  const hours = readHours(match[1].replace(/\s+(?:of\s+)?sleep$/i, ''));
  if (!(hours > 0 && hours <= 24)) return null;
  const day = getDayKey(now);
  const value = Math.round(hours * 4) / 4;
  return {
    kind: 'sleep', summary: `Log ${hoursText(value)} of sleep for last night.`, confirm: 'Log it', href: 'progress.html#sleep',
    apply() { const undo = logSleep(value, day); return { text: `${hoursText(value)} of sleep saved.${value < 7 ? ' A bit short. An earlier night tonight would help.' : ''}`, undo }; }
  };
}

// "show me my day", "my day at a glance", "what does my day look like": the one-page view.
function glance(said) {
  if (!/^(?:show(?: me)?|open|see|give me)\s+(?:my\s+)?(?:whole\s+|full\s+)?day(?:\s+at a glance)?\??$|^(?:my\s+)?day at a glance\??$|^what does (?:my|today'?s?) day look like\??$|^(?:show(?: me)?|open)\s+(?:everything|it all) (?:for|on) one (?:page|screen)\??$/i.test(said)) return null;
  return show('Here’s everything for today on one screen.', [to('Open your day at a glance', 'index.html#glance')]);
}

export const TALK_READERS = [glance, otherCalendar, todoList, streak, notesList, habitList, water, sleep, whatNow, chance, friendly, chapter, odds, taskDone, thanks];
