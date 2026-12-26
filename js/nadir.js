import { mayHaveSession, SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from './config.js';
import { aiLocked, getDayKey, getState, markDevotionalRead, setWater, update } from './store.js';
import { isScheduled, parseHabitDate } from './habit-utils.js';
import { threeStreak } from './streak.js';
import { $, $$, h, toast } from './ui.js';
import { richText } from './rich-text.js';
import { evaluate, resolveCalc } from './calc.js';
import { excerptText, forgetFact, rememberFact, searchNotes, splitRemember, studyInfo } from './tutor-context.js';
import { eventProposal, followUp, mayNeedHelp, nextDay, parseCommand, withEarly } from './commands.js';
import { SAID, languageOf, restoreTitle, smallTalk, toEnglish, translate, withoutAi } from './languages.js';
import { weatherAsk, weatherReply } from './weather.js';
import { safetyReply } from './safety.js';
import { canSpeak, stopSpeaking, toggleSpeak } from './speak.js';
import { firstWord, markSaid } from './meridian-first.js';
import { saveThoughts, sortThoughts } from './brain-dump.js';
import { allChatKeys, deleteOpenChat, everyChat, listChats, newChat, switchChat } from './chats.js';
import { fixTypos, understand } from './meridian-answers.js';
import { CRISIS_ACTIONS, CRISIS_TEXT, isCrisis } from './crisis.js';
import { workoutForDay } from './workout-plan.js';
import { allowedTools, buildAction, connections, earlierSummary, logAction, relevantFacts, splitReply, styleSuggestion } from './meridian-actions.js';
import { playCue } from './sounds.js';
import { dueCount } from './study.js';
import { TODAY_ONLY, clearDraft, keepDraft } from './drafts.js';

/** Several lines at once ("dentist tue 4pm / gym every mon 7pm / buy flowers"): one card that adds them all. */
function severalThoughts(text) {
  const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 15 || lines.some(line => line.length > 100 || /[?:]$/.test(line))) return null;
  const items = sortThoughts(lines.join('\n'));
  if (items.length < 2 || !items.some(item => item.kind !== 'todo')) return null;
  return {
    kind: 'thoughts', confirm: `Add all ${items.length}`, href: 'calendar.html',
    summary: `Here’s where each one goes:\n${items.map(item => `${item.icon} ${item.summary}`).join('\n')}`,
    apply() { const undo = saveThoughts(items); return { text: `Added ${items.length}. Your head is clear.`, undo }; }
  };
}

// Meridian works offline from the visitor's own Alterity data. When accounts are configured and the
// visitor is signed in, it asks the `nadir-coach` Edge Function (Groq, or Claude) instead and falls back to
// the offline coach if that call fails.

const HISTORY_KEY = 'lassitude-nadir-chat';
const WELCOMED_KEY = 'lassitude-nadir-welcomed';
const MAX_HISTORY = 40;
// Starter buttons. "fill" puts the start of a sentence in the box for you to finish ("Remind me to …");
// "send" asks straight away; "tutor" switches tutor mode on first.
export const STARTERS = [
  { label: '📅 Add an event', fill: 'Add to my calendar: ' },
  { label: '⏰ Remind me', fill: 'Remind me to ' },
  { label: '🎯 Add a goal', fill: 'Add to my goals: ' },
  { label: 'Plan my day', send: 'Plan my day' },
  { label: 'Today’s workout', send: 'What’s my workout today?' },
  { label: 'Quiz me', send: 'Quiz me', tutor: true },
  { label: 'How am I doing?', send: 'How am I doing?' },
  { label: 'What can you do?', send: 'help' }
];
const SUGGESTIONS = STARTERS;
/** "help", "what can you do?" → a list of what Meridian does, with examples you can tap. */
/** "What's my workout today?" (or tomorrow, or Friday): answered from your real plan, like the Workouts coach. */
const WORKOUT_DAY = /\b(what'?s|what is|show( me)?|today'?s|tomorrow'?s)\b.*\bworkout\b|\bworkout\b.*\b(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\bwhat (should|do) i (train|lift|do at the gym)\b/i;
export function planWorkoutReply(text, state = getState(), now = new Date()) {
  text = String(text).replace(/[\u2018\u2019]/g, "'");
  if (!WORKOUT_DAY.test(text) || /\b(log|logged|did|finished|completed|good|best|quick|easy|short|another|new|leg|legs|arm|arms|chest|back|abs?|core|glutes?|shoulders?|at home)\b/i.test(text)) return null;
  const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const lower = text.toLowerCase();
  const named = days.findIndex(day => lower.includes(day));
  const day = /tomorrow/.test(lower) ? (now.getDay() + 1) % 7 : named >= 0 ? named : now.getDay();
  const answer = workoutForDay(state.workoutRoutines || [], day, { now });
  if (!answer) return null;
  return { text: [answer.text, ...answer.lines.map((line, index) => `${index + 1}. ${line}`)].join('\n'), actions: [link(answer.type === 'train' && day === now.getDay() ? 'Start in Workouts' : 'Open Workouts', 'workouts.html#plan')] };
}
export const isHelp = text => /^\s*(help|\?|commands|what (else )?can you (do|help( me)? with)\??|what can i (say|ask|ask you|type|do here)\??|show me what you can do|what do you do\??|how do i use (you|this|meridian)\??)\s*$/i.test(text);
const HELP = [
  ['Calendar', '“Chem test Friday at 8”, “Practice every Tuesday at 5”, “Move practice to 6 this week only”, “No practice this week”, “What’s due this week?”'],
  ['Reminders', '“Remind me to call mom tonight at 8”, “Remind me an hour before practice”'],
  ['Goals and habits', '“Set a goal to run a 5k by April”, “Add a habit: read 10 pages”, “I read 2 books”, “Show my goals”'],
  ['Your day', '“Plan my day”, “Plan my Saturday”, “What’s left today?”, “I drank 2 glasses of water”, “What did I do yesterday?”'],
  ['Workouts', '“What’s my workout today?”, “I ran 3 miles in 28 minutes”, “Skip my workout today”, “How much did I squat last time?”'],
  ['School', '“I got a 92 on my chem test”, “Study chem 2 hours tomorrow” (I find a free spot), “I studied for 45 minutes”, “Make a note: ask about the lab”, “Start a 25 minute timer”. For lessons and essay feedback, turn on Tutor mode or paste it in'],
  ['Faith', '“Verse about strength”, “What should I read today?”'],
  ['Math', '“Solve 3(x + 2) = 21”, “3/4 + 2/3”, “45 is what percent of 60”, “5 miles to km”, “Days between March 1 and April 15”'],
  ['Finding things', '“How do I turn on dark mode?”, “Where are my notes?”']
];
export const helpText = (state = getState()) => `Here’s what I can do. Type it the way you’d say it:\n\n${HELP.filter(([name]) => name !== 'Faith' || !(state.hiddenSections || []).includes('faith')).map(([name, examples]) => `- **${name}:** ${examples}`).join('\n')}\n\nI always show you a change first, and nothing happens until you tap to confirm or say “yes”. Changed your mind? Say “undo”.\n\nNot safe, or worried about someone? Tell me. I’ll answer right away with people who can help.`;
const TUTOR_KEY = 'alterity-tutor-chat';
const TUTOR_SUGGESTIONS = ['Teach me a topic', 'Teach-back', 'Quiz me', 'Check my work', 'I still don’t get it'].map(label => ({ label, send: label }));
const FEEDBACK_KEY = 'alterity-ai-feedback';
const SEND_TURNS = 20;
const TUTOR_PLACEHOLDER = 'Name a class and topic, paste a problem, or send your steps…';
export const tutorChatOn = () => { try { return localStorage.getItem(TUTOR_KEY) === '1'; } catch { return false; } };
// Tutor mode needs AI; without it, say so instead of answering study questions with the habit coach.
/** "What's 2 + 2", "12*7=", "calculate (3+4)^2" → "2 + 2 = 4". Plain arithmetic is answered on the
 *  device: instant, always right, and it works even when the AI can't be reached. Anything else → null. */
export function quickMath(text) {
  const expression = String(text).trim().replace(/^(what(['’]s| is)|whats|calculate|compute|work out|solve)\s+/i, '').replace(/\s*(=|\?)+\s*$/, '').trim();
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(expression)) return null; // a date, not a sum
  if (!/\d/.test(expression) || !/[-+*/×÷^%x]|sqrt|\(/.test(expression) || /[a-wyz]{3,}/i.test(expression.replace(/sqrt|sin|cos|tan|log|pi/gi, ''))) return null;
  const value = evaluate(expression);
  if (value === null || !Number.isFinite(value)) return null;
  // Two fractions: the answer as a fraction, the way homework wants it.
  const parts = /^(\d{1,6})\s*\/\s*(\d{1,6})\s*([-+*x×÷])\s*(\d{1,6})\s*\/\s*(\d{1,6})$/i.exec(expression);
  if (parts) {
    const [a, b, c, d] = [parts[1], parts[2], parts[4], parts[5]].map(Number);
    let [top, bottom] = parts[3] === '+' ? [a * d + c * b, b * d] : parts[3] === '-' ? [a * d - c * b, b * d] : parts[3] === '÷' ? [a * d, b * c] : [a * c, b * d];
    const share = (x, y) => (y ? share(y, x % y) : Math.abs(x)); const by = share(top, bottom) || 1; [top, bottom] = [top / by, bottom / by];
    const whole = Math.trunc(top / bottom); const left = Math.abs(top % bottom);
    return `${expression} = ${bottom === 1 ? top : `${top}/${bottom}${whole ? ` (or ${whole} ${left}/${bottom})` : ''}, about ${Number(value.toPrecision(3))}`}`;
  }
  const shown = Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(10)));
  return `${expression} = ${shown}`;
}

// Why the AI didn't answer, in words someone can act on (shown under the built-in reply).
export function failureReason(answer) {
  const said = answer?.error ? ` (${answer.error})` : '';
  if (answer?.status === 401) return 'Your sign-in has expired. Sign out and sign back in.';
  if (answer?.status === 429) return `The AI is busy or today’s limit was reached${said}. Try again in a little while.`;
  if (answer?.status === 500) return `The AI isn’t set up on the server${said}.`;
  if (answer?.status) return `The AI service didn’t answer (error ${answer.status}${answer.error ? `: ${answer.error}` : ''}).`;
  return 'Couldn’t reach the AI server. Check your connection and try again.';
}

export function tutorOfflineReply() {
  return { text: 'Tutor mode needs AI replies. Sign in, and check that AI is allowed in Settings › Family controls. Meanwhile, flashcards and practice tests in Study work offline.', actions: [link('Open Study', 'focus.html#study')] };
}

const verses = [
  ['Whether therefore ye eat, or drink, or whatsoever ye do, do all to the glory of God.', '1 Corinthians 10:31'],
  ['For bodily exercise profiteth little: but godliness is profitable unto all things.', '1 Timothy 4:8'],
  ['I can do all things through Christ which strengtheneth me.', 'Philippians 4:13'],
  ['They that wait upon the LORD shall renew their strength; they shall run, and not be weary.', 'Isaiah 40:31'],
  ['Let us not be weary in well doing: for in due season we shall reap, if we faint not.', 'Galatians 6:9'],
  ['Commit thy works unto the LORD, and thy thoughts shall be established.', 'Proverbs 16:3'],
  ['Come unto me, all ye that labour and are heavy laden, and I will give you rest.', 'Matthew 11:28'],
  ['Be strong and of a good courage; be not afraid, neither be thou dismayed.', 'Joshua 1:9']
];

const workoutsByLevel = {
  beginner: ['10 bodyweight squats', '5–8 push-ups (knees are fine)', '20-second plank', '10 glute bridges'],
  intermediate: ['15 squats', '12 push-ups', '10 reverse lunges per leg', '40-second plank'],
  advanced: ['20 jump squats', '20 push-ups', '12 Bulgarian split squats per leg', '60-second plank']
};

const dayOffset = (days, from = new Date()) => { const date = new Date(from); date.setDate(date.getDate() - days); return getDayKey(date); };
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
const pick = values => values[Math.floor(Date.now() / 864e5) % values.length];

export function buildContext(state = getState(), now = new Date()) {
  const today = getDayKey(now);
  const weekKeys = new Set(Array.from({ length: 7 }, (_, index) => dayOffset(index, now)));
  const habits = state.habitDefinitions.filter(habit => !habit.archived);
  const dueToday = habits.filter(habit => isScheduled(habit, parseHabitDate(today), state.habitLogs) || state.habitLogs[today]?.[habit.id]);
  const isDone = habit => state.habitLogs[today]?.[habit.id]?.status === 'yes' || Boolean(state.habits[today]?.[habit.id]);
  // Guided sessions are also written to workoutLogs with the same id, so count each id once.
  const loggedIds = new Set(state.workoutLogs.map(log => log.id));
  const workouts = [
    ...state.workoutLogs.map(log => ({ date: log.date || log.d, minutes: Number(log.minutes) || 0, title: log.title })),
    ...state.workoutSessions.filter(session => !loggedIds.has(session.id)).map(session => ({ date: session.date, minutes: Math.round((session.durationSeconds || 0) / 60), title: session.title }))
  ].filter(workout => workout.date).sort((a, b) => b.date.localeCompare(a.date));
  const weekWorkouts = workouts.filter(workout => weekKeys.has(workout.date));
  const focus = state.focusSessions.filter(session => session.type === 'focus' && !session.withered);
  const focusToday = focus.filter(session => session.date === today);
  const lastWorkout = workouts[0];
  return {
    name: state.name,
    hour: now.getHours(),
    goals: state.profileGoals,
    level: state.workoutExperience,
    plannedWorkoutDays: state.workoutDays,
    habitsDone: dueToday.filter(isDone).map(habit => habit.title),
    habitsLeft: dueToday.filter(habit => !isDone(habit)).map(habit => habit.title),
    fullDays: state.appPrefs.grace ? 0 : threeStreak(state, now), // Grace mode: no counting here either
    workoutsThisWeek: weekWorkouts.length,
    workoutMinutesThisWeek: weekWorkouts.reduce((sum, workout) => sum + workout.minutes, 0),
    daysSinceWorkout: lastWorkout ? Math.round((parseHabitDate(today) - parseHabitDate(lastWorkout.date)) / 864e5) : null,
    workedOutToday: lastWorkout?.date === today,
    focusMinutesToday: focusToday.reduce((sum, session) => sum + (session.focusMinutes || 0), 0),
    focusSessionsThisWeek: focus.filter(session => weekKeys.has(session.date)).length,
    devotionalToday: Boolean(state.devotionalRead[today]),
    waterToday: Number(state.water[today]) || 0,
    xp: state.xp,
    ...mentorContext(state, now)
  };
}

// What Meridian may know beyond today's numbers, limited by Settings › Meridian › "What Meridian can see".
// Faith journals, prayers and reflections are never included.
export function mentorContext(state = getState(), now = new Date()) {
  const access = state.appPrefs.aiAccess || {};
  const started = Number(state.onboarding?.startedAt) || 0;
  const daysWithApp = started > 1 ? Math.max(1, Math.floor((now - started) / 864e5) + 1) : 0;
  const today = getDayKey(now);
  const goals = access.goals === false ? [] : (state.goals || []).filter(goal => !goal.done).slice(0, 6).map(goal => `${goal.title}${goal.dueDate ? ` (due ${goal.dueDate})` : ''}${goal.steps?.length ? ` ${goal.steps.filter(step => step.done).length}/${goal.steps.length} steps` : ''}`);
  const finished = access.goals === false ? [] : (state.goals || []).filter(goal => goal.done).slice(-4).map(goal => goal.title);
  const classes = access.study === false ? [] : Object.entries(state.studyExams || {}).filter(([, date]) => date >= today).sort((a, b) => a[1].localeCompare(b[1])).slice(0, 4).map(([name, date]) => `${name} test ${date}`);
  const upcoming = access.calendar === false ? [] : (state.calendarEvents || []).map(event => ({ event, day: nextDay(event, now) })).filter(({ day }) => day >= today).sort((a, b) => `${a.day}${a.event.time}`.localeCompare(`${b.day}${b.event.time}`)).slice(0, 5).map(({ event, day }) => `${event.title} ${day}${event.time ? ` ${event.time}` : ''}`); // repeating ones by their next day
  // Which parts of the app they actually use (counts only), so Meridian can tell what helps them.
  const used = [
    (state.focusSessions || []).length && `${(state.focusSessions || []).filter(item => item.type === 'focus').length} focus sessions`,
    access.workouts !== false && (state.workoutLogs || []).length && `${state.workoutLogs.length} workouts logged`,
    access.study !== false && (state.studyNotes || []).length && `${state.studyNotes.length} study notes`,
    access.study !== false && (state.studyTests || []).length && `${state.studyTests.length} practice tests`,
    (state.habitDefinitions || []).filter(habit => !habit.archived).length && `${state.habitDefinitions.filter(habit => !habit.archived).length} habits`,
    access.goals !== false && (state.goals || []).length && `${state.goals.length} goals`
  ].filter(Boolean);
  return {
    daysWithApp,
    dailyPicks: state.dailyPicks || [],
    style: state.appPrefs.aiStyle || 'balanced',
    openGoals: goals,
    finishedGoals: finished,
    tests: classes,
    upcoming,
    used,
    progressShared: access.progress !== false,
    faithHidden: (state.hiddenSections || []).includes('faith'),
    memory: state.appPrefs.aiMemory === false ? [] : (state.studyMemory || []).map(fact => fact.text).slice(-40),
    corrections: (state.meridianCorrections || []).map(item => item.text).slice(-5)
  };
}

// Plain-language summary sent to the AI coach. Kept short and free of anything but the visitor's own progress.
const STYLE_NOTE = { short: 'Keep replies short (2-4 sentences).', detailed: 'The user likes detailed, thorough explanations.', simple: 'Use simple, everyday words and short sentences.', balanced: '' };
export function describeContext(context) {
  const progress = context.progressShared !== false;
  const stage = !context.daysWithApp ? '' : context.daysWithApp < 7 ? `Day ${context.daysWithApp} with Alterity (new: learn their interests, goals and how they like answers)`
    : context.daysWithApp < 30 ? `Day ${context.daysWithApp} with Alterity (first month: notice which features and approaches help them)`
    : context.daysWithApp < 90 ? `Day ${context.daysWithApp} with Alterity (help them reflect on progress and adjust plans)`
    : `Day ${context.daysWithApp} with Alterity (connect past projects and finished goals to new ambitions)`;
  const mentor = [
    stage,
    context.faithHidden && 'They turned off the Faith section: don’t bring up faith, prayer or scripture unless they do',
    context.dailyPicks?.length && `Areas they chose to focus on: ${context.dailyPicks.join(', ')}`,
    STYLE_NOTE[context.style] && `Reply style: ${STYLE_NOTE[context.style]}`,
    context.openGoals?.length && `Open goals: ${context.openGoals.join('; ')}`,
    context.finishedGoals?.length && `Finished goals: ${context.finishedGoals.join('; ')}`,
    context.tests?.length && `Upcoming tests: ${context.tests.join('; ')}`,
    context.upcoming?.length && `Next on their calendar: ${context.upcoming.join('; ')}`,
    context.used?.length && `What they use in the app: ${context.used.join(', ')}`,
    context.memory?.length && `Things they asked you to remember: ${context.memory.join(' | ')}`,
    context.corrections?.length && `Their corrections to your past answers (take them seriously, but check facts rather than assuming they are right): ${context.corrections.join(' | ')}`
  ];
  if (!progress) return [context.name && `Name: ${context.name}`, `Local time: ${String(context.hour).padStart(2, '0')}:00`, ...mentor].filter(Boolean).join('\n');
  const lines = [...mentor,
    context.name && `Name: ${context.name}`,
    `Local time: ${String(context.hour).padStart(2, '0')}:00`,
    context.goals.length && `Priorities: ${context.goals.join(', ')}`,
    `Fitness level: ${context.level}, plans ${context.plannedWorkoutDays} workout days a week`,
    `Habits done today: ${context.habitsDone.join(', ') || 'none yet'}`,
    `Habits still open today: ${context.habitsLeft.join(', ') || 'none'}`,
    context.fullDays && `Daily Three streak: ${plural(context.fullDays, 'full day')} in a row`,
    `Workouts in the last 7 days: ${context.workoutsThisWeek} (${context.workoutMinutesThisWeek} minutes)`,
    context.daysSinceWorkout !== null && `Days since last workout: ${context.daysSinceWorkout}`,
    `Focus minutes today: ${context.focusMinutesToday}`,
    `Devotional read today: ${context.devotionalToday ? 'yes' : 'no'}`,
    `Glasses of water today: ${context.waterToday}`
  ];
  return lines.filter(Boolean).join('\n');
}

const link = (label, href) => ({ label, href });
const act = (label, run) => ({ label, run });
// A reply button that sends a follow-up question to Meridian.
const ask = (label, question = label) => ({ label, ask: question });
const actions = {
  focus: link('Start a focus session', 'focus.html'),
  workouts: link('Open workouts', 'workouts.html'),
  worship: link('Start a worship workout', 'workouts.html#worship'),
  habits: link('Open habits', 'habits.html'),
  faith: link('Open faith page', 'faith.html'),
  progress: link('See progress', 'progress.html'),
  calendar: link('Open calendar', 'calendar.html'),
  water: act('Log a glass of water', () => { setWater((Number(getState().water[getDayKey()]) || 0) + 1); return `Logged. That’s ${plural(Number(getState().water[getDayKey()]) || 0, 'glass')} today.`; }),
  devotional: act('Mark devotional read', () => { markDevotionalRead(); return 'Devotional marked as read for today.'; }),
  report: act('Report a problem', () => { void import('./report.js').then(module => module.openReport()); return ''; })
};

// "Give me a leg workout": no equipment, for any level.
const CIRCUITS = [
  [/\b(?:legs?|glutes?|lower[- ]body)\b/, 'leg', ['12 bodyweight squats', '8 reverse lunges on each side', '12 glute bridges', '30-second wall sit', '15 calf raises']],
  [/\b(?:abs?|core|stomach)\b/, 'core', ['30-second plank (knees are fine)', '10 dead bugs on each side', '20 bicycle crunches', '20-second side plank on each side', '10 bird dogs on each side']],
  [/\bback\b(?! (?:to|in|from|at|on)\b)/, 'back', ['10 supermans', '10 reverse snow angels', '10 backpack rows on each side', '10 bird dogs on each side', '20-second plank']],
  [/\b(?:arms?|chest|shoulders?|biceps|triceps|push|upper[- ]body)\b/, 'upper-body', ['8 push-ups (knees are fine)', '10 chair dips', '20 shoulder taps', '10 backpack rows on each side', '20-second plank']]
];

// Someone, or a pet, who matters: "my dog died", "we had to put my cat down", "i lost my grandma". Not a phone or a laptop.
const LOVED = '(?:mom|mum|mother|dad|father|step ?(?:mom|dad)|parents?|brother|sister|sibling|twin|son|daughter|baby|husband|wife|girlfriend|boyfriend|partner|grandma|grandmother|granny|nana|abuela|grandpa|grandfather|papa|abuelo|great[- ]grand\\w+|aunt|uncle|cousin|niece|nephew|friend|best friend|bestie|roommate|teammate|teacher|coach|pastor|neighbou?r|dog|puppy|cat|kitten|hamster|rabbit|bunny|horse|bird|parrot|fish|turtle|lizard|guinea pig|pet)';
function lossOf(text) {
  const who = new RegExp(`\\b(?:my|our) ((?:best |old |family |little |big |older |younger |great[- ])?${LOVED})(?: \\w+)? (?:just |recently |suddenly )?(?:died|passed(?: away| on)?|is dead|was killed|got (?:killed|hit by a car)|is gone(?! to| for| on| out| home| until))\\b`).exec(text)
    || new RegExp(`\\b(?:put|putting) (?:my|our) ((?:old )?${LOVED}) (?:down|to sleep)\\b`).exec(text) || new RegExp(`\\b(?:i|we)(?:'ve| have)?(?: just)? lost (?:my|our) ((?:best |old |family |great[- ])?${LOVED})\\b(?!'?s)`).exec(text);
  return who?.[1].trim() || '';
}

// Whole words only: "weather" isn't about eating, and "universe" isn't a Bible verse.
const intents = [
  { id: 'reset', test: /\breset\b|\brecharge|\breboot\b/ },
  { id: 'week', test: /\b(?:set ?up|plan|organi[sz]e|map out|prep(?:are)?|start|ready for|help me with) (?:for )?(?:my|the|this|next) week\b|^my week[?.!]*$/ },
  { id: 'setback', test: /\b(?:failed|flunked|bombed|failing)\b.*\b(?:tests?|quiz|exam|class|course|final|midterm|math|school|grade)\b|\b(?:bad|terrible|awful) (?:grade|test score)\b|\bgot an? [df] (?:on|in)\b/ },
  { id: 'loss', test: { test: text => Boolean(lossOf(text)) } },
  { id: 'illness', test: new RegExp(`\\bmy (?:\\w+ )?${LOVED}\\b.*\\b(?:hospital|surgery|cancer|stroke|heart attack|icu|emergency room|coma|chemo|really sick|very sick|dying|in an accident|car accident)\\b`) },
  { id: 'wronged', test: /^(?:ugh,? )?i (?:really |totally |just )?(?:messed|screwed) up(?: (?:big time|bad(?:ly)?|today|so bad))?[.!]*$|\bi (?:lied|was (?:so |really )?(?:mean|rude)) to (?:my (?!doctor)|her|him|them|a friend)|\bi (?:said|did) something (?:really |so )?(?:mean|rude|hurtful|wrong|bad|dumb|stupid)(?: to (?:my|her|him|them|a) ?.*)?[.!]*$|\bfeel(?:ing)? (?:so |really )?(?:bad|guilty|terrible|awful) (?:about|for) (?:what i (?:said|did)|lying|yelling|being (?:so )?(?:mean|rude))\b/ },
  { id: 'guilt', test: /\bfeel(?:ing)? (?:so |really |just |kinda )*(?:guilty|ashamed|bad about myself)\b|\bi'?m (?:so |really )?ashamed\b/ },
  { id: 'cut', test: /\b(?:did ?n'?t|did not|never) (?:make|get) (?:on |onto |into )?(?:the |my )?(?:\w+ )?(?:team|varsity|jv|play|musical|squad|band|choir|cast|part|role|lead|solo|cut)\b|\b(?:got|was|been) cut from\b/ },
  { id: 'rejected', test: /\b(?:got|was|been) rejected\b|\b(?:did ?n'?t|did not) get (?:in|into|accepted|the job)\b/ },
  { id: 'body', test: /\bhate my (?:body|stomach|legs|weight)\b|\b(?:i feel|i'?m|i look) (?:so |too |really |just |kinda |way too )*(?:fat|disgusting|skinny)\b(?! (?:after|from) )|\b(?:be|get|look|become) (?:\w+ )?(?:skinn(?:y|ier)|thin(?:ner)?)\b|\blose (?:some )?(?:weight|belly fat) (?:really |super |so )?(?:fast|quick(?:ly)?|asap|by \w+|before \w+|in (?:a|one|two|\d+) (?:day|week)s?)\b|\bstop eating so much\b|\beat (?:way |a lot |much )?less[.!]*$/ },
  { id: 'heartbreak', test: /\b(?:dumped me|got dumped|broke up|break ?up|breaking up|cheated on me|ghosted me|left me for)\b/ },
  { id: 'unwell', test: /\b(?:don'?t|dont) feel (?:good|well|great|right)\b(?! about)|\bnot feeling (?:good|well|great)\b(?! about)|\bfeel(?:ing)? (?:sick|nauseous|dizzy|unwell|feverish|under the weather)\b|\bunder the weather\b|\bi'?m (?:so |really )?sick\b(?! of)|\b(?:i have|i got|got|have) (?:a |the )?(?:(?:bad|really bad|huge) )?(?:head ?ache|migraine|fever|cold|flu|covid|sore throat|stomach ?ache|stomach bug)\b|\bthr(?:ew|owing) up\b|\bmy (?:head|stomach|throat|tummy) (?:hurts|is killing me)\b/ },
  { id: 'down', test: /\b(?:i'?m|i am|feel(?:ing)?(?: like)?) (?:just |such |so |a |an |the |total |complete |really )*(?:failure|loser|idiot|disappointment|burden|worthless|useless|hopeless|stupid|dumb|ugly|not (?:good|smart|pretty|strong) enough)\b|\b(?:nobody|no ?one) (?:likes|loves|cares about|wants) me\b|\beveryone hates me\b|\bi (?:hate how i look|can'?t do anything right|ruin everything|let everyone down)\b|\bi (?:messed|screwed) (?:up (?:my (?:whole )?life|everything)|everything up)\b|\bi ruined (?:my life|everything)\b/ },
  { id: 'alone', test: /\b(?:feel|feeling|felt|so|all|really|always|completely) (?:\w+ ){0,2}?alone\b|\blonely\b|\bno ?(?:one|body) to (?:talk to|sit with|hang (?:out )?with)\b|\b(?:don'?t have any|have no|got no) friends\b/ },
  { id: 'stress', test: /\bstress\w*|\b(?:tired|sick) of (?:everything|it all|trying)\b|\b(?:done with|over) everything\b|\b(?:dad|mom|father|mother) (?:just )?left (?:us|me|the family)\b|\bparents?\b.*\b(?:divorc\w*|separat(?:ed|ing)|splitting up)\b|\b(?:mad|annoyed|furious)\b|\bfrustrat\w*|\bhurt my feelings\b|\bhates? me\b|\b(?:everything|nothing)(?:'?s| is| goes| ever goes)? (?:\w+ )?(?:wrong|right|falling apart)\b|\bfeel(?:ing)? (?:so |really |kinda |pretty )?(?:bad|awful|terrible|horrible|empty|numb|worthless|useless|stupid|dumb|ugly|like crying)\b|\b(?:today|day|week|month|year|morning|night) (?:was|is|has been|is going to be) (?:so |such |really |pretty |just |kinda |a )*(?:rough|hard|long|bad|awful|terrible|horrible|crazy|exhausting|the worst)\b|\b(?:rough|hard|long|bad|awful|terrible|horrible) (?:day|week|month|year|night|morning)\b|\banxi\w*|\bworr(?:y|ied|ies|ying)\b|\boverwhelm\w*|\bsad\b|\b(?:feel|feeling|i'?m|so|been) (?:\w+ )?down\b|\bdepress\w*|\blonely\b|\bangry\b|\bupset\b|\bheartbroken\b|\bcrying\b|\bgiv(?:e|ing) up\b|\bfight with\b|\bnobody (?:likes|cares|loves|gets)\b|\bno friends\b|\bleft out\b|\bbull(?:y|ied|ying)\b|\bmad at me\b|\bhate (?:my|school|this)\b|\bmiss (?:my|him|her|them)\b|\bnervous\b|\bscared\b|\b(?:parents?|mom|dad|family|brother|sister)\b.*\b(?:fight\w*|divorc\w*|yell\w*|arguing)\b/ },
  { id: 'missed', test: /\b(?:missed|skipped|forgot|broke)\b.*\b(?:work ?out|habits?|devotional|gym|yesterday|day|streak|water|reading)\b/ },
  { id: 'good', test: /\b(?:great|good|awesome|amazing|best) (?:day|news|week)\b|\bproud of\b|\bi'?m (?:so |really |very )?(?:happy|excited|thankful|grateful|blessed)\b|\bi did it\b|\b(?:i|we) (?:passed|won|made it|made (?:the )?(?:team|varsity|jv|honor roll|playoffs|finals|cut))\b|\bi got (?:the (?:part|lead|role|job|spot|solo)|accepted|into|picked|chosen)\b/ },
  { id: 'sore', test: /\bsore\b|\binjur\w*|\bsprain\w*|\b(?:knees?|ankles?|back|shoulders?|legs?|arms?|foot|feet|wrists?|hips?|neck|hamstrings?|shins?|calf|calves|elbows?|muscles?)\b.*\b(?:hurts?|hurting|pain|aches?|aching|killing me)\b|\b(?:pulled|twisted|tweaked)\b.*\b(?:knee|ankle|back|shoulder|leg|arm|foot|wrist|hip|neck|hamstring|calf|muscle)\b/ },
  { id: 'bored', test: /\bbored\b|\bnothing to do\b/ },
  { id: 'plan', test: /\bplan(?:s|ning)?\b|\bwhat (?:should|do) i do\b|\bwhere (?:do|should) i start\b|\bnext steps?\b|\broutine\b|\bschedule\b|\bmy day\b/ },
  { id: 'workout', test: /\bwork(?:ing)? ?outs?\b|\bexercis\w*|\btrain(?:ing|ed)?\b|\bgym\b|\blift(?:ing|ed|s)?\b|\bcardio\b|\brun(?:ning|s)?\b|\bpush.?ups?\b|\bsquats?\b|\bstrength\b|\bmuscles?\b/ },
  { id: 'tired', test: /\btired\b|\bexhaust\w*|\bsleep\w*|\brest(?:ing)?\b|\bsore\b|\bburn(?:ed|t)? out\b|\bno energy\b|\bfatigue\w*|\bsick\b/ },
  { id: 'focus', test: /\bfocus\w*|\bstud(?:y|ying|ied)\b|\bdistract\w*|\bprocrastinat\w*|\bconcentrat\w*|\bproductiv\w*|\blazy\b|\bphone\b/ },
  { id: 'faith', test: /\bfaith\b|\bpray\w*|\bscriptures?\b|\bbible\b|\bverses?\b|\bgod(?:'s)?\b|\bjesus\b|\bchrist\b|\bchurch\b|\bdevotion\w*|\bworship\w*|\bspiritual\w*/ },
  { id: 'food', test: /\bfoods?\b|\beat(?:ing)?\b|\bmeals?\b|\bdiet\b|\bnutrition\w*|\bprotein\b|\bsnacks?\b|\bjunk\b|\bsugar\b|\bhungry\b|\bcalories?\b|\bbreakfast\b|\blunch\b|\bdinner\b/ },
  { id: 'water', test: /\bwater\b|\bhydrat\w*|\bdrink\w*/ },
  { id: 'progress', test: /\bprogress\b|\bhow am i\b|\bhow(?:'?m| am) i doing\b|\bstats\b|\bstreaks?\b|^(?:so )?(?:how|what|show|give|tell|recap|summar\w+|review)\b.*\bweek(?:ly)?\b|\babout (?:my|this|last) week\b|^(?:my |this |the |last )?week(?:ly)?(?: so far| recap| summary| report)?[?.!]*$|\breview\b/ },
  { id: 'motivation', test: /\bmotivat\w*|\bquit(?:ting)?\b|\bdisciplin\w*|\bconsisten\w*|\bhabits?\b|\bcan'?t\b|\bstruggl\w*|\bfail(?:ed|ing|ure)?\b/ },
  { id: 'thanks', test: /^(thanks|thank you|thx|ty)\b/ },
  { id: 'night', test: /^(good ?night|gn|bye|goodbye|see you|see ya|cya)\b/ },
  { id: 'again', test: /^(?:what|huh|wdym|\?+)[?!.]*$|\byou'?re wrong\b|\bnot what i (?:asked|meant|said|wanted)\b|\bthat'?s (?:wrong|not right)\b|\bwrong answer\b|\byou don'?t (?:get|understand)\b/ },
  { id: 'chatter', test: /^(?:never ?mind|nvm|forget (?:it|that)|no (?:thanks|thank you|thx)|all good|that'?s (?:all|it)|got it|makes sense|ok(?:ay)?|k|kk|cool|nice|great|good|sure|alright|yes|yeah|yep|yup|no|nope|nah|lol|lmao|ha(?:ha)+|wow|hm+|idk|maybe)[.!?]*$/ },
  { id: 'greeting', test: /^(hi|hey|hello|yo|good (morning|afternoon|evening)|sup|what'?s up|how are you|how'?s it going)\b/ }
];
// A question about the world ("who won the game?"), not about you: only the AI can answer those.
const asksFact = text => /\s/.test(text) && /^(?:so )?(?:how (?:many|much|old|tall|big|far|long|fast|does|do|did)|what(?:'?s| is| are| was| were| does| did)?|who(?:'?s)?|when|where|which|why|is|are|does|define|translate|solve)\b/.test(text) && !/\b(?:i|i'?m|i'?ve|me|my|mine|we|our|workouts?|verse|verses)\b|\bhow (?:did|was|is|has) (?:this|the|last) week\b/.test(text);

// Nothing logged yet: no habits, workouts, focus, faith or water. A checklist would feel like homework.
export const isFreshStart = context => !context.xp && !context.workoutsThisWeek && !context.focusSessionsThisWeek && !context.habitsDone.length && !context.devotionalToday && !context.waterToday && !context.focusMinutesToday;

const SERIOUS = /\b(?:(?:hurt|hurting|hits?|hitting|beats?|beating|touch(?:ed|es|ing)|scar(?:es|ing)|threaten\w*) me|unsafe|in danger|guns?|kni(?:fe|ves)|weapons?|blood|bleeding|bruis\w*|stalk\w*|abus\w*|rap(?:e|ed|ist)|molest\w*|violent|violence|dying|emergency|overdos\w*|kidnap\w*)\b/;
export function offlineReply(message, context = buildContext(), { welcome = false, guest = false, care = false } = {}) {
  const text = message.toLowerCase().replace(/[\u2018\u2019]/g, "'").trim();
  // "What should I do?", right after telling Meridian about something hard: that, not today's list.
  if (care && /^(?:so\s+|and\s+)?what (?:should|do|can) i (?:even )?do(?: now)?[?.!]*$|^(?:idk|i don'?t know)(?: what to do)?[?.!]*$|^now what[?.!]*$/.test(text)) return { text: 'You don’t have to figure it all out today. One small thing is enough: text one person, drink some water, or get some rest. Which one feels doable right now?\n\nIf it gets too heavy, call or text 988 any time (US).', actions: [link('Write in my Journal', 'journal.html')], care: true };
  let matched = guest && asksFact(text) && !intents.at(-1).test.test(text) ? [] : intents.filter(intent => intent.test.test(text)).map(intent => intent.id);
  // "Plan my week" is about setting things up, not a progress report or today's checklist.
  if (matched.includes('week')) matched = matched.filter(id => id !== 'progress' && id !== 'plan');
  // Some messages need one answer, not a second topic on top: a failed test, a hard moment, good news.
  const only = ['again', 'chatter', 'night', 'loss', 'illness', 'heartbreak', 'body', 'wronged', 'guilt', 'cut', 'rejected', 'setback', 'alone', 'down', 'unwell', 'stress', 'good', 'missed', 'sore'].find(id => matched.includes(id));
  if (only) matched = [only];
  if (isCrisis(message) || mayNeedHelp(message)) return { text: CRISIS_TEXT, actions: CRISIS_ACTIONS };
  const help = safetyReply(message);
  if (help) return { text: help.text, actions: help.actions, care: true };
  // In Spanish, French or Portuguese: small talk and a hard day are answered in that language; the rest needs the AI.
  const lang = languageOf(message);
  if (lang) {
    const talk = smallTalk(message, lang);
    if (talk) return { text: talk.text, actions: [] };
    if (guest) { const { text: said, signIn } = withoutAi(lang); return { text: said, actions: [link(signIn, 'login.html')] }; }
  }
  // Two words that can mean anything from "which button" to something serious.
  if (/^(?:please )?help me(?: please)?[.!]*$/.test(text)) return { text: 'I’m here. Tell me what’s going on, or say “what can you do” to see what I can help with.\n\nIf you’re in danger or thinking about hurting yourself, call or text 988 now (US), or your local emergency number.', actions: [ask('What can you do?', 'help')] };
  const topics = matched.filter(id => !['greeting', 'thanks'].includes(id)).slice(0, 2);
  if (!topics.length) {
    if (matched.includes('thanks')) return { text: 'Anytime. Keep stacking small wins today.', actions: [] };
    if (matched.includes('greeting')) return welcome || isFreshStart(context) ? reply.welcome(context) : reply.plan(context, true);
    // Not understood, but it could be serious: help first, never just "sign in".
    if (SERIOUS.test(text) && /\b(?:i|i'?m|me|my|he|she|they|someone|somebody|we|us)\b/.test(text)) return { text: 'I’m not sure I understood that, and it could be serious.\n\nIf you or someone else is in danger, call 911 now. If someone is hurting or scaring you, Childhelp answers calls and texts day and night: 1-800-422-4453 (US). You can also tell me in a few words, like “I’m not safe at home”.', actions: [{ label: 'Call 911', href: 'tel:911' }, { label: 'Call Childhelp', href: 'tel:18004224453' }, { label: 'Text Childhelp', href: 'sms:18004224453' }], care: true };
    if (guest) return { text: 'I can’t answer that one without the AI. Sign in (it’s free) and you can ask me anything.\n\nWithout it I can still add events, reminders, goals and habits, tell you what’s on your calendar or what’s left today, and find anything in the app.', actions: [link('Sign in free', 'login.html'), { label: 'What can you do?', ask: 'help' }] };
    return { text: 'I can help you plan your day, pick a workout, focus, pray, eat well, or review your progress. Try one of the suggestions below, or tell me what you’re working on.', actions: [] };
  }
  const parts = topics.map(topic => reply[topic]({ ...context, said: text }));
  return { text: parts.map(part => part.text).join('\n\n'), actions: parts.flatMap(part => part.actions).slice(0, 3), ...(parts.some(part => part.care) ? { care: true } : {}) };
}

const reply = {
  welcome(context) {
    return {
      text: `Hey${context.name ? ` ${context.name}` : ''}, glad you’re here. Want a quick 10-minute reset, a workout idea, or help setting up your week?`,
      actions: [ask('10-minute reset'), ask('Workout idea'), ask('Set up my week')]
    };
  },
  reset() {
    return { text: 'Here’s a 10-minute reset:\n1. 2 minutes: breathe slowly (in for 4, out for 6) and pray or sit quietly.\n2. 5 minutes: walk, stretch, or tidy one small space.\n3. 1 minute: drink a glass of water.\n4. 2 minutes: write down the one thing you’ll do next, then start it.', actions: [actions.water, actions.focus] };
  },
  week(context) {
    return { text: `Let’s set up your week in three small steps:\n1. Pick your workout days. You planned ${plural(context.plannedWorkoutDays, 'day')}; Quick start on Workouts builds a routine for you.\n2. Choose two or three habits to track. Start small; you can add more later.\n3. Put one focus block and one quiet time with God on the calendar.`, actions: [actions.workouts, actions.habits, actions.calendar] };
  },
  plan(context, greeting = false) {
    const hello = greeting ? `${context.hour < 12 ? 'Good morning' : context.hour < 18 ? 'Good afternoon' : 'Good evening'}${context.name ? `, ${context.name}` : ''}. ` : '';
    const steps = [];
    if (!context.devotionalToday) steps.push('read today’s verse and pray for two minutes');
    if (!context.workedOutToday) steps.push(context.daysSinceWorkout !== null && context.daysSinceWorkout >= 3 ? 'get a 15-minute workout in (it’s been a few days)' : 'move for 15–20 minutes');
    if (context.focusMinutesToday < 25) steps.push('do one 25-minute focus session on your most important task');
    if (context.waterToday < 8) steps.push(`drink water (${context.waterToday}/8 so far)`);
    const open = context.habitsLeft.length ? `\nStill open: ${context.habitsLeft.slice(0, 4).join(', ')}.` : '';
    if (!steps.length) return { text: `${hello}You’ve covered faith, movement, focus and water today. Well done. Finish with a short gratitude prayer and get to bed on time.${open}`, actions: [actions.habits] };
    const list = steps.slice(0, 3).map((step, index) => `${index + 1}. ${step[0].toUpperCase()}${step.slice(1)}`).join('\n');
    const next = !context.devotionalToday && !context.workedOutToday ? actions.worship : !context.devotionalToday ? actions.devotional : !context.workedOutToday ? actions.workouts : actions.focus;
    return { text: `${hello}Here’s your next best three:\n${list}${open}`, actions: [next, actions.habits] };
  },
  workout(context) {
    const part = CIRCUITS.find(([pattern]) => pattern.test(context.said || ''));
    const moves = part?.[2] || workoutsByLevel[context.level] || workoutsByLevel.beginner;
    const note = context.workedOutToday ? 'You already trained today, so keep this light or swap it for a walk. ' : context.daysSinceWorkout !== null && context.daysSinceWorkout >= 3 ? `It’s been ${plural(context.daysSinceWorkout, 'day')} since your last workout, so ease back in. ` : '';
    return { text: `${note}A 15-minute ${part?.[1] || context.level} circuit, 3 rounds with 60 seconds rest:\n• ${moves.join('\n• ')}\nWarm up for 3 minutes first. Pray or play worship between rounds. Stop if anything hurts. This is general guidance, not medical advice.\nWant scripture and a timer with it? Try today’s worship workout.`, actions: [actions.worship, actions.workouts] };
  },
  again() {
    return { text: 'Sorry, I got that wrong. Say it another way, or pick one of these.', actions: [ask('What can you do?', 'help'), ask('Plan my day'), ask('What’s left today?')] };
  },
  chatter() {
    return { text: 'Anything else? You can tell me what’s coming up, like “Chem test Friday at 8”.', actions: [ask('What’s left today?'), ask('What can you do?', 'help')] };
  },
  night(context) {
    if (context.hour >= 5 && context.hour < 18) return { text: `See you soon${context.name ? `, ${context.name}` : ''}.`, actions: [] };
    return { text: `Good night${context.name ? `, ${context.name}` : ''}. ${context.habitsLeft.length ? `Still open today: ${context.habitsLeft.slice(0, 3).join(', ')}. No rush, tomorrow counts too.` : 'Everything’s done for today, so rest well.'}`, actions: [] };
  },
  good() {
    return { text: 'That’s great, I’m glad to hear it! Write down one line about it, so you can look back on it later.', actions: [link('Write it in my Journal', 'journal.html')] };
  },
  missed(context) {
    return { text: `One missed day doesn’t erase the others. Start small today: ${context.habitsLeft[0] ? `two minutes of “${context.habitsLeft[0]}”` : context.workedOutToday ? 'you already moved, so that’s a win' : 'a 10-minute walk counts'}.`, actions: [actions.habits, actions.workouts] };
  },
  setback() {
    return { text: 'I’m sorry, that stings. One grade isn’t the whole class, and it isn’t who you are.\n1. Take a breather first.\n2. Then go through what you missed, one question at a time, and turn each one into a flashcard.\n3. Ask your teacher about corrections, a retake, or extra help. Most say yes.', actions: [link('Practice in Study', 'focus.html#study'), link('See what I need next', 'focus.html#study-tools')] };
  },
  bored(context) {
    const due = dueCount(getState());
    const ideas = ['Take a 10-minute walk, no phone', due ? `Review ${plural(due, 'flashcard')}` : 'Write down one thing you want to learn this month', context.habitsLeft[0] ? `Do “${context.habitsLeft[0]}” now, so it’s done` : 'Text a friend and plan something for the weekend'];
    return { text: `Try one of these:\n• ${ideas.join('\n• ')}`, actions: [due ? link('Review flashcards', 'focus.html#study') : actions.habits, actions.focus] };
  },
  tired(context) {
    const trained = context.workoutsThisWeek >= context.plannedWorkoutDays ? ` You’ve already hit ${plural(context.workoutsThisWeek, 'workout')} this week, so a rest day is earned.` : '';
    return { text: `Rest is part of stewardship, not a failure.${trained} Today: a 10-minute walk, gentle stretching, water, and lights out 30 minutes earlier. Aim for 7–9 hours. If you feel unwell or exhausted for days, check in with a doctor.`, actions: [actions.water] };
  },
  focus(context) {
    const done = context.focusMinutesToday ? `You’ve focused ${context.focusMinutesToday} minutes today. ` : '';
    return { text: `${done}Pick the one task that matters most, put your phone in another room, and start a 25-minute session. When your mind wanders, write the thought down and return. Take a 5-minute break after.`, actions: [actions.focus] };
  },
  faith(context) {
    const [verse, ref] = pick(verses);
    const status = context.devotionalToday ? 'You’ve already done your devotional today. ' : '';
    return { text: `${status}“${verse}” (${ref})\nReflect: where can you honor God with your body or time today? Pray about that one thing for two minutes.`, actions: context.devotionalToday ? [actions.faith] : [actions.devotional, actions.faith] };
  },
  food() {
    return { text: 'Keep it simple: build each meal around a protein (eggs, chicken, beans, fish, Greek yogurt), add a fruit or vegetable, and drink water before you reach for a snack. Plan tomorrow’s first meal tonight. Thank God for it before you eat; it slows you down. For specific needs, talk to a doctor or dietitian.', actions: [actions.water] };
  },
  water(context) {
    return { text: `You’re at ${plural(context.waterToday, 'glass')} today${context.waterToday >= 8 ? ', target hit' : ` of 8`}. Keep a bottle in sight and drink a glass with every meal.`, actions: [actions.water] };
  },
  alone() {
    return { text: 'I’m really sorry. Feeling alone is hard, and I’m glad you said it. You don’t have to carry it by yourself: is there one person you could text right now, even just “hey”? A parent, a friend, a teacher, or someone from church.\n\nIf it ever gets too heavy, call or text 988 any time, day or night (US).', actions: [ask('A verse about being alone')], care: true };
  },
  loss(context) {
    return { text: `I’m so sorry about your ${lossOf(context.said) || 'loss'}. Losing someone you love really hurts, and there’s no right way to feel about it. Nothing on your list has to happen today.\n\nIs there someone you can be with, or call, right now? If you’d like, write down a memory of them. And if it ever gets too heavy, call or text 988 any time, day or night (US).`, actions: [link('Write in my Journal', 'journal.html')], care: true };
  },
  illness(context) {
    const who = new RegExp(`\\bmy ((?:best |step ?)?${LOVED})\\b`).exec(context.said)?.[1];
    return { text: `I’m sorry about your ${who || 'family'}. That’s scary, and it makes sense if it’s hard to think about anything else. Let one person know what’s going on, like a friend, a teacher or your coach, so you’re not carrying it by yourself.${context.faithHidden ? '' : ' You can write a prayer for them here too.'}`, actions: context.faithHidden ? [link('Write in my Journal', 'journal.html')] : [link('Write a prayer', 'journal.html#prayer')], care: true };
  },
  heartbreak() {
    return { text: 'I’m sorry. That really hurts, and it’s okay for it to hurt for a while. Tonight, keep it simple: talk to someone who’s on your side, eat something, and stay off their page.\n\nIf it doesn’t get lighter after a couple of weeks, talk to a counselor or an adult you trust. If it ever gets too heavy, call or text 988 (US).', actions: [link('Write in my Journal', 'journal.html')], care: true };
  },
  unwell() {
    return { text: 'Sorry you’re feeling rough. Rest, drink water, and skip the workout: your habits can wait. Let a parent or someone you live with know.\n\nGet medical help soon if it’s severe or getting worse, or right away for chest pain, trouble breathing, a stiff neck with a fever, or fainting. This is general guidance, not medical advice.', actions: [actions.water], care: true };
  },
  // Never assumes you did wrong: guilt is also what people feel after someone hurt them.
  guilt() {
    return { text: 'That’s a heavy thing to carry. Feeling guilty or ashamed doesn’t always mean you did something wrong, and if someone did something to you, it isn’t your fault.\n\nYou don’t have to sort it out alone: tell one person you trust, like a parent, a counselor or a pastor. If you ever think about hurting yourself, call or text 988 any time (US).', actions: [link('Write in my Journal', 'journal.html')], care: true };
  },
  wronged() {
    return { text: 'Everyone gets it wrong sometimes, and wanting to fix it says a lot about you. Say what happened, say sorry without a “but”, and ask how to make it right. It’s usually less scary than the waiting.', actions: [link('Write it down first', 'journal.html')], care: true };
  },
  cut() {
    return { text: 'I’m sorry. That one hurts, especially after you put the work in. It says something about one tryout, not about you. Be sad today. Tomorrow, ask the coach or director what to work on: most will tell you.', actions: [ask('Set a goal for next time', 'Set a goal to make it next time')], care: true };
  },
  rejected() {
    return { text: 'I’m sorry. That stings. It’s one answer from one place, not the whole story about you. Be sad today, and tell someone who’s on your side. When you’re ready, tell me what you’d like to try next.', actions: [link('Write in my Journal', 'journal.html')], care: true };
  },
  // No numbers, meals or workouts here: they can make it worse.
  body() {
    return { text: 'I’m sorry it feels that way. Your body isn’t a problem to fix by a date, and you deserve kindness, most of all from yourself.\n\nFor anything about your weight, a doctor or school nurse is the right person to ask. If food or how you look is on your mind a lot, please tell someone you trust, or call the National Alliance for Eating Disorders: 1-866-662-1235 (weekdays, US).', actions: [{ label: 'Call the helpline', href: 'tel:18666621235' }, link('Write in my Journal', 'journal.html')], care: true };
  },
  down() {
    return { text: 'I’m sorry it feels like that right now. A bad day, a bad grade or someone being unkind isn’t who you are.\n\nTell one person how you’re feeling, even just “rough day, can you talk?”. If you find yourself thinking about hurting yourself, call or text 988 any time (US). You matter more than anything on this app’s list.', actions: [link('Write in my Journal', 'journal.html')], care: true };
  },
  sore() {
    return { text: 'Being sore a day or two after training is normal. Light movement helps: a 20-minute walk and gentle stretching, or train something that isn’t sore.\n\nIf it’s a sharp pain, swelling, or it gets worse, rest it and tell a parent, your coach or a doctor. This is general guidance, not medical advice.', actions: [actions.workouts] };
  },
  stress() {
    return { text: 'That sounds hard, and I’m sorry. Pause for 60 seconds: breathe in for 4, hold for 4, out for 6. Then pray Philippians 4:6–7 in your own words and name the one thing you can control next. A short walk helps too. If this feeling sticks around, talk to someone you trust or a counselor.', actions: [actions.faith], care: true };
  },
  progress(context) {
    const habits = context.habitsDone.length + context.habitsLeft.length;
    const streak = context.fullDays ? ` That’s ${plural(context.fullDays, 'full day')}${context.fullDays > 1 ? ' in a row' : ''} of your Daily Three.` : '';
    const pace = context.workoutsThisWeek >= context.plannedWorkoutDays ? 'You’re on target for workouts.' : `That’s ${context.workoutsThisWeek} of your ${context.plannedWorkoutDays} planned workouts.`;
    return { text: `Today: ${context.habitsDone.length} of ${habits} habits, ${context.focusMinutesToday} focus minutes, devotional ${context.devotionalToday ? 'done' : 'not yet'}.\nLast 7 days: ${plural(context.workoutsThisWeek, 'workout')} (${context.workoutMinutesThisWeek} min), ${plural(context.focusSessionsThisWeek, 'focus session')}. ${pace}${streak}`, actions: [actions.progress] };
  },
  motivation(context) {
    const smallest = context.habitsLeft[0];
    return { text: `Don’t wait to feel motivated. Shrink the step until it’s easy: ${smallest ? `do just two minutes of “${smallest}” right now` : 'pick one habit and do two minutes of it now'}. Consistency is built by showing up on the hard days. “Let us not be weary in well doing” (Galatians 6:9).`, actions: [actions.habits] };
  }
};

// What goes with a coach message, by Settings › Meridian › How personal:
// minimal = this chat only; standard = reply style and chosen areas; personalized = goals, tests,
// calendar and the memories that relate to this message; full = also how goals connect and a note
// of what came earlier in a long chat. Today's date always goes, so plans get real dates.
export function contextFor(level, context, history = [], asked = '', now = new Date(), state = getState()) {
  const date = `Today: ${getDayKey(now)} (${now.toLocaleDateString('en-US', { weekday: 'long' })})`;
  let from = '';
  try { from = sessionStorage.getItem('alterity-from') || ''; } catch { /* No page note. */ }
  const page = from && `They opened this chat from the ${from} page`;
  if (level === 'minimal') return [date, `Local time: ${String(context.hour).padStart(2, '0')}:00`, 'Personalization: minimal. Use only this conversation; you know nothing else about them.'].join('\n');
  if (level === 'standard') return [date, page, describeContext({ hour: context.hour, style: context.style, dailyPicks: context.dailyPicks, faithHidden: context.faithHidden, progressShared: false })].filter(Boolean).join('\n');
  const base = describeContext({ ...context, memory: relevantFacts(context.memory || [], asked, 10) });
  if (level !== 'full') return [date, page, base].filter(Boolean).join('\n');
  const links = connections(state, now);
  const earlier = earlierSummary(history, SEND_TURNS);
  return [date, page, base, links.length && `How their goals connect: ${links.join(' | ')}`, earlier && `Earlier in this chat (older than the messages below): ${earlier}`].filter(Boolean).join('\n');
}

// Asks the AI. Replies stream in as they are written (onText gets the text so far) when the function
// streams; otherwise the whole reply comes at once. Returns null when there's no AI (guest, AI off),
// { failed: true } when the AI couldn't be reached, and { stopped: true, text } when you pressed Stop.
async function aiReply(history, context, tutor = false, onText = null, signal = undefined) {
  if (!supabaseConfigured || aiLocked()) return null;
  let text = '';
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const messages = history.filter(item => item.role === 'user' || item.role === 'assistant').slice(-SEND_TURNS).map((item, at, all) => ({ role: item.role,
      // What someone said about not being safe stays on this device: the AI only hears that it came up, so it can be gentle.
      content: item.safety ? 'I gave them phone numbers that can help and asked them to tell an adult they trust. (Be gentle, and point back to that if it comes up.)' : item.role === 'user' && all[at + 1]?.safety ? '(I told you something hard about not being safe.)' : item.text }));
    while (messages.length && messages[0].role !== 'user') messages.shift();
    // Tutor chats: study info and the best-matching note passages (found on this device) go along.
    const asked = messages.filter(item => item.role === 'user').slice(-2).map(item => item.content).join('\n');
    const level = getState().appPrefs.aiLevel || 'personalized';
    const body = tutor
      ? { messages, mode: 'tutor', study: studyInfo(), notes: excerptText(searchNotes(asked)), stream: true }
      : { messages, context: contextFor(level, context, history, asked), tools: allowedTools(), stream: true };
    const started = performance.now();
    const response = await fetch(`${SUPABASE_URL}/functions/v1/nadir-coach`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.access_token}`, 'apikey': SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
    if (!response.ok) { let error = ''; try { error = String((await response.json())?.error || '').slice(0, 120); } catch { /* No reason given. */ } return { failed: true, status: response.status, error }; }
    if (/^text\/plain/.test(response.headers.get('content-type') || '') && response.body) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let first = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!first) first = performance.now() - started;
        text += value;
        onText?.(text);
      }
      noteSpeed(first, performance.now() - started);
      return text.trim() ? { text: text.trim(), actions: [], ai: true } : { failed: true, status: 502, error: 'Empty reply' };
    }
    const data = await response.json();
    noteSpeed(0, performance.now() - started);
    if (typeof data?.reply !== 'string' || !data.reply.trim()) return { failed: true, status: 502, error: 'Empty reply' };
    return { text: data.reply, actions: [], ai: true };
  } catch (error) {
    if (signal?.aborted) return { stopped: true, text: text.trim() };
    return { failed: true };
  }
}

// How fast replies are on this device (time to first word and total, last 20), for Settings.
const SPEED_KEY = 'alterity-ai-speed';
function noteSpeed(first, total) {
  try { localStorage.setItem(SPEED_KEY, JSON.stringify([...JSON.parse(localStorage.getItem(SPEED_KEY) || '[]'), { first: Math.round(first), total: Math.round(total) }].slice(-20))); } catch { /* Optional. */ }
}
export function replySpeed() {
  try {
    const list = JSON.parse(localStorage.getItem(SPEED_KEY) || '[]');
    if (!list.length) return null;
    const middle = values => { const sorted = values.filter(Boolean).sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
    return { count: list.length, first: middle(list.map(item => item.first)), total: middle(list.map(item => item.total)) };
  } catch { return null; }
}

// 👎 on an AI reply: saved on this device and, when signed in, to your account (only you and the
// app's maker can read it) so bad answers can be found and the tutor improved.
async function reportBadAnswer(question, answer, tutor) {
  const entry = { at: Date.now(), kind: tutor ? 'tutor' : 'coach', question: String(question).slice(0, 4000), answer: String(answer).slice(0, 4000) };
  try { localStorage.setItem(FEEDBACK_KEY, JSON.stringify([...JSON.parse(localStorage.getItem(FEEDBACK_KEY) || '[]'), entry].slice(-50))); } catch { /* Still sent below. */ }
  if (!supabaseConfigured) return;
  try {
    const { supabase } = await import('./auth.js');
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    await supabase.from('ai_feedback').insert({ user_id: session.user.id, kind: entry.kind, question: entry.question, answer: entry.answer });
  } catch { /* Kept on this device. */ }
}

function loadHistory() {
  // The coach was called NADIR before; show older saved messages with its current name.
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').filter(item => typeof item?.text === 'string').map(item => ({ ...item, text: item.text.replace(/\bNADIR\b/g, 'Meridian') })); } catch { return []; }
}
function saveHistory(history) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY))); } catch { /* History is a convenience; the chat still works without it. */ }
}

/** Messages in all of your chats, not just the open one. */
export const chatMessageCount = () => everyChat().reduce((sum, chat) => sum + chat.messages.length, 0);
// Answers to a card ("Add “Dentist”…?"), in words instead of a tap.
const YES = /^(?:(?:yes|yeah|yea|yep|yup|ya|sure(?: thing)?|ok(?:ay)?|k|kk|cool|great|perfect|awesome|nice|good|correct|right|exactly|absolutely|definitely|of course|confirm(?:ed)?|(?:please )?(?:do|add|save|set|log) (?:it|that|them)|go (?:ahead|for it)|(?:that )?(?:sounds|looks) (?:good|great|right)|that works|works for me|that'?s (?:right|correct|good|fine)|please(?: do)?|s[ií]|claro|dale|vale|oui|d'accord|sim|pode ser)[,.!\s]*)+(?:meridian)?[.!]*$/i;
const NO = /^(?:no+|nah|nope|cancel(?: (?:it|that|this))?|never ?mind|nvm|(?:no )?(?:don'?t|do not)(?: (?:add|set|do|save) (?:it|that))?|forget (?:it|that)|scratch that|stop|no (?:thanks?|thank you)|non|não)[.!]*$/i;
const THANKS = /^(?:(?:ok(?:ay)?|great|cool|perfect|awesome)[,.!\s]+)?(?:thanks?(?: you)?(?: so much| a lot)?|thank u|thx|ty|tysm|merci|gracias|obrigad[oa]|appreciate it)(?: meridian)?[.!]*$/i;

/** Deletes every chat on this device. */
export function clearChatHistory() { try { allChatKeys().forEach(key => localStorage.removeItem(key)); } catch { /* nothing saved */ } saveHistory([]); }

export function chatTranscript() {
  const written = messages => messages.map(item => {
    const when = item.at ? new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
    return `[${when}] ${item.role === 'user' ? 'You' : 'Meridian'}: ${item.text}`;
  }).join('\n\n');
  const chats = everyChat().filter(chat => chat.messages.length);
  return chats.length > 1 ? chats.map(chat => `===== ${chat.title} =====\n\n${written(chat.messages)}`).join('\n\n\n') : written(chats[0]?.messages || []);
}

const formatTime = at => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// Chat sounds follow Settings › Appearance › App sounds.
function chime(outgoing) {
  if (!getState().appPrefs.chatSound) return;
  playCue(outgoing ? 'send' : 'receive');
}

export function mountNadir(root) {
  const log = $('[data-nadir-log]', root);
  const form = $('[data-nadir-form]', root);
  const input = $('[data-nadir-input]', root);
  const send = $('button[type="submit"]', form);
  const chips = $('[data-nadir-chips]', root);
  const mode = $('[data-nadir-mode]', root);
  let history = loadHistory();
  let busy = false;

  const render = item => {
    const bubble = h('div', { class: `nadir-msg ${item.role === 'user' ? 'nadir-user' : 'nadir-bot'}` });
    if (item.role === 'user') item.text.split('\n').forEach((line, index) => { if (index) bubble.append(h('br')); bubble.append(line); });
    else bubble.append(richText(item.text, 'span', 'nadir-text'));
    if (item.actions?.length) {
      const row = h('div', { class: 'nadir-actions' });
      item.actions.forEach(action => {
        if (action.href) row.append(h('a', { class: 'nadir-action', href: action.href }, action.label));
        else if (action.ask || action.fill) {
          const button = h('button', { type: 'button', class: 'nadir-action' }, action.label);
          button.addEventListener('click', () => (action.fill ? ask({ fill: action.fill }) : void sendMessage(action.ask)));
          row.append(button);
        }
        else if (action.id && actionsById[action.id]) {
          const button = h('button', { type: 'button', class: 'nadir-action' }, action.label);
          button.addEventListener('click', () => { const result = actionsById[action.id].run(); if (!result) return; toast(result); button.disabled = true; button.textContent = '✓ Done'; });
          row.append(button);
        }
      });
      bubble.append(row);
    }
    if (item.proposal) {
      // A command Meridian understood: nothing changes until you confirm.
      const status = item.proposal.status;
      const card = h('div', { class: 'nadir-proposal', 'data-proposal': status || 'pending', 'data-pid': item.proposal.id }, h('p', { class: 'eyebrow' }, 'Review before it happens'), h('p', {}, item.proposal.summary));
      if (!status) {
        const pending = proposals.get(item.proposal.id);
        if (!pending) card.append(h('p', { class: 'field-note' }, 'This request expired. Ask again to redo it.'));
        else {
          const yes = h('button', { type: 'button', class: 'nadir-action', 'data-confirm': '' }, item.proposal.confirm);
          const no = h('button', { type: 'button', class: 'nadir-action ghost', 'data-cancel': '' }, 'Cancel');
          // What happened is said right where you tapped, with Undo next to it, so no message covers the chat.
          const finish = (done, message, change = null) => {
            item.proposal.status = done ? 'done' : 'cancelled'; item.proposal.result = message; proposals.delete(item.proposal.id); saveHistory(history);
            logAction(item.proposal.tool || pending.kind, pending.summary, done ? 'completed' : 'cancelled');
            const line = h('p', { class: 'nadir-proposal-result' }, message);
            if (done) $$('[data-undo]', log).forEach(button => button.remove()); // only the last change can be taken back
            if (change) {
              const back = h('button', { type: 'button', class: 'nadir-action ghost', 'data-undo': '', 'aria-label': `Undo: ${change.summary}` }, 'Undo');
              back.addEventListener('click', () => {
                if (lastChange === change) lastChange = null;
                change.undo(); item.proposal.result = `Undone: ${change.summary}`; saveHistory(history);
                line.replaceChildren(item.proposal.result);
              });
              line.append(' ', back);
            }
            card.replaceWith(line);
            scrollToEnd();
          };
          // A study plan is a small editable list: untick a session or change its title, day or time first.
          let rows = null;
          if (pending.sessions) {
            rows = pending.sessions.map(session => {
              const keep = h('input', { type: 'checkbox', checked: '', 'aria-label': `Keep ${session.title}` });
              const title = h('input', { type: 'text', value: session.title, maxlength: '60', 'aria-label': 'Session title' });
              const date = h('input', { type: 'date', value: session.date, 'aria-label': 'Day' });
              const time = h('input', { type: 'time', value: session.time || '', 'aria-label': 'Time' });
              return { session, keep, title, date, time, row: h('li', { class: 'nadir-plan-row' }, keep, title, date, time, h('span', { class: 'field-note' }, `${session.minutes} min`)) };
            });
            card.append(h('ul', { class: 'nadir-plan', 'data-plan-edit': '' }, ...rows.map(entry => entry.row)));
          }
          yes.addEventListener('click', () => {
            let message;
            try {
              message = rows ? pending.apply(rows.map(entry => ({ ...entry.session, keep: entry.keep.checked, title: entry.title.value.trim().slice(0, 60), date: entry.date.value, time: entry.time.value }))) : pending.apply();
            } catch {
              message = 'That didn’t save. Nothing was changed.';
              item.proposal.status = 'cancelled'; logAction(item.proposal.tool || pending.kind, pending.summary, 'rejected', 'Saving failed');
            }
            // A change that can be undone (moving or deleting an event) offers Undo.
            if (message && typeof message === 'object') {
              const { text: said, undo } = message;
              // Saved: "make it 7 instead" now changes this event.
              if (message.eventId && lastEvent?.proposalId === item.proposal.id) lastEvent = { ...lastEvent, proposalId: null, eventId: message.eventId, age: undefined };
              const change = undo ? { summary: pending.summary, undo } : null;
              lastChange = change;
              finish(true, said, change);
              return;
            }
            lastChange = null; // the last change can't be taken back, and undoing an older one would be a surprise
            finish(true, message);
          });
          no.addEventListener('click', () => finish(false, 'Cancelled. Nothing was changed.'));
          card.append(h('div', { class: 'nadir-actions' }, yes, no, pending.href ? h('a', { class: 'nadir-action ghost', href: pending.href }, 'Open') : null));
        }
        bubble.append(card);
      } else bubble.append(h('p', { class: 'nadir-proposal-result' }, item.proposal.result || (status === 'done' ? 'Done.' : 'Cancelled.')));
    }
    if (item.blocked) bubble.append(h('p', { class: 'field-note', 'data-blocked': '' }, `I suggested a change the app didn’t allow: ${item.blocked} Nothing was changed.`));
    if (item.aiError) bubble.append(h('p', { class: 'field-note', 'data-ai-error': '' }, `Why: ${item.aiError}`));
    if (item.stopped) bubble.append(h('p', { class: 'field-note' }, 'Stopped.'));
    if (item.styleOffer) {
      const names = { short: 'short answers', simple: 'simple words', detailed: 'detailed answers' };
      const yes = h('button', { type: 'button', class: 'nadir-action', 'data-style-yes': '' }, 'Yes, make it my default');
      const no = h('button', { type: 'button', class: 'nadir-action ghost' }, 'No thanks');
      const box = h('div', { class: 'nadir-memory' }, h('p', {}, `You’ve asked for ${names[item.styleOffer]} a few times. Use ${names[item.styleOffer]} from now on?`), h('div', { class: 'nadir-actions' }, yes, no));
      const done = message => { delete item.styleOffer; saveHistory(history); box.replaceWith(h('p', { class: 'field-note' }, message)); };
      yes.addEventListener('click', () => { const style = item.styleOffer; update(state => { state.appPrefs.aiStyle = style; }); done('Saved. Change it any time in Settings › Meridian.'); });
      no.addEventListener('click', () => done('Okay, nothing changed.'));
      bubble.append(box);
    }
    if (item.remembered) {
      const undo = h('button', { type: 'button', class: 'link-btn', 'data-forget': '' }, 'Undo');
      undo.addEventListener('click', () => { forgetFact(item.remembered); delete item.remembered; saveHistory(history); note.textContent = 'Forgotten.'; undo.remove(); });
      const note = h('span', {}, `Meridian will remember: ${getState().studyMemory.find(fact => fact.id === item.remembered)?.text || 'this'}. `);
      bubble.append(h('p', { class: 'nadir-memory' }, note, undo));
    }
    const tools = [];
    // 🔊 Read this answer out loud (the browser's own voice), and tap again to stop.
    if (item.role !== 'user' && canSpeak() && item.text.trim()) {
      const listen = h('button', { type: 'button', class: 'nadir-bad nadir-listen', 'aria-label': 'Read this answer out loud', title: 'Read out loud', 'aria-pressed': 'false' }, '🔊');
      listen.addEventListener('click', () => {
        const on = toggleSpeak(item.text, listen, () => { listen.setAttribute('aria-pressed', 'false'); listen.textContent = '🔊'; });
        listen.setAttribute('aria-pressed', String(on));
        listen.textContent = on ? '⏹' : '🔊';
        if (on) listen.setAttribute('aria-label', 'Stop reading'); else listen.setAttribute('aria-label', 'Read this answer out loud');
      });
      tools.push(listen);
    }
    if (item.ai) {
      const bad = h('button', { type: 'button', class: 'nadir-bad', 'aria-label': 'Bad answer: save it so the tutor can be improved', title: 'Bad answer', 'data-bad-answer': '' }, item.flagged ? '👎 Saved' : '👎');
      if (item.flagged) bad.disabled = true;
      bad.addEventListener('click', () => {
        const index = history.indexOf(item);
        const question = history.slice(0, index).reverse().find(entry => entry.role === 'user')?.text || '';
        void reportBadAnswer(question, item.text, Boolean(item.tutor));
        item.flagged = true;
        saveHistory(history);
        bad.textContent = '👎 Saved';
        bad.disabled = true;
        // Ask what was wrong: Meridian sees your last few corrections, but checks them rather than taking them as fact.
        const fix = h('input', { type: 'text', maxlength: '300', placeholder: 'What was wrong? (optional)', 'aria-label': 'What was wrong with this answer?' });
        const keep = h('button', { type: 'button', class: 'nadir-action' }, 'Tell Meridian');
        const form = h('div', { class: 'nadir-correct' }, fix, keep);
        keep.addEventListener('click', () => {
          const said = fix.value.trim();
          if (said) update(state => { state.meridianCorrections = [...state.meridianCorrections, { text: `About "${question.slice(0, 80)}": ${said}`, at: Date.now() }].slice(-10); });
          form.replaceWith(h('p', { class: 'field-note' }, said ? 'Thanks. Meridian will take that into account.' : 'Thanks.'));
        });
        bubble.append(form);
        fix.focus();
      });
      tools.push(bad);
    }
    if (tools.length) bubble.append(h('div', { class: 'nadir-tools' }, ...tools));
    if (getState().appPrefs.chatTimestamps && item.at) bubble.append(h('time', { class: 'nadir-time', datetime: new Date(item.at).toISOString() }, formatTime(item.at)));
    log.append(bubble);
    scrollToEnd();
  };
  // To the newest message. An answer taller than the chat opens at its first line, so it's read from the start; a card
  // opens at its end, where its buttons are.
  // Folded away (Today's "More" card) there's nothing to scroll: it goes to the newest message when it opens.
  const fold = root.closest('details');
  let drawing = false;
  const scrollToEnd = (force = false) => {
    if (drawing || (fold && !fold.open) || (!force && !getState().appPrefs.chatAutoScroll)) return;
    const last = log.lastElementChild;
    const tall = last?.matches('.nadir-bot') && !last.querySelector('[data-confirm]') && last.offsetHeight > log.clientHeight - 24;
    const top = tall ? log.scrollTop + last.getBoundingClientRect().top - log.getBoundingClientRect().top - 10 : log.scrollHeight;
    // Opening a chat starts at its end; a new message glides in.
    log.scrollTo({ top, behavior: force ? 'instant' : 'auto' });
  };
  fold?.addEventListener('toggle', () => { if (fold.open) scrollToEnd(true); });
  /** Every message of this chat, then to the end of it once. */
  const drawAll = () => { drawing = true; history.forEach(render); drawing = false; scrollToEnd(true); };
  // Actions are stored by id so the buttons keep working after a reload.
  const actionsById = Object.fromEntries(Object.entries(actions).filter(([, action]) => action.run).map(([id, action]) => [id, action]));
  const serialize = list => list.map(action => action.href ? { label: action.label, href: action.href } : action.fill ? { label: action.label, fill: action.fill } : action.ask ? { label: action.label, ask: action.ask } : { label: action.label, id: action.id || Object.keys(actionsById).find(id => actionsById[id] === action) });

  const proposals = new Map();
  let lastChange = null; // what "undo" takes back: the last thing you confirmed here
  let talkBack = false; // the last message was spoken with 🎤
  let lastEvent = null; // the last event or reminder proposed here: what "make it 7 instead" changes
  const add = (role, text, itemActions = [], extra = {}) => {
    const item = { role, text, actions: serialize(itemActions), at: Date.now(), ...extra };
    history.push(item);
    saveHistory(history);
    render(item);
    if (role === 'user' && history.filter(entry => entry.role === 'user').length === 1) showChats();
    // Asked out loud with 🎤: the answer is read back too.
    if (talkBack && role === 'assistant') { talkBack = false; log.querySelector('.nadir-msg:last-of-type .nadir-listen')?.click(); }
  };

  // While a reply is being written, Send turns into Stop. Sending something new while it writes
  // stops that reply and asks the new question instead.
  let controller = null;
  let queued = '';
  const setBusy = on => {
    busy = on;
    send.textContent = on ? 'Stop' : 'Send';
    send.setAttribute('aria-label', on ? 'Stop the reply' : 'Send');
    send.classList.toggle('is-stop', on);
  };
  const stopReply = (next = '') => { queued = next.trim(); controller?.abort(); };
  const propose = (command, intro, extra = {}) => {
    const id = `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    proposals.set(id, command);
    logAction(command.tool || command.kind, command.summary, 'proposed');
    lastEvent = command.followable ? { ...command.followable, proposalId: id } : null; // "make it 7" is about the newest card
    return { ...extra, proposal: { id, summary: command.summary, confirm: command.confirm, tool: command.tool || command.kind, ...(command.sessions ? { sessions: command.sessions } : {}) }, intro };
  };

  async function sendMessage(text) {
    if (!text.trim()) return;
    if (busy) { stopReply(text); return; }
    setBusy(true);
    add('user', text.trim());
    chime(true);
    // Before anything else (commands, math, tutor mode, AI): someone in danger gets real help at once.
    if (isCrisis(text)) { add('assistant', CRISIS_TEXT, CRISIS_ACTIONS); setBusy(false); return; }
    // The same for roundabout words that check doesn't know (js/commands.js).
    if (mayNeedHelp(text)) { add('assistant', CRISIS_TEXT, CRISIS_ACTIONS); setBusy(false); return; }
    // Hurt, threatened, in an emergency, or with nowhere to go: the same calm answer with real help (js/safety.js).
    const help = safetyReply(text);
    if (help) { add('assistant', help.text, help.actions, { care: true, safety: true }); setBusy(false); return; }
    const plain = toEnglish(text);
    if (lastEvent) lastEvent.age = (lastEvent.age ?? -1) + 1; // how many messages ago it was
    // "Yes" right after a card presses its button, so nobody thinks something was saved when it wasn't.
    const card = history.at(-2)?.about ? history.find(entry => entry.proposal?.id === history.at(-2).about)?.proposal : history.at(-2)?.proposal;
    const waiting = card && !card.status && proposals.has(card.id) ? log.querySelector(`[data-pid="${CSS.escape(card.id)}"]`) : null;
    if (waiting && YES.test(plain)) {
      $('[data-confirm]', waiting)?.click();
      add('assistant', card.status === 'done' ? `${card.result}${lastChange ? ' Say “undo” to take it back.' : ''}` : card.result || 'That didn’t save. Nothing was changed.');
      setBusy(false);
      return;
    }
    if (waiting && NO.test(plain)) { $('[data-cancel]', waiting)?.click(); lastEvent = null; add('assistant', 'OK, nothing was changed.'); setBusy(false); return; }
    if (waiting && THANKS.test(plain)) { add('assistant', `You’re welcome! One thing: it isn’t added yet. Tap “${card.confirm}” above, or say “yes”.`, [], { about: card.id }); setBusy(false); return; }
    if (isHelp(text) || isHelp(plain)) { add('assistant', helpText(), STARTERS.filter(item => item.fill).map(item => ({ label: item.label, fill: item.fill }))); setBusy(false); return; }
    // Commands ("add X to my goals", "create a physics study session tomorrow") are understood here
    // and shown for review; Meridian never changes anything without your tap.
    // Tutor mode still takes calendar and reminder commands ("remind me…", "move chem to 5"); it just
    // doesn't turn study talk like "I want to learn…" into goals.
    if (/^(?:please\s+|can you\s+)?(?:undo(?:\s+(?:that|it|this|the last (?:one|change|thing)))?|take (?:that|it|this) back)[.!?]*$/i.test(plain.trim())) {
      const change = lastChange; lastChange = null;
      if (change) { change.undo(); $$('[data-undo]', log).forEach(button => button.remove()); }
      add('assistant', change ? `Undone: ${change.summary}` : 'I can only undo the last thing you confirmed here since you opened this page. Tell me what to change instead, like “delete chem test” or “move chem to 5”.');
      setBusy(false);
      return;
    }
    const ai = mode.dataset.mode === 'ai';
    // Spanish, French or Portuguese: the command words are read in English; names stay as you wrote them.
    // Anything not understood goes to the AI as you wrote it.
    const { text: english, lang, swaps } = translate(text);
    const reading = lang ? english : text;
    const yours = command => (lang && command?.followable && command.kind === 'event' ? withEarly(eventProposal({ ...command.followable.parsed, title: restoreTitle(command.followable.parsed.title, swaps) }, command.followable.options), command.followable.options?.early) : command);
    const intro = (fallback) => (lang ? SAID[lang].intro : fallback);
    // "Make it 7 instead", "actually Thursday", "call it chem review": a change to the last event.
    const follow = lastEvent ? followUp(reading, lastEvent) : null;
    if (follow) {
      // The card it replaces can't be confirmed anymore.
      const old = lastEvent.proposalId && history.find(entry => entry.proposal?.id === lastEvent.proposalId && !entry.proposal.status);
      if (old && follow.kind !== 'show') {
        const gone = follow.kind === 'drop' ? 'Cancelled. Nothing was changed.' : 'Changed: see below.';
        old.proposal.status = 'cancelled'; old.proposal.result = gone; proposals.delete(old.proposal.id); saveHistory(history);
        log.querySelector(`[data-pid="${CSS.escape(old.proposal.id)}"]`)?.replaceWith(h('p', { class: 'nadir-proposal-result' }, gone));
      }
      if (follow.kind === 'drop') { lastEvent = null; add('assistant', follow.text); }
      else if (follow.kind === 'show') add('assistant', follow.text, follow.links || []);
      else { const { intro: said, ...extra } = propose(follow, intro(follow.kind === 'event-change' ? 'Here’s the change. Check it, then confirm.' : follow.kind === 'event' ? 'Here it is with that change. Check it, then confirm.' : 'Here’s what I’d do. Check it, then confirm.')); add('assistant', said, [], extra); }
      setBusy(false);
      return;
    }
    // "What's the weather?": the forecast (Open-Meteo), before anything else reads it as a plan.
    const weather = tutorChatOn() ? null : weatherAsk(reading);
    if (weather) {
      const typing = h('div', { class: 'ai-typing-indicator', role: 'status', 'aria-label': 'Meridian is checking the weather' }, h('span', { class: 'dot' }), h('span', { class: 'dot' }), h('span', { class: 'dot' }));
      log.append(typing);
      scrollToEnd();
      const reply = await weatherReply(weather).catch(() => ({ text: 'I couldn’t get the weather just now. Try again in a minute.', links: [] }));
      typing.remove();
      add('assistant', reply.text, reply.links);
      setBusy(false);
      return;
    }
    // Talking something through (with the AI, or a hard moment): a bare "what should I do?" is about that.
    const before = history.slice(0, -1).findLast(entry => entry.role === 'assistant');
    const talking = Boolean(before && (before.ai || before.care) && Date.now() - before.at < 30 * 60000);
    const command = (!tutorChatOn() && severalThoughts(text)) || yours(!tutorChatOn() ? parseCommand(reading) || understand(reading, new Date(), { ai, talking })
      : /^(?:please\s+|can you\s+)?(?:remind|schedule|move|reschedule|push|delete|cancel|add\s.*\b(?:calendar|reminder)\b)/i.test(reading.trim()) ? parseCommand(reading) : null);
    if (command) {
      if (command.kind === 'show') add('assistant', lang ? `${SAID[lang].note} ${command.text}` : command.text, command.links || []);
      else { const { intro: said, ...extra } = propose(command, intro('Here’s what I’d do. Check it, then confirm.')); add('assistant', said, [], extra); }
      setBusy(false);
      return;
    }
    // "What's my workout today?" gets your real plan (the same answer as the Workouts coach), AI or not.
    const planned = tutorChatOn() ? null : planWorkoutReply(text) || planWorkoutReply(fixTypos(text));
    if (planned) { add('assistant', planned.text, planned.actions); chime(false); setBusy(false); return; }
    const math = quickMath(text);
    if (math) { add('assistant', math); chime(false); setBusy(false); return; }
    const typing = h('div', { class: 'ai-typing-indicator', role: 'status', 'aria-label': 'Meridian is typing' }, h('span', { class: 'dot' }), h('span', { class: 'dot' }), h('span', { class: 'dot' }));
    log.append(typing);
    scrollToEnd();
    const context = buildContext();
    const tutor = tutorChatOn();
    // While a reply streams in, show it as it's written (the typing dots go once words arrive).
    let live = null;
    const onText = sofar => {
      if (!live) { typing.remove(); live = h('div', { class: 'nadir-msg nadir-bot is-live', 'aria-busy': 'true' }); log.append(live); }
      const shown = splitReply(splitRemember(sofar).text).text.replace(/\n?\s*(REMEM|ACTI|NEX)[A-Z]*:?[^\n]*$/i, '');
      live.replaceChildren(richText(shown, 'span', 'nadir-text'));
      scrollToEnd();
    };
    controller = new AbortController();
    const [answer] = await Promise.all([aiReply(history, context, tutor, onText, controller.signal), new Promise(resolve => setTimeout(resolve, 350))]);
    controller = null;
    live?.remove();
    typing.remove();
    const written = answer && !answer.failed && (answer.ai || answer.stopped);
    const result = written ? answer : answer?.failed && tutor ? { text: 'I couldn’t reach the AI to answer that, so tutor mode can’t help right now.', actions: [link('Open Study', 'focus.html#study')] } : (tutor ? tutorOfflineReply() : offlineReply(text, context, { guest: !answer?.failed && supabaseConfigured && !aiLocked(), care: Boolean(before?.care) }));
    const extra = answer?.ai ? { ai: true, ...(tutor ? { tutor: true } : {}) } : result.care ? { care: true } : {};
    const replyActions = [...(result.actions || [])];
    let reply = resolveCalc(result.text || '');
    if (answer?.ai) {
      // "REMEMBER: …" lines become saved facts (if memory is on in Settings), shown with an Undo.
      const { text: clean, facts } = splitRemember(reply);
      reply = clean || reply;
      const id = facts.length && getState().appPrefs.aiMemory !== false ? rememberFact(facts[0]) : null;
      if (id) extra.remembered = id;
      // An ACTION line is a proposal: checked against what Meridian may do, then shown to confirm.
      const parts = splitReply(reply);
      reply = parts.text || reply;
      if (parts.action) {
        const built = buildAction(parts.action);
        if (built.error) extra.blocked = built.error;
        else if (built.kind === 'show') replyActions.push(...built.links);
        else Object.assign(extra, propose(built));
        delete extra.intro;
      }
      parts.next.forEach(label => replyActions.push({ label, ask: label }));
    }
    // A real answer from the AI moves the talk on: "make it 5" isn't about the last event anymore.
    if (answer?.ai && reply.length > 160 && !extra.proposal) lastEvent = null;
    if (answer?.stopped) {
      extra.stopped = true;
      reply = answer.text ? splitReply(splitRemember(answer.text).text).text : '';
      if (!reply) reply = 'Stopped before I answered.';
    }
    if (answer?.failed) { replyActions.push({ label: 'Try again with AI', ask: text.trim() }); extra.aiError = failureReason(answer); }
    // Asked for shorter (or simpler, or more detailed) answers a few times? Offer to make it the default.
    const style = !tutor && styleSuggestion(history, getState().appPrefs.aiStyle || 'balanced');
    let offered = '';
    try { offered = sessionStorage.getItem('alterity-style-offer') || ''; } catch { /* Offer anyway. */ }
    if (style && offered !== style && answer?.ai) { extra.styleOffer = style; try { sessionStorage.setItem('alterity-style-offer', style); } catch { /* Fine. */ } }
    add('assistant', reply, replyActions, extra);
    chime(false);
    setBusy(false);
    if (queued) { const next = queued; queued = ''; void sendMessage(next); }
  }

  const defaultPlaceholder = input.placeholder;
  const defaultLength = input.maxLength;
  const tutorToggle = $('[data-tutor-toggle]', root);
  // 📷 types up a photo into the message box for you to check before sending: in Tutor mode your handwritten work
  // (or a worksheet); otherwise a flyer, schedule, menu or label (read by Groq or Claude, never Gemini).
  const photoInput = h('input', { type: 'file', accept: 'image/*,application/pdf', class: 'sr', tabindex: '-1', 'aria-hidden': 'true', 'aria-label': 'Choose a photo' });
  const photo = h('button', { type: 'button', class: 'ghost nadir-photo', 'data-chat-photo': '', 'aria-label': 'Type up a photo of my work', title: 'Photo of my work', hidden: '' }, '📷');
  photo.addEventListener('click', () => photoInput.click());
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (!file) return;
    photo.disabled = true;
    photo.textContent = '…';
    const { readStudyFile } = await import('./study-files.js');
    const tutor = tutorChatOn();
    const result = await readStudyFile(file, tutor ? 'work' : 'photo');
    photo.disabled = false;
    photo.textContent = '📷';
    if (result.error) { toast(result.error); return; }
    input.value = tutor ? `${input.value ? `${input.value}\n` : ''}${result.title ? `Problem: ${result.title}\n` : ''}My work:\n${result.text}`.slice(0, input.maxLength)
      : `${input.value ? `${input.value}\n` : 'What should I do with this?\n'}From my photo${result.title ? ` (${result.title})` : ''}:\n${result.text}`.slice(0, input.maxLength);
    input.dispatchEvent(new Event('input'));
    input.focus();
    toast('Typed from your photo. Check it, then send.', { duration: 5000 });
  });
  send.before(photo, photoInput);
  // 🎤 Talk instead of typing, where the browser can turn speech into text (Chrome uses Google's
  // speech service, Safari uses Apple's; Alterity never gets the audio). Nothing sends until you press Send.
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (Speech) {
    const mic = h('button', { type: 'button', class: 'ghost nadir-mic', 'data-chat-mic': '', 'aria-label': 'Talk instead of typing', 'aria-pressed': 'false', title: 'Talk (your browser’s speech service turns it into text)' }, '🎤');
    let listening = null;
    mic.addEventListener('click', () => {
      if (listening) { listening.stop(); return; }
      const recognizer = new Speech();
      recognizer.lang = navigator.language || 'en-US';
      recognizer.interimResults = false;
      recognizer.onresult = event => {
        const said = [...event.results].map(result => result[0].transcript).join(' ').trim();
        if (said) { input.value = `${input.value ? `${input.value} ` : ''}${said}`.slice(0, input.maxLength); input.dispatchEvent(new Event('input')); talkBack = true; }
      };
      recognizer.onerror = event => { if (event.error === 'not-allowed') toast('Microphone access is blocked for this site.'); };
      recognizer.onend = () => { listening = null; mic.setAttribute('aria-pressed', 'false'); mic.textContent = '🎤'; input.focus(); };
      listening = recognizer;
      mic.setAttribute('aria-pressed', 'true');
      mic.textContent = '■';
      try { recognizer.start(); } catch { recognizer.onend(); }
    });
    send.before(mic);
  }
  const showChips = () => {
    const tutor = tutorChatOn();
    chips.replaceChildren(...(tutor ? TUTOR_SUGGESTIONS : SUGGESTIONS).map(starter => {
      const chip = h('button', { type: 'button', class: 'nadir-chip' }, starter.label);
      chip.addEventListener('click', () => ask(starter));
      return chip;
    }));
    input.placeholder = tutor ? TUTOR_PLACEHOLDER : defaultPlaceholder;
    input.maxLength = defaultLength;
    photo.hidden = !tutor && aiLocked();
    photo.setAttribute('aria-label', tutor ? 'Type up a photo of my work' : 'Type up a photo (a flyer, schedule or label)');
    photo.title = tutor ? 'Photo of my work' : 'Photo: Meridian types up what it says';
    photoInput.accept = tutor ? 'image/*,application/pdf' : 'image/*';
    tutorToggle?.setAttribute('aria-pressed', String(tutor));
    root.classList.toggle('nadir-tutor', tutor);
  };
  const setTutor = next => { try { localStorage.setItem(TUTOR_KEY, next ? '1' : '0'); } catch { /* This visit only. */ } showChips(); };
  // A starter button (here or in the Ask Meridian box on Home): finish the sentence, or ask now.
  function ask(starter) {
    if (starter.fill) {
      input.value = starter.fill;
      input.dispatchEvent(new Event('input'));
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if (starter.tutor && !tutorChatOn()) setTutor(true);
    void sendMessage(starter.send);
  }
  tutorToggle?.addEventListener('click', () => {
    const next = !tutorChatOn();
    try { localStorage.setItem(TUTOR_KEY, next ? '1' : '0'); } catch { /* Stays in the current mode for this visit. */ }
    showChips();
    add('assistant', next ? 'Tutor mode on. Tell me the class and topic, and I’ll start with a cheat sheet, teach the why, then give you a problem to try. Send your worked steps and I’ll check each line.' : 'Tutor mode off. Back to faith, focus, food and fitness.');
  });
  showChips();
  input.addEventListener('input', event => { if (event.inputType) talkBack = false; });
  input.addEventListener('input', () => { input.style.height = ''; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; });
  keepDraft(input, 'chat', { keep: TODAY_ONLY });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = input.value;
    if (busy && !text.trim()) { stopReply(); return; }
    input.value = '';
    input.style.height = '';
    clearDraft('chat');
    void sendMessage(text);
  });
  // More than one chat: "New chat" puts this one away; the list switches between them (all on this device).
  const picker = $('[data-nadir-chats]', root);
  const clearButton = $('[data-nadir-clear]', root);
  const showChats = () => {
    const chats = listChats();
    clearButton.textContent = chats.length > 1 ? 'Delete chat' : 'Clear chat';
    if (!picker) return;
    picker.hidden = chats.length < 2;
    picker.replaceChildren(...chats.map(chat => h('option', { value: chat.id, ...(chat.open ? { selected: '' } : {}) }, `${chat.title}${chat.open ? '' : ` · ${new Date(chat.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}`}`)));
  };
  const reopen = () => {
    if (busy) stopReply();
    stopSpeaking();
    history = loadHistory();
    lastEvent = null;
    log.replaceChildren();
    if (history.length) drawAll(); else greet();
    showChats();
  };
  $('[data-nadir-new]', root)?.addEventListener('click', () => { newChat(); reopen(); input.focus(); });
  picker?.addEventListener('change', () => { if (switchChat(picker.value)) reopen(); });
  clearButton.addEventListener('click', () => {
    if (listChats().length > 1) { deleteOpenChat(); reopen(); toast('Chat deleted'); return; }
    history = [];
    saveHistory(history);
    log.replaceChildren();
    greet();
    showChats();
  });

  function greet() {
    let welcomed = true;
    try { welcomed = Boolean(localStorage.getItem(WELCOMED_KEY)); localStorage.setItem(WELCOMED_KEY, '1'); } catch { /* Greeting still works. */ }
    const opening = offlineReply('hello', buildContext(), { welcome: !welcomed });
    add('assistant', opening.text, opening.actions);
  }
  if (history.length) drawAll(); else greet();
  showChats();
  // Speaking first: "Chem test in 3 days. Study today?" (once a day, only when nothing's planned).
  const first = firstWord(getState());
  if (first) { markSaid(first.id); add('assistant', first.text, first.links); }

  // Say plainly which coach is answering, so "offline" never reads as an error.
  const note = $('[data-nadir-note]', root);
  const showMode = rawSignedIn => {
    const signedIn = rawSignedIn && !aiLocked();
    if (aiLocked()) { mode.textContent = 'Built-in coach'; delete mode.dataset.mode; note?.replaceChildren('AI replies are turned off in Settings › Family controls. The built-in coach answers.'); return; }
    mode.textContent = signedIn ? 'AI coach' : 'Built-in coach';
    if (signedIn) mode.dataset.mode = 'ai'; else delete mode.dataset.mode;
    mode.title = signedIn ? 'Replies are written by AI. If it can’t be reached, the built-in coach answers.' : 'Replies come from the built-in coach, which runs in this browser.';
    if (!note) return;
    if (signedIn) {
      // Say exactly what the AI gets, in one tap, so nobody has to read the privacy page to find out.
      const access = getState().appPrefs.aiAccess || {};
      const shared = [['goals', 'goals'], ['progress', 'today’s progress'], ['study', 'test dates and study counts'], ['workouts', 'workouts'], ['calendar', 'calendar']].filter(([id]) => access[id] !== false).map(([, label]) => label);
      note.replaceChildren('AI replies on. ', h('details', { class: 'ai-sees' }, h('summary', {}, 'What the AI sees'),
        h('p', {}, `Your messages here, recent chat, and ${shared.length ? shared.join(', ') : 'nothing else'}. Sent to the AI service (Groq, or Claude as a backup) only to write each reply.`),
        h('p', {}, 'Never sent: your journal, prayers, gratitude, the words of your study notes, your vision board, your sleep, your life wheel, or height and weight.'),
        h('a', { href: 'settings.html#chat' }, 'Change what Meridian can see')));
    }
    else if (supabaseConfigured) note.replaceChildren('Guest mode: basic built-in replies. ', h('a', { href: 'login.html' }, 'Sign in free for full AI answers'), '. Typed requests like “add a goal” work either way.');
    else note.replaceChildren('Using the built-in offline coach. Replies are written in this browser.');
  };
  showMode(false);
  void (async () => {
    if (!supabaseConfigured || !mayHaveSession()) return;
    try {
      const { supabase } = await import('./auth.js');
      const { data: { session } } = await supabase.auth.getSession();
      showMode(Boolean(session));
      supabase.auth.onAuthStateChange((_event, next) => showMode(Boolean(next)));
    } catch { /* Stays in offline mode. */ }
  })();
  return { ask, send: text => sendMessage(text) };
}
