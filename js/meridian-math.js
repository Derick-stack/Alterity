// Sums a student asks in words: percents, fractions, factors, shapes, "7:45 plus 50 minutes", days between two dates.
// Worked out on this device, so they're right every time, with the AI on or off.
import { clock } from './commands.js';
import { readWhen } from './study-plan.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const NUM = '(-?\\d+(?:\\.\\d+)?)';
const ASK = "^(?:(?:so|ok|okay|and|can you|please)\\s+)*(?:(?:what(?:'s| is|s| are)?|calculate|find|work out|figure out|solve|give me|tell me|convert)\\s+)?(?:the\\s+)?";
const ask = (pattern, end = '[?.\\s]*$') => new RegExp(`${ASK}${pattern}${end}`, 'i');
const round = value => Math.round((value + Number.EPSILON) * 100) / 100;
const exact = value => Math.round(value * 1e6) / 1e6;
const shared = (a, b) => (b ? shared(b, a % b) : Math.abs(a));
const listed = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : `${list[0]}`);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const PART = [ask(`${NUM}\\s+is\\s+what\\s+(?:percent(?:age)?|%)\\s+of\\s+${NUM}`), ask(`(?:percent(?:age)?|%)\\s+is\\s+${NUM}\\s*(?:(?:out\\s+)?of\\s|/)\\s*${NUM}`), ask(`${NUM}\\s+out\\s+of\\s+${NUM}\\s+(?:as|to|in|into)\\s+(?:a\\s+)?(?:percent(?:age)?|%)`)];
const PART_BACK = ask(`(?:percent(?:age)?|%)\\s+of\\s+${NUM}\\s+is\\s+${NUM}`);
const CHANGE_BY = ask(`(increase|raise|decrease|reduce|lower)\\s+${NUM}\\s+by\\s+${NUM}\\s*(?:%|percent)`);
const CHANGE = ask(`(?:percent(?:age)?|%)\\s+(?:of\\s+)?(?:change|increase|decrease|difference)\\s+(?:from|between)\\s+${NUM}\\s+(?:to|and)\\s+${NUM}`);
function percents(said) {
  let match = PART.map(pattern => pattern.exec(said)).find(Boolean);
  if (!match && (match = PART_BACK.exec(said))) match = [match[0], match[2], match[1]];
  if (match) return Number(match[2]) ? show(`${match[1]} is ${round(Number(match[1]) / Number(match[2]) * 100)}% of ${match[2]}.`) : null;
  if ((match = CHANGE_BY.exec(said))) { const up = /^(?:increase|raise)$/i.test(match[1]); return show(`${match[2]} ${up ? '+' : '−'} ${match[3]}% = ${exact(Number(match[2]) * (1 + (up ? 1 : -1) * Number(match[3]) / 100))}`); }
  if ((match = CHANGE.exec(said)) && Number(match[1])) { const change = round((Number(match[2]) - Number(match[1])) / Math.abs(Number(match[1])) * 100); return show(`From ${match[1]} to ${match[2]} is ${change ? `${change > 0 ? 'up' : 'down'} ${Math.abs(change)}%` : 'no change'}.`); }
  return null;
}

/** 9/6 → "3/2 (or 1 1/2)", 12/4 → "3" */
function lowest(top, bottom) {
  const by = shared(top, bottom) * Math.sign(bottom);
  const [a, b] = [top / by, bottom / by];
  if (b === 1) return `${a}`;
  return `${a}/${b}${Math.abs(a) > b ? ` (or ${Math.trunc(a / b)} ${Math.abs(a % b)}/${b})` : ''}`;
}
const OF = ask(`(\\d+)\\s*/\\s*(\\d+)\\s+of\\s+${NUM}`);
const DECIMAL = ask('(-?\\d+)\\s*/\\s*(\\d+)\\s+(?:to|as|into|in)\\s+(?:an?\\s+)?decimals?');
const FRACTION = ask('(-?\\d*)\\.(\\d{1,6})\\s+(?:to|as|into|in)\\s+(?:an?\\s+)?fractions?');
const SIMPLER = /^(?:(?:can you|please)\s+)?(?:simplify|reduce)\s+(-?\d+)\s*\/\s*(\d+)[?.\s]*$/i;
function fractions(said) {
  let match;
  if ((match = OF.exec(said)) && Number(match[2])) return show(`${match[1]}/${match[2]} of ${match[3]} = ${exact(Number(match[1]) * Number(match[3]) / Number(match[2]))}`);
  if ((match = DECIMAL.exec(said)) && Number(match[2])) return show(`${match[1]}/${match[2]} = ${exact(Number(match[1]) / Number(match[2]))}`);
  if ((match = FRACTION.exec(said))) { const bottom = 10 ** match[2].length; const whole = `${match[1]}.${match[2]}`; return show(`${whole} = ${lowest(Math.round(Number(whole) * bottom), bottom)}`); }
  if ((match = SIMPLER.exec(said)) && Number(match[2])) return show(`${match[1]}/${match[2]} = ${lowest(Number(match[1]), Number(match[2]))}`);
  return null;
}

const TOGETHER = ask('(gcf|gcd|greatest common (?:factor|divisor)|hcf|lcm|least common multiple|lowest common multiple)\\s+(?:of|for|between)\\s+((?:\\d{1,7}(?:\\s*,\\s*|\\s+))*(?:and\\s+)?\\d{1,7})');
const PRIME = /^is\s+(\d{1,9})\s+(?:an?\s+)?prime(?:\s+number)?[?.\s]*$/i;
const PRIMES_OF = ask('(?:prime factorization|prime factors)\\s+(?:of|for)\\s+(\\d{1,9})');
const FACTORS_OF = ask('(?:all (?:the |of the )?)?factors\\s+(?:of|for)\\s+(\\d{1,7})');
const FACTORIAL = /^(?:(?:what(?:'s| is|s)|calculate)\s+(\d{1,2})\s*(?:!|factorial)|(\d{1,2})\s+factorial)[?.\s]*$/i;
const RAISED = ['', '', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
function primesOf(number) {
  const found = [];
  let left = number;
  for (let by = 2; by * by <= left; by += 1) while (left % by === 0) { found.push(by); left /= by; }
  if (left > 1) found.push(left);
  return found;
}
const asPowers = primes => [...new Set(primes)].map(prime => { const times = primes.filter(one => one === prime).length; return `${prime}${times > 9 ? `^${times}` : RAISED[times]}`; }).join(' × ');
function factors(said) {
  let match;
  if ((match = TOGETHER.exec(said))) {
    const list = match[2].match(/\d+/g).map(Number).filter(Boolean);
    if (list.length < 2) return null;
    const least = /^l/i.test(match[1]);
    return show(`The ${least ? 'least common multiple' : 'greatest common factor'} of ${listed(list)} is ${list.reduce((a, b) => (least ? a / shared(a, b) * b : shared(a, b)))}.`);
  }
  if ((match = PRIME.exec(said))) {
    const number = Number(match[1]);
    if (number < 2) return show(`No, ${number} isn’t prime. Primes start at 2.`);
    const primes = primesOf(number);
    return show(primes.length === 1 ? `Yes, ${number} is prime.` : `No, ${number} isn’t prime: it’s ${asPowers(primes)}.`);
  }
  if ((match = PRIMES_OF.exec(said)) && Number(match[1]) > 1) return show(`${match[1]} = ${asPowers(primesOf(Number(match[1])))}`);
  if ((match = FACTORS_OF.exec(said)) && Number(match[1]) > 0) {
    const number = Number(match[1]); const found = [];
    for (let by = 1; by * by <= number; by += 1) if (number % by === 0) found.push(by, number / by);
    return show(`Factors of ${number}: ${[...new Set(found)].sort((a, b) => a - b).join(', ')}`);
  }
  if ((match = FACTORIAL.exec(said))) { const number = Number(match[1] || match[2]); return number <= 18 ? show(`${number}! = ${Array.from({ length: number }, (_, index) => index + 1).reduce((a, b) => a * b, 1)}`) : null; }
  return null;
}

const LIST_OF = ask('(median|mode|range)\\s+(?:of|for)\\s+((?:-?\\d+(?:\\.\\d+)?(?:\\s*,\\s*|\\s+))+(?:and\\s+)?-?\\d+(?:\\.\\d+)?)');
function lists(said) {
  const match = LIST_OF.exec(said);
  if (!match) return null;
  const list = match[2].match(/-?\d+(?:\.\d+)?/g).map(Number).sort((a, b) => a - b);
  const want = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
  const start = `${want} of ${list.join(', ')}`;
  if (want === 'Range') return show(`${start} = ${exact(list[list.length - 1] - list[0])}`);
  if (want === 'Median') { const half = list.length / 2; return show(`${start} = ${exact(list.length % 2 ? list[Math.floor(half)] : (list[half - 1] + list[half]) / 2)}`); }
  const times = value => list.filter(one => one === value).length;
  const most = Math.max(...list.map(times));
  return show(most === 1 ? `${start}: none, each comes up once` : `${start} = ${listed([...new Set(list.filter(value => times(value) === most))])}`);
}

// ---------- Shapes ----------
const named = (said, words) => { const match = new RegExp(`\\b(?:${words})\\b\\s*(?:=|is|of|:)?\\s*(\\d+(?:\\.\\d+)?)`, 'i').exec(said); return match ? Number(match[1]) : null; };
// Part of a shape, or several of them: not the plain formula.
const TRICKY = /\b(?:half\w*|quarter|third|semi\w*|sector|shaded|regions?|inside|outside|inscribed|circumscribed|between|ring|annulus|arc|segment|remaining|minus|less|without|twice|doubled?|tripled?|combined|composite|both|each|if|when|two|three|four|several|hollow|filled)\b/i;
const SHAPE = ask('(area|circumference|perimeter|volume|hypotenuse)\\s+(?:of|for)\\s+(.+)');
function shapes(said) {
  const match = SHAPE.exec(said);
  if (!match || TRICKY.test(match[2])) return null;
  const [want, about] = [match[1].toLowerCase(), match[2]];
  const across = named(about, 'diameter|d'); const r = named(about, 'radius|r') ?? (across === null ? null : across / 2);
  const h = named(about, 'height|h|tall'); const pair = /(\d+(?:\.\d+)?)\s*(?:by|x|×|and)\s*(\d+(?:\.\d+)?)/i.exec(about);
  if (/\b(?:circle|round)\b/i.test(about) && r) return want === 'area' ? show(`Area = π × ${r}² = ${round(Math.PI * r * r)}`) : /^(?:circumference|perimeter)$/.test(want) ? show(`Circumference = 2 × π × ${r} = ${round(2 * Math.PI * r)}`) : null;
  if (/\bcylinder\b/i.test(about) && want === 'volume' && r && h) return show(`Volume = π × ${r}² × ${h} = ${round(Math.PI * r * r * h)}`);
  if (/\bcone\b/i.test(about) && want === 'volume' && r && h) return show(`Volume = ⅓ × π × ${r}² × ${h} = ${round(Math.PI * r * r * h / 3)}`);
  if (/\b(?:sphere|ball)\b/i.test(about) && want === 'volume' && r) return show(`Volume = 4/3 × π × ${r}³ = ${round(4 / 3 * Math.PI * r ** 3)}`);
  if (want === 'hypotenuse' && pair) return show(`√(${pair[1]}² + ${pair[2]}²) = ${round(Math.hypot(Number(pair[1]), Number(pair[2])))}`);
  const base = named(about, 'base|b');
  if (/\btriangle\b/i.test(about) && want === 'area' && base && h) return show(`Area = ½ × ${base} × ${h} = ${exact(base * h / 2)}`);
  const side = named(about, 'sides?|s');
  if (/\bsquare\b/i.test(about) && side && want !== 'volume') return want === 'area' ? show(`Area = ${side}² = ${exact(side * side)}`) : show(`Perimeter = 4 × ${side} = ${exact(4 * side)}`);
  const [long, wide] = pair ? [Number(pair[1]), Number(pair[2])] : [named(about, 'length|l'), named(about, 'width|w')];
  if (/\brectangle\b/i.test(about) && long && wide && want !== 'volume') return want === 'area' ? show(`Area = ${long} × ${wide} = ${exact(long * wide)}`) : show(`Perimeter = 2 × (${long} + ${wide}) = ${exact(2 * (long + wide))}`);
  return null;
}

// ---------- The clock and the calendar ----------
const TIME = '(\\d{1,2})(?::([0-5]\\d))?\\s*(am|pm)?';
const SPAN = '(?:(\\d+(?:\\.\\d+)?|an?|half an)\\s*(hours?|hrs?|h)(?:\\s*(?:and\\s+)?(\\d{1,3})\\s*(?:minutes?|mins?|m))?|(\\d{1,4})\\s*(?:minutes?|mins?))';
const ADDING = ask(`(?:time (?:is|was|will) (?:it )?)?${TIME}\\s*(plus|\\+|minus|-|−)\\s*${SPAN}`);
const AFTER = ask(`(?:time (?:is|was|will)\\s+(?:it\\s+)?(?:be\\s+)?)?${SPAN}\\s+(after|past|from|before)\\s+${TIME}`);
const BETWEEN = new RegExp(`^(?:how (?:long|much time|many (?:hours|minutes)) (?:is it |is there |is |are there )?(?:from |between )?)${TIME}\\s*(?:-|–|to|until|till|and)\\s*${TIME}[?.\\s]*$`, 'i');
const BETWEEN_BACK = new RegExp(`^(?:from |between )?${TIME}\\s*(?:-|–|to|until|till|and)\\s*${TIME}\\s*(?:is\\s+)?how (?:long|much time|many (?:hours|minutes))(?: is (?:it|that))?[?.\\s]*$`, 'i');
const onClock = (hour, minute, half) => (half ? (Number(hour) % 12) + (/^p/i.test(half) ? 12 : 0) : Number(hour)) * 60 + Number(minute || 0);
const spanOf = (hours, minutes, alone) => (alone ? Number(alone) : Math.round((/^half/i.test(hours) ? 0.5 : /^a/i.test(hours) ? 1 : Number(hours)) * 60) + Number(minutes || 0));
const inWords = minutes => [Math.floor(minutes / 60) && plural(Math.floor(minutes / 60), 'hour'), minutes % 60 && plural(minutes % 60, 'minute')].filter(Boolean).join(' ') || '0 minutes';
const pad = value => String(value).padStart(2, '0');
/** With am or pm it's said back that way; "7:45" stays on a plain clock face. */
const said12 = (minutes, half) => { const day = ((minutes % 1440) + 1440) % 1440; const hour = Math.floor(day / 60); return half ? clock(`${pad(hour)}:${pad(day % 60)}`) : `${hour > 12 && minutes >= 780 ? hour - 12 : hour || 12}:${pad(day % 60)}`; };
function clockSums(said) {
  let match = ADDING.exec(said);
  if (match && (match[2] || match[3]) && Number(match[1]) <= 23) return sum(match[1], match[2], match[3], /^(?:plus|\+)$/i.test(match[4]) ? 1 : -1, spanOf(match[5], match[7], match[8]));
  match = AFTER.exec(said);
  if (match && (match[7] || match[8]) && Number(match[6]) <= 23) return sum(match[6], match[7], match[8], /^before$/i.test(match[5]) ? -1 : 1, spanOf(match[1], match[3], match[4]));
  match = BETWEEN.exec(said) || BETWEEN_BACK.exec(said);
  if (!match || Number(match[1]) > 23 || Number(match[4]) > 23) return null;
  // "10:30 am to 2" and "8 to 3": the next time the clock shows it.
  const from = onClock(match[1], match[2], match[3]);
  let until = onClock(match[4], match[5], match[6] || (match[3] && Number(match[4]) < 12 && onClock(match[4], match[5], match[3]) > from ? match[3] : ''));
  while (until <= from) until += match[3] && match[6] ? 1440 : 720;
  return show(`From ${said12(from, match[3])} to ${said12(until, match[3] || match[6])} is ${/\bminutes\b/i.test(said) ? plural(until - from, 'minute') : inWords(until - from)}.`);
}
function sum(hour, minute, half, sign, span) {
  const from = onClock(hour, minute, half);
  return show(`${said12(from, half)} ${sign > 0 ? 'plus' : 'minus'} ${inWords(span)} is ${said12(from + sign * span + (!half && from + sign * span <= 0 ? 720 : 0), half)}.`);
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const APART = /^(?:(?:how many|number of|the)\s+)*(days|weeks)\s+(?:are\s+(?:there\s+)?|is it\s+)?(?:between|from)\s+(.+?)\s+(?:and|to|until|till|through)\s+(.+?)[?.\s]*$/i;
const WEEKDAY = /^(?:what|which)\s+(?:day|weekday)(?:\s+of the week)?\s+(?:was|is|will|did)\s+(?:it\s+)?(?:on\s+)?([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})(?:\s+(?:be|fall)(?:\s+on)?)?[?.\s]*$/i;
const longDay = date => date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
function daysBetween(said, now) {
  let match = WEEKDAY.exec(said);
  if (match) {
    const month = MONTHS.findIndex(name => name.startsWith(match[1].toLowerCase()));
    const date = month < 0 ? null : new Date(Number(match[3]), month, Number(match[2]));
    if (!date || date.getMonth() !== month) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return show(`${date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} ${date < today ? 'was' : 'is'} a ${date.toLocaleDateString('en-US', { weekday: 'long' })}.`);
  }
  match = APART.exec(said);
  if (!match) return null;
  const [first, second] = [readWhen(match[2], now), readWhen(match[3], now)];
  if (!first.date || !second.date || /[a-z0-9]/i.test(`${first.rest}${second.rest}`)) return null;
  let until = second.date;
  if (until < first.date) until = new Date(until.getFullYear() + 1, until.getMonth(), until.getDate());
  const days = Math.round((Date.UTC(until.getFullYear(), until.getMonth(), until.getDate()) - Date.UTC(first.date.getFullYear(), first.date.getMonth(), first.date.getDate())) / 864e5);
  const long = /^weeks$/i.test(match[1]) && days >= 7 ? [plural(Math.floor(days / 7), 'week'), days % 7 && plural(days % 7, 'day')].filter(Boolean).join(' and ') : plural(days, 'day');
  return show(`From ${longDay(first.date)} to ${longDay(until)} is ${long}.`);
}

// ---------- Formulas, when the AI is off ----------
const FORMULAS = [
  [/density/, 'Density = mass ÷ volume'], [/quadratic/, 'Quadratic formula, for ax² + bx + c = 0:\nx = (−b ± √(b² − 4ac)) ÷ 2a'], [/pythag/, 'Pythagorean theorem, for a right triangle:\na² + b² = c² (c is the longest side)'],
  [/slope[ -]intercept/, 'Slope-intercept form: y = mx + b\nm is the slope, b is where the line crosses the y-axis.'], [/point[ -]slope/, 'Point-slope form: y − y₁ = m(x − x₁)'], [/slope/, 'Slope = (y₂ − y₁) ÷ (x₂ − x₁)'], [/midpoint/, 'Midpoint = ((x₁ + x₂) ÷ 2, (y₁ + y₂) ÷ 2)'],
  [/distance between|distance formula/, 'Distance = √((x₂ − x₁)² + (y₂ − y₁)²)'], [/area.*circle/, 'Area of a circle = π × r²'], [/circumference/, 'Circumference = 2 × π × r'], [/area.*triangle/, 'Area of a triangle = ½ × base × height'], [/area.*trapezoid/, 'Area of a trapezoid = ½ × (base₁ + base₂) × height'], [/area.*(?:rectangle|parallelogram)/, 'Area = base × height'],
  [/volume.*sphere/, 'Volume of a sphere = 4/3 × π × r³'], [/volume.*cylinder/, 'Volume of a cylinder = π × r² × height'], [/volume.*cone/, 'Volume of a cone = ⅓ × π × r² × height'], [/speed|velocity/, 'Speed = distance ÷ time'], [/acceleration/, 'Acceleration = change in speed ÷ time'], [/\bforce/, 'Force = mass × acceleration'],
  [/molarity/, 'Molarity (M) = moles of solute ÷ liters of solution'], [/\bmoles?\b/, 'Moles = grams ÷ molar mass'], [/percent error/, 'Percent error = |measured − real| ÷ real × 100'], [/percent yield/, 'Percent yield = actual ÷ theoretical × 100'], [/ideal gas/, 'Ideal gas law: PV = nRT'], [/(?:celsius|fahrenheit)/, '°F = °C × 9/5 + 32\n°C = (°F − 32) × 5/9'], [/simple interest/, 'Simple interest = principal × rate × time'],
];
function formulas(said, now, state, { ai }) {
  if (ai || !/\b(?:formula|equation|theorem|law|form)\b|^(?:what(?:'s| is|s)\s+)?(?:the\s+)?(?:area|volume|circumference|slope|midpoint|density|molarity)\s+of\s+(?:an?\s+)?\w+[?.]*$|^how do (?:you|i|we) (?:find|calculate|get|work out)\b/i.test(said) || said.split(' ').length > 12) return null;
  const found = FORMULAS.find(([pattern]) => pattern.test(said.toLowerCase()));
  return found ? show(found[1], [{ label: 'Open Study', href: 'focus.html#study' }]) : null;
}

export const MATH_READERS = [percents, fractions, factors, lists, shapes, clockSums, daysBetween, formulas];
