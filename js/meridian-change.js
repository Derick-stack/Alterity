// Changing your setup from chat: "swap fitness for study in my Daily Three", "make my Daily Three faith, study and
// fitness", "move leg day to Thursday", "move push day from Monday to Wednesday". No AI, nothing sent, and nothing
// changes until you confirm (with an undo).
import { AREA_INFO } from './daily-three.js';
import { DAILY_AREAS, pickThree, update } from './store.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY = '(sun|mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur)(?:day)?s?';
const dayOf = word => DAYS.findIndex(day => day.startsWith(String(word).toLowerCase().slice(0, 3)));
const dayName = index => DAYS[index].charAt(0).toUpperCase() + DAYS[index].slice(1);
const listOf = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
// "workouts", "working out", "the gym" → fitness; "school", "homework" → study.
const AREA_WORDS = { faith: /\b(?:faith|bible|prayer|pray|church|god)\b/i, fitness: /\b(?:fitness|workouts?|working out|exercise|gym|training)\b/i, focus: /\b(?:focus|focusing|deep work|focus sessions?)\b/i, study: /\b(?:study|studying|school|homework|classes)\b/i, habits: /\b(?:habits?)\b/i };
const areaIn = text => DAILY_AREAS.filter(area => AREA_WORDS[area].test(text));
const label = area => AREA_INFO[area].label;

function dailyThree(said, now, state) {
  if (!/\b(?:daily (?:three|3)|my three|my 3)\b/i.test(said)) return null;
  const picks = state.dailyPicks;
  const change = (next, summary) => ({
    kind: 'daily-three', confirm: 'Change it', href: 'index.html', summary,
    apply() { const before = [...picks]; pickThree(next); return { text: `Your Daily Three is now ${listOf(next.map(label))}.`, undo: () => pickThree(before) }; }
  });
  // "Swap fitness for study", "replace focus with habits", "switch out faith for study"
  const swap = /\b(?:swap|switch|replace|change|trade)\s+(?:out\s+)?(.+?)\s+(?:for|with|to|into)\s+(.+?)(?:\s+(?:in|on|from)\s+(?:my\s+)?(?:daily (?:three|3)|my three))?[.!]?$/i.exec(said.replace(/\s+(?:in|on|from)\s+(?:my\s+)?daily (?:three|3)\b/i, ''));
  if (swap) {
    const [out] = areaIn(swap[1]); const [into] = areaIn(swap[2]);
    if (!out || !into) return show(`Your Daily Three can be any three of ${listOf(DAILY_AREAS.map(label))}. Which should go, and which should come in? Like “swap Fitness for Study in my Daily Three”.`, [{ label: 'Open Today', href: 'index.html' }]);
    if (!picks.includes(out)) return show(`${label(out)} isn’t in your Daily Three. It’s ${listOf(picks.map(label))}.`, []);
    if (picks.includes(into)) return show(`${label(into)} is already in your Daily Three.`, []);
    return change(picks.map(area => (area === out ? into : area)), `Swap ${label(out)} for ${label(into)}: your Daily Three becomes ${listOf(picks.map(area => label(area === out ? into : area)))}.`);
  }
  // "Make my Daily Three faith, study and fitness"
  const set = /\b(?:make|set|change|switch)\s+(?:my\s+)?(?:daily (?:three|3)|three)\s+(?:to\s+|into\s+|be\s+)?(.+)$/i.exec(said);
  if (set) {
    const next = areaIn(set[1]);
    if (next.length !== 3) return show(`Pick exactly three of ${listOf(DAILY_AREAS.map(label))}, like “make my Daily Three Faith, Study and Fitness”.`, []);
    if (next.every(area => picks.includes(area))) return show(`Your Daily Three is already ${listOf(picks.map(label))}.`, []);
    return change(next, `Make your Daily Three ${listOf(next.map(label))}.`);
  }
  // "Take faith out of my daily three": it needs something in its place.
  const out = /\b(?:take|remove|drop|get rid of)\s+(.+?)\s+(?:out\s+)?(?:of|from)\b/i.exec(said);
  if (out) {
    const [area] = areaIn(out[1]);
    if (!area || !picks.includes(area)) return null;
    const others = DAILY_AREAS.filter(item => !picks.includes(item));
    return show(`Your Daily Three always has three. What should take ${label(area)}’s place?`, others.map(item => ({ label: label(item), ask: `Swap ${label(area)} for ${label(item)} in my Daily Three` })));
  }
  const options = `Your Daily Three can be any three of ${listOf(DAILY_AREAS.map(label))}. Now it’s ${listOf(picks.map(label))}.`;
  // "Add study to my daily three", "put reading in my daily three"
  const add = /^(?:please\s+|can (?:you|i)\s+)?(?:add|put|include)\s+(.+?)\s+(?:to|in|into|on)\s+(?:my\s+)?(?:daily (?:three|3)|three)[.?!]*$/i.exec(said);
  if (add) {
    const [into] = areaIn(add[1]);
    if (!into) return show(`${options} A smaller thing like “${add[1]}” works well as a habit: say “add ${add[1]} to my habits”.`, [{ label: 'Open Today', href: 'index.html' }]);
    if (picks.includes(into)) return show(`${label(into)} is already in your Daily Three.`, []);
    return show(`There are always three. What should ${label(into)} replace?`, picks.map(item => ({ label: label(item), ask: `Swap ${label(item)} for ${label(into)} in my Daily Three` })));
  }
  if (/^(?:please\s+)?(?:(?:can|could) i\s+|how (?:do|can) i\s+|i (?:want|wanna) (?:to )?)?(?:change|edit|update|pick|choose|customi[sz]e)\s+(?:my\s+)?(?:daily (?:three|3)|three)[.?!]*$/i.test(said)) return show(`${options} Say it like “swap ${label(picks[0])} for ${label(DAILY_AREAS.find(area => !picks.includes(area)))}”, or pick them in Settings.`, [{ label: 'Change your Daily Three', href: 'settings.html#track-options' }]);
  if (/^(?:what(?:'s| is| are|s)|show(?: me)?)\s+my\s+daily (?:three|3)\??$/i.test(said)) return show(`Your Daily Three: ${listOf(picks.map(label))}. To change it, say “swap ${label(picks[0])} for ${label(DAILY_AREAS.find(area => !picks.includes(area)))}”.`, [{ label: 'Open Today', href: 'index.html' }]);
  return null;
}

/** "Move leg day to Thursday", "move push day from Monday to Wednesday", "switch my workout days to Mon, Wed and Fri". */
function workoutDay(said, now, state) {
  const match = new RegExp(`^(?:please\\s+|can you\\s+)?(?:move|switch|change|swap|put|reschedule|shift)\\s+(?:my\\s+|the\\s+)?(.+?)(?:\\s+(?:from|off)\\s+${DAY})?\\s+(?:to|onto|on)\\s+(.+?)(?:\\s+(?:every week|from now on|instead))?[.!]?$`, 'i').exec(said);
  if (!match || !/\b(?:day|workout|workouts|routine|lift|training|session|leg|legs|push|pull|upper|lower|arms|chest|back|full body|cardio)\b/i.test(match[1])) return null;
  if (/\b(?:today|tomorrow|tonight|this week|next week|\d)\b/i.test(said) && !/\bfrom now on|every week\b/i.test(said)) return null; // one day only: the calendar's skip and the planner handle that
  const toDays = [...match[3].matchAll(new RegExp(DAY, 'gi'))].map(found => dayOf(found[1]));
  if (!toDays.length || new RegExp(`^${DAY}`, 'i').test(match[3]) === false) return null;
  const routines = (state.workoutRoutines || []).filter(routine => routine.active !== false);
  if (!routines.length) return show('You don’t have a weekly workout plan yet. Make one in Workouts and then I can move its days.', [{ label: 'Open Workouts', href: 'workouts.html#plan' }]);
  const words = match[1].toLowerCase().replace(/\b(?:my|the|workout|workouts|routine|session|days?)\b/g, ' ').trim().split(/\s+/).filter(Boolean);
  const named = words.length ? routines.filter(routine => words.some(word => routine.title.toLowerCase().includes(word.replace(/s$/, '')))) : [];
  const fromDay = match[2] ? dayOf(match[2]) : -1;
  // "Switch my workout days to Mon, Wed and Fri": the one plan, all of its days.
  const routine = named.length === 1 ? named[0] : !words.length && routines.length === 1 ? routines[0] : !words.length && fromDay >= 0 ? routines.find(item => item.days.includes(fromDay)) : null;
  if (!routine) return show(named.length > 1 || !words.length ? 'Which workout? ' + routines.map(item => `${item.title} (${item.days.map(dayName).join(', ') || 'no day'})`).join('; ') : `I don’t see a workout called “${words.join(' ')}”. Yours: ${routines.map(item => item.title).join(', ')}.`, routines.slice(0, 4).map(item => ({ label: item.title, ask: `Move ${item.title} to ${dayName(toDays[0])}` })));
  let next;
  if (toDays.length > 1 || /\bdays\b/i.test(match[1])) next = [...new Set(toDays)].sort();
  else if (routine.days.length <= 1) next = toDays;
  else if (fromDay >= 0 && routine.days.includes(fromDay)) next = [...new Set(routine.days.map(day => (day === fromDay ? toDays[0] : day)))].sort();
  else return show(`“${routine.title}” is on ${listOf(routine.days.map(dayName))}. Which one should move to ${dayName(toDays[0])}?`, routine.days.map(day => ({ label: `${dayName(day)}`, ask: `Move ${routine.title} from ${dayName(day)} to ${dayName(toDays[0])}` })));
  if (next.join() === [...routine.days].sort().join()) return show(`“${routine.title}” is already on ${listOf(next.map(dayName))}.`, []);
  const before = [...routine.days];
  return {
    kind: 'workout-days', confirm: 'Move it', href: 'workouts.html#plan',
    summary: `Move “${routine.title}” from ${listOf(before.map(dayName)) || 'no day'} to ${listOf(next.map(dayName))}, every week.`,
    apply() {
      const set = days => update(draft => { const item = draft.workoutRoutines.find(entry => entry.id === routine.id); if (item) item.days = [...days]; });
      set(next);
      return { text: `“${routine.title}” is now on ${listOf(next.map(dayName))}.`, undo: () => set(before) };
    }
  };
}

export const CHANGE_READERS = [dailyThree, workoutDay];
