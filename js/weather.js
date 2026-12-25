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
const wet = code => Number(code) >= 51 && Number(code) !== 77;
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

export const savedPlace = () => { try { return JSON.parse(storage()?.getItem(PLACE_KEY) || 'null'); } catch { return null; } };
export const savePlace = place => storage()?.setItem(PLACE_KEY, JSON.stringify(place));

/** What was asked, or null: { when: 'now' | 'today' | 'tomorrow' | 'weekend' | a weekday number, place, setting, here }. */
export function weatherAsk(said) {
  const text = String(said || '').toLowerCase().replace(/[’']/g, "'").replace(/[?.!]+$/, '').trim();
  if (text.length > 90) return null;
  // "Set my weather city to Austin", "my city is Austin", "use my location for weather"
  const setting = /^(?:set|change|make)\s+my\s+(?:weather\s+)?(?:city|town|location|place)(?:\s+for weather)?\s+(?:to|as)\s+(.+)$/.exec(text) || /^(?:i live in|my city is|my weather city is)\s+(.+)$/.exec(text);
  if (setting) return { when: 'today', place: setting[1].trim(), setting: true };
  if (/^use my (?:current )?location(?: for (?:the )?weather)?$/.test(text)) return { when: 'now', here: true, setting: true };
  const asks = /\b(?:weather|forecast|temperature|temp outside)\b/.test(text) || /\b(?:will|is|does|gonna|going to)\s+it\s+(?:(?:gonna|going to)\s+)?(?:be\s+)?(?:rain|snow|storm|pour|sunny|hot|cold|warm|nice|windy)/.test(text)
    || /\b(?:how (?:hot|cold|warm) is it|is it (?:hot|cold|raining|snowing) (?:out|outside)|do i need (?:an?\s+)?(?:umbrella|jacket|coat|sweater|raincoat))\b/.test(text);
  if (!asks || /\b(?:climate|weather (?:on|in) (?:mars|space)|whether|science|explain|why does|how does|what causes|essay|homework|quiz)\b/.test(text)) return null;
  const day = DAYS.findIndex(name => new RegExp(`\\b${name.slice(0, 3)}(?:${name.slice(3)})?\\b`).test(text));
  const when = /\btomorrow\b/.test(text) ? 'tomorrow' : /\bweekend\b/.test(text) ? 'weekend' : day >= 0 ? day : /\b(?:now|right now|outside|out)\b/.test(text) && !/\btoday|tonight\b/.test(text) ? 'now' : 'today';
  const place = /\b(?:in|at|for)\s+([a-z][a-z .'-]{1,40}?)(?:\s+(?:today|tomorrow|tonight|this weekend|on \w+|right now|now))?$/.exec(text)?.[1];
  const gear = /\b(?:umbrella|raincoat)\b/.test(text) ? 'umbrella' : /\b(?:jacket|coat|sweater)\b/.test(text) ? 'jacket' : '';
  return { when, ...(gear ? { gear } : {}), ...(place && !/^(?:the|a|my|today|tomorrow|tonight|the weekend|this weekend|practice|school|church|the game|\w+day)$/.test(place) ? { place: place.trim() } : {}) };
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
  const reply = await fetcher(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&forecast_days=7&timezone=auto&temperature_unit=${unit}&wind_speed_unit=${unit === 'fahrenheit' ? 'mph' : 'kmh'}`);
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
  let text;
  if (ask.when === 'weekend') {
    const sat = (6 - now.getDay() + 7) % 7; const sun = (sat + 1) % 7 || 7;
    text = `${where} this weekend:\n${dayLine(sat, 'Saturday')}\n${sun < 7 ? dayLine(sun, 'Sunday') : ''}`.trim();
  } else {
    const at = index(ask.when);
    const label = at === 0 ? 'Today' : at === 1 ? 'Tomorrow' : DAYS[(now.getDay() + at) % 7].replace(/^./, letter => letter.toUpperCase());
    const current = data.current || {};
    const [, nowWords, nowIcon] = describe(current.weather_code);
    const lines = [];
    if (at === 0) lines.push(`${nowIcon} ${where} right now: ${round(current.temperature_2m)}${unit}${Math.abs(round(current.apparent_temperature) - round(current.temperature_2m)) >= 4 ? ` (feels like ${round(current.apparent_temperature)}${unit})` : ''}, ${nowWords}.`);
    lines.push(at === 0 ? dayLine(0, 'Today') : `${where}: ${dayLine(at, label)}`);
    const rain = Number(daily.precipitation_probability_max?.[at]);
    const high = Number(daily.temperature_2m_max?.[at]);
    const cold = unit === '°F' ? 50 : 10;
    const tip = wet(daily.weather_code?.[at]) || rain >= 50 ? 'Bring an umbrella.' : high < cold ? 'Bring a jacket.' : '';
    if (tip) lines.push(tip);
    else if (ask.gear) lines.push(ask.gear === 'umbrella' ? 'No umbrella needed.' : 'No jacket needed.');
    text = lines.join('\n');
  }
  const saved = savedPlace();
  return { text: `${text}${ask.setting ? `\n(I’ll use ${place.name} from now on. It stays on this device.)` : ''}`, links: [{ label: 'Forecast by Open-Meteo', href: 'https://open-meteo.com/' }, ...(saved && !ask.setting && ask.place && saved.name !== place.name ? [{ label: `Use ${place.name} from now on`, ask: `Set my weather city to ${ask.place}` }] : [])] };
}
