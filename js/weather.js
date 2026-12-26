// "What's the weather?", "will it rain tomorrow?", "do I need a jacket?": the forecast from Open-Meteo (free, no key,
// no account). Only a city name or rough location (rounded to about 1 km) is sent, never anything else.
// The place stays on this device (not synced).
const PLACE_KEY = 'alterity-weather-place';
const CACHE_KEY = 'alterity-weather-cache';
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const CODES = [[0, 'clear', '☀️'], [1, 'mostly clear', '🌤️'], [2, 'partly cloudy', '⛅'], [3, 'cloudy', '☁️'], [45, 'foggy', '🌫️'], [48, 'foggy', '🌫️'], [51, 'light drizzle', '🌦️'], [53, 'drizzle', '🌦️'], [55, 'heavy drizzle', '🌧️'], [56, 'freezing drizzle', '🌧️'], [57, 'freezing drizzle', '🌧️'],
  [61, 'light rain', '🌦️'], [63, 'rain', '🌧️'], [65, 'heavy rain', '🌧️'], [66, 'freezing rain', '🌧️'], [67, 'freezing rain', '🌧️'], [71, 'light snow', '🌨️'], [73, 'snow', '🌨️'], [75, 'heavy snow', '❄️'], [77, 'snow grains', '🌨️'],
  [80, 'rain showers', '🌦️'], [81, 'rain showers', '🌧️'], [82, 'heavy showers', '⛈️'], [85, 'snow showers', '🌨️'], [86, 'heavy snow showers', '❄️'], [95, 'thunderstorms', '⛈️'], [96, 'thunderstorms with hail', '⛈️'], [99, 'thunderstorms with hail', '⛈️']];
const describe = code => CODES.find(([value]) => value === Number(code)) || [code, 'mixed weather', '🌡️'];
const snow = code => (Number(code) >= 71 && Number(code) <= 77) || Number(code) === 85 || Number(code) === 86;
const wet = code => Number(code) >= 51 && Number(code) !== 77;
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

export const savedPlace = () => { try { return JSON.parse(storage()?.getItem(PLACE_KEY) || 'null'); } catch { return null; } };
export const savePlace = place => storage()?.setItem(PLACE_KEY, JSON.stringify(place));

// What isn't weather outside: cooking, science class, feeling "under the weather", a "weather project".
const NOT_OUTSIDE = /\b(?:under the weather|bak(?:e|ing)|cook\w*|oven|grill|boil\w*|melt\w*|freez(?:e|es|ing point)|fever|body temp\w*|room temp\w*|chicken|steak|meat|turkey|cookies?|cake|lava|space|mars|venus|jupiter|moon|planets?|the sun|celsius|fahrenheit|kelvin|convert|climate|whether|science|explain|define|definition|difference|causes?|reaction|front|balloon|weather (?:map|project|test|quiz|unit|report|essay|homework|app|channel|storm)|in here|in there|in my (?:room|house|class))\b/;
const DAY_WORD = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?s?';
// "In dallas", "for my game", "at the beach": only the first is a place to look up.
const NO_PLACE = new RegExp(`^(?:(?:the|a|an|my|our|your|his|her|their|this|next|today|tomorrow|tonight|now|later|it|me|us)\\b.*|${DAY_WORD}(?:\\s.*)?|(?:practice|school|church|work|lunch|dinner|soccer|football|baseball|track|class|recess|noon|midnight|morning|afternoon|evening|night|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\\w*(?:\\s.*)?|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm|o'?clock)?|\\d+ (?:days?|hours?|minutes?).*)$`);
const TIME_TAIL = new RegExp(`[\\s,]+(?:(?:for|on|at|in|during|over)\\s+)?(?:today|tomorrow|tonight|right now|now|rn|later|outside|like|(?:this|next|the)\\s+(?:week(?:end)?|morning|afternoon|evening|night|next\\b.*|rest\\b.*|coming\\b.*)|(?:in\\s+)?the (?:morning|afternoon|evening)|(?:this\\s+|next\\s+)?${DAY_WORD}(?:\\s+(?:morning|afternoon|evening|night))?|(?:tomorrow|today)?\\s*(?:morning|afternoon|evening|night)|(?:at|around)\\s+\\d.*|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm))$`);

/**
 * What was asked, or null: { when: 'now' | 'today' | 'tomorrow' | 'weekend' | 'week' | a weekday number,
 * part: 'morning' | 'afternoon' | 'night', hour, wet: 'rain' | 'snow', gear, place, setting, here }.
 */
export function weatherAsk(said) {
  const text = String(said || '').toLowerCase().replace(/[’']/g, "'").replace(/[?.!]+$/, '').replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|hi|hello|yo|ok|okay|so|and|also|please|meridian|quick question)\b[,:]?\s*)+/, '').replace(/^(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:tell me|check|show me|give me|look up|do you know|i (?:wanna|want to|need to) know)\s+(?:me\s+)?/, '');
  if (!text || text.length > 90) return null;
  // "Set my weather city to Austin", "my city is Austin", "use my location for weather"
  const setting = /^(?:set|change|make)\s+my\s+(?:weather\s+)?(?:city|town|location|place)(?:\s+for weather)?\s+(?:to|as)\s+(.+)$/.exec(text) || /^(?:i live in|my city is|my weather city is)\s+(.+)$/.exec(text);
  if (setting) return { when: 'today', place: setting[1].trim(), setting: true };
  if (/^use my (?:current )?location(?: for (?:the )?weather)?$/.test(text)) return { when: 'now', here: true, setting: true };
  const sky = '(?:rain(?:ing|y)?|snow(?:ing|y)?|storm(?:ing|y)?|pour(?:ing)?|hail(?:ing)?|sunny|cloudy|foggy|windy|humid|hot|cold|warm|cool|chilly|freezing|icy|nice out(?:side)?)';
  // Only messages that ask: "remind me to check the weather" and "weather project due friday" are plans.
  const asks = /^(?:what|how|the |today|tomorrow|tonight|this|my |any |weather|forecast|is |will |does |chances?|\w+day)/.test(text) && /\b(?:weather|forecast)\b/.test(text)
    || new RegExp(`^(?:(?:do you )?think\\s+)?(?:will|is|does|it'?s|it|gonna|going to)\\b(?:\\s+it)?\\s+(?:(?:gonna|going to|supposed to|about to|still|get|getting|be)\\s+)*${sky}\\b`).test(text) && /\bit\b|^(?:gonna|going to)/.test(text)
    || /^(?:how|what)\b.*\b(?:hot|cold|warm|windy|humid)\b.*\b(?:is it|will it|does it|it is|outside|out)\b/.test(text)
    || /^(?:do|should|will|would) i (?:need|bring|wear|take|pack|want)\b.*\b(?:umbrella|jacket|coat|sweater|hoodie|raincoat|sunscreen)\b/.test(text) && !/\b(?:interview|or|party|dance|prom|suit)\b/.test(text)
    || /^(?:what(?:'?s| is| will)|how(?:'?s| is)|current|outside)\b(?:\s+be)?(?:\s+the)?(?:\s+(?:current|outside))?\s+temp(?:erature)?\b/.test(text) && !/\btemp(?:erature)?\s+of\b/.test(text) || /^(?:the\s+)?temp(?:erature)?(?:\s+(?:outside|out|today|tomorrow|tonight|right now|now|in .+))?$/.test(text)
    || /^(?:any|(?:what(?:'?s| are) )?(?:the )?chances? of) (?:rain|snow)\b/.test(text) || /^what(?:'?s| is) it like (?:out|outside)\b/.test(text);
  if (!asks || NOT_OUTSIDE.test(text)) return null;
  const day = DAYS.findIndex(name => new RegExp(`\\b${{ tue: 'tues?', wed: 'wed(?:nes)?', thu: 'thu(?:rs?)?', sat: 'sat(?:ur)?' }[name.slice(0, 3)] || name.slice(0, 3)}(?:day)?'?s?\\b`).test(text));
  const clock = /\b(?:at|around|by)\s+(\d{1,2})(?::\d{2})?\s*(am|pm)?\b/.exec(text) || /\b(\d{1,2})(?::\d{2})?\s*(am|pm)\b/.exec(text);
  const part = /\bmorning\b/.test(text) ? 'morning' : /\bafternoon\b/.test(text) ? 'afternoon' : /\b(?:tonight|evening|night)\b/.test(text) ? 'night' : '';
  const when = /\btomorrow\b/.test(text) ? 'tomorrow' : /\bweekend\b/.test(text) ? 'weekend' : /\b(?:(?:this|next|the|rest of the|all|coming) week|next (?:few|couple|several|\d+)(?: of)? days|\d+[- ]day)\b/.test(text) ? 'week' : day >= 0 ? day
    : !part && !clock && (/\b(?:now|rn|right now|outside|out)\b/.test(text) || /^is it (?:raining|snowing|storming|pouring)\b/.test(text)) && !/\b(?:today|later|will|gonna|going to)\b/.test(text) ? 'now' : 'today';
  // The place: what follows the last "in/at/for", without the time words after it.
  let place = '';
  for (const match of text.matchAll(/(?=\b(?:in|at|for|near|around)\s+([\p{L}\d][\p{L}\d .,'-]{1,50})$)/gu)) {
    let found = match[1].trim();
    for (let shorter = found.replace(TIME_TAIL, ''); shorter !== found; shorter = found.replace(TIME_TAIL, '')) found = shorter;
    if (found && !NO_PLACE.test(found)) { place = found.replace(/[\s,]+$/, ''); break; }
  }
  const gear = /\b(?:umbrella|raincoat)\b/.test(text) ? 'umbrella' : /\b(?:jacket|coat|sweater|hoodie)\b/.test(text) ? 'jacket' : '';
  const wet = /\bsnow/.test(text) ? 'snow' : /\b(?:rain|storm|pour|hail)/.test(text) ? 'rain' : '';
  let hour = clock ? Number(clock[1]) : null;
  if (hour !== null) { if (hour > 23) hour = null; else if (clock[2] === 'pm' && hour < 12) hour += 12; else if (clock[2] === 'am' && hour === 12) hour = 0; else if (!clock[2] && hour < 12 && (hour <= 7 || part === 'night' || part === 'afternoon')) hour += 12; }
  const timed = when !== 'week' && when !== 'weekend' && when !== 'now';
  return { when, ...(timed && hour !== null ? { hour } : timed && part ? { part } : {}), ...(wet && !/^is it (?:raining|snowing|storming|pouring)\b/.test(text) ? { wet } : {}), ...(gear ? { gear } : {}), ...(place ? { place } : {}) };
}

const fahrenheit = () => {
  try { const prefs = JSON.parse(storage()?.getItem('lassitude') || '{}').workoutPrefs; if (prefs?.unit) return prefs.unit === 'lb'; } catch { /* no saved state */ }
  return /^en-(?:US|LR|MM)|^(?:my|en-BS|en-KY|en-PW)/i.test(globalThis.navigator?.language || 'en-US');
};
const round = value => Math.round(Number(value));

async function findPlace(name, fetcher) {
  const reply = await fetcher(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name.slice(0, 60))}&count=1&language=en&format=json`);
  if (!reply.ok) throw new Error('geocoding');
  const found = (await reply.json()).results?.[0];
  return found ? { name: [found.name, found.admin1 && found.admin1 !== found.name ? found.admin1 : '', found.country_code === 'US' ? '' : found.country].filter(Boolean).join(', '), lat: Math.round(found.latitude * 100) / 100, lon: Math.round(found.longitude * 100) / 100 } : null;
}

function here() {
  return new Promise((resolve, reject) => {
    if (!globalThis.navigator?.geolocation) { reject(new Error('no location')); return; }
    navigator.geolocation.getCurrentPosition(position => resolve({ name: 'your location', lat: Math.round(position.coords.latitude * 100) / 100, lon: Math.round(position.coords.longitude * 100) / 100 }), reject, { timeout: 10000, maximumAge: 3600000, enableHighAccuracy: false });
  });
}

async function forecast(place, fetcher) {
  const unit = fahrenheit() ? 'fahrenheit' : 'celsius';
  const key = `${place.lat},${place.lon},${unit}`;
  try { const cached = JSON.parse(storage()?.getItem(CACHE_KEY) || 'null'); if (cached?.key === key && Date.now() - cached.at < 30 * 60000) return cached.data; } catch { /* refetch */ }
  const reply = await fetcher(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto&temperature_unit=${unit}&wind_speed_unit=${unit === 'fahrenheit' ? 'mph' : 'kmh'}`);
  if (!reply.ok) throw new Error('forecast');
  const data = { ...(await reply.json()), unit: unit === 'fahrenheit' ? '°F' : '°C' };
  try { storage()?.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), data })); } catch { /* full */ }
  return data;
}

/** The reply, as { text, links }. `fetcher` is fetch (tests pass a fake). */
export async function weatherReply(ask, now = new Date(), fetcher = (...args) => fetch(...args)) {
  const offline = { text: 'I couldn’t get the weather just now. Check your connection and try again.', links: [] };
  let place = null;
  try {
    if (ask.here) place = await here();
    else if (ask.place) place = await findPlace(ask.place, fetcher);
    else place = savedPlace();
  } catch (error) {
    return ask.here ? { text: 'I couldn’t get your location. Allow location for this site, or tell me your city: “set my weather city to Chicago”.', links: [] } : offline;
  }
  if (!place && (ask.place || ask.here)) return { text: `I couldn’t find “${ask.place}”. Try the city with its state or country, like “weather in Portland, Oregon”.`, links: [] };
  if (!place) return { text: 'Which city should I check? Say “set my weather city to Chicago” (it stays on this device), or use your location.', links: [{ label: 'Use my location', ask: 'Use my location for weather' }] };
  if (ask.setting || (ask.place && !savedPlace())) savePlace(place);
  let data;
  try { data = await forecast(place, fetcher); } catch { return offline; }
  const { unit } = data;
  const daily = data.daily || {};
  const index = when => {
    if (when === 'today' || when === 'now') return 0;
    if (when === 'tomorrow') return 1;
    if (typeof when === 'number') { const ahead = (when - now.getDay() + 7) % 7; return ahead; }
    return -1;
  };
  const dayLine = (at, label) => {
    const [, words, icon] = describe(daily.weather_code?.[at]);
    const rain = Number(daily.precipitation_probability_max?.[at]);
    return `${icon} ${label}: ${words}, high ${round(daily.temperature_2m_max?.[at])}${unit}, low ${round(daily.temperature_2m_min?.[at])}${unit}${Number.isFinite(rain) && rain > 0 ? `, ${rain}% chance of rain` : ''}.`;
  };
  const where = place.name === 'your location' ? 'Near you' : `In ${place.name}`;
  const nameOf = at => (at === 0 ? 'Today' : at === 1 ? 'Tomorrow' : DAYS[(now.getDay() + at) % 7].replace(/^./, letter => letter.toUpperCase()));
  // "Will it rain?" gets a straight answer before the details.
  const answer = (kind, chance, code, label) => {
    const snowy = snow(code);
    if (kind === 'snow') return snowy && chance >= 40 ? `Snow looks likely ${label} (${chance}%).` : snowy ? `It might snow ${label} (${chance}%).` : `No snow expected ${label}.`;
    if (snowy && chance >= 40) return `Snow, not rain, looks likely ${label} (${chance}%).`;
    return chance >= 60 ? `Rain looks likely ${label} (${chance}%).` : chance >= 30 ? `It might rain ${label} (${chance}%).` : chance >= 10 ? `Probably not: a ${chance}% chance of rain ${label}.` : `No rain expected ${label}.`;
  };
  const tipFor = (code, chance, high) => {
    const cold = unit === '°F' ? 50 : 10;
    if (snow(code) && chance >= 40) return 'Dress warm: snow is likely.';
    if (wet(code) && !snow(code) || chance >= 50) return 'Bring an umbrella.';
    if (high < cold) return 'Bring a jacket.';
    return ask.gear ? (ask.gear === 'umbrella' ? 'No umbrella needed.' : 'No jacket needed.') : '';
  };
  let text;
  if (ask.when === 'week') {
    text = `${where}, the next 7 days:\n${(daily.weather_code || []).slice(0, 7).map((code, at) => { const chance = Number(daily.precipitation_probability_max?.[at]); return `${at < 2 ? nameOf(at) : nameOf(at).slice(0, 3)}: ${describe(code)[2]} ${round(daily.temperature_2m_max?.[at])}° / ${round(daily.temperature_2m_min?.[at])}°${chance >= 10 ? `, ${chance}%` : ''}`; }).join('\n')}`;
  } else if (ask.when === 'weekend') {
    const sat = (6 - now.getDay() + 7) % 7; const sun = (sat + 1) % 7 || 7;
    text = `${where} this weekend:\n${dayLine(sat, 'Saturday')}\n${sun < 7 ? dayLine(sun, 'Sunday') : ''}`.trim();
  } else {
    let at = index(ask.when);
    let hours = ask.hour !== undefined ? [ask.hour, ask.hour + 1] : { morning: [6, 12], afternoon: [12, 18], night: [18, 24] }[ask.part];
    // This afternoon, "in the morning" means tomorrow's.
    if (hours && at === 0 && now.getHours() >= hours[1]) { if (ask.when === 'today') at = 1; else hours = null; }
    const label = nameOf(at);
    const lines = [];
    const window = hours && data.hourly?.time ? data.hourly.time.map((time, i) => ({ i, day: time.slice(0, 10), hour: Number(time.slice(11, 13)) })).filter(slot => slot.day === data.hourly.time[at * 24]?.slice(0, 10) && slot.hour >= hours[0] && slot.hour < hours[1]) : [];
    if (window.length) {
      const temps = window.map(slot => round(data.hourly.temperature_2m?.[slot.i])); const chance = Math.max(...window.map(slot => Number(data.hourly.precipitation_probability?.[slot.i]) || 0));
      const code = Math.max(...window.map(slot => Number(data.hourly.weather_code?.[slot.i]) || 0));
      const oclock = new Date(2000, 0, 1, hours[0]).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      const day = at === 0 ? '' : `${label.toLowerCase() === 'tomorrow' ? 'tomorrow' : label} `;
      const time = ask.hour !== undefined ? `${at === 0 ? '' : `${day}`}around ${oclock}` : at === 0 ? { morning: 'this morning', afternoon: 'this afternoon', night: 'tonight' }[ask.part] : `${day}${ask.part}`;
      if (ask.wet) lines.push(answer(ask.wet, chance, code, time));
      const [low, high] = [Math.min(...temps), Math.max(...temps)];
      lines.push(`${describe(code)[2]} ${where}, ${time}: ${low === high ? high : `${low}–${high}`}${unit}, ${describe(code)[1]}${!ask.wet && chance >= 10 ? `, ${chance}% chance of rain` : ''}.`);
      const tip = tipFor(code, chance, high);
      if (tip) lines.push(tip);
    } else {
      const chance = Number(daily.precipitation_probability_max?.[at]) || 0; const code = daily.weather_code?.[at];
      if (ask.wet) lines.push(answer(ask.wet, chance, code, at === 0 ? 'today' : at === 1 ? 'tomorrow' : label));
      if (at === 0) {
        const current = data.current || {}; const [, nowWords, nowIcon] = describe(current.weather_code);
        lines.push(`${nowIcon} ${where} right now: ${round(current.temperature_2m)}${unit}${Math.abs(round(current.apparent_temperature) - round(current.temperature_2m)) >= 4 ? ` (feels like ${round(current.apparent_temperature)}${unit})` : ''}, ${nowWords}.`);
      }
      lines.push(at === 0 ? dayLine(0, 'Today') : `${where}: ${dayLine(at, label)}`);
      const tip = tipFor(code, chance, Number(daily.temperature_2m_max?.[at]));
      if (tip) lines.push(tip);
    }
    text = lines.join('\n');
  }
  const saved = savedPlace();
  return { text: `${text}${ask.setting ? `\n(I’ll use ${place.name} from now on. It stays on this device.)` : ''}`, links: [{ label: 'Forecast by Open-Meteo', href: 'https://open-meteo.com/' }, ...(saved && !ask.setting && ask.place && saved.name !== place.name ? [{ label: `Use ${place.name} from now on`, ask: `Set my weather city to ${ask.place}` }] : [])] };
}
