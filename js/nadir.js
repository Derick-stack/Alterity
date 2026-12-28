import { mayHaveSession, SUPABASE_ANON_KEY, SUPABASE_URL, supabaseConfigured } from './config.js';
import { aiLocked, getDayKey, getState, markDevotionalRead, setWater, update } from './store.js';
import { aiChoice, askAiConsent } from './ai-consent.js';
import { isScheduled, parseHabitDate } from './habit-utils.js';
import { threeStreak } from './streak.js';
import { $, $$, h, toast } from './ui.js';
import { success as feelDone } from './haptics.js';
import { richText } from './rich-text.js';
import { evaluate, resolveCalc } from './calc.js';
import { excerptText, forgetFact, rememberFact, searchNotes, splitRemember, studyInfo } from './tutor-context.js';
import { deleteProposal, eventProposal, followUp, mayNeedHelp, nextDay, parseCommand, withEarly } from './commands.js';
import { SAID, languageOf, restoreTitle, smallTalk, toEnglish, translate, withoutAi } from './languages.js';
import { weatherAsk, weatherReply } from './weather.js';
import { safetyReply, stillHere } from './safety.js';
import { canSpeak, stopSpeaking, toggleSpeak } from './speak.js';
import { firstWord, markSaid } from './meridian-first.js';
import { saveThoughts, sortThoughts } from './brain-dump.js';
import { allChatKeys, deleteOpenChat, everyChat, listChats, newChat, switchChat } from './chats.js';
import { aboutCard, fixTypos, understand } from './meridian-answers.js';
import { CRISIS_ACTIONS, CRISIS_TEXT, isCrisis } from './crisis.js';
import { workoutForDay } from './workout-plan.js';
import { allowedTools, buildAction, connections, earlierSummary, logAction, relevantFacts, splitReply, styleSuggestion } from './meridian-actions.js';
import { playCue } from './sounds.js';
import { dueCount } from './study.js';
import { TODAY_ONLY, clearDraft, keepDraft } from './drafts.js';

/** Several lines at once ("dentist tue 4pm / gym every mon 7pm / buy flowers"): one card that adds them all. */
function severalThoughts(text, now = new Date()) {
  const lines = String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 15 || lines.some(line => line.length > 100 || /[?:]$/.test(line))) return null;
  const items = sortThoughts(lines.join('\n'), now);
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
  { id: 'chatter', test: { test: said => /^(?:yes|no|wait)$/.test(aboutCard(said)?.does) || /^done[.!]*$/.test(said) } }, // "ok", "nah", "lol", "one sec"
  { id: 'greeting', test: /^(hi|hey|hello|yo|good (morning|afternoon|evening)|sup|what'?s up|how are you|how'?s it going)\b/ }
];
// A question about the world ("who won the game?"), not about you: only the AI can answer those.
const asksFact = text => /\s/.test(text) && /^(?:so )?(?:how (?:many|much|old|tall|big|far|long|fast|does|do|did)|what(?:'?s| is| are| was| were| does| did)?|who(?:'?s)?|when|where|which|why|is|are|does|define|translate|solve)\b/.test(text) && !/\b(?:i|i'?m|i'?ve|me|my|mine|we|our|workouts?|verse|verses)\b|\bhow (?:did|was|is|has) (?:this|the|last) week\b/.test(text);

// Nothing logged yet: no habits, workouts, focus, faith or water. A checklist would feel like homework.
export const isFreshStart = context => !context.xp && !context.workoutsThisWeek && !context.focusSessionsThisWeek && !context.habitsDone.length && !context.devotionalToday && !context.waterToday && !context.focusMinutesToday;

const SERIOUS = /\b(?:(?:hurt|hurting|hits?|hitting|beats?|beating|touch(?:ed|es|ing)|scar(?:es|ing)|threaten\w*) me|unsafe|in danger|guns?|kni(?:fe|ves)|weapons?|blood|bleeding|bruis\w*|stalk\w*|abus\w*|rap(?:e|ed|ist)|molest\w*|violent|violence|dying|emergency|overdos\w*|kidnap\w*)\b/;
export function offlineReply(message, context = buildContext(), { welcome = false, guest = false, care = false, after = null } = {}) {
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
  if (help) return { text: help.text, actions: help.actions, care: true, safety: help.id };
  // "I did it", "no", "idk", right after something serious: about that.
  const next = stillHere(message, after || {});
  if (next) return { ...next, care: true };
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
    const more = stillHere(message, { ...after, any: true });
    if (more) return { ...more, care: true };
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
  chatter(context) {
    if (aboutCard(context.said)?.does === 'no') return { text: 'OK. I’m here when you need me.', actions: [] };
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
    // Nothing goes to an AI company before they've said yes (asked once; js/ai-consent.js).
    if (!(await askAiConsent(session.user.id))) return null;
    if (signal?.aborted) return { stopped: true, text: '' };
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
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]').filter(item => typeof item?.text === 'string').map(item => ({ ...item, text: item.text.replace(/\bNADIR\b/g, 'Meridian'),
      // An undone card used to be saved as a finished one ("Undone: Add “Dentist”…").
      ...(item.proposal?.status === 'done' && /^Undone: /.test(item.proposal.result) ? { proposal: { ...item.proposal, status: 'undone', result: takenBack(item.proposal.summary) } } : {}) }));
  } catch { return []; }
}
function saveHistory(history) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(-MAX_HISTORY))); } catch { /* History is a convenience; the chat still works without it. */ }
}

/** Messages in all of your chats, not just the open one. */
export const chatMessageCount = () => everyChat().reduce((sum, chat) => sum + chat.messages.length, 0);
/* ---------- Cards ---------- */
// The words over a card name its button: people look for (and type) whatever the message tells them to.
const LEADS = { first: 'Here’s what I’d do.', change: 'Here’s the change.', changed: 'Here it is with that change.', again: 'Here it is again.', off: 'I can take it off your calendar.' };
const leadOver = (button, kind = 'first') => `${LEADS[kind]} Check it, then tap “${button}” or say “yes”.`;
// Before that, every card said "Check it, then confirm.", finished or not.
const OLD_LEAD = /^(?:Here’s what I’d do|Here’s the change|Here it is with that change)\. Check it, then confirm\.$|Revísalo y confirma\.$|puis confirme\.$|Confira e confirme\.$/;
/** True for a message that only introduces its card: once the card is finished, there's nothing left in it to say. */
const onlyLead = item => Boolean(item.proposal) && (Boolean(item.lead) || OLD_LEAD.test(item.text));
const titleIn = summary => /“([^”]{1,60})”/.exec(summary || '')?.[1] || '';
/** "Add to calendar" → "isn’t added yet". */
const notYet = button => `isn’t ${[[/^add/i, 'added'], [/^(?:set|remind)/i, 'set'], [/^log/i, 'logged'], [/^save/i, 'saved'], [/^delete/i, 'deleted'], [/^move/i, 'moved'], [/^change/i, 'changed']].find(([word]) => word.test(button))?.[1] || 'done'} yet`;
/** What a card says after Undo. */
function takenBack(summary) {
  const title = titleIn(summary);
  if (title && /^Add “[^”]+” to your calendar/.test(summary)) return `Undone: “${title}” is off your calendar.`;
  if (title && /^Remind you: “/.test(summary)) return `Undone: I won’t remind you about “${title}”.`;
  if (title && /^Delete /.test(summary)) return `Undone: “${title}” is back.`;
  if (title && /^(?:Move|Change|Rename) /.test(summary)) return `Undone: “${title}” is back to how it was.`;
  return 'Undone. Everything’s back to how it was.';
}
/** A message in words, with what its card says: to read out loud, and for the file you can save. */
const inWords = item => (!item.proposal ? item.text : [onlyLead(item) && item.proposal.status ? '' : item.text, item.proposal.status ? item.proposal.result : item.proposal.summary].filter(Boolean).join(' '));
/** Is there still time for this event or reminder? */
function stillAhead({ parsed, options }, now) {
  const today = getDayKey(now);
  if (parsed.repeat && parsed.repeat !== 'none') return !parsed.until || parsed.until >= today;
  return options?.remind && parsed.time ? new Date(`${parsed.date}T${parsed.time}`) > now : parsed.date >= today;
}
const CHANGE_IT = /^(?:(?:no|ok|actually|please|can you) )*(?:make|move|change|push|bump|shift|reschedule) (?:it|that|this) (?!happen|work|stop|so\b|fun|better|easier|quick)\S.{0,30}$/i;
const PAGE_NAMES = { 'calendar.html': 'calendar', 'future.html': 'goals', 'habits.html': 'habits', 'focus.html': 'Study', 'progress.html': 'Progress', 'workouts.html': 'workouts', 'faith.html': 'Faith', 'journal.html': 'journal', 'settings.html': 'Settings' };
const openPage = href => `Open ${PAGE_NAMES[String(href).split('#')[0]] || 'it'}`;

export function clearChatHistory() { try { allChatKeys().forEach(key => localStorage.removeItem(key)); } catch { /* nothing saved */ } saveHistory([]); }

export function chatTranscript() {
  const written = messages => messages.map(item => {
    const when = item.at ? new Date(item.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
    return `[${when}] ${item.role === 'user' ? 'You' : 'Meridian'}: ${inWords(item)}`;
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

  /* ---------- Cards: what Meridian understood, to check first. Nothing changes until you say so. ---------- */
  /** What a card will do. Several things are a list under a short line, in plain letters. */
  const summaryOf = ({ summary }) => h('p', summary.includes('\n') ? { class: 'is-list' } : {}, summary);
  const place = id => log.querySelector(`[data-pid="${CSS.escape(id)}"]`);
  let tapped = { at: 0, x: 0, y: 0 }; // where a card's own button was pressed
  const cardFor = (item, pending) => {
    const { proposal } = item;
    const card = h('div', { class: 'nadir-proposal', role: 'group', 'aria-label': 'Check this first', 'data-proposal': 'pending', 'data-pid': proposal.id, ...(pending.revived ? { 'data-revived': '' } : {}) }, summaryOf(proposal));
    // A study plan is a small editable list: untick a session or change its title, day or time first.
    const rows = pending.sessions?.map(session => {
      const keep = h('input', { type: 'checkbox', checked: '', 'aria-label': `Keep ${session.title}` });
      const title = h('input', { type: 'text', value: session.title, maxlength: '60', 'aria-label': 'Session title' });
      const date = h('input', { type: 'date', value: session.date, 'aria-label': 'Day' });
      const time = h('input', { type: 'time', value: session.time || '', 'aria-label': 'Time' });
      return { session, keep, title, date, time, row: h('li', { class: 'nadir-plan-row' }, keep, title, date, time, h('span', { class: 'field-note' }, `${session.minutes} min`)) };
    });
    if (rows) card.append(h('ul', { class: 'nadir-plan', 'data-plan-edit': '' }, ...rows.map(entry => entry.row)));
    const yes = h('button', { type: 'button', class: 'nadir-action primary', 'data-confirm': '', 'data-haptic': '' }, proposal.confirm);
    const no = h('button', { type: 'button', class: 'nadir-action ghost', 'data-cancel': '' }, 'Cancel');
    yes.addEventListener('click', event => {
      feelDone(); // confirmed, felt right away (an iPhone only lets a tap make it)
      tapped = { at: Date.now(), x: event.clientX, y: event.clientY };
      const settled = holdStill();
      let result;
      try {
        result = rows ? pending.apply(rows.map(entry => ({ ...entry.session, keep: entry.keep.checked, title: entry.title.value.trim().slice(0, 60), date: entry.date.value, time: entry.time.value }))) : pending.apply();
      } catch {
        logAction(proposal.tool || pending.kind, pending.summary, 'rejected', 'Saving failed');
        settle(item, 'cancelled', 'That didn’t save. Nothing was changed.');
        return;
      }
      const { text: said, undo, eventId } = result && typeof result === 'object' ? result : { text: result };
      if (eventId && proposal.event) proposal.event.eventId = eventId;
      // Saved: "make it 7 instead" now changes this event.
      if (eventId && lastEvent?.proposalId === proposal.id) lastEvent = { ...lastEvent, proposalId: null, eventId, age: undefined };
      // Only the last change can be taken back; undoing an older one would be a surprise.
      lastChange = undo ? { id: proposal.id, summary: pending.summary, undo } : null;
      logAction(proposal.tool || pending.kind, pending.summary, 'completed');
      settle(item, 'done', said);
      settled();
    });
    no.addEventListener('click', () => { logAction(proposal.tool || pending.kind, pending.summary, 'cancelled'); standAsBefore(proposal); settle(item, 'cancelled', 'Cancelled. Nothing was changed.'); });
    card.append(h('div', { class: 'nadir-actions' }, yes, no, pending.href ? h('a', { class: 'nadir-action ghost', href: pending.href }, openPage(pending.href)) : null));
    return card;
  };
  /** What came of a card, said right where you tapped, with Undo next to it so no message covers the chat. */
  const outcome = item => {
    const { id, status, result } = item.proposal;
    const line = h('p', { class: 'nadir-proposal-result', 'data-pid': id, 'data-state': status }, result || (status === 'done' ? 'Done.' : 'Cancelled.'));
    if (lastChange?.id === id) {
      const change = lastChange;
      const back = h('button', { type: 'button', class: 'nadir-action ghost', 'data-undo': '', 'aria-label': `Undo: ${change.summary}` }, 'Undo');
      back.addEventListener('click', event => {
        // The second tap of a double tap on the card's button isn't an Undo.
        if (event.detail && Date.now() - tapped.at < 600 && Math.hypot(event.clientX - tapped.x, event.clientY - tapped.y) < 30) return;
        takeBack(change);
      });
      line.append(' ', back);
    }
    return line;
  };
  /** A card from an earlier visit that can't be used anymore. */
  const leftOver = item => {
    const { proposal } = item; const { event } = proposal;
    const gone = event && !stillAhead(event, new Date());
    const card = h('div', { class: 'nadir-proposal', 'data-proposal': 'expired', 'data-pid': proposal.id }, summaryOf(proposal), h('p', { class: 'field-note' }, gone ? 'That day has passed, so nothing was changed.' : 'This card is from before, so nothing was changed.'));
    if (!gone && item === history.findLast(entry => entry.proposal) && (item.ai ? askedFor(item) : remake(item))) {
      const again = h('button', { type: 'button', class: 'nadir-action ghost', 'data-again': '' }, 'Ask again');
      again.addEventListener('click', () => { if (!busy) askAgain(item); });
      card.append(h('div', { class: 'nadir-actions' }, again));
    }
    return card;
  };
  /** Finishes a card, on screen and in the saved chat. A message that only introduced it goes: there's nothing left to check. */
  const settle = (item, status, result) => {
    const { proposal } = item;
    Object.assign(proposal, { status, result, at: Date.now() });
    proposals.delete(proposal.id);
    saveHistory(history);
    if (status === 'done') $$('[data-undo]', log).forEach(button => button.remove());
    const shown = place(proposal.id);
    if (!shown) return;
    if (onlyLead(item)) $('.nadir-text', shown.closest('.nadir-msg'))?.remove();
    const line = outcome(item); const here = shown.contains(document.activeElement);
    shown.replaceWith(line);
    if (here) { line.tabIndex = -1; line.focus({ preventScroll: true }); } // keyboards and screen readers stay in place
    scrollToEnd();
  };
  /** After Undo or Cancel, "make it an hour later" is about the event as it was before that change. */
  const standAsBefore = proposal => {
    if (proposal.was) lastEvent = { ...proposal.was, age: undefined };
    else if (lastEvent?.eventId && !getState().calendarEvents.some(entry => entry.id === lastEvent.eventId)) lastEvent = { ...lastEvent, eventId: undefined, proposalId: null, age: undefined };
  };
  const takeBack = change => {
    if (lastChange === change) lastChange = null;
    const settled = holdStill();
    change.undo();
    const said = takenBack(change.summary);
    const item = history.find(entry => entry.proposal?.id === change.id);
    if (item) { if (item.proposal.event && !item.proposal.was) delete item.proposal.event.eventId; standAsBefore(item.proposal); settle(item, 'undone', said); }
    settled();
    return said;
  };
  /** What you had said when this card came up. */
  const askedFor = item => history.slice(0, history.indexOf(item)).findLast(entry => entry.role === 'user')?.text || '';
  /** The same command, read again: null when its day has passed or it can't be read without the talk around it. */
  const remake = (item, now = new Date()) => {
    if (item.ai) return null; // the AI suggested it: it has to be asked again
    const { event, was } = item.proposal;
    const read = () => {
      if (event && !was) return stillAhead(event, new Date()) ? withEarly(eventProposal(event.parsed, event.options), event.options?.early, now) : null;
      const { text, lang } = translate(askedFor(item)); const said = lang ? text : askedFor(item);
      return was ? followUp(said, { ...was, age: 0 }, now) : severalThoughts(askedFor(item), now) || parseCommand(said, now) || understand(said, now);
    };
    try { const command = read(); return command?.apply ? command : null; } catch { return null; }
  };
  /** A card left waiting on an earlier visit works again, as long as it still means exactly what it says. */
  const revive = item => {
    const { proposal } = item; const made = new Date(item.at || 0); const dated = proposal.event && !proposal.was;
    // Reading your words again takes a moment, so only for the last few messages.
    if (!dated && (getDayKey(made) !== getDayKey() || history.length - history.indexOf(item) > 12)) return null;
    const command = remake(item, dated ? new Date() : made);
    if (!command || (command.summary !== proposal.summary && !(dated && !proposal.event.options?.early))) return null;
    command.revived = true;
    proposals.set(proposal.id, command);
    return command;
  };
  const askAgain = item => {
    const command = remake(item);
    if (!command) { void sendMessage(askedFor(item)); return; }
    settle(item, 'cancelled', 'Asked again: see below.');
    offer(command, 'again');
  };

  /** The buttons under an answer: a page to open, a question to ask, words to finish, or something to do. */
  const actionRow = (list, calls = false) => {
    const row = h('div', { class: 'nadir-actions' });
    list.forEach((action, at) => {
      if (action.href) row.append(h('a', { class: `nadir-action${calls && !at ? ' primary' : ''}`, href: action.href }, action.label));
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
    return row;
  };

  const render = item => {
    const bubble = h('div', { class: `nadir-msg ${item.role === 'user' ? 'nadir-user' : 'nadir-bot'}` });
    const live = item.proposal && !item.proposal.status ? proposals.get(item.proposal.id) || revive(item) : null;
    if (item.role === 'user') item.text.split('\n').forEach((line, index) => { if (index) bubble.append(h('br')); bubble.append(line); });
    else {
      // Someone to call or text comes right after the first sentence, so it's on screen before the longer words.
      const calls = item.actions?.some(action => /^(?:tel|sms):/.test(action.href || ''));
      const first = (calls && /^[^\n]{5,140}?[.!?](?=\s)/.exec(item.text)?.[0]) || item.text;
      if (live || !onlyLead(item)) bubble.append(richText(first, 'span', onlyLead(item) ? 'nadir-text nadir-lead' : 'nadir-text'));
      // A card comes before other things you could do next.
      if (item.proposal) bubble.append(live ? cardFor(item, live) : item.proposal.status ? outcome(item) : leftOver(item));
      if (item.actions?.length) bubble.append(actionRow(item.actions, calls));
      if (first !== item.text) bubble.append(richText(item.text.slice(first.length).trim(), 'span', 'nadir-text'));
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
        const on = toggleSpeak(inWords(item), listen, () => { listen.setAttribute('aria-pressed', 'false'); listen.textContent = '🔊'; });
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
    const time = getState().appPrefs.chatTimestamps && item.at ? h('time', { class: 'nadir-time', datetime: new Date(item.at).toISOString() }, formatTime(item.at)) : null;
    if (time || tools.length) bubble.append(h('div', { class: 'nadir-tools' }, time, ...tools));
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
    const tall = last?.matches('.nadir-bot') && last.offsetHeight > log.clientHeight - 24;
    const yes = tall && last.querySelector('[data-confirm]'); const talk = log.getBoundingClientRect();
    // A card that doesn't fit shows what it will do and its main button.
    const top = yes ? log.scrollTop + yes.getBoundingClientRect().bottom - talk.bottom + 14 : tall ? log.scrollTop + last.getBoundingClientRect().top - talk.top - 10 : log.scrollHeight;
    // Opening a chat starts at its end; a new message glides in.
    log.scrollTo({ top, behavior: force ? 'instant' : 'auto' });
  };
  fold?.addEventListener('toggle', () => { if (fold.open) scrollToEnd(true); });
  /** Saving something redraws Today above the chat: whatever changes size up there, the chat stays under your finger. */
  const holdStill = () => {
    const top = root.getBoundingClientRect().top;
    const fix = () => { const moved = root.getBoundingClientRect().top - top; if (Math.abs(moved) > 1) scrollBy({ top: moved, behavior: 'instant' }); };
    return () => { fix(); requestAnimationFrame(() => { fix(); requestAnimationFrame(fix); }); };
  };
  // What's around the messages, so the whole chat fits one screen (style-luxury.css): also with big letters, or a long message
  // in the box.
  const measure = () => { const talk = log.getBoundingClientRect(); if (talk.height) root.style.setProperty('--around', `${Math.round(talk.top - root.getBoundingClientRect().top + form.getBoundingClientRect().bottom - talk.bottom)}px`); };
  if (typeof ResizeObserver !== 'undefined') { const sizes = new ResizeObserver(measure); [$('.nadir-head', root), $('[data-nadir-note]', root), chips, form].forEach(part => part && sizes.observe(part)); }
  /** You sent something: the end of the talk and the message box are on screen, above the bottom bar or the keyboard. */
  let leftAt = -1;
  const bringUp = () => {
    if (fold && !fold.open) return;
    measure();
    const dock = $('.dock')?.getBoundingClientRect(); const view = window.visualViewport;
    // The bar at the bottom is 64 px tall at its full size (it shrinks while you scroll down).
    const floor = Math.min(dock?.height ? Math.min(dock.top, dock.bottom - 64) : innerHeight, view ? view.offsetTop + view.height : innerHeight) - 6;
    const head = $('#site-header')?.getBoundingClientRect().bottom || 0;
    const box = form.getBoundingClientRect(); const talk = log.getBoundingClientRect();
    const seen = Math.min(talk.bottom, floor) - Math.max(talk.top, head);
    if (box.bottom > floor + 1 || seen < Math.min(talk.height - 40, 220)) scrollBy({ top: box.bottom - floor, behavior: 'instant' });
    leftAt = scrollY;
  };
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
    // Not if you scrolled away while an answer was on its way.
    if (role === 'user' || (leftAt >= 0 && Math.abs(scrollY - leftAt) < 4)) bringUp();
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
  const propose = command => {
    const id = `p-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    proposals.set(id, command);
    logAction(command.tool || command.kind, command.summary, 'proposed');
    // What the card is about is saved with it, so it can still be used after you leave the page and come back.
    const event = command.followable; const changes = command.kind === 'event-change';
    // Changed again before you said yes: "before" is still the event as it is on the calendar.
    const earlier = lastEvent?.proposalId && history.find(entry => entry.proposal?.id === lastEvent.proposalId)?.proposal.was;
    const was = changes && (earlier || (lastEvent?.eventId && { parsed: lastEvent.parsed, options: lastEvent.options, eventId: lastEvent.eventId }));
    lastEvent = event ? { ...event, proposalId: id } : null; // "make it 7" is about the newest card
    return { proposal: { id, summary: command.summary, confirm: command.confirm, tool: command.tool || command.kind, ...(command.href ? { href: command.href } : {}), ...(event ? { event: { ...event } } : {}), ...(was ? { was } : {}), ...(command.sessions ? { sessions: command.sessions } : {}) } };
  };
  /** Shows a card, under a line that says what to do with it (in your language, when you wrote in Spanish, French or Portuguese). */
  const offer = (command, kind = 'first', lang = '') => { const { proposal } = propose(command); add('assistant', lang ? SAID[lang].lead(command.confirm) : leadOver(command.confirm, kind), [], { lead: true, proposal }); };

  /* ---------- What you say about a card (js/meridian-talk.js reads it) ---------- */
  /** Something serious came just before: what js/safety.js needs to answer a few words about it, or null. */
  const heavyBefore = () => {
    const last = history.at(-2);
    const kindOf = entry => (entry?.role !== 'assistant' ? '' : entry.text === CRISIS_TEXT ? 'crisis' : entry.safety ? (entry.safety === true ? 'safety' : entry.safety) : entry.care ? 'care' : '');
    const kind = kindOf(last);
    if (kind) return { kind, actions: last.actions || [], before: last.text };
    // Something else came in between: "i did it" is still taken seriously for a while.
    return history.slice(-9, -1).some(entry => kindOf(entry) === 'crisis' && Date.now() - entry.at < 30 * 60000) ? { kind: 'crisis', danger: true } : null;
  };
  const eventOf = item => { const id = item.proposal.event?.eventId; return id ? getState().calendarEvents.find(entry => entry.id === id) : null; };
  /** Answers "yes", "nvm", "did you add it?", "wrong day"… about the newest card. False when the message isn't about one. */
  const answerAboutCard = (plain, ai) => {
    const last = history.at(-2);
    const near = last?.about ? history.find(entry => entry.proposal?.id === last.about) : last?.proposal ? last : null;
    // With the AI on, only the card right above: anything later is a conversation it follows better.
    const item = near || (ai ? null : history.findLast(entry => entry.proposal));
    const told = aboutCard(plain, item ? { button: item.proposal.confirm, title: titleIn(item.proposal.summary) } : {});
    if (!told) return false;
    const { does, clear, weak } = told;
    const say = (words, links = [], extra = {}) => { add('assistant', words, links, extra); return true; };
    if (!item || !(near || clear)) {
      if (item || ai || !clear) return false;
      if (does === 'yes') return say('Nothing is waiting for a yes right now. Tell me what’s coming up, like “Chem test Friday at 8”, and I’ll show you a card to check.', [{ label: 'What can you do?', ask: 'help' }]);
      if (does === 'no') return say('There’s nothing to cancel right now. To take something off your calendar, say its name, like “delete dentist”.');
      if (does === 'edit') return say('Which one? Say its name, like “move dentist to 5” or “move chem test to Friday”.');
      if (does === 'again') return say('There’s nothing to put back right now. Tell me what to add, like “Chem test Friday at 8”.');
      return say('I haven’t added anything in this chat yet. Tell me what’s coming up, like “Chem test Friday at 8”.', [{ label: 'What’s on my calendar?', ask: 'What’s on my calendar this week?' }]);
    }
    const { proposal } = item; const { confirm: button, result, event } = proposal; const title = titleIn(proposal.summary);
    const about = { about: proposal.id };
    const state = proposal.status || (proposals.has(proposal.id) && place(proposal.id) ? 'waiting' : 'expired');
    // The AI wrote what's above its own card: "what does that mean?" is about that.
    if (ai && item.ai && (['how', 'where', 'wait', 'edit', 'again'].includes(does) || (state !== 'waiting' && !clear))) return false;
    const change = () => {
      if (!event) return say('Tell me again the way you want it, and I’ll make a new card.', askedFor(item) ? [{ label: 'Edit my message', fill: askedFor(item) }] : [], about);
      if (state === 'waiting') lastEvent = { ...event, eventId: proposal.was ? event.eventId : undefined, proposalId: proposal.id };
      else if (!lastEvent) lastEvent = { ...(proposal.was && state !== 'done' ? proposal.was : event) };
      lastEvent.age = undefined; // the next message is the answer
      return say(`What should I change${near || !title ? '' : ` about “${title}”`}? Say it like “make it 5pm”, “Thursday instead” or “call it Checkup”.`, [], { ...about, unsure: true });
    };
    if (state === 'waiting') {
      // "Ok" after "What should I change?" or "No rush" isn't a yes to the card.
      const rest = `No rush. It ${notYet(button)}: tap “${button}” above, or say “yes” or “no”.`;
      if (last?.unsure && (weak || (last.unsure === true && !clear && /^(?:yes|no)$/.test(does)))) return say(rest, [], { ...about, unsure: 'later' });
      if (does === 'yes') { $('[data-confirm]', place(proposal.id))?.click(); return say(proposal.status === 'done' ? `${proposal.result}${lastChange ? ' Say “undo” to take it back.' : ''}` : proposal.result || 'That didn’t save. Nothing was changed.', [], about); }
      if (does === 'no') { $('[data-cancel]', place(proposal.id))?.click(); if (lastEvent) lastEvent.age = undefined; return say('OK, nothing was changed.', [], about); }
      if (does === 'edit') return change();
      if (does === 'check') return say(`Not yet. Tap “${button}” above, or say “yes”.`, [], about);
      if (does === 'how') return say(`Tap “${button}” on the card above, or just say “yes”. Say “no” to forget it.`, [], about);
      if (does === 'thanks') return say(`You’re welcome! One thing: it ${notYet(button)}. Tap “${button}” above, or say “yes”.`, [], about);
      return say(rest, [], { ...about, unsure: 'later' });
    }
    if (does === 'thanks' || does === 'wait') return false;
    if (state === 'done') {
      const mine = lastChange?.id === proposal.id; const hint = mine ? ' Say “undo” to take it back.' : '';
      const open = proposal.href ? [{ label: openPage(proposal.href), href: proposal.href }] : [];
      if (does === 'yes' && !clear) return false;
      if (does === 'yes' || does === 'again') return say(`That’s done already. ${result}${hint}`, [], about);
      if (does === 'no') {
        // "Cancel it" right after adding something: that's undone. After a move, "delete it" is about the event itself.
        const adds = /^(?:add|set|save|log)/i.test(button);
        if (clear && mine && adds) return say(takeBack(lastChange), [], about);
        if (clear && !adds && /\b(?:delete|remove|erase|take|get rid)\b/i.test(plain)) return false;
        if (clear && adds && eventOf(item)) { offer(deleteProposal(eventOf(item)), 'off'); return true; }
        return say(`It’s done already. ${result}${hint}`, mine ? [{ label: 'Undo', ask: 'undo' }] : [], about);
      }
      if (does === 'edit') { if (eventOf(item)) return change(); return say('Tell me what it should be, and I’ll make a new card.', askedFor(item) ? [{ label: 'Edit my message', fill: askedFor(item) }] : [], about); }
      return say(does === 'where' ? result : does === 'how' ? `Nothing left to do. ${result}${hint}` : `It’s done. ${result}`, open, about);
    }
    // Undone, cancelled, or from another day.
    if (does === 'yes' && !clear && state !== 'expired') return false;
    if (does === 'yes' || does === 'again') {
      const command = remake(item);
      if (command) { if (state === 'expired') settle(item, 'cancelled', 'Asked again: see below.'); offer(command, 'again'); return true; }
      return say(event && !stillAhead(event, new Date()) ? 'That day has passed. Tell me the new one, like “dentist Friday at 4”.' : 'I can’t bring that one back. Tell me again, like “Chem test Friday at 8”.', askedFor(item) && !proposal.was ? [{ label: 'Edit my message', fill: askedFor(item) }] : [], about);
    }
    if (does === 'no') return say('OK, nothing was changed.', [], about);
    if (does === 'edit') return change();
    return say(`${state === 'undone' ? result : state === 'cancelled' ? 'That one was cancelled, so nothing changed.' : 'That card is from before, so nothing changed.'} Say “do it” if you want it after all.`, [], about);
  };
  /** Back on this page: "make it 5" is still about the card or event you were talking about a while ago. */
  const pickUp = () => {
    lastEvent = null;
    const at = history.findLastIndex(entry => entry.proposal); const item = history[at];
    const { id, event, was, status } = item?.proposal || {};
    if (!event || Date.now() - (item.proposal.at || item.at || 0) > 3 * 3600000) return;
    const age = history.slice(at + 1).filter(entry => entry.role === 'user').length - 1;
    const about = status === 'done' ? (eventOf(item) ? event : null) : was && (status || !proposals.has(id)) ? was : { ...event, eventId: was ? event.eventId : undefined, proposalId: status ? null : id };
    lastEvent = about && { ...about, age };
  };
  const undoLast = () => {
    if (lastChange) { const { id } = lastChange; add('assistant', takeBack(lastChange), [], { about: id }); return; }
    const item = history.findLast(entry => entry.proposal); const status = item?.proposal.status;
    if (status === 'undone') { add('assistant', 'That’s undone already.', [], { about: item.proposal.id }); return; }
    if (status === 'cancelled') { add('assistant', 'Nothing was changed, so there’s nothing to undo.', [], { about: item.proposal.id }); return; }
    if (item && !status && proposals.has(item.proposal.id)) { add('assistant', 'Nothing was changed yet, so there’s nothing to undo. Say “no” to put the card away.', [], { about: item.proposal.id }); return; }
    // Added before you left this page: it can't be undone in one go anymore, but it can be taken off again.
    const event = status === 'done' && item.proposal.tool === 'event' ? eventOf(item) : null;
    if (event) { offer(deleteProposal(event), 'off'); return; }
    add('assistant', 'I can only undo the last thing you confirmed here since you opened this page. Tell me what to change instead, like “delete chem test” or “move chem to 5”.');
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
    if (help) { add('assistant', help.text, help.actions, { care: true, safety: help.id }); setBusy(false); return; }
    const plain = toEnglish(text);
    const ai = mode.dataset.mode === 'ai';
    // A few words right after something serious ("i did it", "no") are about that, never a card, a command or small talk.
    const after = heavyBefore();
    if (after && !ai) { const next = stillHere(text, after); if (next) { add('assistant', next.text, next.actions, { care: true, ...(next.safety ? { safety: next.safety } : {}) }); setBusy(false); return; } }
    if (lastEvent) lastEvent.age = (lastEvent.age ?? -1) + 1; // how many messages ago it was
    if ((!after || after.danger) && answerAboutCard(plain, ai)) { setBusy(false); return; }
    if (isHelp(text) || isHelp(plain)) { add('assistant', helpText(), STARTERS.filter(item => item.fill).map(item => ({ label: item.label, fill: item.fill }))); setBusy(false); return; }
    // Commands ("add X to my goals", "create a physics study session tomorrow") are understood here
    // and shown for review; Meridian never changes anything without your tap.
    // Tutor mode still takes calendar and reminder commands ("remind me…", "move chem to 5"); it just
    // doesn't turn study talk like "I want to learn…" into goals.
    if (/^(?:please\s+|can you\s+)?(?:undo(?:\s+(?:that|it|this|the last (?:one|change|thing)))?|take (?:that|it|this) back)[.!?]*$/i.test(plain.trim())) { undoLast(); setBusy(false); return; }
    // Spanish, French or Portuguese: the command words are read in English; names stay as you wrote them.
    // Anything not understood goes to the AI as you wrote it.
    const { text: english, lang, swaps } = translate(text);
    const reading = lang ? english : text;
    const yours = command => (lang && command?.followable && command.kind === 'event' ? withEarly(eventProposal({ ...command.followable.parsed, title: restoreTitle(command.followable.parsed.title, swaps) }, command.followable.options), command.followable.options?.early) : command);
    // "Make it 7 instead", "actually Thursday", "call it chem review": a change to the last event.
    const follow = lastEvent ? followUp(reading, lastEvent) : null;
    if (follow) {
      // The card it replaces can't be confirmed anymore.
      const old = lastEvent.proposalId && history.find(entry => entry.proposal?.id === lastEvent.proposalId && !entry.proposal.status);
      if (old && follow.kind !== 'show') settle(old, 'cancelled', follow.kind === 'drop' ? 'Cancelled. Nothing was changed.' : 'Changed: see below.');
      if (follow.kind === 'drop') { lastEvent = null; add('assistant', follow.text); }
      else if (follow.kind === 'show') add('assistant', follow.text, follow.links || []);
      else offer(follow, follow.kind === 'event-change' ? 'change' : follow.kind === 'event' ? 'changed' : 'first', lang);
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
      else offer(command, 'first', lang);
      setBusy(false);
      return;
    }
    // "Make it 5", with nothing left it could be about. (The AI can work it out from the talk.)
    if (!ai && CHANGE_IT.test(plain.trim())) { add('assistant', 'Which one? Say its name, like “move dentist to 5” or “move chem test to Friday”.'); setBusy(false); return; }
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
    if (signedInNow) showMode(true); // They may just have allowed AI, or said no.
    live?.remove();
    typing.remove();
    const written = answer && !answer.failed && (answer.ai || answer.stopped);
    const serious = !written && tutor && after ? stillHere(text, { ...after, any: true }) : null;
    const result = written ? answer : serious ? { ...serious, care: true } : answer?.failed && tutor ? { text: 'I couldn’t reach the AI to answer that, so tutor mode can’t help right now.', actions: [link('Open Study', 'focus.html#study')] } : (tutor ? (signedInNow && aiChoice() === false ? { text: 'Tutor mode needs AI, and AI answers are off. Turn them on in Settings, or review with your flashcards.', actions: [link('Open Settings', 'settings.html#chat'), link('Open Study', 'focus.html#study')] } : tutorOfflineReply()) : offlineReply(text, context, { after, guest: !answer?.failed && supabaseConfigured && !aiLocked() && !(signedInNow && aiChoice() === false), care: Boolean(before?.care) }));
    const extra = answer?.ai ? { ai: true, ...(tutor ? { tutor: true } : {}) } : result.care ? { care: true, ...(result.safety ? { safety: result.safety } : {}) } : {};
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

  const defaultPlaceholder = matchMedia('(max-width: 700px)').matches ? 'Ask or add something…' : input.placeholder;
  const defaultLength = input.maxLength;
  let signedInNow = false;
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
  // The box grows with what you type (its border counts too, or it would shrink by two pixels at the first letter).
  input.addEventListener('input', () => { const was = input.style.height; input.style.height = ''; if (input.value) input.style.height = `${Math.min(input.scrollHeight + input.offsetHeight - input.clientHeight, 160)}px`; if (input.style.height !== was) measure(); });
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
  // The + of the page makes room while the chat is on screen: here you can type anything it adds.
  if (typeof IntersectionObserver !== 'undefined') new IntersectionObserver(entries => document.documentElement.toggleAttribute('data-chatting', entries.at(-1).isIntersecting)).observe(form);
  const reopen = () => {
    if (busy) stopReply();
    stopSpeaking();
    history = loadHistory();
    log.replaceChildren();
    if (history.length) drawAll(); else greet();
    pickUp();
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
  pickUp();
  showChats();
  // Speaking first: "Chem test in 3 days. Study today?" (once a day, only when nothing's planned).
  const first = firstWord(getState());
  if (first) { markSaid(first.id); add('assistant', first.text, first.links); }

  // Say plainly which coach is answering, so "offline" never reads as an error.
  const note = $('[data-nadir-note]', root);
  const showMode = rawSignedIn => {
    signedInNow = rawSignedIn;
    const saidNo = rawSignedIn && aiChoice() === false;
    const signedIn = rawSignedIn && !aiLocked() && !saidNo;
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
    else if (saidNo) {
      const allow = h('button', { type: 'button', class: 'link-btn', 'data-ai-allow': '' }, 'Turn on AI answers');
      allow.addEventListener('click', async () => {
        const { supabase } = await import('./auth.js');
        const { data: { session } } = await supabase.auth.getSession();
        if (session) { await askAiConsent(session.user.id, { again: true }); showMode(true); }
      });
      note.replaceChildren('AI answers are off. ', allow);
    }
    else if (supabaseConfigured) note.replaceChildren('Basic replies. ', h('a', { href: 'login.html' }, 'Sign in free for AI answers'), '.');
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
