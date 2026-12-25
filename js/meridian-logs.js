// More of what Meridian does on this device: logging what you did (water, workouts, grades, faith), looking back
// ("how many workouts this month"), notes and to-dos, and questions about the app itself. Same rules as
// js/meridian-answers.js, which calls these: no AI, nothing sent, and nothing changes until you tap to confirm.
import { addDays, dateKey, dayText, routinesForDate } from './calendar-utils.js';
import { formatRanges, planStatus } from './bible-plans.js';
import { isDone } from './daily-three.js';
import { formatSet } from './fitness.js';
import { readWhen } from './study-plan.js';
import { WHATS_NEW } from './extras.js';
import { getDayKey, getState, markDevotionalRead, recordWorkout, setWater, toggleDailyCheck, update } from './store.js';
import { applyTheme } from './ui.js';
import { blankGrades, letter, weightedGrade } from './study-tools.js';
import { VERSES, verseFor } from './verses.js';

const show = (text, links = []) => ({ kind: 'show', text, links });
const to = (label, href) => ({ label, href });
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : word.endsWith('s') ? 'es' : 's'}`;
const round = value => Math.round(value * 10) / 10;
const capital = text => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const COUNT = { a: 1, an: 1, one: 1, another: 1, some: 1, two: 2, three: 3, four: 4, five: 5 };
const amount = word => (word ? COUNT[word.toLowerCase()] || Number(word) || 1 : 1);
/** "45 minutes", "an hour", "half an hour", "1.5 hours" → minutes, or 0. */
function minutesIn(text) {
  const match = /(\d+(?:\.\d+)?|half an?|an?|one|two|three)[- ]?(hours?|hrs?|h|minutes?|mins?|min)\b(\s+and a half)?/i.exec(text);
  if (!match) return 0;
  const count = /^half/i.test(match[1]) ? 0.5 : (COUNT[match[1].toLowerCase()] || Number(match[1])) + (match[3] ? 0.5 : 0);
  return Math.round(count * (/^h/i.test(match[2]) ? 60 : 1));
}

// ---------- Logging ----------
function water(said, now, state) {
  const match = /^(?:please\s+)?(?:i\s+(?:just\s+)?(?:drank|had|drunk|finished)|(?:just\s+)?(?:drank|had)|log|add|record|\+)\s+(?:(\d{1,2}|an?|one|another|two|three|four|five|some|my)\s+)?(?:more\s+)?(?:(?:glass(?:es)?|cups?|bottles?)\s+(?:of\s+)?)?water\b[.!]?$/i.exec(said);
  if (!match || /^my$/i.test(match[1] || '') && /drank|had|drunk/i.test(said)) return null; // "I drank my water" checks off the habit
  const before = Number(state.water[getDayKey(now)]) || 0;
  const count = amount(match[1]);
  const after = Math.min(99, before + count);
  return {
    kind: 'water', confirm: `Log ${plural(count, 'glass')}`, href: 'progress.html#water', summary: `Log ${plural(count, 'glass')} of water: ${after} of 8 today.`,
    apply() { setWater(after); return { text: `Logged. That’s ${after} of 8 today.`, undo: () => setWater(before) }; }
  };
}
function workoutDone(said, now, state) {
  if (/\?$|\b(?:want|goal|habit|every|tomorrow|calendar|will|going to|should|not|didn'?t|haven'?t|never|plan|program|routine)\b/i.test(said) || said.split(/\s+/).length > 14) return null;
  const part = /^(?:i\s+)?(?:just\s+)?(?:did|hit|trained)\s+((?:legs?|arms|chest|back|shoulders|abs|core|glutes|biceps|triceps|upper body|lower body|full body|push|pull|yoga|pilates|stretching|hiit|cardio)(?:\s+(?:and|&)\s+(?:legs?|arms|chest|back|shoulders|abs|core|glutes|biceps|triceps))?)(?:\s+day)?\b/i.exec(said);
  const sport = /^(?:i\s+|we\s+)?(?:just\s+)?played\s+(basketball|soccer|football|flag football|volleyball|tennis|baseball|softball|hockey|lacrosse|pickleball|badminton|golf|rugby|ultimate|frisbee|kickball|dodgeball)\b/i.exec(said);
  const logged = /^(?:please\s+)?(?:log|record|add)\s+(?:\d{1,3}|an?|half an?)[- ]?(?:min(?:ute)?s?|hours?|hrs?)\s+(?:of\s+)?(basketball|soccer|football|flag football|volleyball|tennis|baseball|softball|hockey|lacrosse|pickleball|badminton|golf|rugby|yoga|pilates|stretching|dance|wrestling|lifting|weights)\b/i.exec(said);
  const did = part || sport || logged || /^(?:please\s+)?(?:(?:i(?:'ve| have)?\s+)?(?:just\s+|already\s+)?(?:worked out|lifted(?: weights)?|trained|exercised|hit the gym|went to the gym|(?:did|finished|completed|got in)\s+(?:an?\s+|my\s+|today'?s\s+|the\s+)?(?:[\w-]+\s+){0,3}?work ?out)|(?:log|record|add)\s+(?:an?\s+|my\s+)?(?:[\w-]+\s+){0,3}?work ?out)\b/i.exec(said);
  if (!did) return null;
  const planned = /\b(?:my|today'?s|the)\s+(?:[\w-]+\s+){0,2}?work ?out\b/i.test(said) ? routinesForDate(state.workoutRoutines, now)[0]?.title : '';
  const title = part || sport || logged ? capital((part || sport || logged)[1].toLowerCase()) : planned || 'Workout';
  const minutes = minutesIn(said);
  if (!minutes) return show(`Nice work! How long was it? Tap a time and I’ll log ${planned ? `“${planned}”` : 'it'}, or open Workouts to write down your sets.`, [...['30 minutes', '45 minutes', '60 minutes'].map(length => ({ label: length, ask: part ? `I did ${part[1].toLowerCase()} for ${length}` : sport ? `I played ${sport[1].toLowerCase()} for ${length}` : `I did ${planned ? 'my' : 'a'} workout for ${length}` })), to('Write down my sets', 'workouts.html#plan')]);
  if (minutes > 600) return null;
  return {
    kind: 'workout', confirm: 'Log it', href: 'workouts.html#history', summary: `Log “${title}”, ${minutes} minutes, for today.`,
    apply() {
      const had = new Set(getState().workoutLogs.map(log => log.id));
      recordWorkout(title, minutes, getDayKey(now));
      const mine = getState().workoutLogs.find(log => !had.has(log.id));
      return { text: `Logged: ${title}, ${minutes} minutes.`, undo: () => update(draft => { draft.workoutLogs = draft.workoutLogs.filter(log => log.id !== mine?.id); }) };
    }
  };
}
function repsDone(said) {
  const reps = /^i\s+(?:just\s+)?(?:did|finished|got)\s+(\d{1,4})\s+(push[- ]?ups?|sit[- ]?ups?|pull[- ]?ups?|chin[- ]?ups?|squats?|burpees?|crunch(?:es)?|lunges?|jumping jacks?)\b/i.exec(said);
  const sets = /^i\s+(?:just\s+)?(?:did|finished|got)\s+(\d{1,2})\s+sets?\s+of\s+(?:\d{1,3}\s+)?([a-z][a-z -]{2,30})$/i.exec(said);
  if (sets) return show(`${sets[1]} sets of ${sets[2]}, nice! Write them down in Workouts so they count toward your records. To count it for today, say “I worked out for 15 minutes”.`, [to('Open Workouts', 'workouts.html#plan')]);
  const lift = /^i\s+(?:just\s+)?(benched|squatted|deadlifted|pressed|curled)\s+(\d{2,4})\b/i.exec(said);
  if (!reps && !lift) return null;
  return show(`${reps ? `${reps[1]} ${reps[2]}` : `${capital(lift[1].toLowerCase())} ${lift[2]}`}, nice! Write it down as a set in Workouts so it counts toward your records. To count it for today, say “I worked out for 10 minutes”.`, [to('Open Workouts', 'workouts.html#plan')]);
}
function skipWorkout(said, now, state) {
  const asks = /^(?:is|are)\s+(?:today|tomorrow)\s+(?:a |my )?(?:rest|off|workout|training|gym) day\b/i.exec(said) || /^do i (?:work ?out|train|lift|have a work ?out)\s+(?:today|tomorrow)\b/i.exec(said);
  if (asks) {
    const later = /\btomorrow\b/i.test(said); const planned = routinesForDate(state.workoutRoutines, later ? addDays(now, 1) : now).map(routine => routine.title);
    return show(planned.length ? `${later ? 'Tomorrow' : 'Today'} is ${planned.join(' and ')}.${later ? '' : ' Need a break? Say “skip my workout today”.'}` : `No workout is planned ${later ? 'tomorrow' : 'today'}, so it’s a rest day.`, [to('Open Workouts', 'workouts.html#plan')]);
  }
  const match = /^(?:please\s+)?(?:(?:skip|cancel|no)\s+(?:my\s+|the\s+|today'?s\s+|tomorrow'?s\s+)?work ?out\b|(?:i'm\s+)?tak(?:e|ing)\s+(?:a\s+)?rest day\b|rest day\b)\s*(?:today|tomorrow|for (?:today|tomorrow))?[.!]?$/i.exec(said);
  if (/^(?:please\s+|can you\s+)?(?:switch|move|change|swap|reschedule|push)\s+(?:my\s+|the\s+|today'?s\s+|tomorrow'?s\s+)?work ?out\b/i.test(said)) return show('Your workout days are set in your weekly plan: open it to move them. For just today, say “skip my workout today”.', [to('Open my weekly plan', 'workouts.html#routine-builder')]);
  if (!match) return null;
  const tomorrow = /\btomorrow/i.test(said);
  const date = tomorrow ? addDays(now, 1) : now;
  const day = getDayKey(date);
  const routines = routinesForDate(state.workoutRoutines, date);
  const word = tomorrow ? 'tomorrow' : 'today';
  if (!routines.length) return show(`No workout is planned ${word}, so there’s nothing to skip. Rest well.`, [to('Open Workouts', 'workouts.html#plan')]);
  const names = routines.map(routine => `“${routine.title}”`).join(' and ');
  const ids = new Set(routines.map(routine => routine.id));
  const change = edit => update(draft => { draft.workoutRoutines.filter(routine => ids.has(routine.id)).forEach(edit); });
  return {
    kind: 'workout-skip', confirm: `Skip it ${word}`, href: 'workouts.html#plan', summary: `Skip ${names} ${word}. ${routines.length === 1 ? 'It stays' : 'They stay'} in your weekly plan.`,
    apply() {
      change(routine => { routine.skip = [...(routine.skip || []), day].slice(-60); });
      return { text: `${capital(word)} is a rest day.`, undo: () => change(routine => { routine.skip = (routine.skip || []).filter(key => key !== day); if (!routine.skip.length) delete routine.skip; }) };
    }
  };
}
const BIBLE = /\b(genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|(?:[12] )?samuel|(?:[12] )?kings|(?:[12] )?chronicles|ezra|nehemiah|esther|job|psalms?|proverbs?|ecclesiastes|song of (?:songs|solomon)|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|(?:[123] )?john|acts|romans|(?:[12] )?corinthians|galatians|ephesians|philippians|colossians|(?:[12] )?thessalonians|(?:[12] )?timothy|titus|philemon|hebrews|james|(?:[12] )?peter|jude|revelation)\s+\d{1,3}\b[-–:\d ]*/i;
function faithDone(said, now, state) {
  const day = getDayKey(now);
  if (/^(?:i\s+)?(?:just\s+)?(?:read|did|finished|completed|done with)\s+(?:my\s+|the\s+|today'?s\s+)?devotion(?:al|als|s)?\b/i.test(said)) {
    if (state.devotionalRead[day]) return show('Today’s devotional is already marked as read. Nice.', [to('Open Faith', 'faith.html')]);
    return { kind: 'devotional', confirm: 'Mark it read', href: 'faith.html', summary: 'Mark today’s devotional as read.', apply() { markDevotionalRead(); return { text: 'Devotional marked as read for today.', undo: () => update(draft => { delete draft.devotionalRead[day]; }) }; } };
  }
  const passage = /^(?:i\s+)?(?:just\s+)?read\b/i.test(said) ? BIBLE.exec(said)?.[0].trim() : '';
  const did = passage || /^(?:i\s+)?(?:just\s+)?(?:prayed|(?:read|opened)\s+(?:my\s+|the\s+)?bible|went to (?:church|mass|bible study|youth group))\b/i.test(said);
  if (!did || said.split(/\s+/).length > 9 || (!/^i\b/i.test(said) && /\b(?:tomorrow|tonight|later|by|at|every|on|next|in the)\b/i.test(said)) || /\?$|\b(?:not|didn'?t|haven'?t|never|for)\b/i.test(said)) return null;
  const about = passage ? `You read ${capital(passage)}. ` : '';
  // A habit for this ("Pray", "Read my Bible") is checked off by its own reader.
  if (!passage && state.habitDefinitions.some(habit => !habit.archived && (/pray/i.test(said) ? /\bpray/i : /bible|scripture|church/i).test(habit.title))) return null;
  if (!state.dailyPicks.includes('faith')) return passage ? show(`${about}Nice.`, [to('Open Faith', 'faith.html')]) : null;
  if (isDone('faith', state, day)) return show(`${about}Nice. Faith is already done for today.`, [to('Open Faith', 'faith.html')]);
  return { kind: 'faith', confirm: 'Check off Faith', href: 'index.html', summary: `${about}Check off Faith in your Daily Three for today.`, apply() { toggleDailyCheck('faith', true, day); return { text: 'Faith is checked off for today.', undo: () => toggleDailyCheck('faith', false, day) }; } };
}
/** "I got a 92 on my chem test", "18/20 on my chemistry quiz", "add a 92 to chemistry" */
function grade(said, now, state) {
  const match = /^(?:i\s+)?(?:just\s+)?(?:got|made|scored|earned|received)\s+(?:an?\s+)?(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|(?:\/|out of)\s*(\d{1,3}))?\s+(?:on|in|for)\s+(?:my\s+|the\s+|our\s+|an?\s+)?(.+?)[.!]?$/i.exec(said)
    || /^(?:please\s+)?(?:add|log|record|put)\s+(?:an?\s+)?(\d{1,3}(?:\.\d+)?)\s*(?:%|percent|(?:\/|out of)\s*(\d{1,3}))?\s+(?:to|for|in|on)\s+(?:my\s+)?(.+?)(?:\s+(?:grades?|scores?|class))?[.!]?$/i.exec(said);
  const lettered = /^(?:i\s+)?(?:just\s+)?(?:got|made|earned|received)\s+an?\s+([a-d])[+-]?\s+(?:on|in)\s+/i.exec(said);
  if (lettered) return show(`${/[ab]/i.test(lettered[1]) ? 'Nice work! ' : ''}Scores go in as numbers, like “I got a 94 on my essay”. Then I can work out your grade.`, [to('Open the grade calculator', 'focus.html#study-tools')]);
  if (!match) return null;
  const score = round(match[2] ? Number(match[1]) / Number(match[2]) * 100 : Number(match[1]));
  if (!Number.isFinite(score) || score > 150) return null;
  const what = match[3].toLowerCase();
  const words = what.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(word => word.length > 2);
  const classes = [...new Set([...Object.keys(state.studyGrades), ...state.studyNotebooks, ...Object.keys(state.studyExams)])].filter(name => name !== 'General');
  const name = classes.find(item => words.some(word => item.toLowerCase().startsWith(word) || (item.length > 2 && word.startsWith(item.toLowerCase()))));
  const kind = /\bquiz/.test(what) ? 'quizzes' : /\b(?:homework|hw|assignment|worksheet|classwork)\b/.test(what) ? 'homework' : 'tests';
  const calculator = to('Open the grade calculator', 'focus.html#study-tools');
  if (!name) {
    if (!/\b(?:test|quiz|exam|final|midterm|homework|hw|assignment|worksheet|essay|paper|project|lab|class)\b/.test(what) && !(/\b(?:got|made|scored|earned|received)\s+an?\s+\d.*\bin\s+[\w' ]+$/i.test(said) && words.length <= 2)) return null;
    const subject = capital(what.replace(/\b(?:test|quiz|exam|final|midterm|homework|hw|assignment|worksheet|essay|paper|project|lab|class)\b.*$/, '').replace(/^(?:my|the|our|an?)\s+/i, '').trim()).replace(/\b(?:ap|ib|us|eu|cs|pe)\b/gi, word => word.toUpperCase()).slice(0, 40);
    // "I got an 88 on my history test", with no History class yet: add the class and the score together.
    if (!subject || subject.split(' ').length > 3 || /^(?:first|last|next|big|final|pop|unit|practice|\d)/i.test(subject)) return show(`${score >= 90 ? 'Great score! ' : ''}Which class was that? Say it like “I got a ${score} on my history test”.`, [calculator]);
    const fresh = blankGrades(); fresh.scores[kind].push(score);
    const grade = weightedGrade(fresh);
    return {
      kind: 'grade', confirm: 'Add the class and score', href: 'focus.html#study-tools',
      summary: `${score >= 90 ? 'Great score! ' : ''}You don’t have ${/^[aeiou]/i.test(subject) ? 'an' : 'a'} “${subject}” class yet. Add it, with ${score}% in its ${kind}?${grade === null ? '' : ` That makes your grade ${round(grade)}% (${letter(grade)}).`}`,
      apply() {
        update(draft => { if (!draft.studyNotebooks.includes(subject)) draft.studyNotebooks.push(subject); const entry = structuredClone(draft.studyGrades[subject] || blankGrades()); entry.scores[kind].push(score); draft.studyGrades[subject] = entry; });
        return { text: `Added the class “${subject}” with ${score}%. You’ll find it in Study.`, undo: () => update(draft => { delete draft.studyGrades[subject]; if (!draft.studyNotes.some(note => note.notebook === subject)) draft.studyNotebooks = draft.studyNotebooks.filter(book => book !== subject); }) };
      }
    };
  }
  const before = state.studyGrades[name];
  const next = structuredClone(before || blankGrades());
  next.scores[kind].push(score);
  const [was, will] = [before ? weightedGrade(before) : null, weightedGrade(next)];
  return {
    kind: 'grade', confirm: 'Add the score', href: 'focus.html#study-tools',
    summary: `Add ${score}% to your ${name} ${kind}.${will === null ? '' : was === null ? ` That makes your grade ${round(will)}% (${letter(will)}).` : ` Your grade goes from ${round(was)}% to ${round(will)}% (${letter(will)}).`}`,
    apply() {
      update(draft => { const entry = structuredClone(draft.studyGrades[name] || blankGrades()); entry.scores[kind].push(score); draft.studyGrades[name] = entry; });
      return { text: `Added ${score}% to ${name}.`, undo: () => update(draft => { if (before) { const list = draft.studyGrades[name]?.scores[kind]; if (list) list.splice(list.lastIndexOf(score), 1); } else delete draft.studyGrades[name]; }) };
    }
  };
}

// ---------- Notes, to-dos and your name ----------
function note(said) {
  const match = /^(?:please\s+)?(?:(?:make|take|write|add|create|save|new|jot)\s+(?:me\s+)?(?:an?\s+)?(?:quick\s+|new\s+)?note(?:\s+(?:that says|saying|that|to self))?|note(?:\s+to\s+self)?|(?:write|jot)\s+(?:this\s+|that\s+)?down)\s*[:\-–,]?\s+(?!in\b|on\b|for\b|about\b|from\b)(.+)$/i.exec(said);
  if (!match) return null;
  const body = capital(match[1].replace(/^(?:to|that)\s+/i, '').replace(/^["']|["']$/g, '')).slice(0, 2000);
  if (body.length < 2) return null;
  const title = body.length > 80 ? `${body.slice(0, 77)}…` : body;
  return {
    kind: 'note', confirm: 'Save note', href: 'focus.html#notes', summary: `Save a note: “${title}”.`,
    apply() {
      const id = `note-${crypto.randomUUID()}`;
      update(draft => { draft.studyNotes.unshift({ id, title, body, notebook: 'General', unit: '', pinned: false, createdAt: Date.now(), updatedAt: Date.now() }); });
      return { text: 'Saved in your notes.', undo: () => update(draft => { draft.studyNotes = draft.studyNotes.filter(item => item.id !== id); }) };
    }
  };
}
function task(said) {
  const match = /^to[- ]?do\s*[:\-–]\s*(.+?)[.!]?$/i.exec(said) || /^(?:please\s+)?(?:add|put)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+|the\s+)?(?:to-?\s?dos?(?:\s+list)?|tasks?(?:\s+list)?|(?:shopping\s+|grocery\s+)?list)[.!]?$/i.exec(said);
  if (!match) return null;
  const title = capital(match[1].replace(/^["']|["']$/g, '')).slice(0, 120);
  return {
    kind: 'task', confirm: 'Add it', href: 'focus.html#timer', summary: `Add “${title}” to your to-do list on Focus.`,
    apply() {
      const id = `task-${crypto.randomUUID()}`;
      update(draft => { draft.focusTasks.push({ id, title, done: false, createdAt: Date.now() }); });
      return { text: `“${title}” is on your to-do list.`, undo: () => update(draft => { draft.focusTasks = draft.focusTasks.filter(item => item.id !== id); }) };
    }
  };
}
function findNotes(said, now, state) {
  const match = /^(?:please\s+)?(?:search|find|look (?:in|through)|show(?: me)?|open|read)\s+(?:in\s+)?(?:my\s+|the\s+)?(?:([\w' ]+?)\s+)?notes?(?:\s+(?:for|about|on|from|called)\s+(.+?))?[.!?]?$/i.exec(said);
  const words = `${match?.[1] || ''} ${match?.[2] || ''}`.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(word => word && !['all', 'of', 'my', 'the', 'class'].includes(word));
  if (!match || !words.length) return null;
  const NOTES = [to('Open Notes', 'focus.html#notes')];
  const found = state.studyNotes.filter(item => { const text = `${item.title} ${item.notebook} ${item.unit || ''} ${item.body}`.toLowerCase(); return words.every(word => text.includes(word)); }).slice(0, 6);
  if (!found.length) return show(`None of your notes mention “${words.join(' ')}”.`, NOTES);
  return show(`${found.length === 1 ? 'This note' : 'These notes'}:\n${found.map(item => `• ${item.title || 'Untitled'}${item.notebook && item.notebook !== 'General' ? ` (${item.notebook})` : ''}`).join('\n')}`, NOTES);
}
function myName(said) {
  const match = /^(?:please\s+)?(?:(?:change|set)\s+my\s+name\s+to|call\s+me|my\s+name(?:\s+is|'s)|i\s+go\s+by)\s+([\p{L}][\p{L}'.-]*(?:\s+[\p{L}][\p{L}'.-]*){0,2})[.!]?$/iu.exec(said);
  if (!match || /^(?:an?|the|my|car|bus|train|bike|foot|plane|subway|myself|fast|slow\w*)\b/i.test(match[1]) || /\b(?:later|back|when|if|maybe|tomorrow|tonight|now|at|crazy|not)\b/i.test(match[1])) return null;
  const name = match[1].split(/\s+/).map(capital).join(' ').slice(0, 40);
  return { kind: 'name', confirm: 'Save my name', href: 'settings.html#name', summary: `Call you “${name}” from now on.`, apply() { const before = getState().name; update(draft => { draft.name = name; }); return { text: `Nice to meet you, ${name}.`, undo: () => update(draft => { draft.name = before; }) }; } };
}

// ---------- Faith ----------
function verse(said, now, state) {
  // "What does John 3:16 say?": the real words, never from the AI's memory.
  const ref = /^(?:please\s+)?(?:what does|what's|read(?: me)?|show(?: me)?|open|look up|find)?\s*((?:[123]\s+)?[a-z]+(?: of [a-z]+)?)\s+(\d{1,3}):(\d{1,3})(?:\s*[-–]\s*(\d{1,3}))?(?:\s+say)?\s*\??$/i.exec(said);
  if (ref && BIBLE.test(`${ref[1]} ${ref[2]}`)) {
    const book = ref[1].toLowerCase().replace(/^psalms$/, 'psalm').replace(/\b[a-z]/g, first => first.toUpperCase()).replace(/ Of /, ' of ');
    const name = `${book} ${ref[2]}:${ref[3]}${ref[4] ? `–${ref[4]}` : ''}`;
    const own = VERSES.find(([place]) => place === name);
    const version = state.appPrefs.bibleVersion || 'KJV';
    const link = to(`Read it in ${version}`, `https://www.biblegateway.com/passage/?search=${encodeURIComponent(name.replace('–', '-'))}&version=${version}`);
    return own ? show(`“${own[1]}”\n${own[0]} (King James Version)`, [link]) : show(`Here’s ${name}, word for word.`, [link]);
  }
  if (!/\b(?:verses?|scriptures?)\b/i.test(said) || said.split(/\s+/).length > 14 || /\b(?:mean|explain|who wrote|save|add|memorize)\b/i.test(said)) return null;
  const found = verseFor(said.replace(/\b(?:bible|verses?|scriptures?)\b/gi, ' '));
  if (!found) return null;
  return show(`“${found[1]}”\n${found[0]} (King James Version)`, [{ label: 'Another one', ask: said }, to('Open Faith', 'faith.html')]);
}
export function reading(said, now, state) {
  if (!/^(?:what|which|how|where|show|when|am i)\b.*\b(?:bible|reading) plan\b/i.test(said) && !/^(?:what should i read(?: today| tonight| next)?(?: in (?:the |my )?bible)?|(?:what(?:'s|s| is)\s+)?(?:my\s+)?(?:today'?s\s+)?(?:bible\s+)?(?:reading|bible plan|reading plan)(?:\s+(?:for\s+)?today)?|(?:what|which) (?:chapter|day|book) am i (?:on|in|up to)\b.*|where am i in (?:the|my) bible.*)\??$/i.test(said)) return null;
  const link = [to('Open my reading plan', 'faith.html#bible-plan')];
  const status = planStatus(state.biblePlan, getDayKey(now));
  if (!status) return show('You haven’t started a Bible reading plan yet. The Gospels take 30 days, about 10 minutes a day.', [to('Pick a plan', 'faith.html#bible-plan')]);
  if (status.complete) return show(`You finished ${status.plan.title}. Ready for another one?`, link);
  return show(`${status.readToday ? 'You’ve read today. Next is day' : 'Day'} ${status.next} of ${status.total}, ${status.plan.title}: ${formatRanges(status.ranges)}. About ${status.plan.minutes} minutes.`, link);
}

// ---------- Looking back ----------
/** The days a question is about: { from, to, name } as yyyy-mm-dd. A week with no name is the last 7 days. */
function span(said, now) {
  const key = back => getDayKey(addDays(now, -back));
  const month = shift => new Date(now.getFullYear(), now.getMonth() + shift, 1);
  if (/\byesterday\b/i.test(said)) return { from: key(1), to: key(1), name: 'yesterday' };
  if (/\btoday\b/i.test(said)) return { from: key(0), to: key(0), name: 'today' };
  if (/\blast week\b/i.test(said)) return { from: key(13), to: key(7), name: 'in the week before this one' };
  if (/\blast month\b/i.test(said)) return { from: getDayKey(month(-1)), to: getDayKey(addDays(month(0), -1)), name: `in ${month(-1).toLocaleDateString(undefined, { month: 'long' })}` };
  if (/\bmonth\b/i.test(said)) return { from: getDayKey(month(0)), to: key(0), name: 'this month' };
  if (/\byear\b/i.test(said)) return { from: `${now.getFullYear()}-01-01`, to: key(0), name: 'this year' };
  if (/\b(?:ever|total|all time|altogether|so far)\b/i.test(said)) return { from: '0000-01-01', to: key(0), name: 'in all' };
  return { from: key(6), to: key(0), name: 'in the last 7 days' };
}
function workoutsIn(state, { from, to }) {
  const inside = day => day >= from && day <= to;
  const done = new Map(state.workoutLogs.filter(log => inside(log.date || log.d || '')).map(log => [log.id || Symbol('old'), { title: log.title || log.t || 'Workout', minutes: Number(log.minutes) || 0 }]));
  state.workoutSessions.filter(session => inside(session.date)).forEach(session => { if (!done.has(session.id)) done.set(session.id, { title: session.title, minutes: Math.round((session.durationSeconds || 0) / 60) }); });
  return [...done.values()];
}
const focusIn = (state, { from, to }) => state.focusSessions.filter(session => session.type === 'focus' && !session.withered && session.date >= from && session.date <= to).reduce((sum, session) => sum + (session.focusMinutes || 0), 0);
function lookBack(said, now, state) {
  const PROGRESS = [to('Open Progress', 'progress.html')];
  if (/\b(?:should|can|could|need|calories|goals?)\b/i.test(said)) return null;
  if (/^(?:so\s+)?how (?:many|often)\b.*\b(?:work ?outs?|worked out|work out|(?:times|days) (?:did|have) i (?:worked? ?out|lift(?:ed)?|train(?:ed)?|exercised?))\b/i.test(said)) {
    const when = span(said, now); const done = workoutsIn(state, when); const minutes = done.reduce((sum, item) => sum + item.minutes, 0);
    return show(`${done.length ? plural(done.length, 'workout') : 'No workouts'} ${when.name}${minutes ? `, ${minutes} minutes` : ''}.`, [to('Training history', 'workouts.html#history')]);
  }
  if (/^(?:so\s+)?how (?:long|much|many (?:minutes|hours))\b.*\b(?:focus(?:ed)?|stud(?:y|ied))\b/i.test(said)) {
    const when = span(said, now); const minutes = focusIn(state, when);
    return show(`${minutes ? `${plural(minutes, 'minute')} of focus` : 'No focus time'} ${when.name}${minutes >= 60 ? ` (${round(minutes / 60)} hours)` : ''}.`, PROGRESS);
  }
  // "When was my last workout", "what did I lift on Monday"
  const last = /^when (?:was my last|did i last)\b.*\b(?:work ?out|lift|train|gym)\b/i.test(said);
  const lifted = /^what (?:did i (?:lift|train)|was my (?:last )?work ?out|(?:exercises|lifts) did i do)\b/i.test(said);
  if (last || lifted) {
    const all = [...state.workoutLogs.map(log => ({ date: log.date || log.d || '', title: log.title || log.t || 'Workout' })), ...state.workoutSessions.map(session => ({ date: session.date, title: session.title, sets: session.exercises }))].filter(item => item.date).sort((a, b) => b.date.localeCompare(a.date) || (b.sets ? 1 : 0) - (a.sets ? 1 : 0));
    const HISTORY = [to('Training history', 'workouts.html#history')];
    let asked = lifted && !/\blast\b/i.test(said) ? (/\byesterday\b/i.test(said) ? addDays(now, -1) : readWhen(said, now).date) : null;
    if (asked && getDayKey(asked) > getDayKey(now)) asked = addDays(asked, -7); // "on Monday" is the one that was
    const found = asked ? all.find(item => item.date === getDayKey(asked) && item.sets) || all.find(item => item.date === getDayKey(asked)) : lifted ? all.find(item => item.sets) : all[0];
    if (!found) return show(asked ? `No workout logged on ${dayText(getDayKey(asked), now)}.` : 'No workouts logged yet.', HISTORY);
    return show(`${found.title}, ${dayText(found.date, now)}${lifted && found.sets?.length ? `:\n${found.sets.map(item => `• ${item.name}: ${item.sets.map(formatSet).join(', ')}`).join('\n')}` : '.'}`, HISTORY);
  }
  const far = /^(?:so\s+)?how (?:far|many (?:miles|mi|km|kilometers|kilometres))\b.*\b(run|ran|walk|walked|bike|biked|swim|swam|swum|hike|hiked|row|rowed)\b/i.exec(said);
  if (far) {
    const type = { ran: 'Run', run: 'Run', walk: 'Walk', walked: 'Walk', bike: 'Bike', biked: 'Bike', swim: 'Swim', swam: 'Swim', swum: 'Swim', hike: 'Hike', hiked: 'Hike', row: 'Row', rowed: 'Row' }[far[1].toLowerCase()];
    const when = span(said, now); const miles = /\bmi(?:les)?\b/i.test(said) || (!/\bk(?:m|ilo)/i.test(said) && state.workoutPrefs.unit === 'lb');
    const km = state.cardioLogs.filter(item => item.type === type && item.date >= when.from && item.date <= when.to).reduce((sum, item) => sum + (item.distanceKm || 0), 0);
    return show(km ? `${round(miles ? km / 1.609344 : km)} ${miles ? 'mi' : 'km'} ${when.name}.` : `No ${type.toLowerCase()} distances logged ${when.name}.`, [to('Open the cardio log', 'workouts.html#cardio')]);
  }
  if (/^what (?:did i do|have i done|did i get done|did i finish)(?:\s+(?:today|yesterday|this week|last week|this month|last month|so far|all day))*\s*\??$/i.test(said)) {
    const when = /\b(?:yesterday|today|week|month)\b/i.test(said) ? span(said, now) : span('today', now);
    const days = []; for (let day = when.from; day <= when.to && days.length < 32; day = dateKey(addDays(new Date(`${day}T12:00`), 1))) days.push(day);
    const habits = state.habitDefinitions.map(habit => [habit.title, days.filter(day => state.habitLogs[day]?.[habit.id]?.status === 'yes').length]).filter(([, count]) => count);
    const minutes = focusIn(state, when);
    const goals = state.goals.filter(goal => goal.done && goal.doneAt >= when.from && goal.doneAt <= when.to);
    const lines = [...workoutsIn(state, when).map(item => `${item.title}${item.minutes ? `, ${item.minutes} minutes` : ''}`), minutes ? `${plural(minutes, 'minute')} of focus` : '', ...habits.map(([title, count]) => `${title}${days.length > 1 ? ` (${plural(count, 'day')})` : ''}`), ...goals.map(goal => `Finished your goal “${goal.title}”`)].filter(Boolean).slice(0, 12);
    return show(lines.length ? `${capital(when.name)}:\n${lines.map(line => `• ${line}`).join('\n')}` : `Nothing logged ${when.name}. That’s okay, today still counts.`, PROGRESS);
  }
  if (/\bhabits?\b/i.test(said) && /^(?:what|which|how|show)\b/i.test(said) && /\b(?:miss(?:ed)?|skip(?:ped)?|did i do|doing|been|this week|last week)\b/i.test(said)) {
    const when = span(said, now); const days = [];
    for (let day = when.from; day <= when.to && days.length < 32; day = dateKey(addDays(new Date(`${day}T12:00`), 1))) days.push(day);
    const lines = state.habitDefinitions.filter(habit => !habit.archived).slice(0, 12).map(habit => {
      const planned = habit.schedule.type === 'weekdays' ? days.filter(day => habit.schedule.days.includes(new Date(`${day}T12:00`).getDay())).length : habit.schedule.type === 'weekly' && days.length === 7 ? habit.schedule.target : days.length;
      return `• ${habit.title}: ${days.filter(day => state.habitLogs[day]?.[habit.id]?.status === 'yes').length} of ${planned}`;
    });
    return show(lines.length ? `Days done ${when.name}:\n${lines.join('\n')}` : 'No habits yet. Try “Add a habit: read 10 pages”.', [to('Open Habits', 'habits.html')]);
  }
  if (/\b(?:what|which)\b.*\blevel am i\b|\bhow (?:much|many) xp\b|^(?:what(?:'s|s| is) )?my (?:xp|level)\??$/i.test(said)) {
    const xp = Math.max(0, Math.floor(state.xp)); const level = Math.floor(xp / 100) + 1;
    return show(`Level ${level}, with ${xp} XP. ${level * 100 - xp} XP to level ${level + 1}.`, [to('Levels and skill trees', 'progress.html#levels')]);
  }
  return null;
}

// ---------- The app itself ----------
function aboutApp(said, now, state, { ai }) {
  const mode = /^(?:please\s+)?(?:(?:turn on|switch(?: it| the app)? to|use|enable|go|change(?: it| the app)? to|put on|i want|make it)\s+)?(?:the\s+)?(dark|light)(?:\s+(?:mode|theme))[.!]?$/i.exec(said)?.[1] || { dark: 'light', light: 'dark' }[/^(?:please\s+)?(?:turn off|disable)\s+(?:the\s+)?(dark|light)\s+mode[.!]?$/i.exec(said)?.[1]?.toLowerCase()];
  if (mode) {
    const [next, before] = [mode.toLowerCase(), state.appPrefs.mode];
    if (before === next) return show(`${capital(next)} mode is already on.`, [to('Light or dark mode', 'settings.html#mode-options')]);
    const set = value => { update(draft => { draft.appPrefs.mode = value; }); applyTheme(); };
    return { kind: 'mode', confirm: `Use ${next} mode`, href: 'settings.html#mode-options', summary: `Switch the app to ${next} mode.`, apply() { set(next); return { text: `${capital(next)} mode is on.`, undo: () => set(before) }; } };
  }
  if (/\b(?:google|apple|outlook|iphone|icloud|phone'?s?)\s+calendar\b/i.test(said) && /^(?:how|can|connect|sync|import|link|add|does|do)\b/i.test(said)) return show('To bring events in, export them from Google or Apple Calendar as an .ics file and tap “Import .ics file” on the Calendar page. To send yours out, tap “Export to calendar app”, or “Add to…” on one event. They don’t stay in sync by themselves.', [to('Open Calendar', 'calendar.html')]);
  if (/\b(?:use|open|get|have|run|put|does|will|is)\s+(?:this|it|alterity|the app|you)\b.*\b(?:computers?|laptop|chromebook|ipad|tablet|iphone|android|phones?|desktop)\b|^is there an? (?:\w+ )?app\b/i.test(said)) return show('Yes. Open the same address in any browser, on a phone, tablet or computer. Sign in on each one and they stay in sync.', [to('How to set it up', 'start.html#guide-sync')]);
  if (/\boffline\b|\bwithout (?:wi-?fi|(?:the )?internet|service|data)\b/i.test(said) && /^(?:does|do|can|will|is|how)\b/i.test(said)) return show('Yes. After you’ve opened it once, Alterity works without internet. Only the AI, syncing and music need a connection.');
  if (/^(?:is|are)\s+(?:this|it|alterity|meridian|the app|this app|you)\s+(?:really\s+|actually\s+)?free(?:\s+to use)?\s*\??$|^how much (?:does|is|do)\b.*\b(?:this|it|alterity|the app|you)\b(?:\s+cost)?\??$|\b(?:is there|do i need|do you have)\s+an?\s+(?:subscription|premium)\b/i.test(said)) return show('Yes, Alterity is free, and there are no ads.');
  if (/^what(?:'s|s| is) new\b.{0,20}$/i.test(said)) return show(`New in Alterity:\n${WHATS_NEW.items.map(item => `• ${item}`).join('\n')}`);
  if (/\b(?:report|found|there(?:'s| is)|have)\s+(?:an?\s+)?(?:bug|glitch|issue|problem)(?:\s+(?:with|in)\s+(?:the|this|your)\s+(?:app|site|website))?[.!]?$|\b(?:app|site|website|page|button)\s+(?:is|isn't|doesn't|won't)\s+(?:broken|glitch\w*|crash\w*|not working|work(?:ing)?|load(?:ing)?)\b/i.test(said) && said.split(' ').length <= 10) {
    return show('Sorry about that. Send a report: it fills in the technical details for you, and you can add what happened before it goes.', [{ label: 'Report a problem', id: 'report' }]);
  }
  if (/\b(?:is|are)\s+(?:my\s+|the\s+|our\s+)?(?:data|info(?:rmation)?|notes|journal|prayers|chats?|messages)\s+(?:really\s+|kept\s+)?(?:private|safe|secure|shared|sold|public)\b|\b(?:is|are)\s+(?:this|it|everything)\s+(?:really\s+)?(?:private|shared|sold)\s*\??$|\bwho (?:can|could)\s+(?:see|read)\b.*\b(?:my|this|it)\b|\bdo you\s+(?:share|sell|save|store|keep)\b.*\b(?:data|info|chats?|messages|this|it)\b|^(?:what(?:'s|s| is)\s+(?:the|your)\s+)?privacy(?:\s+policy)?\??$/i.test(said)) {
    return show('What you add is saved on this device. If you sign in, it also syncs to your account, locked to you; the person who runs Alterity still operates that database. Prayers and journal entries are never sent to the AI, and you choose what else I can see.', [to('Privacy', 'privacy.html'), to('What Meridian can see', 'settings.html#meridian-mentor')]);
  }
  if (/^(?:please\s+)?(?:play|put on|start|turn on)\s+(?:me\s+)?(?:some\s+|my\s+|the\s+|an?\s+)?(?:[\w-]+\s+){0,2}?(?:music|songs?|playlist|spotify|worship|hymns?)\b/i.test(said) && said.split(' ').length <= 8) {
    const spots = [to('Worship music', 'faith.html#faith-music'), to('Music for studying', 'focus.html#timer'), to('Workout music', 'workouts.html')];
    if (/\b(?:worship|christian|praise|hymns?|gospel)\b/i.test(said)) return show('Worship music is on the Faith page: tap a playlist and it plays right there.', spots.slice(0, 1));
    return show('Pick a playlist and the music plays right on the page.', /\b(?:work ?out|gym|lifting)\b/i.test(said) ? spots.slice(2) : /\b(?:study|focus|homework)\b/i.test(said) ? spots.slice(1, 2) : spots);
  }
  if (ai) return null; // the AI answers these better
  if (/^(?:please\s+)?(?:make|build|create|give|design|plan|i need|i want)\b.*\bwork ?out (?:plan|routine|program|split|schedule)\b/i.test(said)) return show('Pick strength or your sport, how many days, and what equipment you have. The app builds the week and puts it on your plan.', [to('Build my plan', 'workouts.html#goal-plan')]);
  const pain = /\b(?:my\s+(?:left\s+|right\s+|lower\s+|upper\s+)?(knee|shoulder|back|wrist|ankle|elbow|hip|neck|foot|leg|arm)s?\s+(?:really\s+|still\s+|kinda\s+)?(?:hurts?|aches?|is (?:sore|hurting|killing me)|are (?:sore|hurting))|(?:hurt|injured|sprained|twisted) my\s+(?:left\s+|right\s+|lower\s+)?(knee|shoulder|back|wrist|ankle|elbow|hip|neck|foot|leg|arm))\b/i.exec(said);
  if (pain) {
    const joint = (pain[1] || pain[2]).toLowerCase(); const covered = ['knee', 'shoulder', 'back', 'wrist'].includes(joint);
    return show(`Sorry about your ${joint}. Stop anything that makes it hurt, and see a doctor or your trainer if it’s sharp, swollen, or still there in a few days.${covered ? ' For now, the app can leave out exercises that are hard on it.' : ''}`, covered ? [to('Go easy on it', 'settings.html#avoid-joints')] : []);
  }
  return null;
}

/** In this order; js/meridian-answers.js puts them among its own. */
export const LOG_READERS = [grade, note, task, findNotes, water, faithDone, skipWorkout, workoutDone, repsDone, verse, reading, lookBack, myName, aboutApp];
