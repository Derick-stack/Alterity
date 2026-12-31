import { normalizeGoal } from './goals.js';

const STORAGE_KEY = 'lassitude';
const SCHEMA_VERSION = 6;
const listeners = new Set();
export const DAILY_AREAS = ['faith', 'fitness', 'focus', 'study', 'habits'];
// The life wheel's areas (Goals page): each scored 1 to 10 now and then, to see where life feels out of balance.
export const LIFE_AREAS = [{ id: 'faith', label: 'Faith' }, { id: 'health', label: 'Health' }, { id: 'school', label: 'School or work' }, { id: 'family', label: 'Family' }, { id: 'friends', label: 'Friends' }, { id: 'rest', label: 'Rest and fun' }, { id: 'growth', label: 'Growth' }, { id: 'money', label: 'Money' }];
// Sections a person can hide in Settings when they never use them.
export const HIDEABLE = ['faith', 'workouts', 'calendar', 'future', 'challenge', 'motivation', 'partners', 'groups'];
// Pages that belong to one area. Setup hides the ones you don't pick, and picking the area brings its page back.
export const AREA_PAGES = { faith: 'faith', fitness: 'workouts' };
export const THEMES = ['midnight', 'emerald', 'royal', 'ocean', 'sunset', 'rose', 'violet'];

// Rest timer lengths in seconds: whole numbers from 0 (no rest) to 10 minutes.
const restSeconds = (value, fallback) => { const number = Number.parseInt(value, 10); return Number.isFinite(number) ? Math.max(0, Math.min(600, number)) : fallback; };

// Pounds and miles in the US, kilograms and kilometers elsewhere. Where the phone is says more than its
// language: "en-US" is the default in many countries. Without a real time zone, the language decides.
const US_ZONES = /^(America\/(New_York|Detroit|Kentucky\/\w+|Indiana\/\w+|Louisville|Indianapolis|Chicago|Menominee|North_Dakota\/\w+|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak|Puerto_Rico)|Pacific\/(Honolulu|Guam|Saipan|Pago_Pago)|US\/\w+)$/;
export function homeUnit(zone, language) {
  const usual = /^(UTC|GMT|Etc\/.*)?$/.test(zone || '') ? /^\w+(-\w{4})?-US\b/i.test(language || '') : US_ZONES.test(zone);
  return usual ? 'lb' : 'kg';
}
let localUnit = '';
const unitHere = () => {
  if (!localUnit) { try { localUnit = homeUnit(Intl.DateTimeFormat().resolvedOptions().timeZone, globalThis.navigator?.language); } catch { localUnit = 'kg'; } }
  return localUnit;
};
const usesWeights = state => arrayOrEmpty(state.workoutSessions).some(session => arrayOrEmpty(session?.exercises).some(exercise => arrayOrEmpty(exercise?.sets).some(set => Number(set?.weight) > 0)))
  || arrayOrEmpty(state.workoutRoutines).some(routine => arrayOrEmpty(routine?.exercises).some(exercise => Number(exercise?.weight) > 0));

const defaults = () => ({
  schemaVersion: SCHEMA_VERSION,
  name: '',
  xp: 0,
  theme: 'midnight',
  light: false,
  appPrefs: { mode: 'dark', textSize: 'default', reduceMotion: 'system', chatSound: false, haptics: true, chatAutoScroll: true, chatTimestamps: true, grace: false, bibleVersion: 'KJV', noAI: false, noSocial: false, familyPin: '', aiStyle: 'balanced', aiMemory: true, privateMode: false, soundTheme: 'soft', checkSounds: false, homeOrder: [], homePinned: [], smartReminders: { habits: true, tests: true, goals: true, time: '20:00' }, aiAccess: { goals: true, progress: true, study: true, workouts: true, calendar: true } },
  meridianCorrections: [],
  glossary: [],
  cardioLogs: [],
  profileGoals: [],
  starterHabits: [],
  workoutExperience: 'beginner',
  workoutDays: 3,
  reminders: { enabled: false, time: '18:00', lastSent: '' },
  onboarding: { completed: false, skipped: false, startedAt: null },
  firstWeek: { habitAdded: false, focusSession: false, workoutLogged: false, journalWritten: false, calendarEvent: false, devotionalRead: false },
  habits: {},
  habitDefinitions: [],
  habitLogs: {},
  habitFreezeWeeks: {},
  habitXP: {},
  focusXP: {},
  custom: [],
  water: {},
  journal: [],
  goals: [],
  miles: [],
  vision: [],
  calendarEvents: [],
  workoutLogs: [],
  workoutRoutines: [],
  workoutSessions: [],
  workoutPosts: [],
  workoutPrefs: { sound: false, vibration: false, equipment: 'bodyweight', unit: unitHere(), unitSet: false, warmUp: true, autoHabit: true, setRest: 90, exerciseRest: 120 },
  devotionalRead: {},
  prayer: {},
  faithPlan: { planId: '', startDate: '', completedDays: [] },
  biblePlan: { id: '', startDate: '', done: {} },
  worshipSeries: { active: '', level: 'standard', progress: {} },
  prayerEntries: [],
  prayerRequests: [],
  scriptureCards: [],
  gratitude: [],
  focusPrefs: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakEvery: 4, witherOnLeave: false, witherAfterSeconds: 60, ambientVolume: 0.2 },
  focusTasks: [],
  focusSessions: [],
  studyNotes: [],
  studyNotebooks: ['General'],
  studyCards: {},
  studyExams: {},
  studyTests: [],
  studyMissed: [],
  // Grade calculator per class: category weights (percent) and scores.
  studyGrades: {},
  dailyPicks: ['faith', 'fitness', 'focus'],
  dailyChecks: {},
  studyDays: {},
  dailyDone: {},
  gardenHistory: [],
  accountSync: { migratedUserId: '', lastSyncedAt: '' },
  plant: 0,
  chal: {},
  restDay: -1,
  tomorrowPlan: { date: '', text: '' },
  sleepLogs: {}, // { 'YYYY-MM-DD' (the morning you woke up): hours }
  yearWord: { year: 0, word: '', why: '' },
  lifeWheel: [], // [{ date, scores: { body: 7, … } }], newest first
  buildProfile: {},
  hiddenSections: [],
  floorLogs: {},
  futureLetters: [],
  studyWeights: {},
  studyPrefs: { time: '16:00', confidence: false, noHints: false },
  // Study facts the tutor chat was asked to remember (shown in Study, deletable).
  studyMemory: [],
  weeklyNote: { week: '', text: '', source: '' }
});

function objectOrEmpty(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function arrayOrEmpty(value) {
  return Array.isArray(value) ? value : [];
}

function migrate(value) {
  const previous = objectOrEmpty(value);
  const next = { ...defaults(), ...previous };
  next.schemaVersion = SCHEMA_VERSION;
  next.name = typeof next.name === 'string' ? next.name : '';
  next.xp = Number.isFinite(Number(next.xp)) ? Math.max(0, Number(next.xp)) : 0;
  next.theme = THEMES.includes(next.theme) ? next.theme : 'midnight';
  next.light = Boolean(next.light);
  const prefs = objectOrEmpty(next.appPrefs);
  next.appPrefs = {
    mode: ['system', 'dark', 'light'].includes(prefs.mode) ? prefs.mode : next.light ? 'light' : 'dark',
    textSize: ['default', 'large', 'larger'].includes(prefs.textSize) ? prefs.textSize : 'default',
    hideXP: Boolean(prefs.hideXP),
    dayStart: /^\d{2}:\d{2}$/.test(prefs.dayStart || '') ? prefs.dayStart : '06:00',
    reduceMotion: ['system', 'on'].includes(prefs.reduceMotion) ? prefs.reduceMotion : 'system',
    chatSound: Boolean(prefs.chatSound),
    haptics: prefs.haptics !== false,
    chatAutoScroll: prefs.chatAutoScroll !== false,
    chatTimestamps: prefs.chatTimestamps !== false,
    grace: Boolean(prefs.grace),
    bibleVersion: ['KJV', 'WEB', 'NIV', 'ESV', 'NLT', 'NABRE', 'RSVCE', 'DRA'].includes(prefs.bibleVersion) ? prefs.bibleVersion : 'KJV',
    noAI: Boolean(prefs.noAI),
    noSocial: Boolean(prefs.noSocial),
    familyPin: typeof prefs.familyPin === 'string' && /^[0-9a-f]{64}$/.test(prefs.familyPin) ? prefs.familyPin : '',
    aiStyle: ['balanced', 'short', 'detailed', 'simple'].includes(prefs.aiStyle) ? prefs.aiStyle : 'balanced',
    aiMemory: prefs.aiMemory !== false,
    aiLevel: ['minimal', 'standard', 'personalized', 'full'].includes(prefs.aiLevel) ? prefs.aiLevel : 'personalized',
    privateMode: Boolean(prefs.privateMode),
    soundTheme: ['soft', 'bell', 'wood', 'off'].includes(prefs.soundTheme) ? prefs.soundTheme : 'soft',
    checkSounds: Boolean(prefs.checkSounds),
    homeOrder: arrayOrEmpty(prefs.homeOrder).filter(id => typeof id === 'string').slice(0, 20),
    homePinned: arrayOrEmpty(prefs.homePinned).filter(id => typeof id === 'string').slice(0, 20),
    smartReminders: (() => { const rules = objectOrEmpty(prefs.smartReminders); return { habits: rules.habits !== false, tests: rules.tests !== false, goals: rules.goals !== false, time: /^\d{2}:\d{2}$/.test(rules.time || '') ? rules.time : '20:00' }; })(),
    aiAccess: Object.fromEntries(['goals', 'progress', 'study', 'workouts', 'calendar'].map(area => [area, objectOrEmpty(prefs.aiAccess)[area] !== false]))
  };
  // Corrections you gave Meridian on past answers (👎 + what was wrong). Up to 10, newest last.
  // Your own glossary: terms and definitions, optionally by class.
  next.glossary = arrayOrEmpty(next.glossary).filter(item => item && typeof item.term === 'string' && item.term.trim()).slice(0, 1000).map((item, index) => ({ id: typeof item.id === 'string' ? item.id : `term-${index}`, term: item.term.trim().slice(0, 80), definition: String(item.definition || '').slice(0, 600), deck: typeof item.deck === 'string' ? item.deck.slice(0, 60) : '', at: Number(item.at) || 0 }));
  next.cardioLogs = arrayOrEmpty(next.cardioLogs).filter(log => log && typeof log.type === 'string' && Number(log.minutes) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(log.date || '')).slice(0, 500).map((log, index) => ({ id: typeof log.id === 'string' ? log.id : `cardio-${index}`, type: log.type.slice(0, 20), distanceKm: Math.max(0, Number(log.distanceKm) || 0), minutes: Number(log.minutes), date: log.date }));
  next.meridianCorrections = arrayOrEmpty(next.meridianCorrections).filter(item => item && typeof item.text === 'string').slice(-10).map(item => ({ text: item.text.slice(0, 300), at: Number(item.at) || 0 }));
  next.profileGoals = arrayOrEmpty(next.profileGoals);
  next.starterHabits = arrayOrEmpty(next.starterHabits);
  next.workoutExperience = ['beginner', 'intermediate', 'advanced'].includes(next.workoutExperience) ? next.workoutExperience : 'beginner';
  next.workoutDays = Math.max(1, Math.min(7, Number.parseInt(next.workoutDays, 10) || 3));
  next.reminders = { ...defaults().reminders, ...objectOrEmpty(next.reminders) };
  next.onboarding = { ...defaults().onboarding, ...objectOrEmpty(next.onboarding) };
  next.firstWeek = { ...defaults().firstWeek, ...objectOrEmpty(next.firstWeek) };
  next.habits = objectOrEmpty(next.habits);
  next.custom = arrayOrEmpty(next.custom);
  next.habitLogs = objectOrEmpty(next.habitLogs);
  next.habitFreezeWeeks = objectOrEmpty(next.habitFreezeWeeks);
  if (Array.isArray(previous.habitLogs)) next.habitLogs = {};
  if (!Object.keys(next.habitLogs).length) {
    Object.entries(next.habits).forEach(([date, entries]) => {
      const oldDay = objectOrEmpty(entries);
      next.habitLogs[date] = Object.fromEntries(Object.entries(oldDay).map(([id, done]) => [id, { status: done ? 'yes' : 'no', note: '', updatedAt: 0 }]));
    });
  }
  next.habitDefinitions = arrayOrEmpty(next.habitDefinitions).map((habit, index) => {
    const item = objectOrEmpty(habit);
    const schedule = objectOrEmpty(item.schedule);
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `habit-${index}`,
      title: typeof item.title === 'string' ? item.title : typeof item.t === 'string' ? item.t : 'Habit',
      schedule: {
        type: ['daily', 'weekdays', 'weekly'].includes(schedule.type) ? schedule.type : 'daily',
        days: arrayOrEmpty(schedule.days).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6),
        target: Math.max(1, Math.min(7, Number.parseInt(schedule.target, 10) || 3)),
        floor: typeof schedule.floor === 'string' ? schedule.floor.slice(0, 80) : '',
        goal: typeof schedule.goal === 'string' ? schedule.goal.slice(0, 80) : ''
      },
      archived: Boolean(item.archived),
      order: Number.isFinite(Number(item.order)) ? Number(item.order) : index
    };
  });
  if (!next.habitDefinitions.length) {
    const seeded = next.starterHabits.length ? next.starterHabits : [{ id: 'workout', title: 'Workout' }, { id: 'scripture', title: 'Read scripture' }, { id: 'water', title: 'Drink 8 glasses of water' }, { id: 'focus', title: 'Focus session' }];
    next.habitDefinitions = [...seeded, ...next.custom].map((habit, index) => ({ id: String(habit.id || `habit-${index}`), title: habit.title || habit.t || 'Habit', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: index }));
  }
  next.habitXP = objectOrEmpty(next.habitXP);
  next.focusXP = objectOrEmpty(next.focusXP);
  next.custom = arrayOrEmpty(next.custom);
  next.water = objectOrEmpty(next.water);
  next.journal = arrayOrEmpty(next.journal);
  next.goals = arrayOrEmpty(next.goals).filter(goal => goal && (goal.title || goal.t)).slice(0, 100).map(normalizeGoal);
  next.miles = arrayOrEmpty(next.miles);
  const clipText = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  next.vision = arrayOrEmpty(next.vision).filter(item => item && typeof item === 'object').map((item, index) => ({
    ...item,
    id: typeof item.id === 'string' && item.id ? item.id : `vision-${index}`,
    title: clipText(item.title || item.t, 120) || 'Vision',
    committed: Boolean(item.committed),
    why: clipText(item.why, 200), trade: clipText(item.trade, 200),
    target: /^\d{4}-\d{2}$/.test(item.target || '') ? item.target : '',
    area: ['fitness', 'study', 'faith', 'focus', 'other'].includes(item.area) ? item.area : 'other',
    steps: arrayOrEmpty(item.steps).filter(step => step && typeof step === 'object').slice(0, 8).map(step => ({ when: clipText(step.when, 40), text: clipText(step.text, 200) })).filter(step => step.text),
    habit: item.habit && typeof item.habit.title === 'string' ? { title: clipText(item.habit.title, 60), floor: clipText(item.habit.floor, 80) } : null,
    habitId: clipText(item.habitId, 80),
    reviews: Object.fromEntries(Object.entries(objectOrEmpty(item.reviews)).filter(([week, score]) => /^\d{4}-\d{2}-\d{2}$/.test(week) && [0, 1, 2].includes(score)).slice(-26))
  }));
  next.futureLetters = arrayOrEmpty(next.futureLetters).filter(letter => letter && typeof letter.text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(letter.opens || '')).slice(0, 30).map((letter, index) => ({
    id: typeof letter.id === 'string' && letter.id ? letter.id : `letter-${index}`, text: letter.text.slice(0, 4000),
    written: /^\d{4}-\d{2}-\d{2}$/.test(letter.written || '') ? letter.written : letter.opens, opens: letter.opens, opened: Boolean(letter.opened)
  }));
  next.calendarEvents = arrayOrEmpty(next.calendarEvents).map((event, index) => {
    const { skip, ...item } = objectOrEmpty(event);
    const skipped = arrayOrEmpty(skip).filter(day => /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(-60); // single days taken out of a repeating event
    const recurrence = objectOrEmpty(item.recurrence);
    const frequency = ['none', 'daily', 'weekly', 'monthly', 'yearly'].includes(recurrence.frequency) ? recurrence.frequency : 'none';
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `event-${index}`,
      title: typeof item.title === 'string' ? item.title : 'Untitled event',
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : getDayKey(),
      type: ['workout', 'faith', 'focus', 'deadline', 'custom'].includes(item.type) ? item.type : 'custom',
      time: item.time === '' || /^\d{2}:\d{2}$/.test(item.time || '') ? item.time : '09:00', // '' is an all-day event
      recurrence: {
        frequency,
        interval: Math.max(1, Math.min(30, Number.parseInt(recurrence.interval, 10) || 1)),
        days: arrayOrEmpty(recurrence.days).filter(day => ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].includes(day)),
        until: /^\d{4}-\d{2}-\d{2}$/.test(recurrence.until || '') ? recurrence.until : '',
        // "The first Sunday of every month": which ones (1–4, or 0 for the last).
        ...(frequency === 'monthly' && arrayOrEmpty(recurrence.nth).some(count => [0, 1, 2, 3, 4].includes(count)) ? { nth: [...new Set(arrayOrEmpty(recurrence.nth).filter(count => [0, 1, 2, 3, 4].includes(count)))].sort() } : {})
      },
      reminder: Boolean(item.reminder),
      remindedFor: typeof item.remindedFor === 'string' ? item.remindedFor : '',
      ...(skipped.length ? { skip: skipped } : {})
    };
  });
  next.workoutLogs = arrayOrEmpty(next.workoutLogs);
  next.workoutRoutines = arrayOrEmpty(next.workoutRoutines).map((routine, index) => {
    const item = objectOrEmpty(routine);
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `routine-${index}`,
      title: typeof item.title === 'string' ? item.title : 'My routine',
      days: arrayOrEmpty(item.days).map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6),
      exercises: arrayOrEmpty(item.exercises).map(exercise => {
        const entry = objectOrEmpty(exercise);
        return { ...entry, id: String(entry.id || ''), sets: Math.max(1, Number.parseInt(entry.sets, 10) || 3), reps: Math.max(1, Number.parseInt(entry.reps, 10) || 10), unit: entry.unit === 'seconds' ? 'seconds' : 'reps', weight: Math.max(0, Number(entry.weight) || 0), rest: Math.max(0, Number.parseInt(entry.rest, 10) || 60), notes: typeof entry.notes === 'string' ? entry.notes : '' };
      }),
      active: item.active !== false
    };
  });
  next.workoutSessions = arrayOrEmpty(next.workoutSessions).map((session, index) => {
    const item = objectOrEmpty(session);
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `session-${index}`,
      title: typeof item.title === 'string' ? item.title : 'Workout session',
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : getDayKey(),
      startedAt: Number.isFinite(Number(item.startedAt)) ? Number(item.startedAt) : Date.now(),
      finishedAt: Number.isFinite(Number(item.finishedAt)) ? Number(item.finishedAt) : Date.now(),
      durationSeconds: Math.max(0, Number(item.durationSeconds) || 0),
      volume: Math.max(0, Number(item.volume) || 0),
      prs: arrayOrEmpty(item.prs),
      exercises: arrayOrEmpty(item.exercises).map(exercise => {
        const entry = objectOrEmpty(exercise);
        return {
          ...entry,
          id: String(entry.id || ''),
          name: typeof entry.name === 'string' ? entry.name : 'Exercise',
          muscle: typeof entry.muscle === 'string' ? entry.muscle : 'Other',
          unit: entry.unit === 'seconds' ? 'seconds' : 'reps',
          sets: arrayOrEmpty(entry.sets).map(set => {
            const result = objectOrEmpty(set);
            return { reps: Math.max(0, Number(result.reps) || 0), weight: Math.max(0, Number(result.weight) || 0), unit: result.unit === 'seconds' ? 'seconds' : 'reps' };
          })
        };
      })
    };
  });
  next.workoutPosts = arrayOrEmpty(next.workoutPosts).map((post, index) => {
    const item = objectOrEmpty(post);
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `post-${index}`,
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date || '') ? item.date : getDayKey(),
      text: typeof item.text === 'string' ? item.text : '',
      mood: typeof item.mood === 'string' ? item.mood : 'steady',
      energy: Math.max(1, Math.min(10, Number.parseInt(item.energy, 10) || 7)),
      exercises: arrayOrEmpty(item.exercises),
      photo: typeof item.photo === 'string' && /^data:image\/(?:jpeg|png|webp);base64,/.test(item.photo) && item.photo.length < 1_000_000 ? item.photo : '',
      private: true
    };
  });
  const savedUnit = objectOrEmpty(previous.workoutPrefs).unit; // not the default: an old save may never have had one
  const workoutPrefs = { ...defaults().workoutPrefs, ...objectOrEmpty(next.workoutPrefs) };
  next.workoutPrefs = { sound: Boolean(workoutPrefs.sound), vibration: Boolean(workoutPrefs.vibration), equipment: ['gym', 'dumbbells', 'bodyweight'].includes(workoutPrefs.equipment) ? workoutPrefs.equipment : 'bodyweight', unit: savedUnit === 'lb' ? 'lb' : workoutPrefs.unitSet || usesWeights(next) ? 'kg' : unitHere(), unitSet: Boolean(workoutPrefs.unitSet), warmUp: workoutPrefs.warmUp !== false, autoHabit: workoutPrefs.autoHabit !== false, setRest: restSeconds(workoutPrefs.setRest, 90), exerciseRest: restSeconds(workoutPrefs.exerciseRest, 120), avoid: arrayOrEmpty(workoutPrefs.avoid).filter(joint => ['knees', 'shoulders', 'back', 'wrists'].includes(joint)) };
  next.devotionalRead = objectOrEmpty(next.devotionalRead);
  next.prayer = objectOrEmpty(next.prayer);
  next.faithPlan = { ...defaults().faithPlan, ...objectOrEmpty(next.faithPlan), completedDays: arrayOrEmpty(next.faithPlan?.completedDays) };
  const worship = objectOrEmpty(next.worshipSeries);
  next.worshipSeries = {
    active: typeof worship.active === 'string' ? worship.active : '',
    level: ['gentle', 'standard', 'push'].includes(worship.level) ? worship.level : next.workoutExperience === 'advanced' ? 'push' : 'standard',
    progress: Object.fromEntries(Object.entries(objectOrEmpty(worship.progress)).map(([id, days]) => [id, arrayOrEmpty(days).map(Number).filter(Number.isInteger)]))
  };
  next.prayerEntries = arrayOrEmpty(next.prayerEntries);
  next.prayerRequests = arrayOrEmpty(next.prayerRequests);
  next.scriptureCards = arrayOrEmpty(next.scriptureCards);
  next.gratitude = arrayOrEmpty(next.gratitude);
  const focusPrefs = { ...defaults().focusPrefs, ...objectOrEmpty(next.focusPrefs) };
  next.focusPrefs = {
    focusMinutes: Math.max(1, Math.min(120, Number.parseInt(focusPrefs.focusMinutes, 10) || 25)),
    shortBreakMinutes: Math.max(1, Math.min(60, Number.parseInt(focusPrefs.shortBreakMinutes, 10) || 5)),
    longBreakMinutes: Math.max(1, Math.min(90, Number.parseInt(focusPrefs.longBreakMinutes, 10) || 15)),
    longBreakEvery: Math.max(2, Math.min(8, Number.parseInt(focusPrefs.longBreakEvery, 10) || 4)),
    witherOnLeave: Boolean(focusPrefs.witherOnLeave),
    witherAfterSeconds: Math.max(10, Math.min(3600, Number.parseInt(focusPrefs.witherAfterSeconds, 10) || 60)),
    ambientVolume: Math.max(0, Math.min(1, Number.isFinite(Number(focusPrefs.ambientVolume)) ? Number(focusPrefs.ambientVolume) : 0.2))
  };
  next.focusTasks = arrayOrEmpty(next.focusTasks);
  next.studyNotes = arrayOrEmpty(next.studyNotes).filter(note => note && typeof note.id === 'string').map(note => ({
    id: note.id,
    title: typeof note.title === 'string' ? note.title.slice(0, 120) : '',
    body: typeof note.body === 'string' ? note.body.slice(0, 20000) : '',
    notebook: typeof note.notebook === 'string' && note.notebook ? note.notebook : 'General',
    // A unit inside the class, like "Stoichiometry" in Chemistry.
    unit: typeof note.unit === 'string' ? note.unit.trim().slice(0, 60) : '',
    pinned: Boolean(note.pinned),
    skipCards: arrayOrEmpty(note.skipCards).filter(id => typeof id === 'string'),
    ...(Array.isArray(note.aiCards) && note.aiCards.length ? { aiCards: note.aiCards.filter(card => typeof card?.front === 'string' && typeof card?.back === 'string').slice(0, 40) } : {}),
    createdAt: Number(note.createdAt) || Date.now(),
    updatedAt: Number(note.updatedAt) || Date.now()
  }));
  next.studyNotebooks = [...new Set(['General', ...arrayOrEmpty(next.studyNotebooks).filter(name => typeof name === 'string' && name.trim()).map(name => name.trim().slice(0, 40)), ...next.studyNotes.map(note => note.notebook)])];
  next.studyCards = objectOrEmpty(next.studyCards);
  // Test dates per deck: { 'Biology': '2027-01-20' }.
  // Mastery tests: multiple-choice questions, the best full-test score and why questions were missed.
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const REASONS = ['misread', 'forgot', 'time', 'concept'];
  // Tutor quiz questions you missed, kept (and synced). Each comes back 1, then 3, then 7 days later;
  // right on all three reviews clears it, and a miss starts it over at 1 day.
  next.studyMissed = arrayOrEmpty(next.studyMissed).filter(item => item && typeof item.question === 'string' && item.question.trim()
    && Array.isArray(item.choices) && item.choices.length === 4 && Number.isInteger(item.answer) && item.answer >= 0 && item.answer <= 3).slice(-300).map(item => ({
    id: typeof item.id === 'string' ? item.id.slice(0, 40) : `m-${Math.abs([...item.question].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 7))}`,
    deck: typeof item.deck === 'string' && item.deck ? item.deck.slice(0, 40) : 'General',
    topic: typeof item.topic === 'string' ? item.topic.slice(0, 160) : '',
    question: item.question.slice(0, 600),
    choices: item.choices.map(choice => String(choice).slice(0, 300)),
    answer: item.answer,
    explanations: Array.isArray(item.explanations) && item.explanations.length === 4 ? item.explanations.map(text => String(text).slice(0, 500)) : ['', '', '', ''],
    misses: Math.max(1, Math.min(999, Number.parseInt(item.misses, 10) || 1)),
    stage: Math.max(0, Math.min(2, Number.parseInt(item.stage ?? item.streak, 10) || 0)),
    lastMissed: Number.isFinite(Number(item.lastMissed)) ? Number(item.lastMissed) : Date.now(),
    due: Number.isFinite(Number(item.due)) && Number(item.due) > 0 ? Number(item.due) : (Number(item.lastMissed) || Date.now()) + 864e5,
    // Why it was missed (the student's own label), and whether they were sure or guessing.
    reasons: Object.fromEntries(['concept', 'careless', 'misread'].map(reason => [reason, Math.max(0, Math.min(999, Number.parseInt(item.reasons?.[reason], 10) || 0))])),
    sureWrong: item.sureWrong === true,
    guessed: item.guessed === true
  }));
  next.studyTests = arrayOrEmpty(next.studyTests).filter(test => test && typeof test.id === 'string').slice(0, 30).map(test => ({
    id: test.id.slice(0, 40), title: text(test.title, 80) || 'Practice test', deck: text(test.deck, 40) || 'General',
    difficulty: ['easy', 'medium', 'hard', 'mixed'].includes(test.difficulty) ? test.difficulty : 'mixed',
    source: ['ai', 'shared'].includes(test.source) ? test.source : 'cards', createdAt: Number(test.createdAt) || Date.now(),
    // Timed tests: seconds allowed per question (0 = untimed).
    timer: [0, 30, 60, 90].includes(Number(test.timer)) ? Number(test.timer) : 0,
    best: Math.max(0, Math.min(100, Number(test.best) || 0)), mastered: Boolean(test.mastered), attempts: Math.max(0, Number(test.attempts) || 0),
    mistakes: Object.fromEntries(REASONS.map(reason => [reason, Math.max(0, Number(test.mistakes?.[reason]) || 0)])),
    weak: Object.fromEntries(Object.entries(objectOrEmpty(test.weak)).filter(([topic, count]) => topic && Number(count) > 0).slice(0, 40).map(([topic, count]) => [topic.slice(0, 60), Number(count)])),
    questions: arrayOrEmpty(test.questions).filter(question => question && typeof question.q === 'string' && Array.isArray(question.choices) && question.choices.length === 4 && Number.isInteger(question.answer) && question.answer >= 0 && question.answer < 4).slice(0, 40).map((question, index) => ({
      id: text(question.id, 40) || `q${index}`, q: text(question.q, 300), choices: question.choices.map(choice => text(String(choice), 200)), answer: question.answer,
      explain: text(question.explain, 300), topic: text(question.topic, 60), level: ['easy', 'medium', 'hard'].includes(question.level) ? question.level : 'medium'
    }))
  })).filter(test => test.questions.length);
  const GRADE_PARTS = ['tests', 'quizzes', 'homework'];
  next.studyGrades = Object.fromEntries(Object.entries(objectOrEmpty(next.studyGrades)).filter(([name, entry]) => typeof name === 'string' && name && entry && typeof entry === 'object').slice(0, 60).map(([name, entry]) => [name.slice(0, 40), {
    weights: Object.fromEntries(GRADE_PARTS.map((part, index) => [part, Math.max(0, Math.min(100, Number.isFinite(Number(entry.weights?.[part])) ? Number(entry.weights[part]) : [55, 35, 10][index]))])),
    scores: Object.fromEntries(GRADE_PARTS.map(part => [part, arrayOrEmpty(entry.scores?.[part]).map(Number).filter(score => Number.isFinite(score) && score >= 0 && score <= 150).slice(0, 60)])),
    target: Math.max(50, Math.min(100, Number(entry.target) || 90))
  }]));
  next.studyExams = Object.fromEntries(Object.entries(objectOrEmpty(next.studyExams)).filter(([deck, date]) => typeof deck === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date || '')).slice(0, 100));
  // The Daily Three: which three areas Home asks for, manual check-offs per day, study reviews per day, finished days.
  const picks = arrayOrEmpty(next.dailyPicks).filter(area => DAILY_AREAS.includes(area));
  next.dailyPicks = [...new Set(picks)].length === 3 ? [...new Set(picks)] : defaults().dailyPicks;
  const dayMap = (value, keep) => Object.fromEntries(Object.entries(objectOrEmpty(value)).filter(([day, entry]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && keep(entry)).slice(-400));
  next.dailyChecks = dayMap(next.dailyChecks, entry => entry && typeof entry === 'object');
  next.studyDays = dayMap(next.studyDays, entry => Number(entry) > 0);
  next.dailyDone = dayMap(next.dailyDone, Boolean);
  next.focusSessions = arrayOrEmpty(next.focusSessions);
  next.gardenHistory = arrayOrEmpty(next.gardenHistory);
  next.accountSync = { ...defaults().accountSync, ...objectOrEmpty(next.accountSync) };
  next.plant = Number.isFinite(Number(next.plant)) ? Math.max(0, Number(next.plant)) : 0;
  next.chal = objectOrEmpty(next.chal);
  // Whole-Bible plans: which plan, when it started, and the date each plan day was read.
  const bible = objectOrEmpty(next.biblePlan);
  next.biblePlan = {
    id: typeof bible.id === 'string' && /^[a-z0-9-]{1,30}$/.test(bible.id) ? bible.id : '',
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(bible.startDate || '') ? bible.startDate : '',
    done: Object.fromEntries(Object.entries(objectOrEmpty(bible.done)).filter(([day, date]) => /^\d{1,3}$/.test(day) && /^\d{4}-\d{2}-\d{2}$/.test(date || '')))
  };
  // One planned rest day a week (0 = Sunday … 6 = Saturday, -1 = none) that never breaks the Daily Three streak.
  next.restDay = Number.isInteger(next.restDay) && next.restDay >= 0 && next.restDay <= 6 ? next.restDay : -1;
  next.studyWeights = Object.fromEntries(Object.entries(objectOrEmpty(next.studyWeights)).filter(([name, weight]) => name && ['quiz', 'test', 'final', 'ap'].includes(weight)).slice(0, 100));
  next.studyPrefs = { time: ['07:00', '16:00', '19:00'].includes(next.studyPrefs?.time) ? next.studyPrefs.time : '16:00', confidence: next.studyPrefs?.confidence === true, noHints: next.studyPrefs?.noHints === true };
  // Music was taken out: drop the playlists saved before.
  delete next.musicPlaylists;
  delete next.musicPrefs;
  next.studyMemory = arrayOrEmpty(next.studyMemory).filter(item => item && typeof item.text === 'string' && item.text.trim()).slice(-20).map(item => ({
    id: typeof item.id === 'string' ? item.id.slice(0, 40) : `mem-${Math.random().toString(36).slice(2, 10)}`, text: item.text.trim().slice(0, 200), at: Number(item.at) || Date.now()
  }));
  next.floorLogs = Object.fromEntries(Object.entries(objectOrEmpty(next.floorLogs)).filter(([key, day]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && day && typeof day === 'object').map(([key, day]) => [key, Object.fromEntries(Object.entries(day).filter(([, on]) => on === true))]));
  next.hiddenSections = [...new Set(arrayOrEmpty(next.hiddenSections).filter(id => HIDEABLE.includes(id)))];
  const body = objectOrEmpty(next.buildProfile);
  next.buildProfile = {
    build: typeof body.build === 'string' ? body.build.slice(0, 20) : '', sport: typeof body.sport === 'string' ? body.sport.slice(0, 20) : '', age: ['under-16', '16-17', '18-29', '30+'].includes(body.age) ? body.age : '',
    height: typeof body.height === 'string' ? body.height.slice(0, 12) : '', weight: typeof body.weight === 'string' ? body.weight.slice(0, 12) : '',
    days: Math.min(6, Math.max(2, Number(body.days) || 3)), minutes: [30, 45, 60].includes(Number(body.minutes)) ? Number(body.minutes) : 45
  };
  next.sleepLogs = Object.fromEntries(Object.entries(objectOrEmpty(next.sleepLogs)).filter(([day, hours]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number(hours) > 0 && Number(hours) <= 24).map(([day, hours]) => [day, Math.round(Number(hours) * 4) / 4]).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 800));
  const word = objectOrEmpty(next.yearWord);
  next.yearWord = { year: Number.isInteger(Number(word.year)) ? Number(word.year) : 0, word: typeof word.word === 'string' ? word.word.trim().slice(0, 30) : '', why: typeof word.why === 'string' ? word.why.trim().slice(0, 200) : '' };
  next.lifeWheel = arrayOrEmpty(next.lifeWheel).filter(entry => entry && /^\d{4}-\d{2}-\d{2}$/.test(entry.date || '')).map(entry => ({ date: entry.date, scores: Object.fromEntries(Object.entries(objectOrEmpty(entry.scores)).filter(([area, value]) => LIFE_AREAS.some(item => item.id === area) && Number(value) >= 1 && Number(value) <= 10).map(([area, value]) => [area, Math.round(Number(value))])) })).filter(entry => Object.keys(entry.scores).length).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 60);
  const plan = objectOrEmpty(next.tomorrowPlan);
  next.tomorrowPlan = { date: /^\d{4}-\d{2}-\d{2}$/.test(plan.date || '') ? plan.date : '', text: typeof plan.text === 'string' ? plan.text.slice(0, 120) : '' };
  const note = objectOrEmpty(next.weeklyNote);
  next.weeklyNote = { week: typeof note.week === 'string' ? note.week.slice(0, 10) : '', text: typeof note.text === 'string' ? note.text.slice(0, 1200) : '', source: ['ai', 'local', 'grace'].includes(note.source) ? note.source : '' };
  return next;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

// The saved text as this tab last read or wrote it. Anything else in storage came from another tab.
let lastSaved = null;
// Whether this browser is keeping what you do: '' (yes), 'blocked' (private browsing or site data turned off: nothing
// lasts past this page), 'full' (the last change didn't fit) or 'nearly-full'. The page shows it (ui.js).
let saveProblem = '';
const problemListeners = new Set();
// Browsers give a site about 5 MB here, counted as 2 bytes a character: past 2 million characters, say so early.
const NEARLY_FULL = 2_000_000;
function setSaveProblem(problem) {
  if (problem === saveProblem) return;
  saveProblem = problem;
  problemListeners.forEach(listener => listener(problem));
}
/** '' when saving works; else 'blocked', 'full' or 'nearly-full'. */
export function getSaveProblem() { return saveProblem; }
export function onSaveProblem(listener) { problemListeners.add(listener); return () => problemListeners.delete(listener); }
// A tiny test save: refused too means this browser saves nothing for the site, not that it's full.
function canSaveAtAll() {
  try { localStorage.setItem('alterity-probe', '1'); localStorage.removeItem('alterity-probe'); return true; } catch { return false; }
}

function persist() {
  try {
    const text = JSON.stringify(state);
    localStorage.setItem(STORAGE_KEY, text);
    lastSaved = text;
    setSaveProblem(text.length > NEARLY_FULL ? 'nearly-full' : '');
    return true;
  } catch {
    setSaveProblem(canSaveAtAll() ? 'full' : 'blocked');
    return false;
  }
}

/** Takes over what another tab saved since, so this tab never writes its older copy over it. True when it did. */
function catchUp() {
  let text;
  try { text = localStorage.getItem(STORAGE_KEY); } catch { return false; }
  if (text === lastSaved) return false;
  // Gone: signed out of a shared computer in another tab. It isn't brought back from here.
  if (text === null) { state = defaults(); lastSaved = null; return true; }
  try { state = migrate(JSON.parse(text)); } catch { return false; }
  lastSaved = text;
  return true;
}
/** The same, and shows it on the page. Runs when another tab saves and when you come back to this one. */
export function refreshState() {
  if (!catchUp()) return false;
  listeners.forEach(listener => listener(state));
  return true;
}
// Runs when you come back to a tab whose data was changed in another one.
let elsewhere = false;
let whenBack = () => {};
export const onOtherTab = show => { whenBack = show; };
const back = () => { if (document.hidden) return; if (refreshState()) elsewhere = true; if (elsewhere) { elsewhere = false; whenBack(); } };
globalThis.window?.addEventListener?.('storage', event => {
  if ((event.key !== STORAGE_KEY && event.key !== null) || !refreshState()) return;
  if (lastSaved === null) location.reload(); // signed out there: back to the sign-in page, like that tab
  else elsewhere = true;
});
globalThis.document?.addEventListener?.('visibilitychange', back);
globalThis.window?.addEventListener?.('pageshow', event => { if (event.persisted) back(); });

// The sign-in page, Privacy and Terms open before you've chosen how to use Alterity (js/gate.js). Looking at them leaves a
// new browser as it was, so the first page of the app still asks. Your first real change there is saved like anywhere else.
const beforeChoosing = () => Boolean(globalThis.document?.querySelector) && !document.querySelector('script[src$="js/gate.js"]');

function readInitialState() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : null;
    const next = migrate(parsed);
    if (saved === null && beforeChoosing()) return next;
    if (!saved || !parsed || parsed.schemaVersion !== SCHEMA_VERSION) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
    lastSaved = localStorage.getItem(STORAGE_KEY);
    return next;
  } catch {
    return defaults();
  }
}

let state = readInitialState();
if (!canSaveAtAll()) saveProblem = 'blocked';
else if ((lastSaved || '').length > NEARLY_FULL) saveProblem = 'nearly-full';

export function getState() {
  return state;
}

export function getDayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function update(mutator) {
  catchUp();
  const draft = clone(state);
  mutator(draft);
  state = migrate(draft);
  const saved = persist();
  listeners.forEach(listener => listener(state));
  return saved;
}

/**
 * Takes an item out of a saved list by what it is, never by its place: another tab or device may have changed the list
 * since the page was drawn. Returns a function that puts it back where it was, or null when it was already gone.
 */
export function removeItem(list, item) {
  let at = -1; let gone = null;
  const it = entry => (item.id ? entry.id === item.id : JSON.stringify(entry) === JSON.stringify(item));
  if (!state[list].some(it)) return null;
  update(draft => { at = draft[list].findIndex(it); if (at >= 0) [gone] = draft[list].splice(at, 1); });
  if (!gone) return null;
  return () => { if (gone.id && state[list].some(it)) return; update(draft => { draft[list].splice(Math.min(at, draft[list].length), 0, gone); }); };
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setHabitOnDraft(draft, id, complete, key = getDayKey()) {
  draft.habits[key] ??= {};
  draft.habitXP[key] ??= {};
  if (Boolean(draft.habits[key][id]) === complete) return false;
  draft.habits[key][id] = complete;
  if (complete && !draft.habitXP[key][id]) {
    draft.habitXP[key][id] = true;
    draft.xp += 5;
  }
  return true;
}

// Habits, streaks and Progress read habitLogs, so automatic completions must log there too.
function logHabitOnDraft(draft, id, complete, key = getDayKey()) {
  const status = complete ? 'yes' : 'no';
  const existing = draft.habitLogs[key]?.[id];
  if (existing?.status === status) return;
  draft.habitLogs[key] ??= {};
  draft.habitLogs[key][id] = { status, note: existing?.note || '', updatedAt: Date.now(), freeze: false };
}

export function setHabit(id, complete) {
  return update(draft => {
    setHabitOnDraft(draft, id, complete);
    logHabitOnDraft(draft, id, complete);
  });
}

// The habit a finished workout should check off: the starter "Workout" habit, or one the visitor named like it.
export function findWorkoutHabit(current = state) {
  const active = current.habitDefinitions.filter(habit => !habit.archived);
  return active.find(habit => habit.id === 'workout') || active.find(habit => /^(workout|exercise|work out|train)/i.test(habit.title.trim())) || null;
}

// Marks the workout habit done for a day. Returns the habit when this changed something, otherwise null.
export function completeWorkoutHabit(date = getDayKey()) {
  const habit = findWorkoutHabit();
  if (!habit || state.habitLogs[date]?.[habit.id]?.status === 'yes') return null;
  update(draft => {
    setHabitOnDraft(draft, habit.id, true, date);
    logHabitOnDraft(draft, habit.id, true, date);
  });
  return habit;
}

export function logHabit(id, status, note = '', date = getDayKey(), { floor = false } = {}) {
  if (!['yes', 'no', 'skip'].includes(status)) return false;
  update(draft => {
    draft.floorLogs[date] ??= {};
    if (floor && status === 'yes') draft.floorLogs[date][id] = true;
    else delete draft.floorLogs[date][id];
    draft.habitLogs[date] ??= {};
    draft.habitLogs[date][id] = { status, note: String(note).slice(0, 500), updatedAt: Date.now(), freeze: false };
    setHabitOnDraft(draft, id, status === 'yes', date);
  });
  return true;
}

export function clearHabitLog(id, date = getDayKey()) {
  return update(draft => {
    if (draft.habitLogs[date]) delete draft.habitLogs[date][id];
    if (draft.floorLogs[date]) delete draft.floorLogs[date][id];
    if (draft.habits[date]) draft.habits[date][id] = false;
  });
}

export function setWater(amount) {
  return update(draft => {
    const key = getDayKey();
    draft.water[key] = Math.max(0, Math.min(99, Number(amount) || 0));
    if (draft.water[key] >= 8 || draft.habits[key]?.water) {
      const complete = draft.water[key] >= 8;
      setHabitOnDraft(draft, 'water', complete, key);
      draft.habitLogs[key] ??= {};
      draft.habitLogs[key].water = { status: complete ? 'yes' : 'no', note: '', updatedAt: Date.now(), freeze: false };
    }
  });
}

export function finishFocusSession(session) {
  return update(draft => {
    const type = session.type === 'break' ? 'break' : 'focus';
    const key = session.date || getDayKey();
    const saved = {
      id: session.id || `focus-${Date.now()}`,
      type,
      date: key,
      startedAt: Number(session.startedAt) || Date.now(),
      finishedAt: Number(session.finishedAt) || Date.now(),
      focusMinutes: Math.max(0, Number(session.focusMinutes) || 0),
      durationSeconds: Math.max(0, Number(session.durationSeconds) || 0),
      taskId: session.taskId || '',
      withered: Boolean(session.withered)
    };
    draft.focusSessions.unshift(saved);
    if (type === 'focus') {
      draft.firstWeek.focusSession = true;
      setHabitOnDraft(draft, 'focus', true, key);
      logHabitOnDraft(draft, 'focus', true, key);
      draft.gardenHistory.unshift({ sessionId: saved.id, date: key, outcome: saved.withered ? 'withered' : 'grown' });
      if (!saved.withered) draft.plant += 1;
      if (!draft.focusXP[key]) {
        draft.focusXP[key] = true;
        draft.xp += Math.min(45, Math.max(1, saved.focusMinutes));
      }
    }
  });
}

export function completeFocus(minutes) {
  return finishFocusSession({ type: 'focus', focusMinutes: minutes, durationSeconds: Number(minutes) * 60 });
}

export function finishOnboarding(preferences = {}, skipped = false) {
  return update(draft => {
    if (typeof preferences.name === 'string') draft.name = preferences.name.trim().slice(0, 40);
    if (Array.isArray(preferences.goals)) draft.profileGoals = preferences.goals;
    if (Array.isArray(preferences.starterHabits)) {
      draft.starterHabits = preferences.starterHabits;
      if (preferences.starterHabits.length) {
        // The default habits are created before setup runs; swap in the ones the person chose,
        // but keep any habit that already has logged days.
        const logged = new Set(Object.values(draft.habitLogs).flatMap(day => Object.keys(day)));
        const kept = draft.habitDefinitions.filter(habit => logged.has(habit.id) && !preferences.starterHabits.some(item => item.id === habit.id));
        draft.habitDefinitions = [...preferences.starterHabits.map(item => ({ id: item.id, title: item.title, schedule: { type: 'daily', days: [], target: 3 }, archived: false })), ...kept]
          .map((habit, order) => ({ ...habit, order }));
      }
    }
    if (preferences.workoutExperience) draft.workoutExperience = preferences.workoutExperience;
    if (preferences.workoutDays) draft.workoutDays = preferences.workoutDays;
    if (['bodyweight', 'dumbbells', 'gym'].includes(preferences.equipment)) draft.workoutPrefs.equipment = preferences.equipment;
    if (preferences.reminders) draft.reminders = { ...draft.reminders, ...preferences.reminders };
    if (isThree(preferences.dailyPicks)) setThree(draft, preferences.dailyPicks, { hideRest: true });
    draft.onboarding = { completed: true, skipped, startedAt: draft.onboarding.startedAt || Date.now() };
  });
}

export function markFirstWeek(task) {
  if (!Object.hasOwn(defaults().firstWeek, task)) return false;
  update(draft => { draft.firstWeek[task] = true; });
  return true;
}

export function recordWorkout(title, minutes, date = getDayKey()) {
  return update(draft => {
    draft.workoutLogs.unshift({ id: `workout-${Date.now()}`, title, minutes, date });
    draft.firstWeek.workoutLogged = true;
  });
}

const stampOf = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
export function addCalendarEvent(event) {
  return update(draft => {
    // Adding something that already happened today shouldn't ring straight away.
    const passed = event.reminder && !event.remindedFor && `${event.date} ${event.time || '09:00'}` <= stampOf(new Date());
    draft.calendarEvents.unshift({ ...event, ...(passed ? { remindedFor: getDayKey() } : {}), id: event.id || `event-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
    draft.firstWeek.calendarEvent = true;
  });
}

export function updateCalendarEvent(id, changes) {
  return update(draft => {
    const event = draft.calendarEvents.find(item => item.id === id);
    if (event) Object.assign(event, changes);
  });
}

const isThree = picks => Array.isArray(picks) && picks.length === 3 && new Set(picks).size === 3 && picks.every(area => DAILY_AREAS.includes(area));
function setThree(draft, picks, { hideRest = false } = {}) {
  draft.dailyPicks = [...picks];
  const shown = picks.map(area => AREA_PAGES[area]).filter(Boolean);
  const rest = hideRest ? Object.values(AREA_PAGES).filter(page => !shown.includes(page)) : [];
  draft.hiddenSections = [...draft.hiddenSections.filter(page => !shown.includes(page) && !rest.includes(page)), ...rest];
}
/** Changes the Daily Three. Anything but three different areas is ignored. */
export function pickThree(picks) {
  if (!isThree(picks)) return false;
  return update(draft => setThree(draft, picks));
}

export function toggleDailyCheck(area, done, date = getDayKey()) {
  return update(draft => {
    const day = { ...(draft.dailyChecks[date] || {}) };
    if (done) day[area] = true; else delete day[area];
    if (Object.keys(day).length) draft.dailyChecks[date] = day; else delete draft.dailyChecks[date];
  });
}

export function logStudyReview(date = getDayKey()) {
  return update(draft => { draft.studyDays[date] = (Number(draft.studyDays[date]) || 0) + 1; });
}

export function markDayComplete(date = getDayKey()) {
  return update(draft => {
    if (draft.dailyDone[date]) return;
    draft.dailyDone[date] = true;
    draft.xp += 30;
  });
}

export function markDevotionalRead() {
  return update(draft => {
    draft.devotionalRead[getDayKey()] = true;
    draft.firstWeek.devotionalRead = true;
  });
}

export function completeChallenge() {
  const key = getDayKey();
  if (state.chal[key]) return false;
  update(draft => {
    draft.chal[key] = true;
    draft.xp += 20;
  });
  return true;
}

// What's unfinished on this device (a focus timer or workout in js/in-progress.js, half-written words in
// js/drafts.js) is saved apart from the rest, but erased with it.
export const RUN_KEYS = { focus: 'alterity-focus-run', workout: 'alterity-workout-run', study: 'alterity-study-run', drafts: 'alterity-drafts' };

export function clearData() {
  const previous = clone(state);
  state = defaults();
  persist();
  Object.values(RUN_KEYS).forEach(key => { try { localStorage.removeItem(key); } catch { /* storage blocked */ } });
  listeners.forEach(listener => listener(state));
  return previous;
}

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Backups are untrusted files: copy only plain JSON data, drop prototype-polluting keys,
// cap depth and string length, and keep only the top-level keys Alterity knows.
function sanitizeImport(value, depth = 0) {
  if (depth > 12) return undefined;
  if (typeof value === 'string') return value.slice(0, 20000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 5000).map(item => sanitizeImport(item, depth + 1)).filter(item => item !== undefined);
  if (typeof value !== 'object') return undefined;
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (BLOCKED_KEYS.has(key)) continue;
    const clean = sanitizeImport(item, depth + 1);
    if (clean !== undefined) result[key] = clean;
  }
  return result;
}

export function validateBackup(value) {
  const clean = sanitizeImport(value);
  if (!clean || typeof clean !== 'object' || Array.isArray(clean)) return null;
  const known = new Set([...Object.keys(defaults()), 'avatar']);
  const kept = Object.fromEntries(Object.entries(clean).filter(([key]) => known.has(key)));
  return Object.keys(kept).length ? kept : null;
}

export function restoreData(value, keepAccountLink = true) {
  const previous = state;
  // Keep this browser's account link so restoring a backup does not silently stop cloud sync.
  // Undo passes false to put back exactly what was there.
  state = migrate(keepAccountLink ? { ...value, accountSync: previous.accountSync } : value);
  if (!persist()) {
    state = previous;
    persist();
    return false;
  }
  listeners.forEach(listener => listener(state));
  return true;
}

export function exportData() {
  return JSON.stringify(state, null, 2);
}

/** Family controls in Settings: a parent can turn off the AI coach or partners and groups. */
export const aiLocked = () => getState().appPrefs.noAI;
export const socialLocked = () => getState().appPrefs.noSocial;

/** The hour of *your* day: if your day starts at 18:00 (night shift), 18:00 counts as 6 a.m. for greetings and evening reminders. */
export function personalHour(state = getState(), now = new Date()) {
  const [h, m] = (state.appPrefs?.dayStart || '06:00').split(':').map(Number);
  const shift = (h + m / 60) - 6;
  return ((now.getHours() + now.getMinutes() / 60 - shift) % 24 + 24) % 24;
}
