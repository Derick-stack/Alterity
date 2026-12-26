// Everyday things people type to Meridian that aren't a command: tomorrow's date, yesterday's habits, a streak that
// ended, what to eat, being behind, how the goals are going, what a day looks like. Answered on this device.
import { addDays, dateKey, fromKey, occursOn } from './calendar-utils.js';
import { clock } from './commands.js';
import { percentOf, progressOf } from './goals.js';
import { finishFocusSession, getDayKey, getState, update } from './store.js';
import { sessionsFor } from './study-plan.js';
import { streakInfo } from './streak.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const to = (label, href) => ({ label, href });
const asking = (label, ask) => ({ label, ask });
const longDay = date => date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

/** "What's the date tomorrow?", "what day is it tomorrow". */
function tomorrow(said, now) {
  if (!/^(?:what(?:'s| is|s)?|which)\s+(?:(?:the\s+)?(?:date|day)\s+(?:is\s+)?(?:it\s+)?(?:for\s+)?tomorrow|tomorrow(?:'?s\s+(?:date|day))?|day will it be tomorrow)\s*\??$/i.test(said)) return null;
  return show(`Tomorrow is ${longDay(addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 1))}.`);
}

/** Yesterday's habits can still be checked off, on Habits. */
function yesterday(said) {
  if (!/\b(?:yesterday(?:'?s)?|last night)\b/i.test(said) || !/\b(?:habits?|log|logged|check(?:ed)? off|mark)\b/i.test(said) || /\b(?:how|what|did i)\b.*\b(?:do|done|did|finish)\b/i.test(said)) return null;
  return show('You can still do that. Open Habits, tap Yesterday at the top of the list, and check off what you did.', [to('Open Habits', 'habits.html')]);
}

function streaks(said, now, state) {
  if (!/\bstreak\b/i.test(said) || !/\b(?:back|lost|lose|broke|broken|freeze|save|saver|restore|reset|repair|work|works|gone|start over)\b/i.test(said) || /\b(?:habit called|remind)\b/i.test(said)) return null;
  const { streak } = streakInfo(state, now);
  return show(`${streak ? `Your streak is ${streak} ${streak === 1 ? 'day' : 'days'} right now.` : 'A new one starts today: finish your Daily Three.'} One missed day a month is forgiven by itself, and a weekly rest day never breaks it. Did something yesterday but forgot to check it off? Habits has a Yesterday button.`, [to('Open Today', 'index.html'), to('Pick a rest day', 'settings.html#rest-day')]);
}

/** What Meridian can and can't see, for the two private places. */
function privateWriting(said) {
  const journal = '(?:journal|diary|prayers?|prayer list|reflections?)';
  if (new RegExp(`^(?:can|do|does|did|will|are|is)\\s+(?:you|meridian|the ai|ai|anyone|anybody|people)\\b.*\\b(?:see|read|look at|reading|seeing)\\b.*\\b${journal}\\b`, 'i').test(said)) return show('No. Your journal and prayers never go to me or to any AI. You choose what else I can see, like habits or your calendar.', [to('What I can see', 'settings.html#meridian-mentor'), to('Open Journal', 'journal.html')]);
  if (/^what did i (?:write|journal|say)\b/i.test(said) || new RegExp(`^(?:write|put|add|save)\\b.*\\b(?:in|to)\\s+my\\s+${journal}\\b|^journal(?:\\s+that|:)\\s`, 'i').test(said)) return show('I can’t see your journal or write in it: it’s just for you. It’s one tap away, newest first.', [to('Open Journal', 'journal.html')]);
  return null;
}

/** Simple meals, for when the AI is off. */
function meals(said, now, state, { ai }) {
  if (ai || !/\b(?:breakfast|lunch|dinner|snacks?|meals?|eat|protein)\b/i.test(said) || !/\b(?:good|healthy|ideas?|best|easy|quick|cheap|high|what|should|before|after|suggest\w*|recommend\w*)\b/i.test(said) || /\b(?:calorie|calories|macros?|lose|cut|fast(?:ing)?|allerg\w*|tuesday|monday|friday|remind|add|goal|habit)\b/i.test(said) || said.split(' ').length > 12) return null;
  const ideas = /\bbefore\b/i.test(said) ? ['An hour or two before: a banana with peanut butter, oatmeal, or a turkey sandwich', 'Water now, and some more on the way', 'Nothing heavy or new right before you play']
    : /\bafter\b/i.test(said) ? ['Chocolate milk, or Greek yogurt with fruit', 'Eggs and toast, or chicken and rice', 'Water until you’re not thirsty anymore']
      : /\bbreakfast\b/i.test(said) ? ['Two or three eggs with toast and fruit', 'Greek yogurt, granola and berries', 'Oatmeal made with milk, with peanut butter stirred in']
        : /\bsnacks?\b/i.test(said) ? ['Greek yogurt or a cheese stick', 'Apple and peanut butter', 'Turkey rolled in a tortilla, or a boiled egg']
          : /\b(?:lunch|dinner)\b/i.test(said) ? ['Chicken, rice and any vegetable', 'A bean and cheese burrito with salsa', 'Tuna or turkey sandwich with fruit'] : null;
  if (!ideas) return null;
  return show(`${ideas.map(idea => `• ${idea}`).join('\n')}\nSkip anything you’re allergic to, and swap in what’s in your kitchen.`);
}

/** "I'm so behind on homework": the soonest thing, and a small start. */
function behind(said, now, state, { ai }) {
  if (ai) return null;
  const school = '(?:home ?work|school(?: ?work)?|class(?:es|work)?|assignments?|studying|everything|work)';
  if (!new RegExp(`^(?:ugh,?\\s+|omg\\s+)?(?:i'?m|im|i am|i feel)\\s+(?:so |really |super |way |very |just )*(?:behind|overwhelmed|swamped|drowning|buried)\\s+(?:on|in|with|by)\\s+(?:my |all my )?${school}(?: help)?[.!]*$|^(?:i'?m|im|i am) (?:so |really |way )?behind[.!]*$|^i (?:have|got|'ve got) (?:so|too|way too) much ${school}(?: to do)?[.!]*$`, 'i').test(said)) return null;
  const today = dateKey(now); const last = dateKey(addDays(now, 7));
  const due = [...Object.entries(state.studyExams || {}).filter(([, day]) => day >= today && day <= last).map(([name, day]) => [`${name}${/\b(?:test|quiz|exam|final|midterm)\b/i.test(name) ? '' : ' test'}`, day]),
    ...state.calendarEvents.filter(event => event.type === 'deadline').flatMap(event => Array.from({ length: 8 }, (_, ahead) => addDays(now, ahead)).filter(day => occursOn(event, day)).slice(0, 1).map(day => [event.title, dateKey(day)]))].sort((a, b) => a[1].localeCompare(b[1]));
  const first = due[0];
  return show(`That’s a heavy feeling, and it shrinks once you start. Pick one thing${first ? `: ${first[0]} is soonest (${longDay(fromKey(first[1]))})` : ', the one due first'}. Give it 10 minutes, phone in another room. After that you can stop, or keep going.`, [asking('Start 10 minutes', 'Start a 10 minute timer'), asking('What’s due?', 'What’s due this week?')]);
}

function goalStanding(said, now, state) {
  // "My goals", not one by name ("my reading goal": js/meridian-answers.js answers that).
  if (!/^(?:(?:how close am i|am i (?:on track|close|on pace)|how am i doing|how far (?:am i|along am i))\s+(?:on|to|with|toward|from)\s+(?:my|the|reaching my|finishing my|hitting my)\s+goals?|how(?:'s| is|s| are) my goals?(?: (?:going|coming|doing)(?: along)?)?|(?:show me |check |what(?:'s|s| is) )?(?:my )?(?:goal progress|progress on my goals?))\s*[?.!]*$/i.test(said)) return null;
  const open = (state.goals || []).filter(goal => !goal.done);
  if (!open.length) return show('No open goals right now. Try “set a goal to run a 5k by April”.', [to('Open Goals', 'future.html')]);
  const line = goal => { const steps = goal.steps || []; const due = goal.dueDate ? `, due ${fromKey(goal.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''; return goal.target ? `${goal.title}: ${progressOf(goal)} of ${goal.target}${goal.unit ? ` ${goal.unit}` : ''} (${percentOf(goal)}%)${due}` : steps.length ? `${goal.title}: ${steps.filter(step => step.done).length} of ${steps.length} steps${due}` : `${goal.title}${due || ': no steps yet'}`; };
  return show(open.slice(0, 6).map(goal => `• ${line(goal)}`).join('\n'), [to('Open Goals', 'future.html')]);
}

/** "I only have dumbbells": the app matches workouts to that once it's set. */
function equipment(said) {
  if (!/^(?:but )?i\s+(?:(?:only|just)\s+have|have\s+(?:only|just)|(?:have|got)\s+no|don'?t have (?:any|a))\s+(?:some\s+|a\s+(?:pair of\s+)?|any\s+)?(?:dumb ?bells?|resistance bands?|bands?|a pull-?up bar|kettle ?bells?|equipment|weights?|gym(?: membership)?|barbell|bodyweight)\b/i.test(said)) return null;
  return show('No problem. Set the equipment you have once, and workout ideas, plans and the coach all match it.', [to('Set my equipment', 'settings.html#workout-equipment'), to('Make a plan', 'workouts.html#plan')]);
}

/** "Plan my Saturday": what's on it, and what still fits. The AI does more with this when it's on. */
function planDay(said, now, state, { ai }) {
  const match = /^(?:please\s+|can you\s+|help me\s+)?plan\s+(?:out\s+)?(?:my\s+)?(tomorrow|(?:sun|mon|tues|wednes|thurs|fri|satur)day)(?:\s+for me)?[.!?]*$/i.exec(said);
  if (!match || ai) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const wanted = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(match[1].toLowerCase());
  const date = addDays(today, wanted < 0 ? 1 : (wanted - today.getDay() + 7) % 7 || (now.getHours() < 18 ? 0 : 7));
  const key = dateKey(date); const name = date.toLocaleDateString(undefined, { weekday: 'long' });
  const events = state.calendarEvents.filter(event => occursOn(event, date)).map(event => [event.time || '', event.title]);
  const study = (sessionsFor(state, now).byDate[key] || []).map(block => [block.time, `${block.kind}: ${block.name}`]);
  const lines = [...events, ...study].sort((a, b) => a[0].localeCompare(b[0])).map(([time, title]) => `• ${time ? `${clock(time)} ` : ''}${title}`);
  return show(`${longDay(date)}:\n${lines.join('\n') || '• Nothing yet'}\nThen fit in your Daily Three, one thing you’d enjoy, and some rest. Add to it like “gym ${name} at 10” or “study chem 1 hour ${name}”.`, [to('Open calendar', 'calendar.html')]);
}

/** "I studied for 45 minutes": time already spent, logged as focus. */
function studied(said, now) {
  const match = /^(?:i(?:'ve| have)?\s+)?(?:just\s+|already\s+)?(?:studied|did (?:my |some )?(?:homework|studying|school ?work)|worked on (?:my )?(?:homework|school ?work))\b(.*?)\s+(?:for\s+)?(?:about\s+|like\s+)?(\d{1,3}|an?|half an?|one|two|three)\s*(h|hrs?|hours?|min(?:ute)?s?)\s*(?:today|tonight)?[.!]*$/i.exec(said);
  if (!match || /\?$|\b(?:yesterday|every|will|tomorrow|goal)\b/i.test(said)) return null;
  const count = { a: 1, an: 1, one: 1, two: 2, three: 3, 'half a': 0.5, 'half an': 0.5 }[match[2].toLowerCase()] ?? Number(match[2]);
  const minutes = Math.round(count * (/^h/i.test(match[3]) ? 60 : 1));
  if (!(minutes >= 1 && minutes <= 720)) return null;
  return {
    kind: 'focus-log', confirm: 'Log it', href: 'focus.html#timer', summary: `Log ${minutes} minutes of focus today. It counts for Focus in your Daily Three.`,
    apply() {
      const id = `focus-${crypto.randomUUID()}`; const end = Date.now(); const day = getDayKey(now); const was = structuredClone(getState());
      finishFocusSession({ id, type: 'focus', date: day, startedAt: end - minutes * 60000, finishedAt: end, focusMinutes: minutes, durationSeconds: minutes * 60 });
      const gained = getState().xp - was.xp;
      return { text: `Logged: ${minutes} minutes of focus. Nice work.`, undo: () => update(draft => {
        // Everything a finished session adds: the session, its tree, its points, and Focus checked off if this was the first today.
        draft.focusSessions = draft.focusSessions.filter(session => session.id !== id); draft.gardenHistory = draft.gardenHistory.filter(tree => tree.sessionId !== id); draft.plant = Math.max(0, draft.plant - 1); draft.xp = Math.max(0, draft.xp - gained);
        if (!was.focusXP[day]) delete draft.focusXP[day];
        for (const list of ['habits', 'habitXP', 'habitLogs']) { const before = was[list][day]?.focus; if (before === undefined) { if (draft[list][day]) delete draft[list][day].focus; } else (draft[list][day] ??= {}).focus = before; }
      }) };
    }
  };
}

const LIFTS = '(?:squats?|bench(?: press)?|dead ?lifts?|lunges?|push-?\\s?ups?|pull-?\\s?ups?|planks?|curls?|rows?|dips?|presses|shoulder press|overhead press|hip thrusts?|crunch(?:es)?|burpees?|calf raises?)';
/** How to do an exercise, what it works, and swapping one for another. */
function exercises(said, now, state, { ai }) {
  if (ai) return null;
  if (new RegExp(`^(?:please\\s+)?(?:swap|replace|switch)\\s+(?:out\\s+)?(?:my\\s+)?${LIFTS}\\s+(?:for|with|to)\\s+`, 'i').test(said)) return show('The workout coach does swaps: tell it which exercise and what you’d rather do, and it changes your plan.', [to('Open the coach', 'workouts.html#coach')]);
  if (!new RegExp(`^(?:how (?:do i|do you|to|should i)\\s+(?:do\\s+)?|show me how to (?:do\\s+)?|(?:what|which) muscles?\\b.*\\b|what does\\b.*\\b|proper |good |correct |what'?s (?:the )?(?:proper |right |good )?form (?:for|on) )(?:an?\\s+)?(?:proper\\s+|good\\s+|correct\\s+)?(?:an?\\s+)?${LIFTS}\\b`, 'i').test(said)) return null;
  return show('The exercise library has it: steps, the muscles it works, and an easier version. Search its name there.', [to('Open the exercise library', 'workouts.html#exercise-library-section')]);
}

/** Things that need a kind answer even when the AI is off. */
function kindly(said, now, state, { ai }) {
  if (ai) return null;
  if (/^(?:i|we)?\s*(?:just\s+|think i\s+|might have\s+)*(?:broke|fractured|dislocated)\s+(?:my|an?)\s+(?:left |right )?(?:arm|leg|wrist|ankle|foot|hand|finger|toe|nose|collarbone|rib|elbow|shoulder|knee)\b/i.test(said)) return show('Ouch, I’m sorry. If it just happened, keep it still and get to a doctor or urgent care today; tell a parent or an adult near you now. If it’s already looked after, follow what the doctor said, and let your workouts wait. Rest days don’t break your streak rules: pick a rest day in Settings, or swap Fitness for something else.', [to('Pick a rest day', 'settings.html#rest-day'), asking('Swap Fitness out', 'Swap Fitness for Study in my Daily Three')]);
  if (/\b(?:i'?m|im|i am|i got|started|having|on)\b.*\b(?:my )?period\b(?!.*\b(?:class|school|first|second|third|lunch|\d(?:st|nd|rd|th)?)\b)|\bperiod (?:cramps?|pain)\b/i.test(said) && /\bmy period\b|\bcramps?\b/i.test(said)) return show('Go easy on yourself today. Heat on your stomach or back, water and rest help, and a slow walk can ease cramps if you feel up to it. Skipping a workout is fine. If the pain is strong enough to stop your day, tell a parent, school nurse or doctor: that can be helped.');
  if (/^(?:help,?\s+)?(?:i think |i might be |i could be )?(?:i'?m|im|i am|i might be|i could be)?\s*(?:pretty sure i'?m\s+)?pregnant\b|\bmy girlfriend(?:'s| is|s)? pregnant\b/i.test(said) && !/\b(?:not|teacher|sister|mom|aunt|dog|cat)\b/i.test(said)) return show('That’s a lot to hold, and you don’t have to work it out alone or all today. A doctor, nurse or clinic can confirm it and go through everything with you. If there’s an adult you trust, tell them today. If you don’t feel safe telling someone at home, a school nurse or counselor is a good first person.');
  return null;
}

const RACES = [[/\b5 ?k\b/i, 'A 5K is 3.1 miles.'], [/\b10 ?k\b/i, 'A 10K is 6.2 miles.'], [/\bhalf[- ]marathon\b/i, 'A half marathon is 13.1 miles (21.1 km).'], [/\bmarathon\b/i, 'A marathon is 26.2 miles (42.2 km).']];
function races(said) {
  if (!/^how (?:far|long|many miles)\b/i.test(said) || /\b(?:did i|have i|should|take|train)\b/i.test(said)) return null;
  const race = RACES.find(([name]) => name.test(said));
  return race ? show(race[1]) : null;
}

const PLACES = { tokyo: 'Asia/Tokyo', japan: 'Asia/Tokyo', seoul: 'Asia/Seoul', korea: 'Asia/Seoul', beijing: 'Asia/Shanghai', china: 'Asia/Shanghai', 'hong kong': 'Asia/Hong_Kong', manila: 'Asia/Manila', philippines: 'Asia/Manila', singapore: 'Asia/Singapore', india: 'Asia/Kolkata', dubai: 'Asia/Dubai', israel: 'Asia/Jerusalem', jerusalem: 'Asia/Jerusalem', moscow: 'Europe/Moscow', london: 'Europe/London', england: 'Europe/London', paris: 'Europe/Paris', france: 'Europe/Paris', berlin: 'Europe/Berlin', germany: 'Europe/Berlin', rome: 'Europe/Rome', italy: 'Europe/Rome', madrid: 'Europe/Madrid', spain: 'Europe/Madrid', lagos: 'Africa/Lagos', nigeria: 'Africa/Lagos', nairobi: 'Africa/Nairobi', kenya: 'Africa/Nairobi', sydney: 'Australia/Sydney', auckland: 'Pacific/Auckland', 'new zealand': 'Pacific/Auckland', hawaii: 'Pacific/Honolulu', alaska: 'America/Anchorage', california: 'America/Los_Angeles', 'los angeles': 'America/Los_Angeles', seattle: 'America/Los_Angeles', denver: 'America/Denver', colorado: 'America/Denver', arizona: 'America/Phoenix', chicago: 'America/Chicago', dallas: 'America/Chicago', houston: 'America/Chicago', 'new york': 'America/New_York', 'new york city': 'America/New_York', florida: 'America/New_York', atlanta: 'America/New_York', toronto: 'America/Toronto', 'mexico city': 'America/Mexico_City', 'sao paulo': 'America/Sao_Paulo' };
/** "What time is it in Tokyo?" */
function timeThere(said, now) {
  const match = /^(?:what(?:'s|s| is)?|tell me)\s+(?:the\s+)?time\s+(?:is it\s+|is\s+)?(?:right now\s+)?in\s+(.+?)(?:\s+(?:right now|now))?\s*\??$/i.exec(said);
  const zone = match && PLACES[match[1].toLowerCase().replace(/^the\s+/, '')];
  if (!zone) return null;
  const name = match[1].replace(/\b[a-z]/g, letter => letter.toUpperCase());
  try { return show(`It’s ${now.toLocaleString(undefined, { timeZone: zone, weekday: 'long', hour: 'numeric', minute: '2-digit' })} in ${name}.`); } catch { return null; }
}

/** "No practice this week", when there's no practice on the calendar (js/commands.js skips the ones that are). */
function nothingToSkip(said) {
  const match = /^no (?:more )?(?!school\b)([\w' ]{3,30}?) (?:this|next) week[.!]?$/i.exec(said);
  return match ? show(`I don’t see “${match[1]}” on your calendar, so there’s nothing to take off.`, [to('Open calendar', 'calendar.html')]) : null;
}

export const EVERYDAY_READERS = [studied, nothingToSkip, kindly, exercises, races, timeThere, tomorrow, yesterday, streaks, privateWriting, behind, goalStanding, equipment, planDay, meals];
