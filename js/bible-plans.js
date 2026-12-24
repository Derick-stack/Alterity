// Whole-Bible reading plans: built from a chapter count per book, so there is no data file to download.
// A plan is a list of days; each day is a list of [book, firstChapter, lastChapter] ranges.

const OT = [
  ['Genesis', 50], ['Exodus', 40], ['Leviticus', 27], ['Numbers', 36], ['Deuteronomy', 34], ['Joshua', 24], ['Judges', 21], ['Ruth', 4],
  ['1 Samuel', 31], ['2 Samuel', 24], ['1 Kings', 22], ['2 Kings', 25], ['1 Chronicles', 29], ['2 Chronicles', 36], ['Ezra', 10], ['Nehemiah', 13],
  ['Esther', 10], ['Job', 42], ['Psalms', 150], ['Proverbs', 31], ['Ecclesiastes', 12], ['Song of Solomon', 8], ['Isaiah', 66], ['Jeremiah', 52],
  ['Lamentations', 5], ['Ezekiel', 48], ['Daniel', 12], ['Hosea', 14], ['Joel', 3], ['Amos', 9], ['Obadiah', 1], ['Jonah', 4], ['Micah', 7],
  ['Nahum', 3], ['Habakkuk', 3], ['Zephaniah', 3], ['Haggai', 2], ['Zechariah', 14], ['Malachi', 4]
];
const NT = [
  ['Matthew', 28], ['Mark', 16], ['Luke', 24], ['John', 21], ['Acts', 28], ['Romans', 16], ['1 Corinthians', 16], ['2 Corinthians', 13],
  ['Galatians', 6], ['Ephesians', 6], ['Philippians', 4], ['Colossians', 4], ['1 Thessalonians', 5], ['2 Thessalonians', 3], ['1 Timothy', 6],
  ['2 Timothy', 4], ['Titus', 3], ['Philemon', 1], ['Hebrews', 13], ['James', 5], ['1 Peter', 5], ['2 Peter', 3], ['1 John', 5], ['2 John', 1],
  ['3 John', 1], ['Jude', 1], ['Revelation', 22]
];
export const BOOKS = [...OT, ...NT];

const chaptersOf = books => books.flatMap(([book, count]) => Array.from({ length: count }, (_, index) => [book, index + 1]));

/** Joins single chapters into ranges: [[John,1],[John,2],[Acts,1]] → [[John,1,2],[Acts,1,1]]. */
function toRanges(chapters) {
  const ranges = [];
  chapters.forEach(([book, chapter]) => {
    const last = ranges[ranges.length - 1];
    if (last && last[0] === book && last[2] === chapter - 1) last[2] = chapter;
    else ranges.push([book, chapter, chapter]);
  });
  return ranges;
}

/** Splits chapters as evenly as possible across a number of days, keeping their order. */
function spread(chapters, days) {
  return Array.from({ length: days }, (_, day) => toRanges(chapters.slice(Math.floor(day * chapters.length / days), Math.floor((day + 1) * chapters.length / days))));
}

const pick = names => BOOKS.filter(([book]) => names.includes(book));

export const BIBLE_PLANS = [
  { id: 'gospels-30', title: 'The Gospels in 30 days', blurb: 'Matthew, Mark, Luke and John. About 3 chapters, 10 minutes a day.', minutes: 10, build: () => spread(chaptersOf(pick(['Matthew', 'Mark', 'Luke', 'John'])), 30) },
  {
    id: 'psalms-proverbs-31', title: 'Psalms and Proverbs in a month', blurb: 'One Proverb and about five Psalms a day. About 10 minutes.', minutes: 10,
    build: () => {
      const psalms = spread(chaptersOf(pick(['Psalms'])), 31);
      return psalms.map((ranges, index) => [...ranges, ['Proverbs', index + 1, index + 1]]);
    }
  },
  { id: 'nt-90', title: 'New Testament in 90 days', blurb: 'Matthew to Revelation. About 3 chapters, 12 minutes a day.', minutes: 12, build: () => spread(chaptersOf(NT), 90) },
  { id: 'bible-365', title: 'The whole Bible in a year', blurb: 'Genesis to Revelation. 3 to 4 chapters, about 15 minutes a day.', minutes: 15, build: () => spread(chaptersOf(BOOKS), 365) }
];

const built = new Map();
export function planDays(id) {
  const plan = BIBLE_PLANS.find(item => item.id === id);
  if (!plan) return [];
  if (!built.has(id)) built.set(id, plan.build());
  return built.get(id);
}
export const planInfo = id => BIBLE_PLANS.find(item => item.id === id) || null;

/** "Genesis 1–3", "Genesis 50; Exodus 1–2", "Psalms 1–5; Proverbs 1". */
export function formatRanges(ranges) {
  return ranges.map(([book, first, last]) => `${book} ${first === last ? first : `${first}–${last}`}`).join('; ');
}

/** Opens the day's reading on BibleGateway in the translation chosen in Settings (KJV by default). */
export function passageUrl(ranges, version = 'KJV') {
  const search = ranges.map(([book, first, last]) => `${book} ${first === last ? first : `${first}-${last}`}`).join('; ');
  return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(search)}&version=${['KJV', 'WEB', 'NIV', 'ESV', 'NLT', 'NABRE', 'RSVCE', 'DRA'].includes(version) ? version : 'KJV'}`;
}

const dayNumber = key => { const [year, month, day] = key.split('-').map(Number); return Math.round(Date.UTC(year, month - 1, day) / 864e5); };

/**
 * Where a person is in their plan. The next day is the first one not yet read, so a missed day
 * waits for them instead of being skipped. "behind" compares against the calendar since the start.
 */
export function planStatus(biblePlan, today) {
  const days = planDays(biblePlan?.id);
  if (!days.length) return null;
  const done = biblePlan.done || {};
  const doneCount = Object.keys(done).filter(day => Number(day) >= 1 && Number(day) <= days.length).length;
  const next = days.findIndex((_, index) => !done[index + 1]) + 1;
  const elapsed = biblePlan.startDate ? Math.max(0, dayNumber(today) - dayNumber(biblePlan.startDate)) + 1 : 1;
  const expected = Math.min(days.length, elapsed);
  return {
    plan: planInfo(biblePlan.id), total: days.length, doneCount, complete: next === 0,
    next: next || null, ranges: next ? days[next - 1] : [], readToday: Object.values(done).includes(today),
    behind: Math.max(0, expected - doneCount)
  };
}
