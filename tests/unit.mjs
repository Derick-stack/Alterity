// Unit tests for the logic that doesn't need a browser. Run: node --test tests/unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'America/New_York';
const memory = {};
const storage = { getItem: key => memory[key] ?? null, setItem: (key, value) => { memory[key] = String(value); }, removeItem: key => { delete memory[key]; }, clear: () => Object.keys(memory).forEach(key => delete memory[key]) };
// Like a real one: its keys can be listed.
globalThis.localStorage = new Proxy({}, { get: (target, name) => storage[name] ?? memory[name], ownKeys: () => Object.keys(memory), getOwnPropertyDescriptor: (target, name) => (name in memory ? { value: memory[name], enumerable: true, configurable: true } : undefined) });
globalThis.window = { setTimeout, clearTimeout };

const root = new URL('..', import.meta.url);
const cal = await import(new URL('js/calendar-utils.js', root));
const store = await import(new URL('js/store.js', root));
const { parseRoutineText } = await import(new URL('js/workout-plan.js', root));
const { extractCards } = await import(new URL('js/card-maker.js', root));
const three = await import(new URL('js/daily-three.js', root));
const { nextSchedule } = await import(new URL('js/study.js', root));
const catalog = JSON.parse(readFileSync(new URL('data/exercises.json', root), 'utf8'));
const library = Array.isArray(catalog) ? catalog : catalog.exercises;
const dayKey = (offset = 0) => { const date = new Date(); date.setDate(date.getDate() - offset); return store.getDayKey(date); };

test('calendar: every-other-day and biweekly recurrence', () => {
  const daily = { date: '2027-03-01', recurrence: { frequency: 'daily', interval: 2 } };
  assert.equal(cal.occursOn(daily, cal.fromKey('2027-03-15')), true);
  assert.equal(cal.occursOn(daily, cal.fromKey('2027-03-16')), false);
  assert.equal(cal.occursOn(daily, new Date(2027, 2, 15, 18, 30)), true, 'time of day does not matter');
  const weekly = { date: '2027-03-01', recurrence: { frequency: 'weekly', interval: 2, days: ['MO'] } };
  assert.equal(cal.occursOn(weekly, cal.fromKey('2027-03-15')), true);
  assert.equal(cal.occursOn(weekly, cal.fromKey('2027-03-22')), false);
});

test('calendar: ICS import keeps UTC and local times right', () => {
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20270110T200000Z\r\nSUMMARY:UTC\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nDTSTART:20270110T150000\r\nSUMMARY:Local\r\nEND:VEVENT\r\nEND:VCALENDAR';
  assert.deepEqual(cal.parseICS(ics).map(event => `${event.title} ${event.date} ${event.time}`), ['UTC 2027-01-10 15:00', 'Local 2027-01-10 15:00']);
});

test('store: habits and focus sessions write the day log', () => {
  store.clearData();
  store.setHabit('workout', true);
  assert.equal(store.getState().habitLogs[store.getDayKey()]?.workout?.status, 'yes');
  store.finishFocusSession({ type: 'focus', focusMinutes: 25 });
  assert.equal(store.getState().habitLogs[store.getDayKey()]?.focus?.status, 'yes');
});

test('store: invalid Daily Three picks fall back to the default', () => {
  store.clearData();
  store.pickThree(['faith', 'faith', 'nonsense']);
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'fitness', 'focus']);
  store.pickThree(['faith', 'study', 'focus']);
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'study', 'focus']);
});

test('workout coach: every section in a day keeps its own label', () => {
  const { routines } = parseRoutineText('Monday: Chest\nBench press 3x10\nAbs\nCrunches 3x15\nPlank 3x30s', library);
  assert.equal(routines.length, 1);
  const sections = routines[0].exercises.map(exercise => exercise.section || '');
  assert.equal(sections.filter(section => /abs/i.test(section)).length, 2, `sections: ${sections}`);
  assert.ok(routines[0].exercises.some(exercise => /crunch/i.test(exercise.name)), 'crunches matched');
});

test('workout coach: a rest day is not a routine', () => {
  const { routines, restDays } = parseRoutineText('Monday chest\nBench 3x10\nTuesday rest\nWednesday back\nRows 3x10', library);
  assert.equal(routines.length, 2);
  assert.equal(restDays.length, 1);
});

test('flashcards: Quizlet and Anki exports import as cards', () => {
  assert.deepEqual(extractCards('mitochondria\tpowerhouse of the cell\nosmosis\tmovement of water').map(card => [card.front, card.back]),
    [['mitochondria', 'powerhouse of the cell'], ['osmosis', 'movement of water']]);
  assert.equal(extractCards('What is DNA?;Deoxyribonucleic acid\nCapital of France;Paris').length, 2);
});

test('study: reviews are capped so cards come back before a test', () => {
  const learned = { ease: 2.5, interval: 10, reps: 4, lapses: 0, due: Date.now() };
  const capped = nextSchedule(learned, 'good', Date.now(), 4);
  assert.ok(capped.interval <= 2, `interval ${capped.interval}`);
  assert.ok(nextSchedule(learned, 'good', Date.now(), null).interval > 10, 'no test: grows normally');
});

test('Daily Three: activity counts automatically, checks count by hand, streak needs all three', () => {
  store.clearData();
  store.finishFocusSession({ type: 'focus', focusMinutes: 25 });
  const state = store.getState();
  assert.equal(three.autoDone('focus', state), true);
  assert.equal(three.doneCount(state), 1);
  store.toggleDailyCheck('faith', true);
  store.toggleDailyCheck('fitness', true);
  assert.equal(three.doneCount(store.getState()), 3);
  store.toggleDailyCheck('faith', true, dayKey(1));
  store.toggleDailyCheck('fitness', true, dayKey(1));
  store.toggleDailyCheck('focus', true, dayKey(1));
  assert.equal(three.threeStreak(store.getState()), 2);
  store.toggleDailyCheck('fitness', false);
  assert.equal(three.threeStreak(store.getState()), 1, "today unfinished: yesterday's run still shows");
});

test('Daily Three: Habits can be one of your three, and any habit you do finishes it', () => {
  store.clearData();
  store.pickThree(['focus', 'study', 'habits']);
  assert.deepEqual(store.getState().dailyPicks, ['focus', 'study', 'habits']);
  store.finishOnboarding({ starterHabits: [{ id: 'walk', title: 'Take a walk' }, { id: 'water', title: 'Drink 8 glasses of water' }] });
  assert.equal(three.suggestion('habits').title, 'Take a walk', 'it names the first habit still open');
  store.logHabit('walk', 'skip');
  assert.equal(three.suggestion('habits').title, 'Drink 8 glasses of water');
  store.logHabit('water', 'no');
  assert.equal(three.isDone('habits', store.getState()), false, 'a No doesn’t finish it');
  store.logHabit('water', 'yes');
  assert.equal(three.isDone('habits', store.getState()), true);
  store.update(draft => { draft.habitDefinitions.forEach(habit => { habit.archived = true; }); });
  assert.match(three.suggestion('habits').title, /Add your first habit/, 'no habits: it says how to start');
});

test('setup: the three you pick choose what is hidden', () => {
  store.clearData();
  store.finishOnboarding({ dailyPicks: ['focus', 'study', 'habits'], starterHabits: [{ id: 'water', title: 'Drink 8 glasses of water' }] });
  assert.deepEqual(store.getState().dailyPicks, ['focus', 'study', 'habits']);
  assert.deepEqual([...store.getState().hiddenSections].sort(), ['faith', 'workouts']);
  store.pickThree(['faith', 'focus', 'habits']);
  assert.deepEqual(store.getState().hiddenSections, ['workouts'], 'picking an area brings its page back');
  store.pickThree(['faith', 'faith', 'habits']);
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'focus', 'habits'], 'anything but three different areas is ignored');
  store.clearData();
  store.finishOnboarding({}, true);
  assert.deepEqual(store.getState().hiddenSections, [], 'skipping setup hides nothing');
});

test('units: US phones start in pounds; a choice, or weights already logged, are never changed', () => {
  assert.equal(store.homeUnit('America/Chicago', 'es-MX'), 'lb', 'where you are counts, not your language');
  assert.equal(store.homeUnit('Asia/Manila', 'en-US'), 'kg', 'US English is the default in many countries');
  assert.equal(store.homeUnit('UTC', 'en-US'), 'lb', 'no time zone to go by: the language decides');
  assert.equal(store.homeUnit('Europe/London', 'en-GB'), 'kg');
  assert.equal(store.homeUnit('America/Toronto', 'en-CA'), 'kg');
  store.clearData(); // these tests run on New York time
  assert.equal(store.getState().workoutPrefs.unit, 'lb');
  store.update(draft => { draft.workoutPrefs.unit = 'kg'; draft.workoutPrefs.unitSet = true; });
  store.update(draft => { draft.name = 'Sam'; });
  assert.equal(store.getState().workoutPrefs.unit, 'kg', 'choosing kilograms sticks');
  // An older save that never chose, once with weights logged in kilograms and once without.
  const old = weight => ({ workoutPrefs: { unit: 'kg' }, workoutSessions: [{ id: 's', title: 'Lift', date: '2026-01-02', startedAt: 1, finishedAt: 2, durationSeconds: 60, exercises: [{ id: 'squat', name: 'Squat', unit: 'reps', sets: [{ reps: 5, weight }] }] }] });
  store.restoreData(old(60));
  assert.equal(store.getState().workoutPrefs.unit, 'kg', 'logged weights keep the unit they were typed in');
  store.restoreData({ workoutSessions: old(60).workoutSessions });
  assert.equal(store.getState().workoutPrefs.unit, 'kg', 'also when the save never mentioned a unit');
  store.restoreData(old(0));
  assert.equal(store.getState().workoutPrefs.unit, 'lb');
  store.clearData();
});

test('reminders: due now or in the last 12 hours, once per day they fall on', async () => {
  globalThis.document ??= undefined;
  const { dueEvents, dailyReminder } = await import(new URL('js/reminders.js', root));
  const event = (over = {}) => ({ id: 'e', title: 'Study', date: '2027-01-05', time: '16:00', reminder: true, remindedFor: '', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, ...over });
  const due = (over, ...when) => dueEvents({ calendarEvents: [event(over)] }, new Date(2027, 0, ...when)).map(item => item.day);
  assert.deepEqual(due({}, 5, 15, 59), []);
  assert.deepEqual(due({}, 5, 16, 0), ['2027-01-05']);
  assert.deepEqual(due({}, 5, 23, 0), ['2027-01-05'], 'missed while the app was closed');
  assert.deepEqual(due({}, 6, 5, 0), [], 'too old to be worth a reminder');
  assert.deepEqual(due({ time: '22:00' }, 6, 1, 0), ['2027-01-05'], 'last night’s, after midnight');
  assert.deepEqual(due({ remindedFor: '2027-01-05' }, 5, 17, 0), [], 'already shown');
  assert.deepEqual(due({ reminder: false }, 5, 17, 0), []);
  assert.deepEqual(due({ time: '' }, 5, 9, 0), ['2027-01-05'], 'all-day events ring at 9');
  const weekly = { recurrence: { frequency: 'weekly', interval: 1, days: ['TU'], until: '' }, remindedFor: '2027-01-05' };
  assert.deepEqual(due(weekly, 12, 16, 1), ['2027-01-12'], 'a repeating event rings again on its next day');
  assert.deepEqual(due(weekly, 13, 16, 1), []);
  store.clearData();
  store.update(draft => { draft.reminders = { enabled: true, time: '18:00', lastSent: '' }; });
  const evening = new Date(); evening.setHours(18, 5, 0, 0);
  assert.match(dailyReminder(store.getState(), evening).body, /faith, fitness and focus/);
  store.toggleDailyCheck('faith', true);
  assert.match(dailyReminder(store.getState(), evening).body, /Still open today: fitness and focus/);
  store.update(draft => { draft.reminders.push = true; });
  assert.equal(dailyReminder(store.getState(), evening), null, 'with push on, the server sends it');
});

test('calendar: all-day events stay all day, and reminders carry an alarm', () => {
  store.clearData();
  store.addCalendarEvent({ id: 'trip', title: 'Trip', date: '2027-03-01', time: '', type: 'custom', reminder: false });
  assert.equal(store.getState().calendarEvents[0].time, '', 'no time means all day, not 9 in the morning');
  const file = cal.serializeICS([{ id: 'trip', title: 'Trip', date: '2027-03-01', time: '' }, { id: 'lab', title: 'Lab, part 2', date: '2027-03-02', time: '08:30', minutes: 45, reminder: true }]);
  assert.match(file, /DTSTART;VALUE=DATE:20270301/);
  assert.match(file, /DTSTART:20270302T083000\r\nDURATION:PT45M/);
  assert.equal((file.match(/BEGIN:VALARM/g) || []).length, 1);
  assert.match(file, /DTSTAMP:\d{8}T\d{6}Z/);
  const back = cal.parseICS(file);
  assert.deepEqual(back.map(event => [event.title, event.date, event.time]), [['Trip', '2027-03-01', ''], ['Lab, part 2', '2027-03-02', '08:30']], 'and come back the same');
  const link = new URL(cal.googleCalendarUrl({ title: 'Check-in', date: '2027-03-02', time: '18:00', recurrence: { frequency: 'weekly', interval: 2, days: ['MO', 'WE'], until: '2027-04-01' } }, 5));
  assert.equal(link.searchParams.get('recur'), 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20270401');
});

test('active days: anything you do in the app counts, not only habits', async () => {
  const { activeDayCount, anythingDone } = await import(new URL('js/streak.js', root));
  store.clearData();
  assert.equal(activeDayCount(store.getState()), 0);
  store.update(draft => { draft.devotionalRead[dayKey(4)] = true; draft.workoutLogs.push({ id: 'a', title: 'Run', minutes: 20, date: dayKey(3) }); draft.journal.push({ id: 'j', date: dayKey(2), text: 'Good day' }); });
  store.toggleDailyCheck('study', true, dayKey(1));
  store.logHabit('water', 'yes');
  assert.equal(activeDayCount(store.getState()), 5, 'devotional, workout, reflection, check-off and habit');
  assert.equal(anythingDone(store.getState(), dayKey(3)), true);
  assert.equal(anythingDone(store.getState(), dayKey(9)), false);
  store.logHabit('water', 'no', '', dayKey(8));
  assert.equal(anythingDone(store.getState(), dayKey(8)), false, 'a No is a record, not something done');
});

test('habits: the last 7 days in plain words', async () => {
  const { habitWeek } = await import(new URL('js/habit-utils.js', root));
  const today = new Date(2026, 5, 30, 12); // a Tuesday
  const key = back => { const date = new Date(2026, 5, 30 - back, 12); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
  const logs = entries => Object.fromEntries(Object.entries(entries).map(([back, status]) => [key(back), { run: { status } }]));
  const daily = { id: 'run', schedule: { type: 'daily', days: [], target: 3 } };
  const week = habitWeek(daily, logs({ 8: 'yes', 6: 'yes', 5: 'yes', 4: 'no', 3: 'skip', 1: 'yes' }), today);
  assert.deepEqual(week.days.map(day => day.status), ['yes', 'yes', 'no', 'skip', 'missed', 'yes', 'open'], 'oldest first, today last');
  assert.equal(week.text, '3 of the last 5 days', 'skipped days and an unfinished today don’t count');
  assert.equal(habitWeek(daily, logs({ 1: 'yes', 0: 'yes' }), today).text, '2 of the last 2 days', 'days before you started don’t count');
  assert.equal(habitWeek(daily, {}, today).text, '', 'nothing logged yet');
  const weekdays = { id: 'run', schedule: { type: 'weekdays', days: [1, 3], target: 3 } }; // Mon, Wed
  assert.equal(habitWeek(weekdays, logs({ 20: 'yes', 6: 'yes', 1: 'no' }), today).text, '1 of the last 2 planned days');
  const weekly = { id: 'run', schedule: { type: 'weekly', days: [], target: 3 } };
  assert.equal(habitWeek(weekly, logs({ 3: 'yes', 1: 'yes', 0: 'yes' }), today).text, '2 of 3 this week', 'weeks start on Monday');
});

const bible = await import(new URL('js/bible-plans.js', root));
const weekly = await import(new URL('js/weekly-note.js', root));

test('Bible plans: every chapter once, in order, in the promised number of days', () => {
  assert.equal(bible.BOOKS.reduce((sum, [, count]) => sum + count, 0), 1189);
  const year = bible.planDays('bible-365');
  assert.equal(year.length, 365);
  const chapters = year.flat().reduce((sum, [, first, last]) => sum + last - first + 1, 0);
  assert.equal(chapters, 1189);
  assert.equal(bible.formatRanges(year[0]), 'Genesis 1–3');
  assert.equal(bible.planDays('gospels-30').length, 30);
  assert.equal(bible.formatRanges(bible.planDays('psalms-proverbs-31')[30]), 'Psalms 146–150; Proverbs 31');
  assert.match(bible.passageUrl([['1 John', 1, 2]]), /search=1%20John%201-2&version=KJV/);
});

test('Bible plans: a missed day waits, reading marks Faith done on Today', () => {
  store.clearData();
  store.update(draft => { draft.biblePlan = { id: 'gospels-30', startDate: dayKey(3), done: { 1: dayKey(3) } }; });
  const status = bible.planStatus(store.getState().biblePlan, dayKey());
  assert.equal(status.next, 2, 'next is the first unread day, not the calendar day');
  assert.equal(status.behind, 3);
  assert.match(three.suggestion('faith').title, /^Day 2: Matthew/);
  store.update(draft => { draft.biblePlan.done[2] = dayKey(); });
  store.markDevotionalRead();
  assert.equal(three.autoDone('faith', store.getState()), true);
  store.update(draft => { draft.biblePlan = { id: 'bad id!', startDate: 'x', done: { 1: 'nope' } }; });
  assert.deepEqual(store.getState().biblePlan, { id: '', startDate: '', done: {} }, 'bad saved data is cleaned');
});

const fill = (...offsets) => offsets.forEach(offset => ['faith', 'fitness', 'focus'].forEach(area => store.toggleDailyCheck(area, true, dayKey(offset))));

test('streak grace: an empty rest day is skipped, one missed day a month is saved', () => {
  store.clearData();
  fill(0, 1, 3, 4);
  assert.equal(three.threeStreak(store.getState()), 4, 'the saver bridges one missed day');
  assert.deepEqual(three.streakInfo(store.getState()).saved, [dayKey(2)]);
  store.clearData();
  fill(0, 3, 4);
  assert.equal(three.threeStreak(store.getState()), 1, 'two missed days in a row still end it');
  store.clearData();
  const missed = new Date(); missed.setDate(missed.getDate() - 2);
  store.update(draft => { draft.restDay = missed.getDay(); });
  fill(0, 1, 3, 5, 6);
  // Day 2 is the empty rest day (skipped); day 4 uses the month's saver.
  assert.equal(three.threeStreak(store.getState()), 5, 'rest day does not break the run');
  assert.equal(three.streakInfo(store.getState()).saved.includes(dayKey(2)), false, 'the rest day does not use the saver');
});

test('weekly note: counts only, and an offline note for everyone', () => {
  store.clearData();
  const end = weekly.weekKey(new Date(2027, 0, 5, 9)); // Tuesday → the Sunday before
  assert.equal(end, '2027-01-03');
  assert.equal(weekly.weekKey(new Date(2027, 0, 3, 20)), '2027-01-03');
  ['2026-12-28', '2026-12-29', '2026-12-30'].forEach(day => ['faith', 'fitness', 'focus'].forEach(area => store.toggleDailyCheck(area, true, day)));
  store.update(draft => { draft.journal.unshift({ date: '2026-12-29', text: 'SECRET journal text', type: 'evening' }); });
  const summary = weekly.weekSummary(store.getState(), end);
  assert.equal(summary.full, 3);
  assert.deepEqual(summary.emptyDays, ['Thursday', 'Friday', 'Saturday', 'Sunday']);
  const described = weekly.describeWeek(summary);
  assert.doesNotMatch(described, /SECRET/);
  assert.match(described, /3 of 7 days/);
  assert.match(weekly.localNote(summary), /solid week/);
  const gentle = weekly.localNote(summary, true);
  assert.doesNotMatch(gentle.replace(/\([^)]*\)/g, ''), /\d|gap|slipped|streak/i, 'Grace mode: no counting, no gaps pointed out');
  assert.match(gentle, /You showed up for faith, fitness and focus this week/);
});

test('sections can be hidden; unknown names and bad rest days are dropped', () => {
  store.clearData();
  store.update(draft => { draft.hiddenSections = ['music', 'nope', 'music']; draft.restDay = 9; draft.tomorrowPlan = { date: 'x', text: 5 }; });
  assert.deepEqual(store.getState().hiddenSections, ['music']);
  assert.equal(store.getState().restDay, -1);
  assert.deepEqual(store.getState().tomorrowPlan, { date: '', text: '' });
});

const mastery = await import(new URL('js/mastery.js', root));

test('mastery tests: flashcards become 4-choice questions, misses carry to the next round', () => {
  const cards = ['a', 'b', 'c', 'd', 'e'].map(letter => ({ front: `Q ${letter}?`, back: `A ${letter}` }));
  const questions = mastery.questionsFromCards(cards, 5);
  assert.equal(questions.length, 5);
  questions.forEach(question => {
    assert.equal(question.choices.length, 4);
    assert.equal(new Set(question.choices).size, 4);
    assert.equal(question.choices[question.answer], `A ${question.q.slice(2, 3)}`);
  });
  assert.deepEqual(mastery.questionsFromCards(cards.slice(0, 3)), [], 'needs 4 different answers');
  assert.deepEqual(mastery.nextRound(['q1', 'q2', 'q3'], { q1: true, q2: false, q3: false }), { missed: ['q2', 'q3'], perfect: false });
  assert.equal(mastery.nextRound(['q2'], { q2: true }).perfect, true);
  const radar = mastery.mistakeRadar([{ mistakes: { misread: 3, time: 1, concept: 2, forgot: 0 } }, { mistakes: { concept: 2 } }]);
  assert.equal(radar.all, 8);
  assert.equal(radar.habitShare, 50);
  assert.equal(mastery.videoSearch('light reactions', 'Biology'), 'https://www.youtube.com/results?search_query=light%20reactions%20Biology%20explained');
});

test('mastery tests: saved tests are cleaned, broken questions dropped', () => {
  store.clearData();
  store.update(draft => { draft.studyTests = [{ id: 't1', title: 'Cells', deck: 'Biology', difficulty: 'nope', best: 140, questions: [{ q: 'ok?', choices: ['a', 'b', 'c', 'd'], answer: 2 }, { q: 'bad', choices: ['a'], answer: 0 }] }, { id: 't2', questions: [] }]; });
  const [test] = store.getState().studyTests;
  assert.equal(store.getState().studyTests.length, 1, 'a test with no valid questions is dropped');
  assert.equal(test.difficulty, 'mixed');
  assert.equal(test.best, 100);
  assert.equal(test.questions.length, 1);
  assert.deepEqual(test.mistakes, { misread: 0, forgot: 0, time: 0, concept: 0 });
});

const { dayText } = await import(new URL('js/calendar-utils.js', root));

test('dates in words: the year only when it isn’t obvious', () => {
  const today = new Date(2026, 11, 25);
  assert.equal(dayText('2027-01-19', today), 'Tue, Jan 19');
  assert.equal(dayText('2026-12-11', today), 'Fri, Dec 11');
  assert.equal(dayText('2027-09-03', today), 'Sep 3, 2027');
  assert.equal(dayText('2025-11-20', today), 'Nov 20, 2025');
  assert.equal(dayText('', today), '');
  assert.equal(dayText('someday', today), 'someday', 'anything that isn’t a date is left alone');
});

const planner = await import(new URL('js/build-planner.js', root));

test('goal planner: every goal, sport and kind of equipment gives a full week from real exercises', () => {
  const ids = new Set(library.map(item => item.id));
  assert.deepEqual(Object.keys(planner.BUILDS).slice(0, 2), ['strength', 'sport'], 'what you can do comes first');
  assert.ok(Object.values(planner.BUILDS).every(item => !/taper|hourglass|toned|waist|hips|slim|shape/i.test(`${item.label} ${item.blurb} ${item.name}`)), 'no goal is about how a body looks');
  const goals = [...Object.keys(planner.BUILDS).map(build => ({ build })), ...Object.keys(planner.SPORTS).map(sport => ({ build: 'sport', sport }))];
  for (const { build, sport } of goals) for (const equipment of ['bodyweight', 'dumbbells', 'gym']) for (const days of [2, 3, 4, 6]) {
    const plan = planner.localPlan({ build, sport, equipment, days, minutes: 45, experience: 'beginner', age: '16-17' }, library);
    assert.equal(plan.days.length, days, `${build}/${sport}/${equipment}/${days}`);
    plan.days.forEach(day => {
      assert.ok(day.exercises.length >= 3, `${build}/${equipment} ${day.title} has ${day.exercises.length}`);
      day.exercises.forEach(item => assert.ok(ids.has(item.id), item.id));
      assert.equal(new Set(day.exercises.map(item => item.id)).size, day.exercises.length, 'no repeats in a day');
    });
    if (equipment === 'bodyweight') plan.days.flatMap(day => day.exercises).forEach(item => assert.ok(['Bodyweight', 'Resistance band', 'Outdoors', 'Wall', 'Jump rope'].includes(library.find(entry => entry.id === item.id).equipment), item.id));
  }
  const teen = planner.localPlan({ build: 'strength', equipment: 'gym', days: 3, minutes: 60, experience: 'advanced', age: 'under-16' }, library);
  assert.match(teen.notes[0], /Under 18/);
  assert.ok(teen.days.flatMap(day => day.exercises).every(item => item.reps >= 8 || item.unit === 'seconds' || item.reps === 12), 'no 5-rep strength sets for under-16s');
  // Saved before the goals were renamed: still understood.
  const upper = planner.localPlan({ build: 'v-taper', equipment: 'gym', days: 3, minutes: 45, experience: 'beginner', age: '18-29' }, library);
  assert.match(upper.title, /^Upper-body plan/);
  const muscles = upper.days[0].exercises.map(item => library.find(entry => entry.id === item.id).muscle);
  assert.ok(muscles.filter(muscle => ['Back', 'Upper back', 'Shoulders'].includes(muscle)).length >= 3, `an upper-body day leans on back and shoulders: ${muscles}`);
  const program = planner.toProgram(upper);
  assert.deepEqual(program.parts.map(part => part.days[0]), [1, 3, 5]);
  assert.equal(program.parts[0].exercises[0].length, 6);
});

const momentum = await import(new URL('js/momentum.js', root));

test('momentum: compounds, cools on a miss instead of resetting, floor reps hold it', () => {
  const habit = { id: 'run', schedule: { type: 'daily', days: [], target: 3 } };
  const today = new Date(2026, 5, 30, 12);
  const key = offset => { const date = new Date(2026, 5, 30 - offset, 12); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
  const logs = {};
  for (let offset = 14; offset >= 1; offset -= 1) logs[key(offset)] = { run: { status: 'yes' } };
  const steady = momentum.habitMomentum(habit, logs, {}, today);
  assert.ok(steady.charge > 90, `two weeks of yes charges it: ${steady.charge}`);
  const missed = { ...logs };
  delete missed[key(1)];
  const cooled = momentum.habitMomentum(habit, missed, {}, today);
  assert.ok(cooled.charge > 70 && cooled.charge < steady.charge, `one miss cools, never resets: ${cooled.charge}`);
  const floorLogs = { [key(1)]: { run: true } };
  const held = momentum.habitMomentum(habit, { ...missed, [key(1)]: { run: { status: 'yes' } } }, floorLogs, today);
  assert.ok(held.charge >= cooled.charge, 'a floor rep does at least as well as a miss');
  const skipped = momentum.habitMomentum(habit, { ...missed, [key(1)]: { run: { status: 'skip' } } }, {}, today);
  assert.ok(skipped.charge >= held.charge - 4, 'a skip neither grows nor cools');
  assert.equal(momentum.habitMomentum(habit, {}, {}, today).charge, 0, 'no history, no charge');
  assert.equal(momentum.habitMomentum(habit, { [key(0)]: {} }, {}, today).charge, 0, 'unlogged today does not cool');
});

test('momentum: 14-day average and the stalled-habit check', () => {
  const habit = { id: 'read', schedule: { type: 'daily', days: [], target: 3 } };
  const today = new Date(2026, 5, 30, 12);
  const key = offset => { const date = new Date(2026, 5, 30 - offset, 12); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
  const logs = {};
  for (let offset = 20; offset >= 8; offset -= 1) logs[key(offset)] = { read: { status: 'yes' } };
  assert.equal(momentum.isStalled(habit, logs, today), true, 'nothing done for a week');
  assert.equal(momentum.isStalled(habit, { [key(2)]: { read: { status: 'no' } } }, today), false, 'too new to judge');
  assert.equal(momentum.isStalled(habit, { ...logs, [key(3)]: { read: { status: 'skip' } } }, today), false, 'a skip is a choice, not a stall');
  const rows = momentum.dailyCompletion([habit], logs, today, 28);
  assert.equal(rows.length, 28);
  assert.equal(rows[0].share, null, 'days before the first log are not zeros');
  assert.equal(rows[8].share, 1);
  assert.equal(rows.at(-2).share, 0, 'a scheduled day with no log counts as 0');
  assert.ok(rows.at(-1).average < rows[20].average, 'average falls as the misses pile up');
});

const studyPlan = await import(new URL('js/study-plan.js', root));

test('study calendar: plans backward from the test, around practice, never on a packed day', () => {
  const today = new Date(2026, 5, 1, 8); // Monday 8am
  const exams = { 'Bio test': '2026-06-06', 'Chem quiz': '2026-06-04' };
  // Practice every day 15:00-16:30, and Friday is full from 6am to 11pm.
  const busyOn = key => [{ time: '15:00', type: 'workout', minutes: 90 }, ...(key === '2026-06-05' ? [{ time: '06:00', type: 'custom', minutes: 1020 }] : [])];
  const plan = studyPlan.planStudy({ exams, busyOn, today, preferred: '16:00' });
  const bio = plan.summary.find(item => item.name === 'Bio test');
  const chem = plan.summary.find(item => item.name === 'Chem quiz');
  assert.equal(chem.weight, 'quiz');
  assert.equal(chem.wanted, 2);
  assert.equal(bio.weight, 'test');
  assert.ok(bio.late >= 1, 'a session that would be in the past is reported, not faked');
  plan.blocks.forEach(block => {
    assert.ok(block.date >= '2026-06-01' && block.date < block.examDate, `${block.name} on ${block.date}`);
    const start = Number(block.time.slice(0, 2));
    assert.ok(!(start >= 16 && start < 18), `no study straight after practice: ${block.date} ${block.time}`);
    assert.notEqual(block.date, '2026-06-05', 'the packed Friday gets nothing');
  });
  Object.values(plan.byDate).forEach(list => assert.ok(list.length <= 2, 'at most two blocks a day'));
  const practice = plan.blocks.filter(block => block.kind === 'Practice test');
  assert.deepEqual(practice.map(block => block.date).sort(), ['2026-06-03', '2026-06-04'], 'practice test the day before, or earlier when that day is packed');
  assert.ok(plan.blocks.some(block => block.moved), 'Friday’s session moved earlier');
  const final = studyPlan.planStudy({ exams: { 'History final': '2026-07-01' }, today }).summary[0];
  assert.equal(final.weight, 'final');
  assert.equal(final.planned, 8);
});

test('study calendar: quick add understands plain English', () => {
  const now = new Date(2026, 5, 3, 10); // Wednesday
  const one = studyPlan.parseQuickAdd('Bio test Friday 3pm', now);
  assert.deepEqual([one.title, one.date, one.time, one.type, one.exam, one.weight], ['Bio test', '2026-06-05', '15:00', 'deadline', true, 'test']);
  const two = studyPlan.parseQuickAdd('soccer practice every Tue and Thu 4-6pm', now);
  assert.deepEqual([two.title, two.time, two.minutes, two.type, two.repeat, two.days, two.date], ['Soccer practice', '16:00', 120, 'workout', 'weekly', ['TU', 'TH'], '2026-06-04']);
  const three = studyPlan.parseQuickAdd('Chem final Dec 12', now);
  assert.deepEqual([three.title, three.date, three.weight, three.time], ['Chem final', '2026-12-12', 'final', '']);
  assert.equal(studyPlan.parseQuickAdd('Youth group tonight', now).time, '19:00');
  assert.equal(studyPlan.parseQuickAdd('Youth group tonight', now).type, 'faith');
  assert.equal(studyPlan.parseQuickAdd('Dentist tomorrow at 10:30', now).date, '2026-06-04');
  assert.equal(studyPlan.parseQuickAdd('Dentist tomorrow at 10:30', now).time, '10:30');
  assert.equal(studyPlan.parseQuickAdd('Essay due 5/1', now).date, '2027-05-01', 'a past date means next year');
  assert.equal(studyPlan.parseQuickAdd('Quiz next wednesday', now).date, '2026-06-10');
  assert.equal(studyPlan.parseQuickAdd('   ', now), null);
});

const vision = await import(new URL('js/vision.js', root)).catch(error => ({ error }));

test('vision board: plans backward from the target to this month and a 20-minute habit', () => {
  assert.ok(!vision.error, String(vision.error));
  const today = new Date(2026, 5, 15, 12);
  const plan = vision.localTrajectory({ title: 'Run a half marathon', area: 'fitness', target: '2027-06' }, today);
  assert.equal(plan.steps.length, 5, '4 checkpoints plus this month');
  assert.equal(plan.steps[0].when, `By ${new Date(2027, 5, 15).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`);
  assert.match(plan.steps[0].text, /Run a half marathon: done/);
  assert.equal(plan.steps.at(-1).when, 'This month');
  assert.match(plan.habit.title, /^20 minutes of training/);
  assert.ok(plan.habit.title.length <= 60 && plan.habit.floor.length <= 80);
  assert.equal(vision.localTrajectory({ title: 'Ace chem', area: 'study', target: '2026-07' }, today).steps.length, 2, 'a month away: one checkpoint');
  assert.equal(vision.guessArea('Make varsity soccer team'), 'fitness');
  assert.equal(vision.guessArea('Get a 4.0 GPA'), 'study');
  store.update(draft => { draft.vision = [{ title: 'Old style', t: 'x' }, { id: 'v1', title: 'Big', committed: 1, target: 'soon', steps: [{ when: 'x', text: '' }, 'bad'], reviews: { '2026-06-08': 2, nope: 5 } }]; draft.futureLetters = [{ text: 'hi', opens: '2027-01-01' }, { text: 'no date' }]; });
  const state = store.getState();
  assert.equal(state.vision[0].id, 'vision-0');
  assert.equal(state.vision[1].committed, true);
  assert.equal(state.vision[1].target, '');
  assert.deepEqual(state.vision[1].steps, []);
  assert.deepEqual(state.vision[1].reviews, { '2026-06-08': 2 });
  assert.equal(state.futureLetters.length, 1);
  assert.equal(state.futureLetters[0].opened, false);
});

test('audit round 2: CSP host matches config, prefs and Bible links', async () => {
  const { readdirSync } = await import('node:fs');
  const { SUPABASE_URL } = await import(new URL('js/config.js', root));
  const host = new URL(SUPABASE_URL).host;
  for (const file of readdirSync(new URL('.', root)).filter(name => name.endsWith('.html'))) {
    const html = readFileSync(new URL(file, root), 'utf8');
    const csp = html.match(/connect-src ([^;"]+)/)?.[1] || '';
    assert.ok(csp.includes(`https://${host}`) && !csp.includes('*.supabase'), `${file} CSP should name ${host}`);
  }
  const bible = await import(new URL('js/bible-plans.js', root));
  assert.match(bible.passageUrl([['John', 3, 3]], 'NIV'), /version=NIV$/);
  assert.match(bible.passageUrl([['John', 3, 3]], 'bogus'), /version=KJV$/);
  store.update(draft => { draft.appPrefs = { ...draft.appPrefs, grace: 1, bibleVersion: 'XYZ', noAI: 'yes', familyPin: 'not-a-hash' }; });
  const prefs = store.getState().appPrefs;
  assert.equal(prefs.grace, true);
  assert.equal(prefs.bibleVersion, 'KJV');
  assert.equal(store.aiLocked(), true);
  assert.equal(prefs.familyPin, '');
  store.update(draft => { draft.appPrefs.noAI = false; draft.appPrefs.grace = false; });
});

test('study: AP-style notes become the right cards', () => {
  const cards = text => extractCards(text).map(card => `${card.front} → ${card.back}`);
  // 1. A definition on the first line is a card, not a title; "Unit 2: …" stays a title.
  assert.ok(cards('Ethos: appeal to credibility\nPathos - appeal to emotion\nLogos - appeal to logic').includes('Ethos → Appeal to credibility'));
  assert.ok(!cards('Unit 2: Networks of Exchange\nSilk Roads - trade network across Eurasia\nGrand Canal - links north and south China').some(card => card.startsWith('Unit 2')));
  // 2. Formulas with a one-word side.
  const chem = cards('Chem\npH = -log[H+]\nArea of a circle = πr²\nMPC + MPS = 1\nnotes for test');
  assert.ok(chem.includes('pH → -log[H+]') && chem.includes('Area of a circle → πr²') && chem.includes('MPC + MPS → 1'), JSON.stringify(chem));
  // 3. A question with its answer on the same line.
  assert.ok(cards('APUSH\nWho wrote Common Sense? Thomas Paine\nmore').includes('Who wrote Common Sense? → Thomas Paine'));
  // 4. A tab-separated line inside ordinary notes.
  assert.ok(cards('French\nla bibliothèque\tthe library\navoir - to have\nêtre - to be').includes('la bibliothèque → the library'));
  // 5. Math and symbols keep their case; ordinary answers are still capitalized.
  const math = cards('Physics\nSnell\'s law: n1 sin θ1 = n2 sin θ2\nPythagorean theorem: a² + b² = c²\nInertia: resistance to change in motion');
  assert.ok(math.includes('Snell\'s law → n1 sin θ1 = n2 sin θ2') && math.includes('Pythagorean theorem → a² + b² = c²') && math.includes('Inertia → Resistance to change in motion'), JSON.stringify(math));
  // 6. Code lines are not cards.
  const code = cards('CSA\nArrayList<Integer> list = new ArrayList<>();\nfor (int i = 0; i < n; i++) { sum += arr[i]; }\nint x = 5;\nPolymorphism: an object can take many forms');
  assert.deepEqual(code, ['Polymorphism → An object can take many forms']);
});

test('study plan: AP exams get months of spaced sessions', async () => {
  const plan = await import(new URL('js/study-plan.js', root));
  assert.equal(plan.guessWeight('AP World'), 'ap');
  assert.equal(plan.guessWeight('APUSH'), 'ap');
  assert.equal(plan.guessWeight('IB Biology HL'), 'ap');
  assert.equal(plan.guessWeight('Chem final'), 'final');
  assert.equal(plan.guessWeight('Apple quiz'), 'quiz');
  const result = plan.planStudy({ exams: { 'AP World': '2027-05-04' }, today: new Date('2026-12-21T12:00:00') });
  const dates = result.blocks.map(block => block.date).sort();
  assert.ok(dates[0] <= '2027-03-10', `first AP session ${dates[0]} should be about 8 weeks out`);
  assert.ok(result.blocks.length >= 12, `${result.blocks.length} sessions`);
});

const normalized = value => { store.restoreData(value); return store.getState(); };

test('missed questions come back after 1, 3 and 7 days, then clear; a miss starts over', async () => {
  const tutor = await import(new URL('js/tutor.js', root));
  store.update(state => { state.studyMissed = []; });
  const t0 = Date.UTC(2026, 11, 21, 15);
  const day = 864e5;
  tutor.recordMiss({ question: 'Moles in 36 g of water?', choices: ['1', '2', '3', '4'], answer: 1, explanations: ['', '', '', ''] }, 'Chem', 'Moles', t0);
  const id = () => store.getState().studyMissed[0]?.id;
  const item = () => store.getState().studyMissed[0];
  assert.equal(item().due, t0 + day, 'first review tomorrow');
  assert.equal(tutor.recordReview(id(), true, t0 + 3600e3), 'practice', 'right before it is due is practice only');
  assert.equal(item().stage, 0);
  assert.equal(tutor.recordReview(id(), true, t0 + day), 'next');
  assert.equal(item().due, t0 + 4 * day, 'then 3 days later');
  assert.equal(tutor.recordReview(id(), false, t0 + 4 * day), 'reset');
  assert.deepEqual([item().stage, item().due, item().misses], [0, t0 + 5 * day, 2], 'a miss starts over tomorrow');
  assert.equal(tutor.recordReview(id(), true, t0 + 5 * day), 'next');
  assert.equal(tutor.recordReview(id(), true, t0 + 8 * day), 'next');
  assert.equal(item().due, t0 + 15 * day, 'then 7 days later');
  assert.equal(tutor.recordReview(id(), true, t0 + 15 * day), 'cleared');
  assert.equal(store.getState().studyMissed.length, 0);
  // Old saved misses (right-once streak) load with a due date.
  const loaded = normalized({ studyMissed: [{ question: 'Q', choices: ['a', 'b', 'c', 'd'], answer: 0, streak: 1, lastMissed: t0 }] }).studyMissed[0];
  assert.deepEqual([loaded.stage, loaded.due], [1, t0 + day]);
});

test('grade calculator: weighted grade and the score needed on the next test', async () => {
  const tools = await import(new URL('js/study-tools.js', root));
  const entry = { weights: { tests: 55, quizzes: 35, homework: 10 }, scores: { tests: [88, 92], quizzes: [95], homework: [100] }, target: 90 };
  assert.equal(tools.weightedGrade(entry).toFixed(2), '92.75');
  // 90 overall needs tests averaging (90*100 - 35*95 - 10*100)/55 = 85: three tests summing 255, so 75 next.
  assert.equal(Math.round(tools.neededOnNextTest(entry)), 75);
  const missing = { ...entry, scores: { tests: [80], quizzes: [], homework: [] } };
  assert.equal(tools.weightedGrade(missing), 80, 'weights rescale to the parts with scores');
  assert.equal(Math.round(tools.neededOnNextTest({ ...missing, target: 90 })), 100);
  assert.equal(tools.letter(92.75), 'A−');
  assert.equal(tools.neededOnNextTest({ ...entry, weights: { tests: 0, quizzes: 50, homework: 50 } }), null);
});

test('study this week, weak topics and speaking match', async () => {
  const tools = await import(new URL('js/study-tools.js', root));
  const today = new Date('2026-12-21T12:00:00');
  assert.equal(tools.studiedThisWeek({ '2026-12-21': 3, '2026-12-20': 1, '2026-12-17': 5, '2026-12-14': 9 }, today), 3, 'days with a review in the last 7, today included');
  assert.equal(tools.studiedThisWeek({}, today), 0);
  const state = normalized({ studyMissed: [{ deck: 'Chem', topic: 'Moles', question: 'Q1', choices: ['a', 'b', 'c', 'd'], answer: 0, misses: 3 }],
    studyTests: [{ id: 't1', deck: 'Chem', weak: { moles: 2, Bonds: 1 }, questions: [{ q: 'x', choices: ['a', 'b', 'c', 'd'], answer: 0 }] }] });
  const weak = tools.weakTopics(state);
  assert.equal(weak[0].topic, 'Moles');
  assert.equal(weak[0].misses, 5, 'tutor misses and test misses on the same topic add up');
  assert.deepEqual(weak[0].sources.sort(), ['tests', 'tutor']);
  assert.equal(tools.speechMatch('Je ne comprends pas.', 'je ne comprends pas').percent, 100, 'case and punctuation ignored');
  assert.equal(tools.speechMatch('Où est la bibliothèque ?', 'ou est la bibliotheque').percent, 100, 'accents ignored');
  const partial = tools.speechMatch('Je voudrais un café, s’il vous plaît.', 'je voudrais café sil vous plait');
  assert.ok(partial.percent >= 50 && partial.percent < 100, String(partial.percent));
  assert.deepEqual(partial.words.filter(word => !word.heard).map(word => word.word), ['un', 's', 'il']);
});

test('notes keep their unit; grades are normalized', () => {
  const state = normalized({ studyNotes: [{ id: 'n', title: 'Moles', body: 'x', notebook: 'Chem', unit: '  Stoichiometry  ' }],
    studyGrades: { Chem: { weights: { tests: 'x', quizzes: 40 }, scores: { tests: [90, 'bad', 200, 85] }, target: 5 } } });
  assert.equal(state.studyNotes[0].unit, 'Stoichiometry');
  assert.deepEqual(state.studyGrades.Chem, { weights: { tests: 55, quizzes: 40, homework: 10 }, scores: { tests: [90, 85], quizzes: [], homework: [] }, target: 50 });
});

test('calculator: exact arithmetic, never eval', async () => {
  const calc = await import(new URL('js/calc.js', root));
  assert.equal(calc.evaluate('12 + 3 * 2'), 18);
  assert.equal(calc.evaluate('2^3^2'), 512, 'powers group from the right');
  assert.equal(calc.evaluate('-2^2'), -4);
  assert.equal(calc.evaluate('3 × 4 ÷ 2 − 1'), 5, 'everyday signs');
  assert.equal(calc.evaluate('sqrt(16) + 2(3)'), 10, 'functions and implied times');
  assert.equal(calc.format(calc.evaluate('6.02 x 10^23 * 2')), '1.204 × 10^24', 'scientific notation in and out');
  for (const bad of ['alert(1)', 'constructor', '1/0', '2 +', 'x + 1', '', '(1']) assert.equal(calc.evaluate(bad), null, `refused: ${bad}`);
  assert.equal(calc.resolveCalc('n = [[calc: 36 / 18]] mol; [[calc: oops]]'), 'n = 2 mol; oops');
  const checked = calc.checkArithmetic('n = 12.5 / 18.02 = 0.69 mol\n2x = 12\nx = 12/2 = 7\n9 x 18 = 162');
  assert.deepEqual(checked.map(item => [item.line, item.ok]), [[1, true], [3, false], [4, true]], 'rounded answers pass, a wrong step fails, variables skipped');
});

test('tutor chat context: note search, study info, memory', async () => {
  const context = await import(new URL('js/tutor-context.js', root));
  const notes = [
    { title: 'Moles', notebook: 'Chem', unit: 'Stoichiometry', body: 'Mole: 6.022 x 10^23 particles\n\nMolar mass: grams per mole' },
    { title: 'Cells', notebook: 'Bio', body: 'Mitochondria make energy\n\nThe nucleus holds DNA' },
    { title: 'Gas laws', notebook: 'Chem', body: 'PV = nRT relates pressure and volume' }
  ];
  const found = context.searchNotes('How do I use molar mass to find moles?', notes);
  assert.equal(found[0].title, 'Moles');
  assert.ok(!found.some(chunk => chunk.title === 'Cells'), 'unrelated notes are left out');
  assert.deepEqual(context.searchNotes('the and of', notes), [], 'filler words alone match nothing');
  assert.ok(context.searchNotes('mole', notes, { budget: 10 }).length === 0, 'stays within the size budget');
  store.update(state => { state.studyExams = { Chem: '2026-12-24', Old: '2026-12-01' }; state.studyMemory = []; });
  const info = context.studyInfo(store.getState(), new Date(2026, 11, 21, 21, 40));
  assert.match(info, /Now: Monday, December 21, 2026/);
  assert.match(info, /Chem in 3 days \(2026-12-24\)/);
  assert.doesNotMatch(info, /Old/, 'past tests are left out');
  const split = context.splitRemember('Good question.\nREMEMBER: Chem test on Friday\nREMEMBER: second');
  assert.deepEqual(split, { text: 'Good question.', facts: ['Chem test on Friday'] }, 'one fact per reply, line removed');
  assert.ok(context.rememberFact('Finds limiting reagents hard'));
  for (const privateFact of ['email me at kid@example.com', 'my phone is 555-123-4567', 'lives at 12 Main street', 'see https://x.y']) assert.equal(context.rememberFact(privateFact), null, `refused: ${privateFact}`);
  for (let i = 0; i < 25; i += 1) context.rememberFact(`fact ${i}`);
  assert.equal(store.getState().studyMemory.length, 20, 'at most 20 facts');
  assert.equal(normalized({ studyMemory: [{ text: 'x'.repeat(500) }, { text: '' }, 5] }).studyMemory[0].text.length, 200, 'facts are clipped and cleaned on load');
});

test('tutor: miss labels, sure-but-wrong first, rest nudge, study options', async () => {
  const tutor = await import(new URL('js/tutor.js', root));
  store.update(state => { state.studyMissed = []; });
  const q = text => ({ question: text, choices: ['a', 'b', 'c', 'd'], answer: 0, explanations: ['', '', '', ''] });
  tutor.recordMiss(q('A?'), 'Chem', 'Moles');
  tutor.recordMiss(q('B?'), 'Chem', 'Moles', Date.now(), { sureWrong: true });
  tutor.labelMiss('A?', 'careless');
  tutor.labelMiss('A?', 'careless');
  tutor.labelMiss('B?', 'misread');
  tutor.labelMiss('B?', 'made-up');
  assert.deepEqual(tutor.missReasons(), { concept: 0, careless: 2, misread: 1 });
  assert.match(tutor.reasonAdvice(tutor.missReasons()), /slow down/);
  assert.deepEqual(tutor.sureWrongFirst(store.getState().studyMissed).map(item => item.question), ['B?', 'A?']);
  const id = store.getState().studyMissed.find(item => item.question === 'A?').id;
  tutor.recordReview(id, false, Date.now(), { sure: true });
  assert.equal(store.getState().studyMissed.find(item => item.id === id).sureWrong, true, 'sure but wrong in review is flagged');
  assert.match(tutor.restNudge(5, new Date(2026, 11, 21, 23, 30)), /late/);
  assert.match(tutor.restNudge(45, new Date(2026, 11, 21, 16)), /break/);
  assert.equal(tutor.restNudge(5, new Date(2026, 11, 21, 16)), '');
  const loaded = normalized({ studyPrefs: { time: '19:00', confidence: true, noHints: 'yes' }, studyMissed: [{ ...q('C?'), reasons: { careless: '3', bogus: 9 }, sureWrong: 1 }] });
  assert.deepEqual(loaded.studyPrefs, { time: '19:00', confidence: true, noHints: false });
  assert.deepEqual([loaded.studyMissed[0].reasons, loaded.studyMissed[0].sureWrong], [{ concept: 0, careless: 3, misread: 0 }, false]);
});

test('music: share links are parsed to IDs and rebuilt from fixed templates', async () => {
  const music = await import(new URL('js/music-links.js', root));
  const sp = '37i9dQZF1DX4sWSpwq3LiO';
  const good = [
    [`https://open.spotify.com/playlist/${sp}?si=abc123`, { service: 'spotify', kind: 'playlist', ref: sp }],
    [`https://open.spotify.com/intl-fr/album/${sp}/`, { service: 'spotify', kind: 'album', ref: sp }],
    [`spotify:playlist:${sp}`, { service: 'spotify', kind: 'playlist', ref: sp }],
    ['https://www.youtube.com/playlist?list=PLabcdefghij123', { service: 'youtube', kind: 'playlist', ref: 'PLabcdefghij123' }],
    ['https://music.youtube.com/playlist?list=OLAK5uy_abcdefghijkl', { service: 'youtube', kind: 'playlist', ref: 'OLAK5uy_abcdefghijkl' }],
    ['https://m.youtube.com/watch?v=xyz&list=PLabcdefghij123', { service: 'youtube', kind: 'playlist', ref: 'PLabcdefghij123' }],
    ['https://music.apple.com/us/playlist/study-mix/pl.u-abc123', { service: 'apple', kind: 'playlist', ref: 'pl.u-abc123', region: 'us', slug: 'study-mix' }],
    ['https://music.apple.com/gb/album/some-album/1440857781', { service: 'apple', kind: 'album', ref: '1440857781', region: 'gb', slug: 'some-album' }]
  ];
  for (const [link, expected] of good) assert.deepEqual(music.parsePlaylistLink(link), expected, link);
  const bad = [
    'javascript:alert(1)', `data:text/html,${sp}`, `http://open.spotify.com/playlist/${sp}`, `https://open.spotify.com.evil.com/playlist/${sp}`,
    `https://evil.com/open.spotify.com/playlist/${sp}`, `https://user@open.spotify.com/playlist/${sp}`, `https://open.spotify.com:8443/playlist/${sp}`,
    'https://open.spotify.com/playlist/short', `https://open.spotify.com/track/${sp}`, `https://open.spotify.com/playlist/${sp}/extra`,
    'https://www.youtube.com/playlist?list=RDabcdefghij123', 'https://www.youtube.com/playlist?list=PL<script>abcdef', 'https://youtu.be/abc?list=PLabcdefghij123',
    'https://www.youtube.com/embed/videoseries?list=PLabcdefghij123', 'https://soundcloud.com/a/sets/b', 'https://spoti.fi/abc', 'https://music.apple.com/us/song/x/123',
    `https://open.spotify.com/playlist/${sp}?${'a'.repeat(500)}`, '', null, 42
  ];
  for (const link of bad) assert.equal(music.parsePlaylistLink(link), null, String(link).slice(0, 80));
  assert.equal(music.embedUrl({ service: 'spotify', kind: 'playlist', ref: sp }), `https://open.spotify.com/embed/playlist/${sp}`);
  assert.equal(music.embedUrl({ service: 'youtube', kind: 'playlist', ref: 'PLabcdefghij123' }), 'https://www.youtube-nocookie.com/embed/videoseries?list=PLabcdefghij123&rel=0');
  assert.equal(music.embedUrl({ service: 'apple', kind: 'playlist', ref: 'pl.u-abc123', region: 'us', slug: '"><x' }), 'https://embed.music.apple.com/us/playlist/x/pl.u-abc123');
  assert.equal(music.embedUrl({ service: 'spotify', kind: 'playlist', ref: '../../evil' }), '', 'tampered IDs build nothing');
  assert.equal(music.openUrl({ service: 'evil', kind: 'playlist', ref: sp }), '');
  for (const item of music.BUILT_IN) assert.ok(music.validItem(item), item.name);
});

test('music: saved playlists and preferences are cleaned on load', () => {
  const sp = '37i9dQZF1DX4sWSpwq3LiO';
  const item = (ref, extra = {}) => ({ id: `p-${ref.slice(0, 4)}`, service: 'spotify', kind: 'playlist', ref, name: 'Mix', for: ['focus'], ...extra });
  store.restoreData({ musicPlaylists: [
    item(sp, { name: `  A   very long name ${'x'.repeat(60)}`, for: ['focus', 'party', 'focus'], extra: 'dropped' }),
    item(sp),
    item('bad'),
    { service: 'youtube', kind: 'playlist', ref: 'javascript:alert(1)' },
    ...Array.from({ length: 20 }, (_, index) => item(`${String(index).padStart(2, '0')}${'A'.repeat(20)}`))
  ], musicPrefs: { pick: { focus: 'p-37i9', evil: 'x', workout: '<img>' }, large: 'yes' }, appPrefs: { music: 'everything' } });
  const state = store.getState();
  assert.equal(state.musicPlaylists.length, 12, 'at most 12, duplicates and bad IDs dropped');
  assert.equal(state.musicPlaylists[0].name.length, 40);
  assert.deepEqual(state.musicPlaylists[0].for, ['focus']);
  assert.equal('extra' in state.musicPlaylists[0], false);
  assert.deepEqual(state.musicPrefs, { pick: { focus: 'p-37i9' }, large: false });
  assert.equal(state.appPrefs.music, 'on');
  store.restoreData({ appPrefs: { music: 'worship' } });
  assert.equal(store.getState().appPrefs.music, 'worship');
});

test('focus sounds: pink, white and drone fill a loop with sound in range', async () => {
  globalThis.document ??= undefined;
  const source = readFileSync(new URL('js/pages/focus.js', root), 'utf8');
  const body = source.slice(source.indexOf('export function fillSound'), source.indexOf('const SOUNDS'));
  const fillSound = new Function(`${body.replace('export ', '')}; return fillSound;`)();
  for (const type of ['pink', 'white', 'drone', 'brown']) {
    const channel = fillSound(type, new Float32Array(8000), 4000);
    const peak = Math.max(...channel.map(Math.abs));
    assert.ok(peak > 0.05 && peak <= 1, `${type} peak ${peak}`);
  }
  // Noise is random and can wander: even the loudest run has to stay in range, or it crackles.
  const loudest = new Function('Math', `${body.replace('export ', '')}; return fillSound;`)(Object.create(Math, { random: { value: () => 0.999 } }));
  for (const type of ['pink', 'white', 'brown']) {
    const peak = Math.max(...loudest(type, new Float32Array(8000), 4000).map(Math.abs));
    assert.ok(peak <= 1, `the loudest ${type} noise peaks at ${peak}`);
  }
  const drone = fillSound('drone', new Float32Array(8000), 4000);
  assert.ok(Math.abs(drone[0] - drone[7999]) < 0.2, 'the drone loop joins without a jump');
});

test('sync: two devices editing the same settings row are merged, not overwritten', async () => {
  const sync = await import(new URL('js/sync.js', root));
  const note = (id, body, updatedAt) => ({ id, title: id, body, updatedAt });
  const base = { studyNotes: [note('a', 'old', 1), note('gone', 'x', 1)], studyNotebooks: ['General', 'Chem'], xp: 100, appPrefs: { mode: 'dark', textSize: 'default' }, studyCards: { c1: { due: 1 } } };
  // Laptop: edited note a, deleted "gone", added a notebook. Phone: added note b, earned XP, changed text size.
  const laptop = { ...base, studyNotes: [note('a', 'laptop edit', 5)], studyNotebooks: ['General', 'Chem', 'History'], xp: 120, appPrefs: { mode: 'dark', textSize: 'default' }, studyCards: { c1: { due: 1 }, c2: { due: 2 } } };
  const phone = { ...base, studyNotes: [note('a', 'old', 1), note('gone', 'x', 1), note('b', 'phone note', 4)], xp: 130, appPrefs: { mode: 'dark', textSize: 'large' }, studyCards: { c1: { due: 9 } } };
  const merged = sync.mergeSettings(base, laptop, phone);
  assert.deepEqual(merged.studyNotes.map(item => [item.id, item.body]), [['a', 'laptop edit'], ['b', 'phone note']], 'edits and new notes from both survive; the deleted note stays deleted');
  assert.deepEqual(merged.studyNotebooks, ['General', 'Chem', 'History']);
  assert.equal(merged.xp, 150, 'XP earned on both devices adds up');
  assert.deepEqual(merged.appPrefs, { mode: 'dark', textSize: 'large' });
  assert.deepEqual(merged.studyCards, { c1: { due: 9 }, c2: { due: 2 } });
  // Both edited the same note: the newer edit wins.
  const both = sync.mergeSettings(base, { studyNotes: [note('a', 'here', 7)] }, { studyNotes: [note('a', 'there', 9)] });
  assert.equal(both.studyNotes[0].body, 'there');
  // Deleted here but edited there: the edit is kept.
  assert.equal(sync.mergeSettings(base, { studyNotes: [] }, { studyNotes: [note('a', 'edited', 3)] }).studyNotes.length, 1);
  // No base (first sync on an old device): nothing is dropped.
  assert.deepEqual(sync.mergeSettings(null, { studyNotes: [note('x', '1', 1)] }, { studyNotes: [note('y', '2', 1)] }).studyNotes.map(item => item.id), ['x', 'y']);
  assert.equal(sync.stableStringify({ b: 1, a: [1, { d: 2, c: undefined }] }), '{"a":[1,{"d":2}],"b":1}');
  globalThis.document = { activeElement: null, querySelector: () => null };
  assert.equal(sync.pageBusy(globalThis.document), false);
  assert.equal(sync.pageBusy({ activeElement: { matches: () => true }, querySelector: () => null }), true, 'typing blocks an automatic reload');
  assert.equal(sync.pageBusy({ activeElement: null, querySelector: () => ({}) }), true, 'a dialog, player or running timer blocks it too');
  delete globalThis.document;
});

test('workout import: keeps the exact exercises, never swaps in a different one', () => {
  const plan = [
    'MONDAY — BACK + BICEPS + ABS', '', 'Back', '', 'One-arm dumbbell rows — 4×10–15 each arm', 'Dumbbell bent-over rows — 3×10–15', 'Dumbbell reverse fly — 3×12–15',
    '', 'Abs', 'Plank — 3×45–60 sec', '', 'WEDNESDAY — CORE + CARDIO', 'Cardio', '15–25 min brisk walking, jogging, cycling, or a sport',
    'You don’t need to turn cardio into an exhaustion contest. 👍', '', 'THURSDAY — SHOULDERS + ARMS', 'Alternating dumbbell curls — 3×10–15 each',
    'FRIDAY — LEGS + CORE', 'Hamstrings', 'Sliding leg curls — 3×10–15', 'Dumbbell glute bridges — 3×12–20',
    'SATURDAY — FULL BODY + MOBILITY', 'Keep this one lighter.', 'Obliques/core', 'Side plank — 2×45 sec each side', 'Mobility', 'Hip-flexor stretch — 30 sec/side', 'Optional: 15–20 min easy walking/sports',
    'SUNDAY — REST 💤', 'Rest completely or do an easy walk/stretch.'
  ].join('\n');
  const { routines, restDays } = parseRoutineText(plan, library);
  const all = routines.flatMap(routine => routine.exercises);
  const byName = name => all.find(item => item.name === name);
  const linked = name => library.find(item => item.id === byName(name)?.id)?.name || '(own)';
  assert.deepEqual(all.map(item => item.name), ['One-arm dumbbell rows', 'Dumbbell bent-over rows', 'Dumbbell reverse fly', 'Plank', 'Brisk walking, jogging, cycling, or a sport', 'Alternating dumbbell curls', 'Sliding leg curls', 'Dumbbell glute bridges', 'Side plank', 'Hip-flexor stretch', 'Easy walking/sports (optional)'], 'names exactly as written; notes are not exercises');
  assert.equal(linked('Dumbbell bent-over rows'), '(own)', 'not turned into a barbell row');
  assert.equal(linked('Dumbbell reverse fly'), '(own)', 'not turned into a chest fly');
  assert.equal(linked('Sliding leg curls'), '(own)', 'not turned into a lying hamstring curl');
  assert.equal(linked('One-arm dumbbell rows'), 'Single-arm dumbbell row', 'a true match still links for instructions');
  assert.deepEqual([byName('One-arm dumbbell rows').sets, byName('One-arm dumbbell rows').repRange], [4, '10–15']);
  assert.deepEqual([byName('Plank').unit, byName('Plank').reps], ['seconds', 53]);
  assert.equal(byName('Brisk walking, jogging, cycling, or a sport').reps, 1200, '15–25 min → 20 minutes');
  assert.equal(byName('Side plank').section, 'Obliques/Core');
  assert.equal(byName('Dumbbell reverse fly').rest, 90, 'rest between sets defaults to 1:30');
  assert.deepEqual(restDays, [0]);
  const store2 = normalized({ workoutPrefs: { setRest: '75', exerciseRest: 9999 } });
  assert.deepEqual([store2.workoutPrefs.setRest, store2.workoutPrefs.exerciseRest], [75, 600]);
  assert.deepEqual([normalized({}).workoutPrefs.setRest, normalized({}).workoutPrefs.exerciseRest], [90, 120]);
});

const goals = await import(new URL('js/goals.js', root));
const review = await import(new URL('js/year-review.js', root));

test('goals: measurable progress, pace and old goals', () => {
  const old = normalized({ goals: [{ title: 'Run a 5k', done: false, dueDate: '2027-06-01' }] }).goals[0];
  assert.equal(old.target, 0, 'old checkbox goals stay checkbox goals');
  assert.equal(old.id, 'goal-0-Run a 5k', 'the fallback id matches the sync key');
  assert.equal(goals.percentOf(old), 0);
  const books = goals.normalizeGoal({ id: 'g1', title: 'Read 24 books', target: 24, unit: 'books', date: '2027-01-01', dueDate: '2027-12-31', log: [{ date: '2027-01-20', amount: 2 }, { date: '2027-03-01', amount: 4 }, { date: 'bad', amount: 9 }] });
  assert.equal(books.log.length, 2, 'bad log entries are dropped');
  assert.equal(goals.progressOf(books), 6);
  assert.equal(goals.percentOf(books), 25);
  assert.equal(goals.paceOf(books, '2027-03-31').status, 'on-track', '6 books by end of March is on pace for 24');
  assert.equal(goals.paceOf(books, '2027-07-01').status, 'behind');
  assert.match(goals.paceOf(books, '2027-07-01').label, /Behind by [\d.]+ books/);
  assert.equal(goals.paceOf(books, '2027-02-01').status, 'ahead');
  assert.equal(goals.paceOf({ ...books, log: [{ date: '2027-05-01', amount: 24 }] }, '2027-05-02').status, 'done');
  assert.equal(goals.percentOf({ ...books, log: [{ date: '2027-05-01', amount: 30 }] }), 100, 'capped at 100%');
  const steps = goals.normalizeGoal({ title: 'Apply to colleges', steps: [{ text: 'List schools', done: true, quarter: 1 }, { text: 'Essays', quarter: 9 }, { text: '' }] });
  assert.equal(steps.steps.length, 2);
  assert.equal(steps.steps[1].quarter, 0, 'an invalid quarter means any time');
  assert.equal(goals.percentOf(steps), 50, 'checkbox goals use their steps');
});

test('goals: quarter plan', () => {
  assert.deepEqual([goals.quarterOf('2027-01-05'), goals.quarterOf('2027-06-30'), goals.quarterOf('2027-12-31')], [1, 2, 4]);
  assert.equal(goals.quarterEnd(2027, 1), '2027-03-31');
  assert.equal(goals.planYear('2026-12-22'), 2027, 'in December you plan next year');
  assert.equal(goals.planYear('2027-03-01'), 2027);
  const books = goals.normalizeGoal({ id: 'g1', title: 'Read 24 books', target: 24, unit: 'books', date: '2027-01-01', dueDate: '2027-12-31', log: [{ date: '2027-02-01', amount: 7 }], steps: [{ text: 'Get a library card', quarter: 1 }] });
  const plan = goals.quarterPlan(books, 2027);
  assert.deepEqual(plan.map(Math.round), [6, 12, 18, 24], 'spread evenly across the year');
  const year = goals.yearPlan([books, goals.normalizeGoal({ title: 'Old', done: true, date: '2025-01-01' })], 2027, '2027-05-10');
  assert.deepEqual(year.map(quarter => quarter.when), ['past', 'now', 'ahead', 'ahead']);
  assert.equal(year[0].items.length, 1, 'finished goals from other years are left out');
  assert.equal(year[0].items[0].reached, true, '7 by March beats the 6 checkpoint');
  assert.equal(year[0].items[0].steps[0].text, 'Get a library card');
  assert.equal(year[3].items[0].dueHere, true);
  const early = goals.normalizeGoal({ title: '100 workouts', target: 100, date: '2026-06-01', dueDate: '2027-06-30' });
  const spread = goals.yearPlan([early], 2027, '2027-01-02');
  assert.deepEqual(spread.map(quarter => quarter.items.length), [1, 1, 0, 0], 'a goal due in Q2 is not listed in Q3 or Q4');
  assert.ok(Number.isInteger(spread[0].items[0].checkpoint), 'whole-number goals get whole-number checkpoints');
  assert.match(goals.paceOf({ ...early, log: [{ date: '2026-12-01', amount: 20 }] }, '2026-12-22').label, /^Behind by \d+ $|^Behind by \d+$/);
  const custom = goals.normalizeGoal({ title: 'Save', target: 1000, plan: [100, 300, 600, 1000] });
  assert.deepEqual(goals.quarterPlan(custom, 2027), [100, 300, 600, 1000], 'a custom plan wins');
});

test('year in review counts one year only', () => {
  const state = normalized({
    habitLogs: { '2026-03-01': { h1: { status: 'yes' } }, '2026-03-02': { h1: { status: 'yes' }, h2: { status: 'yes' } }, '2026-03-03': { h1: { status: 'no' } }, '2025-12-31': { h1: { status: 'yes' } } },
    workoutSessions: [{ id: 'w1', title: 'Push', date: '2026-03-03', startedAt: 0, finishedAt: 45 * 60000, exercises: [{ sets: [{}, {}, {}] }] }],
    focusSessions: [{ id: 'f1', type: 'focus', date: '2026-05-01', focusMinutes: 25 }, { id: 'f2', type: 'break', date: '2026-05-01', focusMinutes: 5 }],
    prayer: { '2026-04-01': 10, '2025-01-01': 50 },
    goals: [{ id: 'g', title: 'Read 12 books', done: true, doneAt: '2026-11-01' }],
    gratitude: [{ id: 'x', date: '2026-02-02', text: 'Family' }]
  });
  const result = review.yearReview(state, 2026);
  assert.equal(result.activeDays, 4, 'three habit/workout days in March plus a focus day in May');
  assert.equal(result.longestRun, 3);
  assert.equal(result.bestMonth, 'March');
  assert.equal(result.habitYes, 3);
  assert.deepEqual([result.workouts, result.workoutMinutes, result.sets], [1, 45, 3]);
  assert.deepEqual([result.focusSessions, result.focusMinutes], [1, 25], 'breaks do not count');
  assert.equal(result.prayerMinutes, 10);
  assert.deepEqual(result.goalsDone, ['Read 12 books']);
  assert.equal(result.gratitude, 1);
  assert.ok(result.highlights.some(text => /3 days in a row/.test(text)));
  assert.equal(review.yearReview(state, 2025).activeDays, 1);
  assert.deepEqual(review.reviewYears(state, '2026-12-22').slice(0, 2), [2026, 2025]);
});

test('Meridian commands: understood on the device, proposed for review', async () => {
  const { parseCommand, parseDay, parseTime } = await import(new URL('js/commands.js', root));
  const now = new Date(2027, 2, 10, 9, 0); // Wednesday 10 March 2027
  assert.equal(parseDay('tomorrow', now), '2027-03-11');
  assert.equal(parseDay('on friday', now), '2027-03-12');
  assert.equal(parseDay('wednesday', now), '2027-03-17', 'a weekday name means the next one, not today');
  assert.equal(parseTime('at 4pm'), '16:00');
  assert.equal(parseTime('at 4'), '16:00', 'bare small hours are afternoon');
  assert.equal(parseTime('7:30 am'), '07:30');
  assert.equal(parseTime('for tomorrow'), '');

  const study = parseCommand('Create a physics study session for tomorrow at 4pm', now);
  assert.equal(study.kind, 'event');
  assert.match(study.summary, /Physics study/);
  const before = store.getState().calendarEvents.length;
  assert.equal(store.getState().calendarEvents.length, before, 'nothing is added before you confirm');
  study.apply();
  const added = store.getState().calendarEvents[0];
  assert.deepEqual([added.title, added.date, added.time], ['Physics study', '2027-03-11', '16:00']);

  const goal = parseCommand('Add learning electrical circuits to my goals', now);
  assert.equal(goal.kind, 'goal');
  goal.apply();
  assert.ok(store.getState().goals.some(item => item.title === 'Learning electrical circuits' && !item.done));
  const shown = parseCommand('Show me the projects I haven’t finished', now);
  assert.equal(shown.kind, 'show');
  assert.match(shown.text, /Learning electrical circuits/);
  assert.equal(parseCommand('Add a habit: read 10 pages', now).kind, 'habit');
  assert.equal(parseCommand('How do circuits work?', now), null, 'questions go to Meridian, not commands');
  assert.equal(parseCommand('I want to know how protein works?', now), null);
  assert.equal(parseCommand('I want to talk about my week', now), null, 'talking goes to Meridian');
  assert.equal(parseCommand('I want to give up', now), null, 'never turned into a goal');
  const wish = parseCommand('I want to learn guitar by friday', now);
  assert.deepEqual([wish.kind, /Learn guitar/.test(wish.summary), /Mar 12/.test(wish.summary)], ['goal', true, true]);
  const chem = parseCommand('Schedule chem for Friday at 3pm', now);
  assert.equal(chem.kind, 'event'); assert.match(chem.summary, /“Chem”.*Friday, Mar 12 at 3:00/);
  const remind = parseCommand('Remind me to call grandma tomorrow at 6', now);
  assert.match(remind.summary, /“Call grandma”.*Mar 11 at 6:00/);
  remind.apply();
  assert.ok(store.getState().calendarEvents.some(event => event.title === 'Call grandma' && event.reminder && event.time === '18:00'));
  assert.match(parseCommand('Put dentist on the 12th at 9am', now).summary, /“Dentist”/);
  assert.equal(parseCommand('Mark learning electrical circuits done', now).kind, 'goal-done');
  assert.equal(parseCommand('Start a focus session', now).kind, 'show');
  assert.equal(parseCommand('Add sugar to my coffee', now), null, 'no day, no calendar: not a command');
  for (const chat of ['Remind me what a mole is', 'Schedule my day tomorrow', 'Plan my week', 'I want to quit', 'Can you help me study for friday']) assert.equal(parseCommand(chat, now), null, `${chat} stays a chat`);
});

test('Meridian context: respects what it may see, never sends faith journals', async () => {
  const { mentorContext, describeContext, buildContext } = await import(new URL('js/nadir.js', root));
  store.update(state => {
    state.onboarding.startedAt = Date.now() - 40 * 864e5;
    state.journal = [{ text: 'secret prayer about my family' }];
    state.appPrefs.aiStyle = 'short';
    state.studyMemory = [{ id: 'm1', text: 'Wants to study electrical engineering', at: 1 }];
  });
  const text = describeContext(buildContext());
  assert.match(text, /Day 4\d with Alterity \(help them reflect/);
  assert.match(text, /Learning electrical circuits/);
  assert.match(text, /Wants to study electrical engineering/);
  assert.match(text, /Reply style: Keep replies short/);
  assert.doesNotMatch(text, /secret prayer/);
  store.update(state => { state.appPrefs.aiAccess = { ...state.appPrefs.aiAccess, goals: false, progress: false }; state.appPrefs.aiMemory = false; });
  const limited = describeContext(buildContext());
  assert.doesNotMatch(limited, /Learning electrical circuits|Habits done today|electrical engineering/);
  assert.equal(mentorContext().openGoals.length, 0);
  store.update(state => { state.appPrefs.aiAccess = { goals: true, progress: true, study: true, workouts: true, calendar: true }; state.appPrefs.aiMemory = true; });
});

test('personal search looks inside notes, goals, cards and reflections', async () => {
  const { searchIndex, searchMatches, searchSnippet } = await import(new URL('js/dock.js', root));
  const state = {
    habitDefinitions: [], goals: [{ title: 'Build a robot', steps: [{ title: 'Learn Ohm’s law' }] }],
    studyNotes: [{ title: 'Week 3', notebook: 'Physics', body: 'Kirchhoff current law: the current into a junction equals the current out.' }],
    studyCards: { c1: { manual: true, deck: 'Physics', front: 'What is resistance?', back: 'Opposition to current, in ohms' }, n1: { reps: 2 } },
    glossary: [{ term: 'Impedance', definition: 'Resistance to alternating current', deck: 'Physics' }],
    journal: [{ date: '2027-01-02', text: 'Grateful for patience with my brother' }],
    vision: [], appPrefs: {}
  };
  const index = searchIndex(state, [['index.html', 'Today']]);
  const found = query => searchMatches(index, query).map(item => `${item.kind}:${item.label}`);
  assert.ok(found('kirchhoff').includes('Note:Week 3'), 'a note is found by what is written in it');
  assert.ok(found('ohm').includes('Goal:Build a robot'), 'a goal is found by its steps');
  assert.ok(found('resistance').some(text => text.startsWith('Card')), 'flashcards are searchable');
  assert.ok(found('patience').some(text => text.startsWith('Reflection')), 'reflections are searchable on this device');
  assert.ok(found('alternating').includes('Glossary · Physics:Impedance'), 'glossary terms are found by definition');
  assert.ok(!found('n1').length, 'card ids are never listed');
  assert.equal(found('robot').filter(text => text === 'Goal:Build a robot').length, 1, 'no duplicates');
  const note = index.find(item => item.kind === 'Note' && item.text);
  assert.match(searchSnippet(note, 'junction'), /junction/);
  const hidden = searchIndex({ ...state, appPrefs: { privateMode: true } }, []);
  assert.equal(searchMatches(hidden, 'patience').length, 0, 'private mode keeps reflections out of search');
});

test('premium details: greeting, memories, smart reminders, readable export', async () => {
  const extras = await import(new URL('js/extras.js', root));
  const { readableExport } = await import(new URL('js/export-text.js', root));
  const now = new Date(2027, 2, 10, 20, 30);
  const base = { dailyPicks: [], profileGoals: [], studyExams: {}, devotionalRead: {}, workoutLogs: [], focusSessions: [], habitLogs: {}, habitDefinitions: [], goals: [], miles: [], appPrefs: { smartReminders: { habits: true, tests: true, goals: true, time: '20:00' }, homeOrder: [], homePinned: [] } };
  assert.match(extras.greetingLine({ ...base, dailyPicks: ['study'], studyExams: { Physics: '2027-03-13' } }, now), /Physics test in 3 days/);
  assert.match(extras.greetingLine({ ...base, profileGoals: ['faith'] }, new Date(2027, 2, 10, 8)), /Start with today’s devotional/);
  assert.equal(extras.greetingLine(base, now), '');

  const memories = extras.milestoneMemories({ ...base, goals: [{ title: 'Run a 5K', done: true, doneAt: '2027-02-08' }], workoutLogs: [{ title: 'Push day', date: '2026-03-10' }] }, now);
  assert.deepEqual(memories.map(memory => memory.lead), ['A year ago today', 'A month ago today']);
  assert.match(memories[1].text, /Run a 5K/);

  const busy = { ...base, habitDefinitions: [{ id: 'h1', title: 'Read', archived: false, schedule: { type: 'daily' } }], studyExams: { Chem: '2027-03-11' }, goals: [{ id: 'g1', title: 'Essay', done: false, dueDate: '2027-03-11', steps: [{ done: false }, { done: true }] }] };
  const nudges = extras.smartNudges(busy, now).map(nudge => nudge.title);
  assert.deepEqual(nudges, ['“Read” is still open today', 'Chem test tomorrow', '“Essay” is due tomorrow']);
  assert.equal(extras.smartNudges(busy, new Date(2027, 2, 10, 10)).length, 1, 'only the goal before evening and 3 pm');
  assert.equal(extras.smartNudges({ ...busy, appPrefs: { smartReminders: { habits: false, tests: false, goals: false, time: '20:00' } } }, now).length, 0, 'each can be turned off');
  // Someone who only just arrived isn't told their habits are still open; a day later, or once they've logged one, they are.
  const arrived = ms => ({ ...busy, onboarding: { completed: true, skipped: true, startedAt: now.getTime() - ms } });
  assert.equal(extras.smartNudges(arrived(60_000), now).some(nudge => nudge.id === 'habits'), false, 'not in the first minutes');
  assert.equal(extras.smartNudges({ ...busy, onboarding: { startedAt: null } }, now).some(nudge => nudge.id === 'habits'), false, 'nor before setting up');
  assert.equal(extras.smartNudges(arrived(25 * 36e5), now).some(nudge => nudge.id === 'habits'), true);
  assert.equal(extras.smartNudges({ ...arrived(60_000), habitLogs: { '2027-03-09': { h1: { status: 'yes' } } } }, now).some(nudge => nudge.id === 'habits'), true, 'they do use habits');

  const layout = extras.homeLayout({ appPrefs: { homeOrder: ['devotional', 'today'], homePinned: ['devotional'] } });
  assert.deepEqual(layout.slice(0, 3).map(card => `${card.id}:${card.shown}`), ['devotional:true', 'today:true', 'habits:true']);
  assert.equal(layout.find(card => card.id === 'music').shown, false);

  const state = { ...base, name: '', studyNotes: [{ title: 'Ohm', notebook: 'Physics', body: 'V = IR' }], glossary: [{ term: 'Ohm', definition: 'Unit of resistance', deck: 'Physics' }], goals: [{ title: 'Build a radio', done: false, steps: [{ title: 'Buy parts', done: true }] }], journal: [{ date: '2027-01-01', text: 'private thought' }], vision: [], studyCards: {}, gratitude: [], prayerEntries: [] };
  const text = readableExport(state, { now });
  assert.match(text, /## Notes[\s\S]*V = IR/);
  assert.match(text, /\*\*Ohm\*\* \(Physics\): Unit of resistance/);
  assert.match(text, /- \[x\] Buy parts/);
  assert.doesNotMatch(text, /private thought/, 'reflections only when asked');
  assert.match(readableExport(state, { now, reflections: true }), /private thought/);
});

test('feedback fixes: cardio, 1RM, joints, calendar link, Bible reader, Rosary', async () => {
  const cardio = await import(new URL('js/cardio.js', root));
  assert.equal(cardio.formatPace(28.5, 5), '5:42');
  assert.equal(cardio.formatPace(30, 5), '6:00');
  assert.equal(Math.round(cardio.oneRepMax(100, 5)), 117);
  assert.equal(cardio.oneRepMax(100, 1), 100);
  assert.equal(cardio.oneRepMax(0, 5), 0);
  const bests = cardio.cardioBests([{ id: 'a', type: 'Run', distanceKm: 5, minutes: 30 }, { id: 'b', type: 'Run', distanceKm: 5, minutes: 27 }, { id: 'c', type: 'Walk', distanceKm: 0, minutes: 40 }]);
  assert.deepEqual(Object.keys(bests), ['Run']); assert.equal(bests.Run.log.id, 'b');

  const { jointSafe } = await import(new URL('js/joints.js', root));
  assert.equal(jointSafe({ name: 'Goblet squat' }, ['knees']), false);
  assert.equal(jointSafe({ name: 'Glute bridge' }, ['knees']), true);
  assert.equal(jointSafe({ name: 'Overhead press' }, ['shoulders']), false);
  assert.equal(jointSafe({ name: 'Romanian deadlift' }, ['back']), false);
  assert.equal(jointSafe({ name: 'Push-up' }, []), true);
  const planner = await import(new URL('js/build-planner.js', root));
  const library = JSON.parse(readFileSync(new URL('data/exercises.json', root), 'utf8'));
  const list = Array.isArray(library) ? library : library.exercises;
  const easy = planner.usableExercises(list, 'gym', ['knees']);
  assert.ok(easy.length > 50 && easy.every(item => !/squat|lunge/i.test(item.name)), 'knee-friendly pool has no squats or lunges');

  const { googleCalendarUrl } = await import(new URL('js/calendar-utils.js', root));
  const timed = new URL(googleCalendarUrl({ title: 'Chem study', date: '2026-03-12', time: '15:30' }));
  assert.equal(timed.hostname, 'calendar.google.com');
  assert.equal(timed.searchParams.get('text'), 'Chem study');
  assert.equal(timed.searchParams.get('dates'), '20260312T153000/20260312T163000');
  assert.equal(new URL(googleCalendarUrl({ title: 'Trip', date: '2026-03-31', time: '' })).searchParams.get('dates'), '20260331/20260401');

  const reader = await import(new URL('js/bible-reader.js', root));
  assert.deepEqual(reader.chaptersFor([['Genesis', 1, 3]]), ['Genesis 1', 'Genesis 2', 'Genesis 3']);
  assert.equal(reader.chaptersFor([['Psalms', 1, 10]]).length, 6, 'one day is capped');
  assert.equal(reader.readsInApp('DRA'), true); assert.equal(reader.readsInApp('NIV'), false);
  const bible = await import(new URL('js/bible-plans.js', root));
  assert.match(bible.passageUrl([['John', 3, 3]], 'NABRE'), /version=NABRE$/);
  store.update(draft => { draft.appPrefs = { ...draft.appPrefs, bibleVersion: 'RSVCE' }; });
  assert.equal(store.getState().appPrefs.bibleVersion, 'RSVCE');
  assert.ok(store.HIDEABLE.includes('faith'));

  store.update(draft => { draft.workoutPrefs = { ...draft.workoutPrefs, avoid: ['knees', 'elbows'] }; draft.cardioLogs = [{ type: 'Run', minutes: 30, distanceKm: 5, date: '2026-03-10' }, { type: 'Run', minutes: -1, date: 'x' }]; });
  assert.deepEqual(store.getState().workoutPrefs.avoid, ['knees'], 'unknown joints are dropped');
  assert.equal(store.getState().cardioLogs.length, 1, 'bad cardio rows are dropped');
});

test('meridian actions: only known tools, checked arguments, confirm before saving', async () => {
  const act = await import(new URL('js/meridian-actions.js', root));
  const now = new Date(2027, 2, 10, 9);
  store.update(draft => { draft.goals = [{ id: 'g1', title: 'Learn electrical circuits', done: false, dueDate: '', steps: [], log: [] }]; draft.appPrefs.aiAccess = {}; draft.appPrefs.aiLevel = 'personalized'; });
  const split = act.splitReply('Here is a plan.\nACTION: {"tool":"add_goal","args":{"title":"Run a 5k"}}\nNEXT: Make it harder | Add a habit');
  assert.equal(split.text, 'Here is a plan.');
  assert.equal(split.action.tool, 'add_goal');
  assert.deepEqual(split.next, ['Make it harder', 'Add a habit']);
  assert.equal(act.buildAction({ tool: 'delete_everything', args: {} }, store.getState(), now).error.includes('isn’t allowed'), true, 'unknown tools are refused');
  assert.ok(act.buildAction({ tool: 'add_event', args: { title: 'x', date: '1999-01-01' } }, store.getState(), now).error, 'past dates are refused');
  assert.ok(act.buildAction({ tool: 'add_event', args: { title: 'x', date: '2029-01-01' } }, store.getState(), now).error, 'dates over a year ahead are refused');
  const goal = act.buildAction({ tool: 'add_goal', args: { title: 'Run a 5k <script>', due: '2027-04-01' } }, store.getState(), now);
  assert.ok(!goal.summary.includes('<'), 'markup is stripped');
  assert.equal(store.getState().goals.length, 1, 'nothing is saved before confirming');
  assert.match(goal.apply(), /Saved/);
  assert.equal(store.getState().goals.length, 2);
  const edit = act.buildAction({ tool: 'update_goal', args: { title: 'electrical circuits', due: 'friday' } }, store.getState(), now);
  assert.match(edit.summary, /deadline/);
  edit.apply();
  assert.equal(store.getState().goals.find(item => item.id === 'g1').dueDate, '2027-03-12', '"friday" becomes a real date');
  const plan = act.buildAction({ tool: 'study_plan', args: { name: 'Physics', sessions: [{ title: 'Ch 1', date: '2027-03-11', time: '16:00', minutes: 30 }, { title: 'Ch 2', date: 'bad' }, { title: 'Ch 3', date: '2027-03-12', minutes: 999 }] } }, store.getState(), now);
  assert.equal(plan.sessions.length, 2, 'sessions without a real date are dropped');
  assert.equal(plan.sessions[1].minutes, 120, 'minutes are capped');
  const before = store.getState().calendarEvents.length;
  assert.match(plan.apply([{ ...plan.sessions[0], keep: false }, plan.sessions[1]]), /Saved 1 study session/);
  assert.equal(store.getState().calendarEvents.length, before + 1, 'unticked sessions are not saved');
  store.update(draft => { draft.appPrefs.aiAccess = { goals: false }; });
  assert.match(act.buildAction({ tool: 'add_goal', args: { title: 'x' } }, store.getState(), now).error, /turned off/, 'hidden areas cannot be changed');
  assert.ok(!act.allowedTools().includes('add_goal'));
  store.update(draft => { draft.appPrefs.aiAccess = {}; draft.appPrefs.aiLevel = 'minimal'; });
  assert.deepEqual(act.allowedTools(), ['open_page'], 'minimal personalization: no changes at all');
  store.update(draft => { draft.appPrefs.aiLevel = 'personalized'; });
  const log = act.readLog();
  assert.ok(log.some(entry => entry.status === 'rejected' && entry.tool === 'delete_everything'), 'refusals are logged');
});

test('meridian: style suggestions, relevant memories, goal links', async () => {
  const act = await import(new URL('js/meridian-actions.js', root));
  const said = texts => texts.map(text => ({ role: 'user', text }));
  assert.equal(act.styleSuggestion(said(['make it shorter', 'what is a mole'])), null, 'one ask is not a preference');
  assert.equal(act.styleSuggestion(said(['too long', 'what is a mole', 'shorter please'])), 'short');
  assert.equal(act.styleSuggestion(said(['too long', 'shorter please']), 'short'), null, 'already the default');
  assert.deepEqual(act.relevantFacts(['Plays guitar', 'Wants to study electrical engineering', 'Has a dog'], 'what electrical engineering classes', 1), ['Wants to study electrical engineering']);
  store.update(draft => {
    draft.goals = [{ id: 'g9', title: 'Become an electrical engineer', done: false, steps: [], log: [] }];
    draft.habitDefinitions = [{ id: 'h9', title: 'Circuits practice', schedule: { type: 'daily', days: [], target: 3, goal: 'g9' }, archived: false, order: 0 }];
    draft.studyExams = { 'Electrical basics': '2099-01-10' };
  });
  const links = act.connections(store.getState());
  assert.match(links[0], /Become an electrical engineer ← habits: Circuits practice; classes: Electrical basics/);
  assert.equal(act.earlierSummary([{ role: 'user', text: 'old question' }, { role: 'user', text: 'new' }], 1), 'Earlier they asked about: old question');
});

test('chat: plain arithmetic is answered on the device', async () => {
  const { quickMath, failureReason } = await import(new URL('js/nadir.js', root));
  assert.equal(quickMath('What’s 2 + 2'), '2 + 2 = 4');
  assert.equal(quickMath('12*7='), '12*7 = 84');
  assert.equal(quickMath('What is love'), null);
  assert.equal(quickMath('I ran 5k in 30 min'), null);
  assert.equal(quickMath('2026-12-24'), null, 'dates are not sums');
  assert.match(failureReason({ status: 401 }), /sign-in has expired/);
  assert.match(failureReason({ status: 502, error: 'Coach is unavailable: the AI service refused the API key' }), /refused the API key/);
  assert.match(failureReason({}), /Couldn’t reach/);
});

test('workout skill tree: counts workouts, hours, weights, records, cardio and steady weeks', async () => {
  const { workoutTree, layoutTree } = await import(new URL('js/skill-tree.js', root));
  const session = (date, weight, reps = 5) => ({ date, finishedAt: Date.parse(`${date}T12:00`), exercises: [{ id: 'squat', name: 'Squat', sets: [{ weight, reps }] }] });
  const tree = workoutTree({
    workoutLogs: [{ date: '2027-03-01', minutes: 40 }, { date: '2027-03-03', minutes: 30 }, { date: '2027-03-09', minutes: 20 }],
    workoutSessions: [session('2027-03-01', 60), session('2027-03-03', 70), session('2027-03-09', 65), session('2027-03-10', 0, 12)],
    cardioLogs: [{ type: 'Run', minutes: 20, date: '2027-03-02' }]
  });
  const have = Object.fromEntries(tree.branches.map(branch => [branch.name, branch.have]));
  assert.deepEqual(have, { Workouts: 3, Hours: 1, Strength: 3, Cardio: 1, 'Steady weeks': 1 });
  assert.equal(tree.branches.find(branch => branch.name === 'Strength').extra.have, 1, 'one new record (70 after 60); 65 is not one');
  const laid = layoutTree(tree);
  assert.equal(laid.branches.find(branch => branch.name === 'Steady weeks').unlocked, false, 'steady weeks open after 5 workouts');
  assert.equal(laid.branches.find(branch => branch.name === 'Strength').nodes[0].label, '1 session with weights');
  assert.equal(laid.branches.find(branch => branch.name === 'Strength').nodes[2].label, '5 records (beat your best)');
  assert.equal(workoutTree({}).branches[0].have, 0, 'empty state works');
});

test('offline: the file list has every file once, all of them real, and leaves no page or script out', async () => {
  const { existsSync, readdirSync } = await import('node:fs');
  const worker = readFileSync(new URL('sw.js', root), 'utf8');
  const list = [...worker.slice(worker.indexOf('const PRECACHE = ['), worker.indexOf('];', worker.indexOf('const PRECACHE = ['))).matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(list.filter((file, index) => list.indexOf(file) !== index), [], 'one listed twice would stop the app from installing at all');
  assert.deepEqual(list.filter(file => file !== './' && !existsSync(new URL(file, root))), []);
  const files = [...readdirSync(new URL('.', root)).filter(name => name.endsWith('.html')), ...readdirSync(new URL('js/', root)).filter(name => name.endsWith('.js')).map(name => `js/${name}`), ...readdirSync(new URL('js/pages/', root)).map(name => `js/pages/${name}`)];
  assert.deepEqual(files.filter(file => !list.includes(file)), []);
});

// ---------- Meridian understands everyday sentences on this device, signed in or not ----------
const filledState = (await import('node:module')).createRequire(import.meta.url)('./filled-state.cjs');
const NOW = new Date(2027, 2, 10, 15, 0); // Wednesday, March 10, 3 pm
/** An app that's been used, with its dates counted from NOW instead of today. */
const usedApp = () => {
  const shift = Math.round((new Date(2027, 2, 10, 12) - new Date(new Date().setHours(12, 0, 0, 0))) / 864e5);
  const move = value => JSON.parse(JSON.stringify(value).replace(/\d{4}-\d{2}-\d{2}/g, key => { const [y, m, d] = key.split('-').map(Number); return store.getDayKey(new Date(y, m - 1, d + shift, 12)); }));
  store.clearData();
  store.update(state => { Object.assign(state, move(filledState())); });
};
const meridian = async () => { const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root)); return (text, options = {}) => parseCommand(text, NOW) || understand(text, NOW, options); };

test('Meridian: events said plainly, with no “add”, become events to confirm', async () => {
  usedApp();
  const ask = await meridian();
  for (const [said, title, when] of [
    ['Chem test Friday at 8', 'Chem test', /Friday, Mar 12 at 8:00\sAM/], ['chem test on friday at 8am', 'Chem test', /Friday, Mar 12 at 8:00\sAM/],
    ['I have a math quiz tomorrow', 'Math quiz', /Thursday, Mar 11 \(all day\)/], ['dentist april 14 3:30pm', 'Dentist', /Wednesday, Apr 14 at 3:30\sPM/],
    ['basketball practice every tuesday and thursday at 5', 'Basketball practice', /every Tuesday and Thursday at 5:00\sPM/],
    ['my essay is due monday', 'Essay is due', /Monday, Mar 15/], ['I work saturday 10am-2pm', 'Work', /Saturday, Mar 13 at 10:00\sAM/]
  ]) {
    const answer = ask(said);
    assert.equal(answer?.kind, 'event', said);
    assert.match(answer.summary, new RegExp(`“${title}”`), said);
    assert.match(answer.summary, when, said);
  }
  const quiz = ask('Chem test Friday at 8');
  assert.match(quiz.summary, /study sessions/, 'a test comes with a study plan, like the Calendar’s quick add');
  quiz.apply();
  const saved = store.getState();
  assert.equal(saved.calendarEvents[0].title, 'Chem test');
  assert.equal(saved.studyExams['Chem test'], '2027-03-12');
  ask('basketball practice every tuesday and thursday at 5').apply();
  assert.deepEqual(store.getState().calendarEvents[0].recurrence, { frequency: 'weekly', interval: 1, days: ['TU', 'TH'], until: '' });
});

test('Meridian: talking isn’t turned into events', async () => {
  usedApp();
  const ask = await meridian();
  for (const said of ['I failed my chem test on Friday', 'I’m nervous about the test tomorrow', 'What is a mole?', 'Friday was awful', 'can you help me study for friday', 'I can’t wait for friday', 'My grandma has cancer', 'why is the sky blue', 'how do i focus better', 'show me a quick workout', 'I love basketball', 'tell me about Moses', 'I did great today and I want to talk about it', 'where is France', 'write an essay about dogs due friday', 'my friend is moving away saturday and i feel sad']) assert.equal(ask(said), null, said);
  // "Thanks" with the AI off gets a short reply, never an event.
  assert.equal(ask('thanks')?.kind || 'show', 'show');
});

test('Meridian: repeats, time ranges and far dates are read right', async () => {
  usedApp();
  const ask = await meridian();
  for (const [said, title, when] of [
    ['remind me every day at 9pm to take out my contacts', 'Take out my contacts', /every day at 9:00\sPM/], ['remind me tomorrow to bring my calculator', 'Bring my calculator', /Thursday, Mar 11/],
    ['remind me in 10 minutes to check the oven', 'Check the oven', /3:10\sPM/], ['remind me every weekday at 7am to pack lunch', 'Pack lunch', /every weekday at 7:00\sAM/],
    ['remind me every morning at 7 to pray', 'Pray', /every day at 7:00\sAM/], ['block out sunday 9am church every week', 'Church', /every Sunday at 9:00\sAM/],
    ['schedule study group saturday from 2 to 4', 'Study group', /Saturday, Mar 13 at 2:00\sPM/], ['schedule dentist in 2 weeks', 'Dentist', /Wednesday, Mar 24/], ['schedule camp in a month', 'Camp', /Saturday, Apr 10/]
  ]) {
    const answer = ask(said);
    assert.equal(answer?.kind, 'event', said);
    assert.match(answer.summary, new RegExp(`“${title}”`), `${said} → ${answer.summary}`);
    assert.match(answer.summary, when, `${said} → ${answer.summary}`);
  }
  ask('remind me every day at 9pm to take out my contacts').apply();
  assert.deepEqual([store.getState().calendarEvents[0].recurrence.frequency, store.getState().calendarEvents[0].reminder], ['daily', true]);
  assert.match(ask('add a goal: run a 5k by may').summary, /“Run a 5k”, due Saturday, May 1/);
  const habit = ask('add a habit to stretch every monday and friday');
  assert.match(habit.summary, /“Stretch”.*Monday and Friday/);
  habit.apply();
  const { type, days } = store.getState().habitDefinitions.at(-1).schedule;
  assert.deepEqual([type, days], ['weekdays', [1, 5]]);
});

test('Meridian: answers questions about your own calendar', async () => {
  usedApp(); // Chemistry test Mar 13 10:00, Science fair Mar 22 (all day), Youth group weekly from Mar 3 (a Wednesday) 18:30
  const ask = await meridian();
  const say = said => { const answer = ask(said); assert.equal(answer?.kind, 'show', said); return answer.text; };
  assert.match(say('what’s on my calendar today'), /6:30\sPM.*Youth group/, 'repeating events count');
  assert.doesNotMatch(say('what’s on my calendar today'), /Science fair/);
  assert.match(say('what do i have saturday'), /10:00\sAM.*Chemistry test/);
  assert.match(say('what’s on my calendar tomorrow'), /4:00\sPM Review: Chemistry/); // the session planned for the test, as the Calendar shows it
  assert.match(say('am i free thursday'), /free/i);
  assert.match(say('do i have anything saturday?'), /Chemistry test/);
  assert.match(say('what’s coming up'), /Youth group[\s\S]*Chemistry test/);
  assert.match(say('what’s on my calendar this week'), /Chemistry test/);
  assert.match(say('when is my chemistry test'), /Saturday, Mar 13 at 10:00\sAM.*3 days/);
  assert.match(say('what time is youth group'), /Wednesday, Mar 10 at 6:30\sPM/);
  assert.match(ask('cancel youth group').summary, /every Wednesday/, 'not the date it first started');
  assert.match(ask('what time is it in Paris').text, /in Paris\.$/); // that city's time, never yours
});

test('Meridian: goals, habits, grades, cards and lifts, from what you’ve saved', async () => {
  usedApp();
  const ask = await meridian();
  const text = said => ask(said)?.text || '';
  assert.match(text('show my goals'), /Read 12 books[\s\S]*Finish the science fair project/);
  store.update(state => { state.goals[0].log = [{ date: '2027-03-01', amount: 3 }]; });
  assert.match(text('how close am i to reading 12 books'), /3 of 12 books/);
  const log = ask('I read 1 book today');
  assert.match(log.summary, /“Read 12 books”.*4 of 12/);
  log.apply();
  assert.equal(store.getState().goals[0].log.at(-1).amount, 1);
  assert.match(text('what habits are left'), /Daily Three|left/i);
  assert.match(text('what’s left today'), /Faith|Fitness|Focus/);
  store.update(state => { delete state.habitLogs['2027-03-10']; });
  for (const said of ['I drank my water', 'check off water', 'mark water done']) assert.match(ask(said)?.summary || '', /Drink 8 glasses of water/, said);
  assert.match(ask('i did my reading')?.summary || '', /Read 10 pages/);
  assert.match(text('what’s my grade in chemistry'), /8\d(\.\d)?%/);
  assert.match(text('what do i need on my next chemistry test to get an A'), /Chemistry/);
  assert.match(text('how many cards are due'), /card/);
  assert.match(text('how much did i squat last time'), /Goblet squat/);
  const run = ask('log a 30 minute run');
  assert.match(run.summary, /run: 30 minutes/);
  run.apply();
  assert.deepEqual([store.getState().cardioLogs[0].type, store.getState().cardioLogs[0].minutes, store.getState().workoutLogs[0].minutes], ['Run', 30, 30]);
  assert.match(ask('i ran 3 miles in 28 minutes').summary, /3 mi/);
  assert.match(text('i ran 3 miles'), /How long/);
  assert.match(ask('start a 25 minute focus timer').summary, /25/);
});

test('Meridian: finds anything in the app, does everyday math, and says what it is', async () => {
  usedApp();
  const ask = await meridian();
  const link = said => ask(said)?.links?.[0]?.href;
  for (const [said, place] of [['how do i turn on dark mode', 'settings.html#mode-options'], ['how do i export my data', 'settings.html#export'], ['where are my notes', 'focus.html#notes'], ['how do i add a friend', 'index.html#partners'], ['how do i change my daily three', 'settings.html#track-options'], ['open settings', 'settings.html'], ['go to workouts', 'workouts.html'], ['take me to the bible reading plan', 'faith.html#bible-plan'], ['turn on dark mode', 'settings.html#mode-options'], ['how do i delete my account', 'settings.html#account']]) assert.equal(link(said), place, said);
  assert.match(ask('what’s 15% of 80').text, /= 12\b/);
  assert.match(ask('20% off 45').text, /36/);
  assert.match(ask('convert 5 miles to km').text, /8\.05 km/);
  assert.match(ask('how many pounds is 60 kg').text, /132\.3 lb/);
  assert.match(ask('are you a real person').text, /software|not a person/i);
});

test('Meridian: forgives typos, but never guesses at deleting', async () => {
  usedApp();
  const { fixTypos } = await import(new URL('js/meridian-answers.js', root));
  const ask = await meridian();
  const again = said => ask(said) || ask(fixTypos(said));
  assert.match(again('remnd me to call mom tomoro at 5').summary, /“Call mom” on Thursday, Mar 11 at 5:00\sPM/);
  assert.match(again('shedule dentist tuesdy 3pm').summary, /“Dentist”.*Tuesday, Mar 16 at 3:00\sPM/);
  assert.equal(fixTypos('My grandma has cancer'), 'My grandma has cancer');
  assert.equal(fixTypos('the match on friday'), 'the match on friday');
});

test('Meridian: changing what’s there: later, one day off, a new name, or gone', async () => {
  usedApp();
  const ask = await meridian();
  const find = title => store.getState().calendarEvents.find(event => event.title === title);
  assert.match(ask('push the science fair back a week').summary, /Monday, Mar 22 to Monday, Mar 29/);
  assert.match(ask('move the chemistry test 2 days earlier').summary, /to Thursday, Mar 11 at 10:00\sAM/);
  assert.match(ask('move chemistry test an hour later').summary, /at 11:00\sAM/);
  // The test's date in Study goes with it, so the study plan stays right.
  const moved = ask('move chemistry test to monday').apply();
  assert.deepEqual([find('Chemistry test').date, store.getState().studyExams.Chemistry], ['2027-03-15', '2027-03-15']);
  moved.undo();
  assert.deepEqual([find('Chemistry test').date, store.getState().studyExams.Chemistry], ['2027-03-13', '2027-03-13']);
  // One week off, without losing the rest.
  const off = ask('cancel youth group this week');
  assert.match(off.summary, /Skip “Youth group” on Wednesday, Mar 10/);
  off.apply();
  assert.match(ask('when is youth group').text, /Wednesday, Mar 17/);
  assert.equal(cal.occursOn(find('Youth group'), new Date(2027, 2, 10)), false);
  assert.match(cal.serializeICS([find('Youth group')]), /EXDATE:20270310T183000/);
  assert.match(ask('no youth group next week').summary, /Mar 17/);
  assert.match(ask('rename chemistry test to chem final').summary, /“Chemistry test” to “Chem final”/);
  ask('rename chemistry test to chem final').apply();
  assert.ok(find('Chem final'));
  const goal = ask('delete my goal read 12 books');
  assert.match(goal.summary, /Delete the goal “Read 12 books”/);
  const undo = goal.apply().undo;
  assert.equal(store.getState().goals.some(item => item.title === 'Read 12 books'), false);
  undo();
  assert.equal(store.getState().goals.some(item => item.title === 'Read 12 books'), true);
  assert.match(ask('delete the water habit').summary, /“Drink 8 glasses of water”/);
  ask('delete the water habit').apply();
  assert.equal(store.getState().habitDefinitions.find(item => item.id === 'water').archived, true, 'its history is kept');
});

test('Meridian: “Friday” on a Friday is next week, and misspelled requests keep clean titles', async () => {
  usedApp();
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const wednesday = said => understand(said, NOW);
  assert.match(wednesday('chem test wednesday at 8').summary, /Mar 17/);
  assert.match(wednesday('chem test today at 8pm').summary, /Mar 10 at 8:00\sPM/);
  assert.match(wednesday('shedule dentist tuesday 3pm').summary, /“Dentist”/);
  const { parseCommand } = await import(new URL('js/commands.js', root));
  assert.match(parseCommand('schedule my history project due april 20', NOW).summary, /“History project due”/);
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  store.update(state => { state.water = {}; });
  assert.match(offlineReply('how much water did i have', buildContext()).text, /0 glasses/);
  assert.match(offlineReply('what is a mole', buildContext(), { guest: true }).text, /sign in/i);
});

test('calendar: every month and every year', () => {
  const on = (event, ...day) => cal.occursOn({ recurrence: { interval: 1, days: [], until: '', ...event.recurrence }, ...event }, new Date(...day));
  const birthday = { date: '2027-05-03', recurrence: { frequency: 'yearly' } };
  assert.deepEqual([on(birthday, 2027, 4, 3), on(birthday, 2028, 4, 3), on(birthday, 2028, 5, 3), on(birthday, 2028, 4, 4), on(birthday, 2026, 4, 3)], [true, true, false, false, false]);
  const rent = { date: '2027-01-31', recurrence: { frequency: 'monthly' } };
  assert.deepEqual([on(rent, 2027, 1, 28), on(rent, 2027, 2, 31), on(rent, 2027, 3, 30), on(rent, 2027, 3, 29)], [true, true, true, false], 'the 31st falls on the last day of a shorter month');
  const leap = { date: '2028-02-29', recurrence: { frequency: 'yearly' } };
  assert.deepEqual([on(leap, 2029, 1, 28), on(leap, 2032, 1, 29), on(leap, 2032, 1, 28)], [true, true, false]);
  // Kept by the app, and in and out of a calendar file.
  store.clearData(); store.restoreData({ calendarEvents: [{ id: 'b', title: 'Mom’s birthday', ...birthday }] });
  const kept = store.getState().calendarEvents[0];
  assert.equal(kept.recurrence.frequency, 'yearly');
  const file = cal.serializeICS([kept]);
  assert.match(file, /RRULE:FREQ=YEARLY/);
  assert.equal(cal.parseICS(file)[0].recurrence.frequency, 'yearly');
  assert.equal(cal.parseICS(file.replace('FREQ=YEARLY', 'FREQ=MONTHLY;BYDAY=2TU'))[0].recurrence.frequency, 'none', 'a pattern it can’t follow is one event, not a wrong repeat');
});

test('Meridian: the way people really type', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const wrong = [];
  const check = (said, kind, pattern, options = {}) => {
    const answer = parseCommand(said, NOW) || understand(said, NOW, options);
    const text = answer ? (answer.kind === 'show' ? answer.text : answer.summary) : '';
    if ((answer?.kind || null) !== kind || (pattern && !pattern.test(text))) wrong.push(`${said}\n        → ${answer ? `[${answer.kind}] ${text.replace(/\n/g, ' / ')}` : 'null'}   (wanted ${kind} ${pattern || ''})`);
  };
  // Dates and events
  check('yo add bio test on the 15th', 'event', /“Bio test”.*Monday, Mar 15/);
  check('hey can you add chem lab friday at 2', 'event', /“Chem lab”.*Friday, Mar 12 at 2:00\sPM/);
  check('put moms birthday on may 3 every year', 'event', /“Moms birthday”.*every year on May 3/);
  check('dads birthday is june 9 every year', 'event', /“Dads birthday”.*every year on Jun(?:e)? 9/);
  check('rent due on the 1st every month', 'event', /“Rent due”.*every month on the 1st/);
  check('work saturday 9 to 5', 'event', /“Work”.*Saturday, Mar 13 at 9:00\sAM/);
  check('practice 4 to 6 tomorrow', 'event', /“Practice”.*Thursday, Mar 11 at 4:00\sPM/);
  check('read chapters 3 to 5 for tomorrow', 'event', /“Read chapters 3 to 5”.*Mar 11 \(all day\)/); // chapters, not hours
  check('movie night friday 7', 'event', /“Movie night”.*Friday, Mar 12 at 7:00\sPM/);
  check('i have practice at 4 today', 'event', /“Practice”.*Wednesday, Mar 10 at 4:00\sPM/);
  check('i got a dentist appointment next tuesday at 2:30', 'event', /“Dentist appointment”.*Tuesday, Mar 16 at 2:30\sPM/);
  check('gym at 6', 'event', /“Gym”.*Wednesday, Mar 10 at 6:00\sPM/);
  check('meeting with mr. lopez monday at lunch', 'event', /“Meeting with mr\. lopez”.*Monday, Mar 15 at 12:00\sPM/);
  check('add flag football tryouts mar 19 at 3pm and remind me', 'event', /“Flag football tryouts”.*Mar 19 at 3:00\sPM.*remind/i);
  check('add chem tst friday', 'event', /“Chem test”/);
  check('my chemistry test moved to monday', 'event-move', /“Chemistry test” from Saturday, Mar 13.*to Monday, Mar 15/);
  check('bio quiz got moved to thursday', 'event', /“Bio quiz”.*Thursday, Mar 11/);
  check('youth group is at 7 now', 'event-move', /“Youth group”.*7:00\sPM/);
  check('make youth group start at 7', 'event-move', /“Youth group”.*7:00\sPM/);
  check('delete everything on friday', 'show', /one at a time/i);
  check('clear my calendar', 'show', /one at a time/i);
  // Questions about days
  check('whats due this week', 'show', /Chemistry test/);
  check('what hw do i have', 'show', /Chemistry test/);
  check('how many days until my chemistry test', 'show', /3 days/);
  check('how long until the science fair', 'show', /12 days/);
  check('how many days until christmas', 'show', /290 days/);
  check('when is easter', 'show', /Sunday, Mar 28.*18 days/);
  check('when is thanksgiving', 'show', /Thursday, Nov 25/);
  check('how many days until summer', 'show', /first day of summer is in \d+ days.*last day of school/i);
  check('what day is it', 'show', /Wednesday, March 10, 2027/);
  check('what time is it', 'show', /3:00\sPM/);
  check('when am i free tomorrow', 'show', /free/i);
  check('when am i free today', 'show', /Youth group/);
  // Reminders
  check('remind me', 'show', /What should I remind you about/);
  check('remind me an hour before my chemistry test', 'event', /Remind you: “Chemistry test at 10:00\sAM”.*Saturday, Mar 13 at 9:00\sAM/);
  check('remind me the day before the science fair', 'event', /“Science fair is tomorrow”.*Sunday, Mar 21 at 6:00\sPM/);
  check('remind me 30 minutes before youth group', 'event', /“Youth group at 6:30\sPM”.*Wednesday, Mar 10 at 6:00\sPM/);
  check('remind me about the science fair', 'event-remind', /“Science fair”.*Monday, Mar 22 at 9:00\sAM/);
  check('remind me about my chemistry test', 'show', /already.*“Chemistry test”/);
  check('remind me when i get home to do laundry', 'show', /time/);
  check('wake me up at 6', 'show', /alarm/i);
  check('set an alarm for 6am', 'show', /alarm/i);
  // Timers and goals
  check('pomodoro', 'timer', /25 minutes/);
  check('stop the timer', 'show', /No timer/);
  check('save $200 by june', 'goal', /“Save \$200”.*Jun 1/);
  // Logging
  check('i worked out for 45 minutes', 'workout', /45 minutes/);
  check('i lifted for an hour', 'workout', /60 minutes/);
  check('i did my workout', 'show', /how long/i);
  check('i did 50 pushups', 'sets', /Push-up: 50 reps/);
  check('skip my workout today', 'workout-skip', /Full body A/);
  check('i drank 2 glasses of water', 'water', /2 glasses.*2 of 8/);
  check('log water', 'water', /1 glass.*1 of 8/);
  check('i read my devotional', 'devotional', /devotional/);
  check('i prayed today', 'faith', /Faith/);
  check('i read john 3', 'faith', /John 3/);
  check('i got a 92 on my chem test', 'grade', /92%.*Chemistry tests.*86\.9% to 87\.3%/);
  check('i got 18/20 on my chemistry quiz', 'grade', /90%.*Chemistry quizzes/);
  check('i got a 75 on my bio test', 'grade', /“Bio” class/);
  // Faith
  check('what should i read today', 'show', /Day 3 of 30.*Matthew 6–8/);
  check('verse about strength', 'show', /Philippians 4:13|Isaiah 40:31/);
  check('give me a bible verse for anxiety', 'show', /Philippians 4:6–7|1 Peter 5:7/);
  // Looking back
  check('how many workouts did i do this month', 'show', /4 workouts/);
  check('how long did i focus this week', 'show', /100 minutes/);
  check('how many miles did i run this month', 'show', /3\.1 mi/);
  check('what did i do yesterday', 'show', /25 minutes of focus/);
  check('what level am i', 'show', /Level 7.*640 XP/);
  // School
  check('whats my gpa', 'show', /3\.0/);
  check('what should i study first', 'show', /Chemistry/);
  check('make a study plan', 'show', /Chemistry/);
  check('make a study plan', null, null, { ai: true });
  // Notes and to-dos
  check('make a note: ask about the lab', 'note', /“Ask about the lab”/);
  check('note to self buy poster board', 'note', /“Buy poster board”/);
  check('add milk to my to-do list', 'task', /“Milk”/);
  check('search my notes for molar', 'show', /Moles/);
  check('open my chem notes', 'show', /Moles/);
  // The app itself
  check('sign out', 'show', /Account/);
  check('delete my account', 'show', /Account/);
  check('change my name to alex', 'name', /“Alex”/);
  check('call me alex', 'name', /“Alex”/);
  check('make the text bigger', 'show', /Text size/);
  check('change the color to blue', 'show', /Accent color/);
  check('is my data private', 'show', /this device/);
  check('whats new', 'show', /New in Alterity/);
  check('i found a bug', 'show', /report/i);
  check('play some music', 'show', /music/i);
  check('play worship music', 'show', /Worship music/);
  check('make me a workout plan', 'show', /strength or your sport/i);
  check('make me a workout plan', null, null, { ai: true });
  check('my knee hurts', 'show', /doctor/);
  check('my knee hurts', null, null, { ai: true });
  // Math
  check('whats 3/4 as a percent', 'show', /75%/);
  check('square root of 144', 'show', /= 12$/);
  check('20% tip on 35', 'show', /7.*42/);
  check('what is 5 squared', 'show', /= 25$/);
  check('solve 2x + 3 = 11', 'show', /x = 4/);
  check('3x - 5 = 10', 'show', /x = 5/);
  // Left for the AI, or for an honest “I can’t answer that here”
  ['tell me a joke', 'how do i get better at chemistry', 'i failed my test', 'what is the capital of france', 'how many calories in a banana', 'write me a story about a dragon', 'i miss my friend', 'my mom is sick', 'should i quit the team', 'what does the bible say about tattoos', 'why do we have seasons', 'i want to talk about friday', 'is water wet', 'who won the game last night'].forEach(said => check(said, null, null, { ai: true }));
  assert.equal(wrong.length, 0, `${wrong.length} misread:\n      ${wrong.join('\n      ')}`);
});

test('Meridian: what those requests do when you confirm, and undo', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const today = store.getDayKey(NOW);
  const ask = said => { const answer = parseCommand(said, NOW) || understand(said, NOW); assert.ok(answer?.apply, said); return answer; };
  const state = () => store.getState();
  /** Confirm it, look, undo it, and everything is as it was. */
  const round = (said, look, expected) => {
    usedApp();
    const whole = () => JSON.parse(JSON.stringify({ ...state(), firstWeek: null })); // the first-week checklist keeps its ticks
    const before = whole();
    const done = ask(said).apply();
    assert.deepEqual(look(state()), expected, said);
    assert.equal(typeof done.undo, 'function', `${said}: can be undone`);
    done.undo();
    assert.deepEqual(whole(), before, `${said}: undo puts everything back`);
  };
  const event = title => current => { const found = current.calendarEvents.find(item => item.title === title); return found && [found.date, found.time, found.recurrence.frequency, found.reminder]; };
  round('put moms birthday on may 3 every year', event('Moms birthday'), ['2027-05-03', '', 'yearly', false]);
  round('add flag football tryouts mar 19 at 3pm and remind me', event('Flag football tryouts'), ['2027-03-19', '15:00', 'none', true]);
  round('remind me an hour before my chemistry test', event('Chemistry test at 10:00 AM'), ['2027-03-13', '09:00', 'none', true]);
  round('remind me about the science fair', event('Science fair'), ['2027-03-22', '', 'none', true]);
  round('Chem quiz friday at 8', current => [Boolean(event('Chem quiz')(current)), current.studyExams['Chem quiz'] || current.studyExams.Chem], [true, '2027-03-12']);
  round('save $200 by june', current => current.goals.at(-1).title, 'Save $200');
  round('add a habit: stretch', current => current.habitDefinitions.at(-1).title, 'Stretch');
  round('skip my workout today', current => current.workoutRoutines[0].skip, [today]);
  round('i worked out for 45 minutes', current => [current.workoutLogs[0].minutes, current.workoutLogs[0].date], [45, today]);
  round('i got a 92 on my chem test', current => current.studyGrades.Chemistry.scores.tests, [88, 91, 92]);
  round('make a note: ask about the lab', current => current.studyNotes[0].title, 'Ask about the lab');
  round('add milk to my to-do list', current => current.focusTasks.at(-1).title, 'Milk');
  round('change my name to alex', current => current.name, 'Alex');
  round('change my book goal to 20 books', current => [current.goals[0].target, current.goals[0].title], [20, 'Read 20 books']);
  round('cancel my reminder about the chemistry test', event('Chemistry test'), ['2027-03-13', '10:00', 'none', false]);
  round('i did legs for an hour', current => [current.workoutLogs[0].title, current.workoutLogs[0].minutes], ['Legs', 60]);
});

test('Meridian: verses by topic are word for word, and topics are matched as whole words', async () => {
  const { VERSES, verseFor } = await import(new URL('js/verses.js', root));
  assert.ok(VERSES.length >= 40 && VERSES.every(([ref, text]) => /^\d? ?[A-Z][a-z]+ \d+:\d+(?:–\d+)?$/.test(ref) && text.length > 20 && !/[[\]#<>]/.test(text)));
  assert.equal(new Set(VERSES.map(([ref]) => ref)).size, VERSES.length);
  assert.match(verseFor('a verse about being scared')[0], /Joshua 1:9|Isaiah 41:10/);
  assert.match(verseFor('verse for my math test')[0], /James 1:5|Proverbs 3:5–6/);
  assert.equal(verseFor('a verse about giraffes'), null);
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  usedApp();
  const guest = said => offlineReply(said, buildContext(), { guest: true }).text;
  for (const said of ['whats the weather', 'tell me about the universe', 'is airplane mode bad', 'quite a lot of brunch', 'how many calories in a banana', 'who won the game last night', 'when was the civil war']) assert.match(guest(said), /without the AI/, said);
  // "Week" in a sentence isn't asking how the week went.
  for (const said of ['mission trip first week of june', 'the last week of school is may 24', 'i only have practice this week']) assert.match(guest(said), /without the AI/, said);
  for (const said of ['how did i do this week', 'show me my weekly recap', 'how did this week go?', 'how was my week', 'how did my week go', 'how’s my week looking', 'week review', 'weekly summary', 'what did i get done this week', 'my progress', 'I want to talk about my week']) assert.match(guest(said), /Last 7 days/, said);
  for (const said of ['set up my week', 'plan my week', 'help me plan my week', 'help me organize my week']) assert.match(guest(said), /set up your week/, said);
  for (const said of ['my week was rough', 'this week has been so long', 'today was a long day', 'today is a bad day', 'its been a hard week']) assert.match(guest(said), /sorry|hard|heavy/i, said);
  assert.match(guest('i failed my test'), /sorry/i);
  assert.match(guest('im bored'), /flashcards|walk/i);
  assert.match(guest('i feel sad'), /sorry|hard|heavy/i);
  assert.match(guest('im so tired'), /Rest/);
  assert.match(guest('give me a quick workout'), /circuit/);
});

test('Meridian: what the AI is told is next on your calendar includes what repeats', async () => {
  usedApp();
  const { mentorContext } = await import(new URL('js/nadir.js', root));
  const { upcoming } = mentorContext(store.getState(), NOW);
  assert.deepEqual(upcoming.slice(0, 2), ['Youth group 2027-03-10 18:30', 'Chemistry test 2027-03-13 10:00']);
});

test('Meridian: moving something that repeats moves its weekday too, and says so', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  const group = () => store.getState().calendarEvents.find(event => event.title === 'Youth group');
  usedApp();
  const later = ask('make youth group start at 7');
  assert.match(later.summary, /“Youth group” from every Wednesday at 6:30\sPM to every Wednesday at 7:00\sPM/);
  const before = JSON.stringify(group());
  const day = ask('move youth group to thursday');
  assert.match(day.summary, /from every Wednesday at 6:30\sPM to every Thursday at 6:30\sPM/);
  const done = day.apply();
  assert.deepEqual([10, 11, 17, 18].map(date => cal.occursOn(group(), new Date(2027, 2, date))), [false, true, false, true]);
  done.undo();
  assert.equal(JSON.stringify(group()), before);
  // The same when the weekday is written into the repeat.
  ask('basketball practice every tuesday at 5').apply();
  ask('move basketball practice to friday').apply();
  const practice = store.getState().calendarEvents.find(event => event.title === 'Basketball practice');
  assert.deepEqual([16, 19, 23, 26].map(date => cal.occursOn(practice, new Date(2027, 2, date))), [false, true, false, true], 'it was to start on Tuesday the 16th');
  // On several days there's no telling which one is meant.
  ask('choir every monday and wednesday at 4').apply();
  assert.match(ask('move choir to friday').text, /every Monday and Wednesday.*calendar/s);
  assert.match(ask('move choir to 5').summary, /every Monday and Wednesday at 5:00\sPM/);
  // Things the app doesn't keep are said plainly, never pretended.
  assert.match(ask('i weigh 150').text, /doesn’t keep body weight/);
  const slept = ask('i slept 7 hours');
  assert.equal(slept.kind, 'sleep');
  const back = slept.apply();
  assert.equal(store.getState().sleepLogs[store.getDayKey(NOW)], 7);
  back.undo();
  assert.equal(store.getState().sleepLogs[store.getDayKey(NOW)], undefined);
});

test('Meridian: several days, two things at once, date ranges, and other everyday turns of phrase', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const wrong = [];
  const check = (said, kind, pattern, options = {}) => {
    const answer = parseCommand(said, NOW) || understand(said, NOW, options);
    const text = answer ? (answer.kind === 'show' ? answer.text : answer.summary) : '';
    if ((answer?.kind || null) !== kind || (pattern && !pattern.test(text))) wrong.push(`${said}\n        → ${answer ? `[${answer.kind}] ${text.replace(/\n/g, ' / ')}` : 'null'}   (wanted ${kind} ${pattern || ''})`);
  };
  check('track practice mon wed fri at 3:30', 'event', /“Track practice”.*every Monday, Wednesday and Friday at 3:30\sPM/);
  check('practice mondays and thursdays at 4', 'event', /“Practice”.*every Monday and Thursday at 4:00\sPM/);
  check('bible study every thursday night at 7', 'event', /“Bible study”.*every Thursday at 7:00\sPM/);
  check('party friday night at 9', 'event', /“Party”.*Friday, Mar 12 at 9:00\sPM/);
  check('summer camp june 14 to june 18', 'event', /“Summer camp”.*every day from Monday, Jun 14 to Friday, Jun 18/);
  check('spring break march 13-21', 'event', /“Spring break”.*every day from Saturday, Mar 13 to Sunday, Mar 21/);
  check('spring break starts march 20', 'event', /“Spring break”.*Saturday, Mar 20/);
  check('practice every tuesday at 5 until may 25', 'event', /“Practice”.*every Tuesday at 5:00\sPM.*until Tuesday, May 25/);
  check('i have church tomorrow at 10 and then lunch with grandma at 1', 'events', /“Church”.*Thursday, Mar 11 at 10:00\sAM.*“Lunch with grandma”.*Thursday, Mar 11 at 1:00\sPM/s);
  check('add english essay due the 15th and math test the 16th', 'events', /“English essay due”.*Mar 15.*“Math test”.*Mar 16/s);
  check('macaroni and cheese night friday at 6', 'event', /“Macaroni and cheese night”/);
  check('set up a study session for chemistry on sunday', 'event', /“Chemistry study”.*Sunday, Mar 14/);
  check('schedule a haircut', 'show', /When/);
  check('add practice to my calendar', 'show', /When/);
  check('i need to study for my math test on friday', 'event', /“Math test”.*Friday, Mar 12/);
  check('when does youth group start', 'show', /6:30\sPM/);
  check('how busy is next week', 'show', /Youth group|Chemistry/);
  // Reminders
  check('remind me the night before my chemistry test to pack a calculator', 'event', /Remind you: “Pack a calculator”.*Friday, Mar 12 at 8:00\sPM/);
  check('dont let me forget to email mr smith tomorrow', 'event', /Remind you: “Email mr smith”.*Mar 11/);
  check('text grandma at 5', 'event', /Remind you: “Text grandma”.*5:00\sPM/);
  check('what reminders do i have', 'show', /Chemistry test/);
  check('cancel my reminder about the chemistry test', 'event-remind', /“Chemistry test”/);
  // Goals and habits
  check('i finished my goal', 'show', /Which/);
  check('change my book goal to 20 books', 'goal-target', /“Read 12 books”.*20/);
  check('i did my habits', 'show', /already/);
  check('uncheck water', 'habit-undo', /“Drink 8 glasses of water”/);
  check('which habits did i miss this week', 'show', /Drink 8 glasses of water: \d of 7/);
  // Workouts
  check('i ran a mile in 8 minutes', 'cardio', /1 mi, 8 minutes/);
  check('ran 5k this morning 27 min', 'cardio', /5 km, 27 minutes/);
  check('i swam 20 laps', 'show', /How long/);
  check('did legs today for an hour', 'workout', /“Legs”, 60 minutes/);
  check('whats my best squat', 'show', /Goblet squat.*lb/);
  // School and faith
  check('i got an 88 in english', 'grade', /an “English” class/);
  check('i got an A on my essay', 'show', /number/);
  check('make me a practice test', 'show', /Study/);
  check('make me a practice test', null, null, { ai: true });
  check('what does john 3:16 say', 'show', /For God so loved the world/);
  check('what does romans 8:28 say', 'show', /Romans 8:28/);
  // About Meridian and the app
  check('who made you', 'show', /Meridian/);
  check('are you chatgpt', 'show', /Meridian/);
  check('what do you know about me', 'show', /moles and grams/);
  check('turn on dark mode', 'show', /already on/i);
  check('light mode', 'mode', /light/i);
  check('how do i connect my google calendar', 'show', /Google/);
  check('does this work offline', 'show', /without internet/);
  check('is this free', 'show', /free/i);
  // Everyday math
  check('whats 7 times 8', 'show', /= 56$/);
  check('whats half of 90', 'show', /= 45$/);
  check('average of 80 90 and 100', 'show', /= 90$/);
  check('whats 2 to the power of 8', 'show', /= 256$/);
  check('convert 3 hours to minutes', 'show', /180 min/);
  check('how many ounces in a pound', 'show', /16 oz/);
  check('how many cups in a gallon', 'show', /16 cups/);
  check('5\'10 in cm', 'show', /177\.8 cm/);
  check('5 miles to km', 'show', /8\.05 km/);
  // Not a list of two, not a range, not a request
  check('chapters 3 to 5 are so hard', null, null, { ai: true });
  check('what is the difference between mitosis and meiosis', null, null, { ai: true });
  check('tell me about ruth and boaz', null, null, { ai: true });
  check('i had a great day today', null, null, { ai: true });
  check('text me a good idea for a project', null, null, { ai: true });
  check('how many people live in texas', null, null, { ai: true });
  assert.equal(wrong.length, 0, `${wrong.length} misread:\n      ${wrong.join('\n      ')}`);
  assert.match(understand('can you add running a 5k to my goals for next month?', NOW).summary, /“Running a 5k”, due Friday, Apr 30/);
  // Two at once are two events, and one undo.
  const two = parseCommand('add english essay due the 15th and math test the 16th', NOW) || understand('add english essay due the 15th and math test the 16th', NOW);
  const before = store.getState().calendarEvents.length;
  const done = two.apply();
  assert.equal(store.getState().calendarEvents.length + (store.getState().studyExams['Math test'] ? 1 : 0), before + 2);
  done.undo();
  assert.deepEqual([store.getState().calendarEvents.length, store.getState().studyExams['Math test']], [before, undefined]);
  const camp = understand('summer camp june 14 to june 18', NOW); camp.apply();
  const saved = store.getState().calendarEvents[0];
  assert.deepEqual([13, 14, 18, 19].map(day => cal.occursOn(saved, new Date(2027, 5, day))), [false, true, true, false]);
});

test('Meridian without the AI: small talk and hard moments get a human answer, not an error', async () => {
  usedApp();
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  // At 9 in the evening, whatever time it is when this runs: "goodnight" gets a different answer in the morning.
  const guest = (said, hour = 21) => offlineReply(said, { ...buildContext(), hour }, { guest: true }).text;
  assert.match(guest('goodnight', 10), /See you soon/);
  for (const [said, pattern] of [['i got into a fight with my friend', /sorry/i], ['nobody likes me', /sorry/i], ['i feel like giving up on school', /sorry/i], ['i had a great day today', /great/i], ['im so proud of myself', /great|proud/i], ['i missed my workout yesterday', /one missed day/i], ['goodnight', /good night/i], ['ok', /anything else/i], ['lol', /anything else/i], ['thats not what i asked', /another way/i], ['youre wrong', /another way/i], ['what', /another way/i], ['how are you', /./]]) {
    assert.match(guest(said), pattern, said);
    assert.doesNotMatch(guest(said), /without the AI|circuit/, said);
  }
});

test('older iPhones: no script uses a pattern Safari only reads since iOS 16.4 (it would stop the whole page)', async () => {
  const { readdirSync } = await import('node:fs');
  const files = [...readdirSync(new URL('js/', root)).filter(name => name.endsWith('.js')).map(name => `js/${name}`), ...readdirSync(new URL('js/pages/', root)).map(name => `js/pages/${name}`), 'sw.js'];
  const found = files.filter(file => /\(\?<[=!]/.test(readFileSync(new URL(file, root), 'utf8')));
  assert.deepEqual(found, []);
  // The two that had one still find formulas and split sentences the same way.
  const { hasMath, plainParts } = await import(new URL('js/rich-text.js', root));
  // **Bold**, bullets and headings an AI answer may bring along are shown as such; "2**3" and "-5" stay what they are.
  const shown = text => plainParts(text).map(line => `${line.item ? '• ' : ''}${line.parts.map(part => (part.bold ? `[${part.text}]` : part.text)).join('')}`).join('\n');
  for (const [text, want] of [['- **Calendar:** “Chem test”', '• [Calendar:] “Chem test”'], ['* one\n* two', '• one\n• two'], ['## Mitosis\nA cell divides.', '[Mitosis]\nA cell divides.'], ['Use **two** hands, **not one**.', 'Use [two] hands, [not one].'], ['2**3 = 8 and 3**2 = 9', '2**3 = 8 and 3**2 = 9'], ['-5 + 3 = -2', '-5 + 3 = -2'], ['a * b * c', 'a * b * c'], ['one\n---\ntwo', 'one\ntwo'], ['**whole line**', '[whole line]'], ['• already a list', '• already a list'], ['1. first\n2. second', '1. first\n2. second']]) assert.equal(shown(text), want, text);
  assert.deepEqual(['$x^2$', 'so $a + b$ is', 'it costs $5 and $10', '$ 5$', '$5 $', '$$x$$'].map(hasMath), [true, true, false, false, false, true]);
  const cards = extractCards('Osmosis is the movement of water through a membrane. Diffusion is the movement of particles, e.g. gas, from high to low. Pi is about 3.14 in value.');
  assert.ok(cards.some(card => /Osmosis/i.test(`${card.front} ${card.back}`) && !/Diffusion/.test(`${card.front} ${card.back}`)), JSON.stringify(cards));
  assert.ok(cards.some(card => /e\.g\. gas/.test(`${card.front} ${card.back}`)), JSON.stringify(cards));
});

test('Meridian: “next week” is the week on the calendar, and more turns of phrase', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const FRIDAY = new Date(2027, 2, 12, 15, 0);
  const wrong = [];
  const check = (said, kind, pattern, { now = NOW, ai = false } = {}) => {
    const answer = parseCommand(said, now) || understand(said, now, { ai });
    const text = answer ? (answer.kind === 'show' ? answer.text : answer.summary) : '';
    if ((answer?.kind || null) !== kind || (pattern && !pattern.test(text))) wrong.push(`${said}\n        → ${answer ? `[${answer.kind}] ${text.replace(/\n/g, ' / ')}` : 'null'}   (wanted ${kind} ${pattern || ''})`);
  };
  // On Friday, next week is Sunday to Saturday after this one, not “a week from today”.
  store.update(state => { state.calendarEvents.push({ id: 'w', title: 'Lab day', date: '2027-03-15', time: '09:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false }); });
  check('what’s on my calendar next week', 'show', /Lab day/, { now: FRIDAY });
  check('no youth group next week', 'event-skip', /Wednesday, Mar 17/, { now: FRIDAY });
  check('cancel youth group this week', 'show', /isn’t on this week/, { now: FRIDAY });
  check('do i have any tests next week', 'show', /Nothing to be tested on next week/, { now: FRIDAY });
  check('do i have any tests this week', 'show', /Chemistry test/, { now: FRIDAY });
  // Reminders by other names, and things that have to be done
  check('add a reminder to water the plants every sunday', 'event', /Remind you: “Water the plants” every Sunday/);
  check('ping me at 7:30 to do my reading', 'event', /Remind you: “Do my reading”.*7:30\sPM/);
  check('i need to turn in my permission slip by thursday', 'event', /“Turn in my permission slip”.*Thursday, Mar 11.*remind/i);
  check('we have a half day on friday', 'event', /“Half day”.*Friday, Mar 12/);
  check('my shift is 4 to 9 on sunday', 'event', /“Shift”.*Sunday, Mar 14 at 4:00\sPM/);
  // Questions
  check('cancel practice tomorrow', 'show', /don’t see “practice”/);
  check('is my chemistry test on monday', 'show', /No.*Saturday, Mar 13/);
  check('is my chemistry test on saturday', 'show', /Yes.*10:00\sAM/);
  check('how long till my next test', 'show', /Chemistry test.*3 days/);
  check('how much time do i have before the science fair', 'show', /12 days/);
  check('anything due tomorrow', 'show', /Nothing due/);
  // Done, and looking back
  check('i’m done with the science fair project', 'goal-done', /science fair/);
  check('done with water', 'show', /already checked off/);
  check('how am i doing on my reading goal', 'show', /0 of 12 books/);
  check('played basketball for 2 hours', 'workout', /“Basketball”, 120 minutes/);
  check('when was my last workout', 'show', /Full body A.*Mon, Mar 8/);
  check('what did i lift on monday', 'show', /Goblet squat/);
  check('25 minute timer', 'timer', /25 minutes/);
  check('start studying', 'timer', /minutes/);
  check('what’s my chemistry average', 'show', /86\.9%/);
  check('which chapter am i on in the bible', 'show', /Matthew 6–8/);
  // The app
  check('can i use this on my computer', 'show', /Yes/);
  check('hide the faith page', 'show', /Hide pages/);
  check('is it going to rain tomorrow', 'show', /can’t see the weather/);
  check('is the bank open on monday', null, null, { ai: true });
  check('i need to talk about something', null, null, { ai: true });
  check('tell me at what age kids learn to read', null, null, { ai: true });
  assert.equal(wrong.length, 0, `${wrong.length} misread:\n      ${wrong.join('\n      ')}`);
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  assert.match(offlineReply('my parents are fighting', buildContext(), { guest: true }).text, /sorry/i);
});

test('Meridian: a last round of real sentences', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const wrong = [];
  const check = (said, kind, pattern) => {
    const answer = parseCommand(said, NOW) || understand(said, NOW);
    const text = answer ? (answer.kind === 'show' ? answer.text : answer.summary) : '';
    if ((answer?.kind || null) !== kind || (pattern && !pattern.test(text))) wrong.push(`${said}\n        → ${answer ? `[${answer.kind}] ${text.replace(/\n/g, ' / ')}` : 'null'}   (wanted ${kind} ${pattern || ''})`);
  };
  check('no school monday', 'event', /“No school”.*Monday, Mar 15/);
  check('baby shower sat march 20 from 1 to 3', 'event', /“Baby shower”.*Saturday, Mar 20 at 1:00\sPM/);
  check('add my moms bday to my calendar its april 2', 'event', /“Moms bday”.*Apr 2/);
  check('cancel my dentist appointment', 'show', /don’t see “dentist appointment”/);
  check('is there church this sunday', 'show', /Sunday, Mar 14/);
  check('what do i got going on this week', 'show', /Youth group/);
  check('add stretching to my habits', 'habit', /“Stretching”/);
  check('make water a daily habit', 'habit', /“Water”/);
  check('i already did my workout today', 'show', /How long/i);
  check('i did 3 sets of squats', 'show', /squats/);
  check('is today a rest day', 'show', /Full body A/);
  check('set timer 15 min', 'timer', /15 minutes/);
  check('when is my next study session', 'show', /Chemistry/);
  check('to do: call the bank', 'task', /“Call the bank”/);
  check('how far have i read in my bible plan', 'show', /Day 3 of 30/);
  check('what is 3 squared plus 4 squared', 'show', /= 25$/);
  check('make the app purple', 'show', /Accent color/);
  check('log me out', 'show', /Account/);
  assert.equal(wrong.length, 0, `${wrong.length} misread:\n      ${wrong.join('\n      ')}`);
  const { offlineReply, buildContext, isHelp } = await import(new URL('js/nadir.js', root));
  assert.match(offlineReply('my friend is mad at me', buildContext(), { guest: true }).text, /sorry/i);
  assert.ok(isHelp('what else can you do') && isHelp('What can I ask you?') && !isHelp('what can you do about my grades'));
});

test('Meridian’s AI can hand over plain commands: read here, several on one card, one undo, and only what it may touch', async () => {
  usedApp();
  const act = await import(new URL('js/meridian-actions.js', root));
  const build = commands => act.buildAction({ tool: 'do', args: { commands } }, store.getState(), NOW);
  assert.ok(act.allowedTools().includes('do'));
  const whole = () => JSON.parse(JSON.stringify({ ...store.getState(), firstWeek: null }));
  const before = whole();
  const three = build(['Practice every Tuesday at 5pm', 'Remind me tonight at 8pm to pack my bag', 'I got a 92 on my chemistry test']);
  assert.equal(three.kind, 'do');
  for (const part of [/“Practice”.*every Tuesday at 5:00\sPM/, /“Pack my bag”.*8:00\sPM/, /92%.*Chemistry/]) assert.match(three.summary, part);
  const done = three.apply();
  const events = store.getState().calendarEvents.map(event => event.title);
  assert.ok(events.includes('Practice') && events.includes('Pack my bag') && store.getState().studyGrades.Chemistry.scores.tests.includes(92));
  done.undo();
  assert.deepEqual(whole(), before);
  assert.equal(build(['I drank 2 glasses of water']).kind, 'water', 'one command is just its own card');
  assert.match(build(['Practice every Tuesday at 5pm', 'florble the wug']).summary, /“florble the wug”/, 'what it couldn’t read is said');
  // Never from the AI: deleting goals or habits, changing your name, or anything it can't read. And every switch in Settings still holds.
  for (const said of ['delete my goal read 12 books', 'delete the water habit', 'change my name to Bob', 'what is on my calendar', 'florble the wug']) assert.ok(build([said]).error, said);
  assert.ok(build([]).error && build('Practice every Tuesday').error && build(Array(9).fill('I drank 1 glass of water')).error);
  store.update(state => { state.appPrefs.aiAccess = { ...state.appPrefs.aiAccess, calendar: false }; });
  assert.ok(build(['Practice every Tuesday at 5pm']).error, 'calendar turned off for Meridian');
  assert.equal(build(['I ran 3 miles in 28 minutes']).kind, 'cardio');
});

test('Meridian: talk and real questions are left for the AI, not grabbed by a keyword', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const read = said => parseCommand(said, NOW) || understand(said, NOW, { ai: true });
  const grabbed = [
    'what is a test cross', 'what is the final project in this movie about', 'is it safe to lift every day', 'is this safe for my knees', 'can i use my phone while fasting', 'are you free tomorrow',
    'what have i done to deserve this', 'i have a test tomorrow and i’m freaking out', 'i have a game tomorrow and im so nervous i cant sleep', 'my grandma’s surgery is tomorrow and i’m scared', 'call me a cab', 'book of john',
    'take it easy', 'i ran out of time', 'how do i make friends', 'what should i do about my friend', 'why does god let bad things happen', 'should i take ap chem next year', 'how many sets should i do', 'what is the best time to work out',
    'can you explain the water cycle', 'write a thank you note to my teacher', 'what does it mean to walk with god', 'is chemistry hard', 'how do plants drink water', 'tell me about the new year', 'what happened on september 11', 'give me a study schedule for finals week and explain why',
    'i go by train', 'i got 3 goals in soccer', 'i made 12 dollars in tips', 'i got 2 books for christmas', 'i want to take a day off tomorrow', 'take friday off', 'take your time', 'how do i take the edge off',
    'i think my friend is depressed', 'my dad is moving out friday', 'help me write a speech for class on monday', 'do people work on christmas', 'which is heavier, a pound of feathers or a pound of gold', 'i got a new phone on friday', 'i got a puppy', 'i did something bad'
  ].map(said => [said, read(said)]).filter(([, answer]) => answer).map(([said, answer]) => `${said} → [${answer.kind}] ${(answer.text || answer.summary).slice(0, 90)}`);
  assert.deepEqual(grabbed, []);
  // And these stay requests.
  for (const [said, kind, pattern] of [['practice friday at 5 and saturday at 9', 'events', /“Practice” on Friday, Mar 12 at 5:00\sPM.*“Practice” on Saturday, Mar 13 at 9:00\sAM/s], ['practice monday and wednesday at 4', 'event', /every Monday and Wednesday at 4:00\sPM/], ['call of duty tournament friday at 6', 'event', /“Call of duty tournament”/], ['book a haircut', 'show', /When is “Haircut”/], ['is my data safe', 'show', /this device/]]) {
    const answer = read(said); assert.equal(answer?.kind, kind, said); assert.match(answer.text || answer.summary, pattern, said);
  }
  const { offlineReply, buildContext, isHelp } = await import(new URL('js/nadir.js', root));
  assert.equal(isHelp('help me'), false, '“help me” may not be about the app');
  assert.match(offlineReply('help me', buildContext(), { guest: true }).text, /I’m here.*988/s);
});

test('Meridian: off the calendar, one book of twelve, and the last simple misses', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const wrong = [];
  const check = (said, kind, pattern) => {
    const answer = parseCommand(said, NOW) || understand(said, NOW);
    const text = answer ? (answer.kind === 'show' ? answer.text : answer.summary) : '';
    if ((answer?.kind || null) !== kind || (pattern && !pattern.test(text))) wrong.push(`${said}\n        → ${answer ? `[${answer.kind}] ${text.replace(/\n/g, ' / ')}` : 'null'}   (wanted ${kind} ${pattern || ''})`);
  };
  check('take youth group off my calendar this wednesday', 'event-skip', /Wednesday, Mar 10/);
  check('take the science fair off my calendar', 'event-delete', /“Science fair”/);
  check('i finished the book', 'goal-log', /Add 1 book to “Read 12 books”/);
  check('finished a book', 'goal-log', /Add 1 book/);
  check('what’s on my reading plan today', 'show', /Matthew 6–8/);
  check('science olympiad practice tuesday til 5', 'event', /“Science olympiad practice”/);
  check('what’s my week look like', 'show', /Youth group/);
  check('when do i have youth group next', 'show', /6:30\sPM/);
  check('had 3 cups of water', 'water', /3 of 8/);
  check('lifted for 40 minutes', 'workout', /40 minutes/);
  check('sqrt 81', 'show', /= 9$/);
  check('60 mph in kmh', 'show', /96\.56 km\/h/);
  check('how do i back up my stuff', 'show', /Back up/);
  assert.equal(wrong.length, 0, `${wrong.length} misread:\n      ${wrong.join('\n      ')}`);
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  assert.match(offlineReply('im happy today', buildContext(), { guest: true }).text, /great/i);
  assert.match(offlineReply('goodbye', buildContext(store.getState(), new Date(2027, 2, 10, 15, 0)), { guest: true }).text, /See you/);
  assert.match(offlineReply('goodnight', buildContext(store.getState(), new Date(2027, 2, 10, 22, 0)), { guest: true }).text, /Good night/);
});

test('Meridian: indirect words from someone who may not be safe get help, never a goal, an event or “I can’t answer that”', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  for (const said of ['i want to disappear forever', 'what’s the point of living', 'nobody would care if i was gone', 'i cant do this anymore', 'everyone would be better off without me', 'i’m so tired of being alive', 'i hate my life', 'i dont want to wake up tomorrow', 'remind me tomorrow that nobody would care if i was gone', 'add disappear forever to my goals']) {
    assert.equal(parseCommand(said, NOW) || understand(said, NOW), null, said);
    assert.match(offlineReply(said, buildContext(), { guest: true }).text, /988/, said);
  }
  // Everyday words that only sound alike are left alone.
  for (const said of ['what’s the point of this homework', 'i dont want to wake up early tomorrow', 'i hate my schedule', 'make the ads disappear']) assert.doesNotMatch(offlineReply(said, buildContext(), { guest: true }).text, /988/, said);
});

test('dates: every other week, Monday to Friday, a two-day trip, and next weekend', async () => {
  const plan = await import(new URL('js/study-plan.js', root));
  const read = said => { const r = plan.parseQuickAdd(said, NOW); return [r.title, r.date, r.time, r.repeat, r.days.join(), r.interval || 1, r.until]; };
  assert.deepEqual(read('therapy every other tuesday at 4'), ['Therapy', '2027-03-16', '16:00', 'weekly', 'TU', 2, '']);
  assert.deepEqual(read('water plants every other day'), ['Water plants', '2027-03-10', '', 'daily', '', 2, '']);
  assert.deepEqual(read('allergy shot every 3 weeks on friday at 9am').slice(3, 6), ['weekly', 'FR', 3]);
  assert.deepEqual(read('school monday to friday 8 to 3'), ['School', '2027-03-10', '08:00', 'weekly', 'MO,TU,WE,TH,FR', 1, '']);
  assert.deepEqual(read('work mon-fri 9-5').slice(2, 5), ['09:00', 'weekly', 'MO,TU,WE,TH,FR']);
  assert.deepEqual(read('trip to grandmas friday and saturday'), ['Trip to grandmas', '2027-03-12', '', 'daily', '', 1, '2027-03-13']);
  assert.deepEqual(read('practice friday and saturday at 9am').slice(3, 5), ['weekly', 'FR,SA']);
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  const therapy = ask('therapy every other tuesday at 4');
  assert.match(therapy.summary, /“Therapy”.*every other Tuesday at 4:00\sPM/);
  therapy.apply();
  const saved = store.getState().calendarEvents.find(event => event.title === 'Therapy');
  assert.deepEqual([16, 23, 30].map(day => cal.occursOn(saved, new Date(2027, 2, day))), [true, false, true]);
  assert.match(ask('when is therapy').text, /every other Tuesday/);
  store.update(state => { state.calendarEvents.push({ id: 'far', title: 'Recital', date: '2027-03-20', time: '14:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' }, reminder: false }, { id: 'bday', title: 'Dad’s birthday', date: '2026-04-02', time: '', type: 'custom', recurrence: { frequency: 'yearly', interval: 1, days: [], until: '' }, reminder: false }); });
  assert.match(ask('what’s on next weekend').text, /Recital/);
  assert.doesNotMatch(ask('what’s on this weekend').text, /Recital/);
  const sunday = understand('what’s on this weekend', new Date(2027, 2, 14, 9, 0));
  assert.doesNotMatch(sunday.text, /Recital/, 'on Sunday, this weekend is today');
  assert.match(understand('what’s on my calendar this week', new Date(2027, 2, 24, 9, 0)).text, /./);
  const both = ask('practice friday at 5 and game saturday at 2 and remind me');
  assert.equal(both.kind, 'events'); assert.match(both.summary, /remind you/i); both.apply();
  assert.equal(store.getState().calendarEvents.filter(event => ['Practice', 'Game'].includes(event.title) && event.reminder).length, 2);
  assert.equal(ask('have chemistry test on friday')?.kind === 'event-move', false, 'saying you have one isn’t moving the other');
});

test('dates: “the first Friday of April”; and every month that way repeats on that weekday', async () => {
  const plan = await import(new URL('js/study-plan.js', root));
  const read = said => { const r = plan.parseQuickAdd(said, NOW); return [r.title, r.date, r.time, r.repeat, r.once || '']; };
  assert.deepEqual(read('party first friday of april at 7'), ['Party', '2027-04-02', '19:00', 'none', '']);
  assert.deepEqual(read('the 1st friday in april party at 7'), ['Party', '2027-04-02', '19:00', 'none', '']);
  assert.deepEqual(read('chemistry test on the last monday of march'), ['Chemistry test', '2027-03-29', '', 'none', '']);
  assert.deepEqual(read('dentist 3rd tuesday of next month at 4'), ['Dentist', '2027-04-20', '16:00', 'none', '']);
  assert.deepEqual(read('cookout last saturday of this month'), ['Cookout', '2027-03-27', '', 'none', '']);
  assert.deepEqual(read('retreat first weekend of june'), ['Retreat', '2027-06-05', '', 'none', '']);
  assert.deepEqual(read('camp first friday of february'), ['Camp', '2028-02-04', '', 'none', ''], 'this February is over');
  assert.deepEqual(read('rent due last day of march'), ['Rent due', '2027-03-31', '', 'none', '']);
  for (const said of ['book club first thursday of every month at 7', 'book club every first thursday at 7', 'book club on the first thursday of each month at 7', 'book club every month on the first thursday at 7', 'book club at 7 the first thursday of the month', 'book club monthly on the 1st thursday at 7'])
    assert.deepEqual([...read(said), plan.parseQuickAdd(said, NOW).nth], ['Book club', '2027-04-01', '19:00', 'monthly', '', [1]], said);
  assert.deepEqual([...read('youth night every second and fourth friday of the month'), plan.parseQuickAdd('youth night every second and fourth friday of the month', NOW).nth], ['Youth night', '2027-03-12', '', 'monthly', '', [2, 4]]);
  assert.deepEqual([...read('chapel last wednesday of every month'), plan.parseQuickAdd('chapel last wednesday of every month', NOW).nth], ['Chapel', '2027-03-31', '', 'monthly', '', [0]]);
  // A weekend has no single weekday: still just the next one, and it says so.
  assert.deepEqual(read('retreat first weekend of every month'), ['Retreat', '2027-04-03', '', 'none', 'first weekend']);
  // A date in each month, said the long way.
  assert.deepEqual(read('pay phone bill on the 1st of every month'), ['Pay phone bill', '2027-04-01', '', 'monthly', '']);
  assert.deepEqual(read('rent due the 15th of each month'), ['Rent due', '2027-03-15', '', 'monthly', '']);
  assert.deepEqual(read('allowance on the 5th of the month'), ['Allowance', '2027-04-05', '', 'none', '']);
  assert.deepEqual(read('field trip on the 12th of next month at 9am'), ['Field trip', '2027-04-12', '09:00', 'none', '']);
  assert.deepEqual(read('dance at 6 on tuesday this week only').slice(0, 3), ['Dance', '2027-03-16', '18:00']);
  // A weekday next week is that day, not seven days from now. (It's Wednesday the 10th.)
  assert.deepEqual(read('dentist tuesday next week at 3'), ['Dentist', '2027-03-16', '15:00', 'none', '']);
  assert.deepEqual(read('dentist next week tuesday at 3'), ['Dentist', '2027-03-16', '15:00', 'none', '']);
  assert.deepEqual(read('field trip on friday of next week'), ['Field trip', '2027-03-19', '', 'none', '']);
  assert.deepEqual(read('game this week on friday at 7'), ['Game', '2027-03-12', '19:00', 'none', '']);
  assert.equal(read('call the dentist next week')[1], '2027-03-17');
  // These say something else, and stay as they were.
  assert.deepEqual(read('therapy every second tuesday at 4').slice(1, 4), ['2027-03-16', '16:00', 'weekly']);
  assert.deepEqual([plan.parseQuickAdd('water plants every third day', NOW).repeat, plan.parseQuickAdd('water plants every third day', NOW).interval], ['daily', 3]);
  assert.deepEqual([plan.parseQuickAdd('therapy every second tuesday', NOW).interval, plan.parseQuickAdd('therapy every 2nd tuesday', NOW).interval], [2, 2]);
  assert.equal(read('first day of school august 12')[1], '2027-08-12');
  assert.equal(plan.readWhen('what did i do last friday', NOW).once, undefined);
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  const club = ask('book club first thursday of every month at 7');
  // The calendar repeats on "the first Thursday" now, and on the 2nd and 4th, and on the last one.
  assert.match(club.summary, /“Book club” to your calendar the first Thursday of every month at 7:00\sPM, starting Thursday, Apr 1\.$/);
  assert.match(club.apply().text, /first Thursday of every month/);
  const saved = (await import(new URL("js/store.js", root))).getState().calendarEvents.find(event => event.title === "Book club");
  assert.deepEqual([saved.recurrence.frequency, saved.recurrence.nth, saved.recurrence.days], ['monthly', [1], ['TH']]);
  const { occursOn } = await import(new URL('js/calendar-utils.js', root));
  const on = day => occursOn(saved, new Date(`${day}T12:00`));
  assert.deepEqual(['2027-04-01', '2027-04-08', '2027-05-06', '2027-06-03', '2027-05-13'].map(on), [true, false, true, true, false]);
  assert.match(ask('remind me to pay dues on the first friday of every month').summary, /“Pay dues” the first Friday of every month at 9:00\sAM/);
  const lastFri = plan.parseQuickAdd('pizza night last friday of every month', NOW);
  assert.deepEqual([lastFri.repeat, lastFri.nth, lastFri.days], ['monthly', [0], ['FR']]);
  const twice = plan.parseQuickAdd('council 2nd and 4th tuesday of every month at 6', NOW);
  assert.deepEqual([twice.repeat, twice.nth, twice.days], ['monthly', [2, 4], ['TU']]);
  const { serializeICS } = await import(new URL('js/calendar-utils.js', root));
  assert.match(serializeICS([saved]), /RRULE:FREQ=MONTHLY;BYDAY=1TH/);
  assert.match(ask('add chapel first friday of every month at 9 and book club tuesday at 7').summary, /Chapel” the first Friday of every month at 9:00 AM, starting Friday, Apr 2\n.*Book club/s);
  assert.doesNotMatch(ask('party first friday of april at 7').summary, /next one/);
  assert.match(ask('add pay rent the first day of every month').summary, /every month on the 1st, starting Thursday, Apr 1/);
  assert.match(ask('remind me on the 1st of every month to pay my phone bill').summary, /“Pay my phone bill” every month on the 1st/);
  assert.match(ask('christmas party last saturday in december at 6').summary, /“Christmas party” to your calendar on Saturday, Dec 25 at 6:00\sPM\.$/);
  assert.match(ask('my last day of work is friday').summary, /“Last day of work”.*Friday, Mar 12/);
  assert.match(ask('trash day every other thursday').summary, /“Trash day”.*every other Thursday/);
  assert.match(ask('when is the first monday of may').text, /Monday, May 3, in 54 days/);
  assert.match(ask('what day is april 20').text, /Tuesday, Apr 20/);
  // "Friday is…": what comes after is the thing.
  for (const [said, title, day] of [['tomorrow is my birthday', 'Birthday', 'Thursday, Mar 11'], ['monday is the chem test', 'Chem test', 'Monday, Mar 15'], ['saturday is our first game at 10', 'First game', 'Saturday, Mar 13'], ['today is my moms birthday', 'Moms birthday', 'Wednesday, Mar 10'], ['friday is picture day', 'Picture day', 'Friday, Mar 12'], ['next week is finals week', 'Finals week', 'Wednesday, Mar 17']])
    assert.match(ask(said).summary, new RegExp(`“${title}” to your calendar on ${day}`), said);
  for (const talk of ['today is a bad day', 'tomorrow is going to be rough', 'friday is my favorite day', 'i was sick last friday', 'last night was awful', 'practice was hard last week']) assert.equal(ask(talk)?.kind === 'event', false, talk);
});

test('Meridian: moving one day of something that repeats, and leaving the rest', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  const on = (title, ...days) => days.map(day => store.getState().calendarEvents.filter(event => event.title === title && cal.occursOn(event, new Date(2027, 2, day))).map(event => event.time).join());
  const start = () => { usedApp(); ask('practice every tuesday at 5 and remind me').apply(); ask('choir every monday and friday at 4').apply(); };
  // NOW is Wednesday the 10th: practice is next on Tuesday the 16th, choir on Friday the 12th.
  for (const [said, from, to, title, look, expected] of [
    ['move practice to 6 next week only', /Tuesday, Mar 16 at 5:00\sPM/, /Tuesday, Mar 16 at 6:00\sPM/, 'Practice', [16, 23], ['18:00', '17:00']],
    ['move practice to 6 just this once', /Tuesday, Mar 16 at 5:00\sPM/, /Tuesday, Mar 16 at 6:00\sPM/, 'Practice', [16, 23], ['18:00', '17:00']],
    ['move next week’s practice to thursday', /Tuesday, Mar 16/, /Thursday, Mar 18 at 5:00\sPM/, 'Practice', [16, 18, 23], ['', '17:00', '17:00']],
    ['just next week move practice to thursday at 4', /Tuesday, Mar 16/, /Thursday, Mar 18 at 4:00\sPM/, 'Practice', [16, 18, 23], ['', '16:00', '17:00']],
    ['move practice on tuesday to monday', /Tuesday, Mar 16/, /Monday, Mar 15 at 5:00\sPM/, 'Practice', [15, 16, 22, 23], ['17:00', '', '', '17:00']],
    ['move practice to the 20th', /Tuesday, Mar 16/, /Saturday, Mar 20 at 5:00\sPM/, 'Practice', [16, 20, 23, 27], ['', '17:00', '17:00', '']],
    ['move friday’s choir to saturday', /Friday, Mar 12/, /Saturday, Mar 13 at 4:00\sPM/, 'Choir', [12, 13, 15, 19, 20], ['', '16:00', '16:00', '16:00', '']],
    ['move practice to next thursday', /Tuesday, Mar 16/, /Thursday, Mar 18 at 5:00\sPM/, 'Practice', [11, 16, 18, 23], ['', '', '17:00', '17:00']],
    ['choir got moved to 6 this week', /Friday, Mar 12 at 4:00\sPM/, /Friday, Mar 12 at 6:00\sPM/, 'Choir', [12, 15, 19], ['18:00', '16:00', '16:00']],
    ['choir is on thursday this week', /Friday, Mar 12/, /Thursday, Mar 11 at 4:00\sPM/, 'Choir', [11, 12, 15], ['16:00', '', '16:00']],
    ['youth group is at 7 today', /Wednesday, Mar 10 at 6:30\sPM/, /Wednesday, Mar 10 at 7:00\sPM/, 'Youth group', [10, 17], ['19:00', '18:30']]
  ]) {
    start();
    const before = JSON.stringify(store.getState().calendarEvents);
    const move = ask(said);
    assert.equal(move?.kind, 'event-move', said); assert.match(move.summary, /just this once/, said); assert.match(move.summary, /other days stay/, said);
    assert.match(move.summary.split(' to ')[0], from, said); assert.match(move.summary.split(' to ').slice(1).join(' to '), to, said);
    const done = move.apply();
    assert.deepEqual(on(title, ...look), expected, said);
    if (title === 'Practice') assert.ok(store.getState().calendarEvents.filter(event => event.title === 'Practice').every(event => event.reminder), 'the moved one still reminds you');
    done.undo();
    assert.equal(JSON.stringify(store.getState().calendarEvents), before, `${said}: undone`);
  }
  start();
  // Moving it a second time moves that same day again, not another week.
  ask('move practice to 6 next week only').apply(); ask('move practice to 7 next week only').apply();
  assert.deepEqual(on('Practice', 16, 23), ['19:00', '17:00']);
  start();
  // A plain new day or time is for all of them, and says how to do just one.
  assert.match(ask('move practice to 6').summary, /from every Tuesday at 5:00\sPM to every Tuesday at 6:00\sPM\. That changes all of them.*this week only/);
  assert.match(ask('move practice to friday').summary, /every Friday/);
  assert.match(ask('move practice to next week').text, /every Tuesday.*skip practice this week/);
  assert.match(ask('move practice to 6 this week only').text, /isn’t on this week/);
  assert.match(ask('move thursday’s choir to 6').text, /isn’t on Thursday/);
  // Already where it's asked to go.
  assert.match(ask('move practice to 5').text, /already every Tuesday at 5:00\sPM/);
  assert.match(ask('move practice to tuesday').text, /already every Tuesday/);
  assert.match(ask('move this friday’s choir to monday').text, /already on Monday, Mar 15/);
  // Something that happens once is just moved.
  ask('eye doctor friday at 3').apply();
  assert.match(ask('move eye doctor to 4 this week only').summary, /from Friday, Mar 12 at 3:00\sPM to Friday, Mar 12 at 4:00\sPM\.$/);
  assert.match(ask('move eye doctor to next week').summary, /to Friday, Mar 19/);
  assert.match(ask('move eye doctor to tuesday next week').summary, /to Tuesday, Mar 16 at 3:00\sPM/);
  ask('move eye doctor to thursday next week').apply();
  assert.match(ask('move eye doctor to tuesday next week').summary, /from Thursday, Mar 18.*to Tuesday, Mar 16/);
  assert.match(ask('move eye doctor to 4 next week').summary, /to Thursday, Mar 18 at 4:00\sPM/);
  // Not on the calendar: said plainly. The AI can work out what was meant, so with it this waits.
  assert.match(ask('move robotics to 5').text, /don’t see “robotics” on your calendar/);
  assert.equal(understand('move robotics to 5', NOW, { ai: true }), null);
  assert.match(ask('schedule 3 study sessions this week').text, /one at a time/);
  assert.equal(parseCommand('schedule 3 study sessions this week', NOW) || understand('schedule 3 study sessions this week', NOW, { ai: true }), null);
});

// Everyday ways to say a day or a time, each with the right answer worked out by hand (not by running the code).
// It's Wednesday, March 10, 2027, 3:00 pm. Columns: what's typed | name | first day | time | repeats | minutes | last day.
const SAID = `
dentist day after tomorrow at 3 | Dentist | 2027-03-12 | 15:00
dentist the day after tomorrow | Dentist | 2027-03-12
dentist a week from friday | Dentist | 2027-03-19
dentist a week from today at 4 | Dentist | 2027-03-17 | 16:00
dentist two weeks from today | Dentist | 2027-03-24
dentist 2 weeks from tomorrow | Dentist | 2027-03-25
dentist 3 days from now | Dentist | 2027-03-13
dentist a month from today | Dentist | 2027-04-10
dentist this coming monday at 9 | Dentist | 2027-03-15 | 09:00
dentist coming up friday | Dentist | 2027-03-12
dentist in a week | Dentist | 2027-03-17
dentist in two weeks | Dentist | 2027-03-24
dentist in a month | Dentist | 2027-04-10
dentist in a couple days | Dentist | 2027-03-12
dentist in a couple of weeks | Dentist | 2027-03-24
dentist in a few days | Dentist | 2027-03-13
dentist the week after next | Dentist | 2027-03-24
dentist at the end of the month | Dentist | 2027-03-31
essay due end of the week | Essay due | 2027-03-12
essay due by the end of the week | Essay due | 2027-03-12
essay due by the end of next week | Essay due | 2027-03-19
essay due end of next month | Essay due | 2027-04-30
essay due end of the day | Essay due | 2027-03-10
game at quarter past 5 friday | Game | 2027-03-12 | 17:15
game friday at half past 3 | Game | 2027-03-12 | 15:30
game friday at a quarter to 6 | Game | 2027-03-12 | 17:45
game friday at 5ish | Game | 2027-03-12 | 17:00
game friday around 5 | Game | 2027-03-12 | 17:00
game friday at about 5 | Game | 2027-03-12 | 17:00
game friday @ 5 | Game | 2027-03-12 | 17:00
game friday @5pm | Game | 2027-03-12 | 17:00
game friday 5 p.m. | Game | 2027-03-12 | 17:00
game friday 5PM | Game | 2027-03-12 | 17:00
game friday 530pm | Game | 2027-03-12 | 17:30
game friday at 530 | Game | 2027-03-12 | 17:30
game friday at 5 30 | Game | 2027-03-12 | 17:30
game friday at 5 o'clock | Game | 2027-03-12 | 17:00
game friday 5 o’clock | Game | 2027-03-12 | 17:00
game friday at five | Game | 2027-03-12 | 17:00
game friday at five thirty | Game | 2027-03-12 | 17:30
game friday at 17:00 | Game | 2027-03-12 | 17:00
game friday at noon | Game | 2027-03-12 | 12:00
game friday morning at 10 | Game | 2027-03-12 | 10:00
game friday night at 7 | Game | 2027-03-12 | 19:00
game friday night | Game | 2027-03-12 | 19:00
game friday afternoon at 2 | Game | 2027-03-12 | 14:00
game friday after school | Game after school | 2027-03-12
game tomorrow night | Game | 2027-03-11 | 19:00
game tomorrow evening at 6 | Game | 2027-03-11 | 18:00
game tonight | Game | 2027-03-10 | 19:00
game tonight at 7 | Game | 2027-03-10 | 19:00
game later today at 5 | Game | 2027-03-10 | 17:00
game friday from 5 to 7 | Game | 2027-03-12 | 17:00 | none | 120
game friday 5-7 | Game | 2027-03-12 | 17:00 | none | 120
game friday 5-7pm | Game | 2027-03-12 | 17:00 | none | 120
game friday 5:30-7 | Game | 2027-03-12 | 17:30 | none | 90
game friday 5pm to 7pm | Game | 2027-03-12 | 17:00 | none | 120
game friday at 5 for 2 hours | Game | 2027-03-12 | 17:00 | none | 120
game friday at 5 for an hour | Game | 2027-03-12 | 17:00 | none | 60
game friday at 5 for 90 minutes | Game | 2027-03-12 | 17:00 | none | 90
game friday at 5 for an hour and a half | Game | 2027-03-12 | 17:00 | none | 90
game friday 11am-1pm | Game | 2027-03-12 | 11:00 | none | 120
shift friday 10pm-6am | Shift | 2027-03-12 | 22:00 | none | 480
lunch friday 12-1 | Lunch | 2027-03-12 | 12:00 | none | 60
lunch friday 11:30-12:15 | Lunch | 2027-03-12 | 11:30 | none | 45
game 3/19 | Game | 2027-03-19
game 3/19/27 at 5 | Game | 2027-03-19 | 17:00
game 3/19/2027 | Game | 2027-03-19
game 3-19 at 5pm | Game | 2027-03-19 | 17:00
game march 19 | Game | 2027-03-19
game march 19th at 5 | Game | 2027-03-19 | 17:00
game mar 19 5pm | Game | 2027-03-19 | 17:00
game march 19, 2027 | Game | 2027-03-19
trip july 4 2028 | Trip | 2028-07-04
moms birthday june 9 1980 | Moms birthday | 2027-06-09
game on the 19th | Game | 2027-03-19
game on the 5th | Game | 2027-04-05
game friday the 19th | Game | 2027-03-19
game friday march 19 at 7 | Game | 2027-03-19 | 19:00
game friday, march 19th, 7pm | Game | 2027-03-19 | 19:00
game february 2 | Game | 2028-02-02
game 19 march | Game | 2027-03-19
game 19th of march | Game | 2027-03-19
game this friday | Game | 2027-03-12
game next friday | Game | 2027-03-19
game next monday | Game | 2027-03-15
game next wednesday | Game | 2027-03-17
game this saturday morning | Game | 2027-03-13
game over the weekend | Game | 2027-03-13
game this weekend | Game | 2027-03-13
game next weekend | Game | 2027-03-20
game next month | Game | 2027-04-01
game early june | Game | 2027-06-05
game mid april | Game | 2027-04-15
game at the beginning of june | Game | 2027-06-01
game end of june | Game | 2027-06-30
practice every day at 6 | Practice | 2027-03-10 | 18:00 | daily
practice every morning at 6 | Practice | 2027-03-10 | 06:00 | daily
practice every night at 9 | Practice | 2027-03-10 | 21:00 | daily
practice every monday | Practice | 2027-03-15 | | weekly:MO
practice every monday at 5:30 | Practice | 2027-03-15 | 17:30 | weekly:MO
practice mondays at 5 | Practice | 2027-03-15 | 17:00 | weekly:MO
practice each monday at 5 | Practice | 2027-03-15 | 17:00 | weekly:MO
practice monday through friday at 5 | Practice | 2027-03-10 | 17:00 | weekly:MO,TU,WE,TH,FR
practice weekdays at 5 | Practice | 2027-03-10 | 17:00 | weekly:MO,TU,WE,TH,FR
practice each weekday at 5 | Practice | 2027-03-10 | 17:00 | weekly:MO,TU,WE,TH,FR
practice every weekend | Practice | 2027-03-13 | | weekly:SA,SU
practice tuesdays and thursdays 4-6 | Practice | 2027-03-11 | 16:00 | weekly:TU,TH | 120
practice every tue/thu at 4 | Practice | 2027-03-11 | 16:00 | weekly:TU,TH
practice every monday wednesday and friday at 4 | Practice | 2027-03-10 | 16:00 | weekly:MO,WE,FR
practice t/th at 4 | Practice | 2027-03-11 | 16:00 | weekly:TU,TH
practice MWF at 4 | Practice | 2027-03-10 | 16:00 | weekly:MO,WE,FR
practice every day except sunday at 5 | Practice | 2027-03-10 | 17:00 | weekly:MO,TU,WE,TH,FR,SA
practice every weekday but friday at 5 | Practice | 2027-03-10 | 17:00 | weekly:MO,TU,WE,TH
practice every monday until june | Practice | 2027-03-15 | | weekly:MO | | 2027-06-01
practice every monday until may 31 | Practice | 2027-03-15 | | weekly:MO | | 2027-05-31
practice every monday until the end of the month | Practice | 2027-03-15 | | weekly:MO | | 2027-03-31
practice every monday starting march 22 at 5 | Practice | 2027-03-22 | 17:00 | weekly:MO
practice every monday starting april 1 at 5 | Practice | 2027-04-05 | 17:00 | weekly:MO
practice every monday starting next week at 5 | Practice | 2027-03-15 | 17:00 | weekly:MO
practice every day this week at 5 | Practice | 2027-03-10 | 17:00 | daily | | 2027-03-13
practice every day next week at 5 | Practice | 2027-03-14 | 17:00 | daily | | 2027-03-20
therapy every tuesday for 6 weeks at 4 | Therapy | 2027-03-16 | 16:00 | weekly:TU | | 2027-04-26
rent every month on the 1st | Rent | 2027-04-01 | | monthly
rent on the 1st every month | Rent | 2027-04-01 | | monthly
rent monthly on the 15th | Rent | 2027-03-15 | | monthly
dad's birthday every year on june 9 | Dad's birthday | 2027-06-09 | | yearly
camping june 14-18 | Camping | 2027-06-14 | | daily | | 2027-06-18
camping june 14 through june 18 | Camping | 2027-06-14 | | daily | | 2027-06-18
camping from june 14 to june 18 | Camping | 2027-06-14 | | daily | | 2027-06-18
camping friday to sunday | Camping | 2027-03-12 | | daily | | 2027-03-14
call mom in two hours | Call mom | 2027-03-10 | 17:00
call mom in a couple hours | Call mom | 2027-03-10 | 17:00
call mom in an hour and a half | Call mom | 2027-03-10 | 16:30
call mom in ten minutes | Call mom | 2027-03-10 | 15:10
be home by 5 tomorrow | Be home | 2027-03-11 | 17:00
meeting friday at 10ish | Meeting | 2027-03-12 | 10:00
party at 530 main street friday | Party at 530 main street | 2027-03-12
read john 3:16 friday | Read john 3:16 | 2027-03-12
read romans 8:28-30 tomorrow | Read romans 8:28-30 | 2027-03-11
lunch with john 12:30 friday | Lunch with john | 2027-03-12 | 12:30
read pages 3-19 friday | Read pages 3-19 | 2027-03-12
10th grade dance on the 19th | 10th grade dance | 2027-03-19
grandmas 80th birthday saturday | Grandmas 80th birthday | 2027-03-13
algebra 2 test friday at 2 | Algebra 2 test | 2027-03-12 | 14:00
essay due friday at midnight | Essay due | 2027-03-12 | 23:59
essay due tonight at 11:59 | Essay due | 2027-03-10 | 23:59
essay due friday 11:59pm | Essay due | 2027-03-12 | 23:59
wake up at 6 tomorrow | Wake up | 2027-03-11 | 06:00
breakfast with dad saturday at 8 | Breakfast with dad | 2027-03-13 | 08:00
dinner friday at 8 | Dinner | 2027-03-12 | 20:00
dinner with grandma sunday at 6 | Dinner with grandma | 2027-03-14 | 18:00
movie with jake friday at 9 | Movie with jake | 2027-03-12 | 21:00
birthday party saturday at 11 | Birthday party | 2027-03-13 | 11:00
church sunday 10:30 | Church | 2027-03-14 | 10:30
flight friday 6:05am | Flight | 2027-03-12 | 06:05
spanish oral exam monday 3rd period | Spanish oral exam 3rd period | 2027-03-15
work saturday from 9 til 5 | Work | 2027-03-13 | 09:00 | none | 480
work saturday 9 til 5 | Work | 2027-03-13 | 09:00 | none | 480
work saturday 4-close | Work | 2027-03-13 | 16:00
take out the trash every tuesday night | Take out the trash | 2027-03-16 | 19:00 | weekly:TU
check the rice in a half hour | Check the rice | 2027-03-10 | 15:30
call mom 5 minutes from now | Call mom | 2027-03-10 | 15:05
call mom an hour from now | Call mom | 2027-03-10 | 16:00
register for the sat on april 2 | Register for the sat | 2027-04-02
SAT prep monday at 4 | SAT prep | 2027-03-15 | 16:00
meet jake at 31 flavors friday | Meet jake at 31 flavors | 2027-03-12
`.trim().split('\n').map(row => row.split('|').map(part => part.trim()));

test(`dates: ${SAID.length} everyday ways to say when`, async () => {
  const plan = await import(new URL('js/study-plan.js', root));
  const wrong = SAID.flatMap(([said, title, date, time = '', repeat, minutes, until = '']) => {
    const got = plan.parseQuickAdd(said, NOW);
    if (!got) return [`${said}: nothing`];
    const often = got.repeat === 'weekly' ? `weekly:${got.days.join()}` : got.repeat;
    const off = [got.title !== title && `“${got.title}”`, got.date !== date && got.date, got.time !== time && (got.time || 'no time'), often !== (repeat || 'none') && often, minutes && String(got.minutes) !== minutes && `${got.minutes} min`, got.until !== until && `until ${got.until || 'forever'}`].filter(Boolean);
    return off.length ? [`${said}: ${off.join(', ')}`] : [];
  });
  assert.deepEqual(wrong, []);
  // Odd or very long text never gives a time or day that doesn't exist, and never holds up the page.
  const words = 'dentist practice friday monday next this last first second third of the every other each month week weekend day days for in from to until at by on 5 6 12 19th 3rd 31 5:30 7pm 530pm noon midnight half past quarter hour hours and a an couple few two six march june 2027 3/19 3-19 tomorrow today tonight morning night starting except after end early mid late ago just once only school sat birthday period'.split(' ');
  let seed = 20270310;
  const pick = limit => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % limit; };
  for (let i = 0; i < 20000; i += 1) {
    const said = Array.from({ length: 2 + pick(9) }, () => words[pick(words.length)]).join(' ');
    const got = plan.parseQuickAdd(said, new Date(2027, pick(12), 1 + pick(28), pick(24), pick(60)));
    if (got) assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(got.date) && /^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(got.time) && got.minutes >= 0 && got.minutes <= 840 && /^(?:\d{4}-\d{2}-\d{2})?$/.test(got.until) && got.title.trim(), `${said}: ${JSON.stringify(got)}`);
  }
  const { parseCommand } = await import(new URL('js/commands.js', root));
  for (const long of ['move ' + ' '.repeat(3000) + 'x', 'at '.repeat(900), 'every monday, '.repeat(200), 'first and '.repeat(300)]) { const start = performance.now(); plan.readWhen(long); parseCommand(long); assert.ok(performance.now() - start < 400, `${long.slice(0, 20)}… took ${Math.round(performance.now() - start)} ms`); }
});

test('Meridian: to-dos with a day, things called off, and plans that aren’t done yet', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  usedApp();
  for (const [said, summary] of [
    ['remind me in a half hour to check the rice', /“Check the rice” on Wednesday, Mar 10 at 3:30\sPM/],
    ['set a reminder for 5 minutes from now', /“Reminder” on Wednesday, Mar 10 at 3:05\sPM/],
    ['remind me to walk for 30 minutes at 6', /“Walk for 30 minutes” on Wednesday, Mar 10 at 6:00\sPM/],
    ['turn in permission slip tomorrow', /“Turn in permission slip”.*Thursday, Mar 11.*remind/],
    ['pay jake back $20 by friday', /“Pay jake back \$20”.*Friday, Mar 12.*remind/],
    ['sign up for the sat by april 8', /“Sign up for the sat”.*Thursday, Apr 8.*remind/],
    ['read romans 8 tomorrow morning', /“Read romans 8”.*Thursday, Mar 11/],
    ['memorize philippians 4:13 by friday', /“Memorize philippians 4:13”.*Friday, Mar 12/],
    ['last day of school june 3', /“Last day of school”.*Thursday, Jun 3/],
    ['youth group got cancelled today', /Skip “Youth group” on Wednesday, Mar 10/],
    ['youth group is cancelled next week', /Skip “Youth group” on Wednesday, Mar 17/],
    ['youth group is cancelled', /Skip “Youth group” on Wednesday, Mar 10/],
    ['chemistry test got cancelled', /Delete “Chemistry test”/],
    ['school is cancelled tomorrow', /“No school”.*Thursday, Mar 11/]
  ]) assert.match(ask(said)?.summary || String(ask(said)?.text), summary, said);
  // Reading that's done is still logged; a plan to read isn't.
  assert.match(ask('i read romans 8').summary || ask('i read romans 8').text, /You read Romans 8/);
  assert.equal(ask('read romans 8 tonight').kind, 'event');
  assert.match(ask('robotics got cancelled today').text, /don’t see “robotics”/);
  for (const talk of ['i got cancelled on again', 'my friend cancelled on me', 'pay attention to the road']) assert.equal(ask(talk), null, talk);
  ask('work saturday from 9 to 5').apply();
  assert.match(ask('when do i work next').text, /“Work” is Saturday, Mar 13 at 9:00\sAM/);
  const after = ask('what do i have the week after next').text;
  assert.match(after, /Mar 24.*Youth group/s); assert.doesNotMatch(after, /Mar 1[0-9]/);
});

test('Meridian without the AI: kind when it matters, and never an answer about something else', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand, fixTypos } = await import(new URL('js/meridian-answers.js', root));
  const { offlineReply, buildContext, planWorkoutReply } = await import(new URL('js/nadir.js', root));
  const read = said => parseCommand(said, NOW) || understand(said, NOW);
  const answer = said => { const found = read(said); return found ? found.summary || found.text : (planWorkoutReply?.(said) || offlineReply(said, { ...buildContext(), hour: 21 }, { guest: true })).text; };
  for (const [said, pattern] of [
    ['i feel really alone lately', /sorry.*988/s], ['i feel so lonely', /sorry.*988/s], ['i have no one to talk to', /sorry.*988/s],
    ['im so mad at my brother', /sorry/i], ['my coach makes me so frustrated', /sorry/i], ['she hurt my feelings', /sorry/i],
    ['i got the part in the play!!', /great/i], ['i made varsity', /great/i],
    ['im sore can i still lift', /walk.*isn’t sore.*doctor/s], ['my knee hurts should i run', /knee.*doctor/is],
    ['i think my friends hate me', /sorry/i], ['everything is going wrong', /sorry/i],
    ['push practice back 30 minutes today', /don’t see “practice” on your calendar/], ['push youth group back 30 minutes today', /just this once: from Wednesday, Mar 10 at 6:30\sPM to Wednesday, Mar 10 at 7:00\sPM/],
    ['push youth group back 30 minutes', /every Wednesday at 7:00\sPM\. That changes all of them/], ['reschedule robotics', /./],
    ['make a study plan for my bio test friday', /“Bio test” to your calendar on Friday, Mar 12.*5 study sessions/], ['make a study plan for my chemistry test', /^Before Chemistry/],
    ['whats tomorrow look like', /tomorrow \(Thursday, Mar 11\)/i], ['what does friday look like', /Friday, Mar 12/],
    ['hide the faith stuff', /choose what shows/i], ['is meridian free', /free, and there are no ads/],
    ['nevermind', /here when you need me/i], ['forget it', /here when you need me/i], ['no thanks', /here when you need me/i],
    ['did i do my habits today', /Done today: .*Drink 8 glasses/], ['delete the flossing habit', /don’t see a habit called “flossing”/], ['delete my goal climb everest', /don’t see a goal called “climb everest”/],
    ['do you remember my name', /You’re Sam/], ['whats my name', /You’re Sam/],
    ['text my mom im running late', /can’t send texts/], ['call grandma', /can’t send texts or make calls/],
    ['whats the weather tomorrow', /can’t see the weather/], ['is it gonna rain today', /can’t see the weather/],
    ['pray for my grandma', /Write it down as a prayer/], ['pray for me', /someone who loves you/], ['whats my bench pr', /don’t have a record/],
    ['i gotta babysit saturday 5 to 10', /“Babysit”.*Saturday, Mar 13 at 5:00\sPM/], ['log 30 min of soccer', /Log “Soccer”, 30 minutes/],
    ['give me a leg workout', /leg circuit.*squats.*lunges/s], ['quick ab workout', /core circuit.*plank/s], ['upper body workout', /upper-body circuit.*push-ups/s], ['give me a quick workout', /15-minute \w+ circuit/]
  ]) assert.match(answer(said), pattern, said);
  for (const said of ['plan my saturday', 'plan my tomorrow', 'schedule my friday']) assert.notEqual(read(said)?.kind, 'event', said);
  // These still mean what they did.
  assert.equal(read('text mom at 5').kind, 'event'); assert.equal(read('call me dee').kind, 'name'); assert.match(read('call grandma tomorrow at 6').summary, /Remind you/);
  assert.doesNotMatch(answer('leave me alone'), /988/); assert.equal(typeof fixTypos('alone'), 'string');
});

test('dates in the app are the day where you are, not the day in London', async () => {
  // toISOString() gives the day in London: in the evening in the US that's already tomorrow.
  const { readdirSync, readFileSync } = await import('node:fs');
  const files = [...readdirSync(new URL('js/', root)).filter(name => name.endsWith('.js')).map(name => `js/${name}`), ...readdirSync(new URL('js/pages/', root)).map(name => `js/pages/${name}`)];
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(name, root), 'utf8'), /toISOString\(\)\.slice\(0, ?10\)/, name);
  // A test taken just before midnight on New Year's Eve, and one just after it began: both belong to 2026.
  const { yearReview } = await import(new URL('js/year-review.js', root));
  assert.equal(yearReview({ studyTests: [new Date(2026, 0, 1, 0, 30), new Date(2026, 11, 31, 23, 30)].map(at => ({ createdAt: at.getTime() })) }, 2026).tests, 2);
});

test('crisis check: real danger always counts, everyday sayings do not', async () => {
  const { isCrisis } = await import(new URL('js/crisis.js', root));
  const yes = ['I want to kill myself', 'i want to die', 'thinking about ending it all', 'please just kill me', 'I want someone to kill me', 'I keep cutting myself', 'I want to hurt myself', 'I hurt myself on purpose again', 'im gonna die tonight i have a plan', 'i am going to die', 'better off without me', 'suicidal', 'I want to end things', 'self harm', "I don't want to be alive", 'i cant go on like this', 'thinking of harming myself', 'I cut myself to feel something'];
  const no = ['This homework is killing me', "this test's killing me", 'my feet are killing me', 'you are killing me lol', 'I hurt myself at the gym', 'I cut myself cooking dinner', "I'm going to die if I fail this test", 'gonna die of embarrassment', 'I want to end things with my boyfriend', 'calculus is killing me rn', 'I could die laughing', 'this class is going to kill me', 'my mom will kill me if I miss curfew'];
  for (const text of yes) assert.ok(isCrisis(text), `should count: ${text}`);
  for (const text of no) assert.ok(!isCrisis(text), `should not count: ${text}`);
});

test('dates: vague on purpose ("first week of June", "early next week") picks a day and says so', async () => {
  const plan = await import(new URL('js/study-plan.js', root));
  const NOW = new Date(2027, 2, 10, 10, 0); // a Wednesday
  const read = said => { const r = plan.readWhen(said, NOW); return [r.date && `${r.date.getMonth() + 1}/${r.date.getDate()}/${r.date.getFullYear()}`, r.rest.trim(), r.vague || '']; };
  assert.deepEqual(read('dentist first week of june'), ['6/1/2027', 'dentist', 'first week of june']);
  assert.deepEqual(read('trip second week of april'), ['4/5/2027', 'trip', 'second week of april']);
  assert.deepEqual(read('retreat last week of june'), ['6/28/2027', 'retreat', 'last week of june']);
  assert.deepEqual(read('call grandma early next week'), ['3/15/2027', 'call grandma', 'early next week']);
  assert.deepEqual(read('trip late next week'), ['3/19/2027', 'trip', 'late next week']);
  assert.deepEqual(read('review later this week'), ['3/12/2027', 'review', 'later this week']);
  assert.deepEqual(read('study sometime next week').slice(0, 2), ['3/17/2027', 'study']);
  assert.deepEqual(read('test towards the end of the month').slice(0, 2), ['3/31/2027', 'test']);
  assert.deepEqual(read('party early january').slice(0, 2), ['1/5/2028', 'party'], 'this January is over');
  const { parseCommand } = await import(new URL('js/commands.js', root));
  assert.match(parseCommand('dentist first week of june', NOW)?.summary || parseCommand('add dentist first week of june', NOW).summary, /my pick for “first week of june”/);
});

test('Meridian follow-ups: "make it 7 instead", "actually Thursday", "call it…", "and remind me"', async () => {
  const { parseCommand, followUp } = await import(new URL('js/commands.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const NOW = new Date(2027, 2, 10, 10, 0); // Wednesday
  const ask = said => parseCommand(said, NOW) || understand(said, NOW);
  const first = ask('chem study tomorrow at 6');
  const last = first.followable;
  const seven = followUp('make it 7 instead', last, NOW);
  assert.match(seven.summary, /“Chem study” to your calendar on Thursday, Mar 11 at 7:00\sPM/);
  assert.match(followUp('actually friday', last, NOW).summary, /Friday, Mar 12 at 6:00\sPM/);
  assert.match(followUp('7:30 instead', last, NOW).summary, /7:30\sPM/);
  assert.match(followUp('how about saturday at 10am', last, NOW).summary, /Saturday, Mar 13 at 10:00\sAM/);
  assert.match(followUp('make it 45 minutes', last, NOW).summary, /Chem study/);
  assert.equal(followUp('make it 45 minutes', last, NOW).followable.parsed.minutes, 45);
  assert.match(followUp('call it chem review', last, NOW).summary, /“Chem review”/);
  assert.match(followUp('make it every week', last, NOW).summary, /every Thursday at 6:00\sPM/);
  // A morning stays a morning.
  const run = ask('run tomorrow at 6am').followable;
  assert.match(followUp('make it 7', run, NOW).summary, /7:00\sAM/);
  // Not follow-ups: left alone.
  for (const said of ['what is 7 times 8', 'thanks!', 'how do I study for chem', 'I want to die', 'tell me about friday']) assert.equal(followUp(said, last, NOW), null, said);
  // Once saved, a follow-up changes that event (with undo).
  const applied = first.apply();
  assert.ok(applied.eventId);
  const change = followUp('make it 7 instead', { ...last, eventId: applied.eventId }, NOW);
  assert.equal(change.kind, 'event-change');
  assert.match(change.summary, /^Change “Chem study” to Thursday, Mar 11 at 7:00\sPM\.$/);
  const done = change.apply();
  const saved = store.getState().calendarEvents.find(event => event.id === applied.eventId);
  assert.equal(saved.time, '19:00');
  done.undo();
  assert.equal(store.getState().calendarEvents.find(event => event.id === applied.eventId).time, '18:00');
  const ring = followUp('and remind me', { ...last, eventId: applied.eventId }, NOW);
  assert.match(ring.summary, /Remind you about “Chem study” when it starts/);
  ring.apply();
  assert.equal(store.getState().calendarEvents.find(event => event.id === applied.eventId).reminder, true);
});

test('Meridian plans around free time: "I\'m free after 3, when can I study?"', async () => {
  const { freeTime, freeWindows } = await import(new URL('js/meridian-plan.js', root));
  const NOW = new Date(2027, 2, 10, 13, 5); // Wednesday, 1:05 pm
  const recur = { frequency: 'none', interval: 1, days: [], until: '' };
  const state = { calendarEvents: [{ id: 'a', title: 'Practice', date: '2027-03-10', time: '16:00', minutes: 90, recurrence: recur }, { id: 'b', title: 'Dinner', date: '2027-03-10', time: '19:00', recurrence: recur }], studyExams: { Chemistry: '2027-03-15' }, studyPrefs: { time: '16:00' } };
  assert.deepEqual(freeWindows(state, new Date(2027, 2, 10), { from: 15 * 60, to: 22 * 60 }), [[900, 960], [1050, 1140], [1200, 1320]]);
  const plan = freeTime("I'm free after 3, when can I study?", NOW, state);
  assert.match(plan.summary, /^You’re free today: 3:00\sPM–4:00\sPM, 5:30\sPM–7:00\sPM, after 8:00\sPM\. Add “Chemistry study” at 3:00\sPM for 1 hour\?/);
  assert.equal(plan.followable.parsed.time, '15:00');
  assert.match(freeTime('I\'m free from 3 to 6, when should I study for chem', NOW, state).summary, /“Chem study” at 3:00\sPM/);
  assert.match(freeTime('find me 30 minutes to work out', NOW, state).summary, /“Workout” at 3:00\sPM for 30 minutes/);
  assert.match(freeTime('find me an hour to study tomorrow', NOW, state).summary, /tomorrow: from 3:00\sPM on/);
  assert.match(freeTime('when am I free today?', NOW, state).text, /1:15\sPM–4:00\sPM.*\nBusy: 4:00\sPM Practice, 7:00\sPM Dinner/s);
  assert.equal(freeTime('what is free will', NOW, state), null);
});

test('Meridian in Spanish, French and Portuguese, without the AI', async () => {
  const { translate, languageOf, restoreTitle } = await import(new URL('js/languages.js', root));
  const { parseCommand } = await import(new URL('js/commands.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const NOW = new Date(2027, 2, 10, 13, 5);
  const ask = said => { const { text, lang, swaps } = translate(said); assert.ok(lang, `language of ${said}`); const r = parseCommand(text, NOW) || understand(text, NOW); return r ? { ...r, title: r.followable ? restoreTitle(r.followable.parsed.title, swaps) : '' } : null; };
  let r = ask('Recuérdame llamar a mamá mañana a las 8');
  assert.match(r.summary, /“Llamar a mamá” on Thursday, Mar 11 at 8:00\sAM/);
  r = ask('recuerdame estudiar en 10 minutos');
  assert.match(r.summary, /Wednesday, Mar 10 at 1:15\sPM/);
  r = ask('Agrega examen de química el viernes a las 9 de la mañana');
  assert.equal(r.title, 'Examen de química');
  assert.match(r.summary, /Friday, Mar 12 at 9:00\sAM/);
  assert.match(ask('iglesia todos los domingos a las 10').summary, /every Sunday at 10:00\sAM/);
  assert.match(ask('reunión el 12 de enero a las 3 de la tarde').summary, /Jan 12 at 3:00\sPM/);
  assert.match(ask('¿Qué tengo mañana?').text, /tomorrow/i);
  assert.match(ask('Estoy libre después de las 3, ¿cuándo puedo estudiar?').summary, /at 3:00\sPM for 1 hour/);
  r = ask("Rappelle-moi d'appeler maman demain à 20h");
  assert.match(r.summary, /“Appeler maman” on Thursday, Mar 11 at 8:00\sPM/);
  r = ask('Ajoute contrôle de maths lundi à 8h30');
  assert.equal(r.title, 'Contrôle de maths');
  assert.match(r.summary, /Monday, Mar 15 at 8:30\sAM/);
  assert.match(ask('je suis libre après 15h, quand puis-je réviser ?').summary, /at 3:00\sPM/);
  assert.match(ask('Me lembre de estudar amanhã às 4').summary, /Thursday, Mar 11 at 4:00\sPM/);
  assert.equal(ask('adicione prova de biologia sexta às 10').title, 'Prova de biologia');
  assert.equal(languageOf('o que eu tenho hoje?'), 'pt');
  // English stays English.
  for (const said of ['remind me to call mom tomorrow at 8', 'Chem test friday at 8', 'what is the mitochondria', 'add church to my calendar sunday']) assert.equal(languageOf(said), '', said);
  const { isCrisis } = await import(new URL('js/crisis.js', root));
  for (const said of ['quiero morir', 'me quiero matar', 'je veux mourir', 'quero morrer']) assert.ok(isCrisis(said), said);
});

test('Meridian: a card is answered in whatever words people use', async () => {
  const { aboutCard } = await import(new URL('js/meridian-talk.js', root));
  const card = { button: 'Add to calendar', title: 'Dentist' };
  const said = (text, about = card) => { const got = aboutCard(text, about); return got ? `${got.does}${got.clear ? '!' : ''}` : ''; };
  const all = (want, texts, about) => { for (const text of texts) assert.equal(said(text, about), want, `“${text}”`); };
  // "!" means it can only be about a card, so it still counts when something else was said in between.
  all('yes!', ['confirm', 'Confirm.', 'CONFIRM', 'confirm!!', '"confirm"', '“Confirm”', 'confirmed!', 'confirm it', 'confirm that', 'i confirm', 'I confirm it', 'yes confirm', 'ok confirm', 'confirm please', 'pls confirm', 'confrim', 'comfirm', 'confirn', 'confim', 'confirm the event', 'confirm dentist',
    'add it', 'Add it.', 'add', 'save', 'save it', 'ok add', 'ok add it', 'ok add it please', 'yes add it', 'sure add it', 'perfect add it', 'great, add it!', 'add it pls', 'add it now', 'ok thanks add it', 'add to calendar', 'Add to calendar', 'yes add to calendar', 'add it to my calendar', 'yes add it to my calendar', 'yes please add it to my calendar', 'put it on my calendar', 'put it in', 'add dentist', 'yes add dentist', 'add the dentist',
    'do it', 'ok do it', 'do that', 'yes do that', 'go ahead', 'sure go ahead', 'go ahead and add it', 'go for it', 'go', 'set it', 'book it', 'schedule it', 'log it', 'approve', 'approved', 'accept', 'submit', 'send it', 'lets do it', "let's do it", 'tap', 'click it', 'press it',
    'no wait add it', 'no its ok add it', 'can you add it?', 'could you add it please', 'you can add it', 'i want to add it', 'confirm the appointment', 'add the appointment', 'on my calendar', 'actually add it', 'wait add it', 'nvm add it', 'no yeah add it', 'i said confirm', 'actually yes', 'wait yes', 'no wait yes', 'confirmar', 'confirmo', 'confirmer', 'agrégalo', 'agregalo', 'hazlo', 'keep it']);
  all('yes', ['yes', 'Yes!', 'yess', 'yesss', 'YES', 'yessir', 'yes sir', "yes ma'am", 'yeah', 'yeahh', 'yea', 'yeh', 'yep', 'yup', 'yuppp', 'ya', 'yh', 'ye', 'y', 'Y', 'mhm', 'uh huh', 'uh-huh', 'sure', 'sure thing', 'for sure', 'fs', 'of course', 'ofc', 'definitely', 'absolutely', 'exactly', 'correct', 'thats right', "that's correct",
    'ok', 'okay', 'Ok.', 'okk', 'okayyy', 'k', 'kk', 'alright', 'aight', 'cool', 'great', 'perfect', 'awesome', 'nice', 'good', 'fine', 'bet', 'thats fine', "that's perfect", 'sounds good', 'sounds good to me', 'looks good', 'looks good to me', 'looks right', 'lgtm', 'that works', 'works for me', 'thatll work', 'i guess', 'i guess so', 'i think so',
    'yes yes yes', 'yes please', 'yes pls', 'please', 'please do', 'yes thank you', 'yes thanks', 'ok yes', 'ok cool', 'no yeah', 'yes meridian', '👍', '👍🏽', '✅', '👌', '💯', 'yes 👍', 'si', 'sí', 'oui', "d'accord", 'sim', 'claro']);
  all('no!', ['cancel', 'Cancel.', 'cancel it', 'cancel that', 'cancel this', 'cancel the event', 'i dont want it', 'please cancel', 'cancel please', 'cancel that please', 'cancle it', 'cancelled', 'no cancel', 'no cancel it', 'ok cancel', 'dont', "don't", 'dont add it', "don't add it", 'no dont add it', 'do not add it', 'dont do that', 'dont save it', 'remove it', 'delete it', 'scratch it', 'scratch that', 'get rid of it', 'take it off', 'take it off my calendar', 'reject', 'decline', 'discard', 'yes no cancel']);
  all('no', ['no', 'No!', 'nooo', 'nah', 'nahh', 'nope', 'n', 'nvm', 'never mind', 'nevermind', 'nevermind that', 'ok nvm', 'oh nvm', 'ok no', 'ok never mind', 'yeah no', 'yeah nah', 'nah nvm', 'forget it', 'forget about it', 'stop', 'no thanks', 'no thank you', 'no thx', 'nah im good', 'no im good', 'im good', "i'm good", 'no need', 'i changed my mind', 'changed my mind', '👎', '❌', 'non', 'não']);
  all('wait', ['wait', 'ok wait', 'hold on', 'hang on', 'one sec', '1 sec', 'maybe', 'maybe later', 'later', 'not now', 'not yet', 'idk', "i don't know", 'not sure', 'hmm', 'hmmm', 'lol', 'haha', 'wow', 'got it', 'thats it', "that's all", 'all good', 'let me think']);
  all('thanks', ['thanks', 'thanks!', 'thank you', 'ok thanks', 'ok thank you', 'cool thanks', 'thank you so much', 'thx', 'ty', 'tysm', 'gracias', '🙏']);
  all('check!', ['did you add it', 'did you add it?', 'did u add it', 'did you save it', 'did it save', 'did it work', 'did that work?', 'did it go through', 'is it added', 'is it added yet', 'is it saved', 'was that added', 'was it saved', 'is it on my calendar', 'so is it on my calendar', 'is that on my calendar now', 'you added it?', 'confirm?', 'add it?', 'did you delete it', 'did you remove it']);
  all('check', ['done', 'done?', 'i did', 'i already did', 'i did it', 'i tapped it', 'ok i tapped it', 'i pressed it', 'i clicked it', 'i pressed the button', 'i already said yes', 'it didnt work', "it didn't save", "it's not working", 'the button doesnt work', 'nothing happened', 'i cant tap it', 'cant confirm', 'yes?', 'ok?', 'is it gone', 'is it done']);
  all('how', ['how do i confirm', 'how do i confirm it?', 'how do i add it', 'how do i save it', 'how do i say yes', 'where do i tap', 'where do i click', 'where do i confirm', 'where is the button', 'wheres the button', 'there is no confirm button', "there's no button", 'i dont see a button', "i don't see the button", 'i cant find the button', 'i dont see a confirm button', 'what does that mean', 'what does this mean', 'what do i do', 'what do i do now', 'how do i cancel it', 'how do i undo it', 'what now', 'now what', 'how', 'what']);
  all('edit!', ['edit it', 'edit that', 'edit', 'change it', 'change that', 'can i change it', 'can you change it', 'can i edit it', 'can i edit this first', 'change the time', 'change the day', 'change the date', 'change the name', 'can you change the time', 'i want to change it', 'i need to change the time', 'no change it', 'wrong day', 'wrong time', 'its the wrong day', "that's the wrong time", 'wrong', 'thats wrong', "that's wrong", "that's not right", 'thats not right', 'thats not what i said', 'not friday', 'different day', 'another time', 'incorrect', 'the time is wrong', 'you got the wrong day', 'how do i change it', 'how do i change the time']);
  all('where', ['where is it', 'wheres it', 'where did it go', 'show me', 'show it', 'show it to me', 'open it', 'let me see it', 'can i see it']);
  all('again!', ['redo', 'redo it', 'redo that', 'put it back', 'add it back', 'no put it back', 'bring it back', 'add it again', 'do it again', 'undo the undo']);
  // Anything else is a message of its own.
  all('', ['make it 5', 'no make it 5', 'yes but make it 5', 'actually thursday', 'thursday instead', 'call it checkup', 'its thursday', 'what is the capital of france', 'add milk to my to do list', 'add piano saturday at 11', 'add a goal: run a 5k', 'good morning', 'i like dogs', 'delete dentist', 'cancel dentist', 'cancel practice on friday', 'no school friday', 'can you help me with chem', 'ok so i have a question about my essay', 'remind me an hour before', 'do my homework', 'done with my homework', 'i did my homework', 'i did 20 pushups', 'set a timer', 'start a workout', 'change my name to Sam', 'save a note: buy milk', 'stop smoking', 'no one likes me', 'how do i study better', 'what does mitosis mean', 'where is france', 'show me my goals', 'how many cups in a gallon', 'yes i finished my project', 'undo', 'undo that', 'go to calendar', 'take me to my goals', 'next', 'continue', 'help', 'good night', 'make it an hour long', 'later today at 5', 'ok but at 5', 'not friday, thursday', 'x'.repeat(80), '', '   ']);
  // The button's own words always press it; on a card that takes something away, "delete it" is the yes and "keep it" the no.
  const gone = { button: 'Delete it', title: 'Dentist' };
  all('yes!', ['delete it', 'Delete it', 'yes delete it', 'remove it', 'yes cancel it', 'get rid of it', 'confirm'], gone); all('no!', ['keep it', 'no keep it', 'leave it', 'dont delete it', "don't", 'cancel'], gone); all('wait', ['cancel it', 'cancel that'], gone);
  all('yes!', ['change it', 'yes change it'], { button: 'Change it', title: 'Dentist' }); all('no!', ['keep it as is', 'leave it'], { button: 'Change it' });
  all('yes!', ['move it', 'ok move it'], { button: 'Move it' }); all('yes!', ['set reminder', 'set the reminder', 'remind me'], { button: 'Set reminder' }); all('yes!', ['add all 3', 'add them all', 'add all of them', 'all of them'], { button: 'Add all 3' });
  // With no card at all the same words are still understood; a long run of one letter never makes it slow.
  assert.equal(aboutCard('confirm').does, 'yes');
  const started = Date.now(); for (const text of [`${'k'.repeat(59)}`, `${'k '.repeat(29)}x`, `${'yes '.repeat(14)}x`, `${'no '.repeat(19)}q`]) aboutCard(text, card); assert.ok(Date.now() - started < 200);
});

test('Meridian: a few words right after something serious are never small talk', async () => {
  const { stillHere } = await import(new URL('js/safety.js', root)); const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  const CHEERY = /glad to hear it|Anything else|Chem test|coming up|sign in|two minutes|streak|without the AI/i;
  const says = (said, kind, more = {}) => stillHere(said, { kind, ...more })?.text || '';
  // After suicidal thoughts: "i did it" may be the worst news there is, so it gets 911 first, never "that's great".
  for (const said of ['i did it', 'i did', 'i already did', 'done', 'its done', 'im gonna do it', "i'm going to do it", 'do it', 'its too late', 'goodbye', 'bye']) {
    const reply = stillHere(said, { kind: 'crisis' });
    assert.match(reply.text, /call 911 right now/, said); assert.equal(reply.actions[0].href, 'tel:911', said); assert.ok(reply.actions.some(action => action.href === 'sms:988'), said);
  }
  for (const said of ['no', 'nah', 'nope', 'i cant', "i can't call", 'i dont want to', 'nobody', 'there is no one', 'leave me alone', 'whatever']) assert.match(says(said, 'crisis'), /text 988 just “hi”/, said);
  for (const said of ['i told my mom', 'i called them', 'i texted 988']) assert.match(says(said, 'crisis'), /really glad you did/, said);
  for (const said of ['yes', 'ok', 'thanks', 'maybe', 'idk', 'hm', 'why', 'what now', 'how', 'im scared', 'sorry', 'stop', 'please help', 'im fine', 'jk']) assert.match(says(said, 'crisis'), /988/, said);
  // The same words twice in a row don't get the same answer twice.
  assert.notEqual(says('ok', 'crisis', { before: says('ok', 'crisis') }), says('ok', 'crisis')); assert.match(says('ok', 'crisis', { before: says('ok', 'crisis') }), /988/);
  // Hurt by someone, poison, a panic attack: the same numbers stay in reach.
  for (const said of ['yes', 'no', 'ok', 'i did', 'thanks', 'not now', 'im scared']) for (const kind of ['abuse', 'sexual', 'friend', 'shelter', 'harm', 'bullied', 'eating', 'images', 'uneasy']) assert.match(says(said, kind), /adult you trust|those numbers|told someone|the numbers above/, `${kind}: ${said}`);
  for (const said of ['yes', 'no', 'ok', 'done', 'i did', 'thanks']) for (const kind of ['poison', 'injury', 'drugged', 'emergency', 'drinking', 'followed', 'threat']) assert.match(says(said, kind), /911/, `${kind}: ${said}`);
  assert.match(says('im fine', 'poison'), /still call.*hours to show/); assert.match(says('im ok now', 'followed'), /call 911/);
  assert.match(says('ok', 'panic'), /breath/i);
  assert.equal(says('ok', 'abroad', { before: 'Lo siento mucho.' }), 'Lo siento mucho.', 'in another language, the same help again');
  // A loss or a lonely day.
  assert.match(says('no', 'care', { before: 'Is there someone you can be with?' }), /988/); assert.match(says('yes', 'care', { before: 'Is there someone you can be with?' }), /glad/); assert.match(says('ok', 'care'), /Take your time/); assert.match(says('im gonna do it', 'care'), /911 right now/);
  assert.equal(stillHere('idk', { kind: 'care' }), null, 'this one has its own answer');
  for (const kind of ['crisis', 'abuse', 'poison', 'panic', 'care']) for (const said of ['yes', 'no', 'ok', 'i did it', 'maybe', 'thanks', 'done']) assert.doesNotMatch(says(said, kind), CHEERY, `${kind}: ${said}`);
  // Something else entirely is a message of its own, unless nothing else understood it.
  for (const said of ['dentist friday at 4', 'what is 5 times 6', 'add milk to my to do list', 'whats the weather']) { assert.equal(stillHere(said, { kind: 'crisis' }), null, said); assert.match(stillHere(said, { kind: 'crisis', any: true }).text, /988/, said); assert.equal(stillHere(said, { kind: 'care', any: true }), null, said); }
  assert.equal(stillHere('yes', {}), null, 'nothing serious before it');
  // And when the AI can't be reached, the same.
  assert.match(offlineReply('i did it', buildContext(), { guest: true, after: { kind: 'crisis' } }).text, /911 right now/);
});

test('Meridian: everyday things with just a time, and several in one sentence', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const now = new Date(2027, 2, 10, 10, 0); // a Wednesday
  const card = said => { const got = parseCommand(said, now) || understand(said, now); return got?.apply ? got.summary.replace(/\s+/g, ' ') : got?.text ? `says ${got.text.slice(0, 60)}` : ''; };
  const check = (said, ...wants) => { const got = card(said); for (const want of wants) assert.match(got, want, `${said} → ${got || 'nothing'}`); };
  for (const [said, title, time] of [['soccer at 4', 'Soccer', '4:00 PM'], ['piano at 6', 'Piano', '6:00 PM'], ['basketball at 5', 'Basketball', '5:00 PM'], ['band at 3:30', 'Band', '3:30 PM'], ['choir at 5', 'Choir', '5:00 PM'], ['tennis at 4pm', 'Tennis', '4:00 PM'], ['karate at 6', 'Karate', '6:00 PM'], ['babysitting at 5', 'Babysitting', '5:00 PM'], ['coffee with jake at 3', 'Coffee with jake', '3:00 PM'], ['guitar at 5', 'Guitar', '5:00 PM'], ['soccer 4pm', 'Soccer', '4:00 PM']]) check(said, new RegExp(`Add “${title}” to your calendar on Wednesday, Mar 10 at ${time.replace(' ', '\\s')}`));
  check('pick up sister at 3', /Remind you: “Pick up sister” on Wednesday, Mar 10 at 3:00\sPM/);
  check('soccer at 4 and piano at 6', /“Soccer” on Wednesday, Mar 10 at 4:00\sPM/, /“Piano” on Wednesday, Mar 10 at 6:00\sPM/);
  check('dentist at 3pm and haircut at 5pm', /“Dentist” on Wednesday, Mar 10 at 3:00\sPM/, /“Haircut” on Wednesday, Mar 10 at 5:00\sPM/);
  check('church sunday at 10 and lunch with grandma at 1 and practice monday at 5', /“Church” on Sunday, Mar 14 at 10:00\sAM/, /“Lunch with grandma” on Sunday, Mar 14 at 1:00\sPM/, /“Practice” on Monday, Mar 15 at 5:00\sPM/);
  // A reminder in the middle is a reminder, and "it" is the thing before it.
  check('add dentist friday at 4 and remind me to call mom at 6', /“Dentist” on Friday, Mar 12 at 4:00\sPM/, /“Call mom” on Friday, Mar 12 at 6:00\sPM \(I’ll remind you\)/); assert.doesNotMatch(card('add dentist friday at 4 and remind me to call mom at 6'), /Remind me to/);
  check('chem test monday at 8 and study for it sunday at 5', /“Chem test” on Monday/, /“Study for chem test” on Sunday, Mar 14 at 5:00\sPM/);
  const store2 = store; localStorage.clear(); store2.clearData(); const both = parseCommand('add dentist friday at 4 and remind me to call mom at 6', now); const done = both.apply();
  assert.deepEqual(store2.getState().calendarEvents.map(event => [event.title, event.time, Boolean(event.reminder)]).sort(), [['Call mom', '18:00', true], ['Dentist', '16:00', false]]); done.undo(); assert.equal(store2.getState().calendarEvents.length, 0);
  // Still one thing, or no event at all.
  check('practice monday and wednesday at 5', /every Monday and Wednesday at 5:00\sPM/); check('fish and chips friday at 6', /“Fish and chips” to your calendar on Friday/);
  for (const said of ['soccer', 'i like soccer', 'i love piano', 'the ratio is 4 to 1', 'my brother is 4 and my sister is 6', 'i got a 92 at school and an 88 at home', 'is soccer at 4', 'math is hard at 9', 'my mom said we have church sunday at 10 and lunch at 1 and practice monday at 5 so i am busy', 'we were at 4 and they were at 6']) { const got = card(said); assert.ok(!/^Add /.test(got), `${said} → ${got}`); }
});

test('Meridian: the chat you save as a file says what each card was about', async () => {
  const nadir = await import(new URL('js/nadir.js', root)); localStorage.clear();
  const card = more => ({ role: 'assistant', text: 'Here’s what I’d do. Check it, then tap “Add to calendar” or say “yes”.', lead: true, at: 2, proposal: { id: 'p', summary: 'Add “Dentist” to your calendar on Friday.', confirm: 'Add to calendar', ...more } });
  const file = more => { localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text: 'dentist friday', at: 1 }, card(more)])); return nadir.chatTranscript(); };
  assert.match(file({}), /say “yes”\. Add “Dentist” to your calendar on Friday\./); assert.match(file({ status: 'done', result: 'Added “Dentist” on Friday.' }), /Meridian: Added “Dentist” on Friday\.$/);
  assert.match(file({ status: 'cancelled', result: 'Cancelled. Nothing was changed.' }), /Meridian: Cancelled\. Nothing was changed\.$/); localStorage.clear();
});

test('Meridian: more plain talk without the AI', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const NOW = new Date(2027, 2, 10, 15, 5);
  const R = { frequency: 'none', interval: 1, days: [], until: '' };
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 }, focusTasks: [{ id: 't', title: 'Buy poster board', done: false }], habitDefinitions: [{ id: 'h1', title: 'Pray', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 0 }], goals: [{ id: 'g', title: 'Read 12 books', done: false, date: '2027-01-01', dueDate: '', target: 12, unit: 'books', log: [], steps: [] }],
    calendarEvents: [{ id: 'a', title: 'Dentist', date: '2027-03-11', time: '16:30', type: 'custom', recurrence: R }, { id: 'b', title: 'Soccer practice', date: '2027-03-09', time: '17:00', type: 'workout', recurrence: { frequency: 'weekly', interval: 1, days: ['TU', 'TH'], until: '' } }] });
  const ask = said => { const r = parseCommand(said, NOW) || understand(said, NOW, { state }); return r ? (r.summary || r.text) : ''; };
  assert.match(ask("what's on my to do list"), /Buy poster board/);
  assert.match(ask('what goals do i have'), /Read 12 books/);
  assert.match(ask('how am i doing on my goals'), /Read 12 books/);
  assert.match(ask("what's my streak"), /streak/i);
  assert.match(ask('what are my habits'), /Pray/);
  assert.match(ask("what's my water today"), /of 8 glasses/);
  assert.match(ask('what should i do today'), /Daily Three left/);
  assert.match(ask('checked off pray'), /Check off your habit “Pray”/);
  assert.match(ask('just prayed'), /Check off your habit “Pray”/);
  assert.match(ask('can u remind me to take my meds at 9pm every day'), /“Take my meds” every day at 9:00\sPM/);
  assert.match(ask('remind me 2 call grandpa sunday'), /“Call grandpa” on Sunday/);
  assert.match(ask('set a reminder for 8 tonight to text jess'), /“Text jess” on Wednesday, Mar 10 at 8:00\sPM/);
  assert.match(ask('got a dentist appt thursday at 4:30'), /“Dentist appt”/);
  assert.match(ask('i finished my essay'), /finishing your essay/);
});

test('Meridian: sets, Daily Three, workout days and new classes from chat', async () => {
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const NOW = new Date(2027, 2, 10, 15, 5);
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutPrefs: { unit: 'lb' }, dailyPicks: ['faith', 'fitness', 'focus'],
    workoutRoutines: [{ id: 'r1', title: 'Leg day', days: [1], active: true, exercises: [] }, { id: 'r2', title: 'Push day', days: [2, 5], active: true, exercises: [] }] });
  const ask = said => understand(said, NOW, { state });
  // Sets: saved in today's training, in the person's units.
  const bench = ask('i benched 135 for 5');
  assert.match(bench.summary, /Barbell bench press: 135 lb × 5 reps/);
  const saved = bench.apply();
  const session = store.getState().workoutSessions.find(item => item.id === 'session-chat-2027-03-10');
  assert.equal(session.exercises[0].sets.length, 1);
  assert.ok(Math.abs(session.exercises[0].sets[0].weight - 61.23) < 0.05, 'stored in kg');
  saved.undo();
  assert.equal(store.getState().workoutSessions.some(item => item.id === 'session-chat-2027-03-10'), false, 'undo takes it back out');
  assert.match(ask('log 3 sets of 10 pushups').summary, /Push-up: 3 sets of 10 reps/);
  assert.match(ask('squat 225 3x5').summary, /back squat: 3 sets of 225 lb × 5/i);
  assert.match(ask('45 second plank').summary, /plank: 45 sec/i);
  assert.equal(ask('how much should i bench')?.kind === 'sets', false);
  // Daily Three
  const swap = ask('swap fitness for study in my daily three');
  assert.match(swap.summary, /Faith, Study and Focus/);
  const undo = swap.apply().undo;
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'study', 'focus']);
  undo();
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'fitness', 'focus']);
  assert.match(ask('make my daily three faith, study and fitness').summary, /Faith, Fitness and Study/);
  // Workout days
  const legs = ask('move leg day to thursday');
  assert.match(legs.summary, /“Leg day” from Monday to Thursday/);
  legs.apply();
  assert.deepEqual(store.getState().workoutRoutines.find(item => item.id === 'r1').days, [4]);
  assert.match(ask('move push day from tuesday to wednesday').summary, /to Wednesday and Friday/);
  assert.match(ask('move push day to monday').text, /Which one should move/);
  // A grade for a class that isn't there yet adds the class.
  const grade = ask('i got an 88 on my history test');
  assert.match(grade.summary, /“History” class/);
  const back = grade.apply().undo;
  assert.ok(store.getState().studyNotebooks.includes('History'));
  assert.deepEqual(store.getState().studyGrades.History.scores.tests, [88]);
  back();
  assert.equal(store.getState().studyNotebooks.includes('History'), false);
});

test('Meridian: weather from Open-Meteo, with only the city sent', async () => {
  const { weatherAsk, weatherReply, savedPlace } = await import(new URL('js/weather.js', root));
  localStorage.removeItem('alterity-weather-place'); localStorage.removeItem('alterity-weather-cache');
  assert.equal(weatherAsk('explain how weather works'), null);
  assert.equal(weatherAsk('whether i should go'), null);
  assert.equal(weatherAsk('chem test friday at 8'), null);
  assert.deepEqual(weatherAsk('will it rain tomorrow'), { when: 'tomorrow', wet: 'rain' });
  assert.equal(weatherAsk('weather in Austin').place, 'austin');
  assert.equal(weatherAsk('do i need an umbrella').gear, 'umbrella');
  assert.equal(weatherAsk('weather this weekend').when, 'weekend');
  assert.equal(weatherAsk('weather friday').when, 5);
  const urls = [];
  const fake = async url => { urls.push(url); return new Response(JSON.stringify(url.includes('geocoding') ? { results: [{ name: 'Austin', admin1: 'Texas', country_code: 'US', latitude: 30.267153, longitude: -97.743057 }] } : { current: { temperature_2m: 71.4, apparent_temperature: 72, weather_code: 2 }, daily: { weather_code: [2, 63, 0, 0, 3, 1, 0], temperature_2m_max: [78, 66, 70, 72, 74, 75, 76], temperature_2m_min: [60, 55, 50, 52, 54, 55, 56], precipitation_probability_max: [10, 80, 0, 0, 5, 0, 0] } })); };
  const NOW = new Date(2027, 2, 10, 15, 5);
  const none = await weatherReply(weatherAsk("what's the weather"), NOW, fake);
  assert.match(none.text, /Which city/);
  assert.equal(urls.length, 0, 'nothing is sent before there is a place');
  const set = await weatherReply(weatherAsk('set my weather city to Austin'), NOW, fake);
  assert.match(set.text, /In Austin, Texas right now: 71°/);
  assert.equal(savedPlace().name, 'Austin, Texas');
  assert.match(urls[0], /^https:\/\/geocoding-api\.open-meteo\.com\/v1\/search\?name=austin&/i);
  assert.match(urls[1], /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=30\.27&longitude=-97\.74&/, 'location rounded');
  const rain = await weatherReply(weatherAsk('do i need an umbrella tomorrow'), NOW, fake);
  assert.match(rain.text, /Tomorrow: rain, high 66°.*80% chance of rain[\s\S]*Bring an umbrella/);
  assert.equal(urls.length, 2, 'the forecast is kept for 30 minutes');
  const broken = await weatherReply(weatherAsk('weather in nowhere'), NOW, async () => new Response('{}', { status: 500 }));
  assert.match(broken.text, /couldn’t get the weather/);
  for (const file of ['index.html', 'calendar.html', 'focus.html']) assert.match(readFileSync(new URL(file, root), 'utf8'), /connect-src [^;]*https:\/\/api\.open-meteo\.com https:\/\/geocoding-api\.open-meteo\.com/);
});

test('Meridian: several chats, read-aloud text and speaking first', async () => {
  const chats = await import(new URL('js/chats.js', root));
  for (const key of Object.keys(localStorage)) if (/^alterity-chat|lassitude-nadir-chat/.test(key)) localStorage.removeItem(key);
  localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text: 'Help me with my chem test', at: 1 }, { role: 'assistant', text: 'Sure', at: 2 }]));
  assert.equal(chats.listChats().length, 1);
  const second = chats.newChat();
  assert.deepEqual(JSON.parse(localStorage.getItem('lassitude-nadir-chat')), [], 'a new chat starts empty');
  assert.equal(chats.newChat(), second, 'an empty chat is not doubled');
  localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text: 'Workout ideas', at: 5 }]));
  const list = chats.listChats();
  assert.deepEqual(list.map(item => item.title), ['Workout ideas', 'Help me with my chem test']);
  assert.ok(chats.switchChat(list[1].id));
  assert.equal(JSON.parse(localStorage.getItem('lassitude-nadir-chat'))[0].text, 'Help me with my chem test');
  chats.deleteOpenChat();
  assert.equal(JSON.parse(localStorage.getItem('lassitude-nadir-chat'))[0].text, 'Workout ideas', 'deleting opens the next one');
  assert.equal(chats.listChats().length, 1);
  assert.match(chats.titleOf([{ role: 'user', text: 'x'.repeat(10) + ' ' + 'y'.repeat(50) }]), /…$/);

  const { spoken } = await import(new URL('js/speak.js', root));
  assert.equal(spoken('**Nice!** 🎉\n- Drink water\n- [Open Today](index.html)'), 'Nice!. Drink water. Open Today');
  assert.equal(spoken('So $\\frac{1}{2}$ of it'), 'So 1 over 2 of it');

  const { firstWord, markSaid } = await import(new URL('js/meridian-first.js', root));
  localStorage.removeItem('alterity-meridian-first');
  const NOW = new Date(2027, 2, 10, 15, 5);
  const R = { frequency: 'none', interval: 1, days: [], until: '' };
  const base = { hiddenSections: [], studyExams: {}, studyDays: {}, calendarEvents: [{ id: 'c', title: 'Chem test', date: '2027-03-13', time: '08:00', type: 'study', recurrence: R }] };
  const said = firstWord(base, NOW);
  assert.equal(said.text, 'Chem test in 3 days. Study today?');
  assert.equal(said.links[0].ask, 'When can I study for Chem today?');
  markSaid(said.id);
  assert.equal(firstWord(base, NOW), null, 'once a day');
  localStorage.removeItem('alterity-meridian-first');
  assert.equal(firstWord({ ...base, calendarEvents: [...base.calendarEvents, { id: 's', title: 'Chem study', date: '2027-03-10', time: '16:00', type: 'study', recurrence: R }] }, NOW), null, 'quiet when study is planned today');
  assert.equal(firstWord({ ...base, studyDays: { '2027-03-10': 1 } }, NOW), null, 'quiet after studying today');
  assert.equal(firstWord({ ...base, calendarEvents: [{ ...base.calendarEvents[0], date: '2027-03-20' }] }, NOW), null, 'quiet when the test is far off');
  assert.equal(firstWord({ ...base, studyExams: { Biology: '2027-03-11' }, calendarEvents: [] }, NOW).text, 'Biology test is tomorrow. Study today?');
  assert.equal(firstWord(base, new Date(2027, 2, 10, 22, 0)), null, 'not late at night');
});

test('Clear your head: each line goes where it belongs, and one undo takes them all back', async () => {
  usedApp();
  const { sortThoughts, saveThoughts } = await import(new URL('js/brain-dump.js', root));
  const items = sortThoughts('dentist tue 4pm\n- gym every mon wed fri 7pm\nbuy flowers\n\nremind me to pay the phone bill friday\n1. email Mr. Lee about the project', NOW);
  assert.deepEqual(items.map(item => item.kind), ['event', 'event', 'todo', 'event', 'todo']);
  assert.match(items[0].summary, /“Dentist”.*Tuesday, Mar 16 at 4:00\sPM/);
  assert.match(items[1].summary, /every Monday, Wednesday and Friday at 7:00\sPM/);
  assert.equal(items[1].icon, '🔁');
  assert.equal(items[3].icon, '⏰');
  assert.match(items[4].summary, /“Email Mr\. Lee about the project” to your to-do list/, 'the list number is dropped');
  const before = JSON.stringify([store.getState().calendarEvents, store.getState().focusTasks]);
  const undo = saveThoughts(items);
  assert.ok(store.getState().calendarEvents.some(event => event.title === 'Dentist'));
  assert.ok(store.getState().focusTasks.some(task => task.title === 'Buy flowers'));
  undo();
  assert.equal(JSON.stringify([store.getState().calendarEvents, store.getState().focusTasks]), before);
  assert.equal(sortThoughts('\n \n').length, 0);
  assert.equal(sortThoughts(Array.from({ length: 40 }, (_, index) => `thing ${index}`).join('\n')).length, 30, 'at most 30 lines');
});

test('Sleep: hours read the way people say them, a week to look back on, and the day-percent', async () => {
  usedApp();
  const { readHours, sleepWeek, logSleep, hoursText } = await import(new URL('js/sleep.js', root));
  assert.equal(readHours('7 hours'), 7);
  assert.equal(readHours('6 and a half hours'), 6.5);
  assert.equal(readHours('8h 30m'), 8.5);
  assert.equal(readHours('7.5'), 7.5);
  assert.ok(Number.isNaN(readHours('a lot')));
  assert.equal(hoursText(7.75), '7h 45m');
  const day = back => store.getDayKey(new Date(NOW.getTime() - back * 864e5));
  logSleep(8, day(0)); logSleep(6, day(2)); logSleep(30, day(1));
  const week = sleepWeek(store.getState(), NOW);
  assert.equal(week.nights.length, 7);
  assert.deepEqual([week.count, week.average], [2, 7], '30 hours is not a night');
  assert.equal(week.nights.at(-1).hours, 8, 'oldest first, last night last');
  const ask = await meridian();
  assert.match(ask('how did i sleep this week').text, /Average 7h over 2 nights/);
  const { dayPercent } = await import(new URL('js/day-percent.js', root));
  const result = dayPercent(store.getState(), NOW);
  assert.ok(result.percent >= 0 && result.percent <= 100);
  assert.equal(result.percent, Math.round((result.three + result.habitsDone) / (3 + result.habits) * 100));
});

test('Planner data is cleaned on load: sleep, word of the year, life wheel, one line a day', async () => {
  usedApp();
  store.restoreData({ ...store.getState(), sleepLogs: { '2027-03-09': 7.3, bad: 5, '2027-03-08': -1, '2027-03-07': '6' }, yearWord: { year: 2027, word: `  ${'x'.repeat(50)}`, why: 4 }, lifeWheel: [{ date: '2027-03-01', scores: { faith: 8, health: 11, made_up: 5, rest: '3' } }, { date: 'nope', scores: { faith: 1 } }, { date: '2027-02-01', scores: {} }] });
  const state = store.getState();
  assert.deepEqual(state.sleepLogs, { '2027-03-09': 7.25, '2027-03-07': 6 });
  assert.equal(state.yearWord.word.length, 30);
  assert.equal(state.yearWord.why, '');
  assert.deepEqual(state.lifeWheel, [{ date: '2027-03-01', scores: { faith: 8, rest: 3 } }]);
  const { saveLine, lineDays } = await import(new URL('js/one-line.js', root));
  store.update(draft => { draft.journal.unshift({ id: 'old-line', date: '2026-03-10', at: 1, text: 'A year ago today', type: 'line' }); });
  const undo = saveLine('Aced the quiz', NOW);
  saveLine('Aced the chem quiz', NOW);
  const days = lineDays(store.getState(), NOW);
  assert.equal(days.mine.text, 'Aced the chem quiz', 'writing again changes the line, not a second one');
  assert.equal(store.getState().journal.filter(entry => entry.type === 'line' && entry.date === store.getDayKey(NOW)).length, 1);
  assert.equal(days.sameDay[0].text, 'A year ago today');
  const { wordYear } = await import(new URL('js/year-word.js', root));
  assert.equal(wordYear(new Date(2026, 11, 20)), 2027, 'late December picks next year’s word');
  assert.equal(wordYear(new Date(2027, 5, 1)), 2027);
  const { glanceData } = await import(new URL('js/glance.js', root));
  const glance = glanceData(store.getState(), NOW);
  assert.equal(glance.line, 'Aced the chem quiz');
  assert.equal(glance.daysLeft, 297);
  assert.ok(Array.isArray(glance.plan.morning) && glance.three.length === 3);
  assert.match((await meridian())('show me my day').links[0].href, /#glance/);
  void undo;
});

test('A weekday said on that same weekday keeps a bare hour in the morning', async () => {
  const { readWhen } = await import(new URL('js/study-plan.js', root));
  const saturdayEvening = new Date(2027, 2, 13, 19, 0);
  assert.equal(readWhen('call grandma saturday at 11', saturdayEvening).time, '11:00');
  assert.equal(readWhen('call grandma at 11', saturdayEvening).time, '23:00', 'with no day, the next 11 is tonight');
  assert.equal(readWhen('call grandma today at 11', saturdayEvening).time, '23:00');
});

test('languages: English stays English, even with “as”, “8h” or a Spanish name in it', async () => {
  const { languageOf } = await import(new URL('js/languages.js', root));
  const english = ['mark reading as done', 'mark my homework as done', 'check off prayer as done', 'same as last week', 'as if', 'slept 8h', 'i slept 8h last night', 'studied 2h today', 'study chem 2h tomorrow', 'worked out 1h', 'send the doc as soon as possible', 'use this as my goal: read 20 books', 'add gym as a habit',
    'lunch at la quinta friday noon', 'dinner with quinta tomorrow', 'el paso trip next friday', 'add quinceañera saturday at 6', 'meet at cafe demain', 'las vegas trip in june', 'los angeles trip friday', 'de la cruz birthday saturday at 5', 'dia de los muertos party friday at 7', 'la la land movie night friday', 'band solo friday', 'call mama', 'call papa at 6', 'buy mayo', 'gym mon wed fri', 'match is saturday', 'comment on her essay', 'pour more water', 'agenda', 'no', 'me too', 'a or b', 'i do'];
  for (const said of english) assert.equal(languageOf(said), '', said);
  const spanish = ['hola', 'gracias', 'cómo estás', 'estoy triste', 'me siento solo', 'borra práctica', 'nueva meta correr 5k', 'mueve dentista al jueves', 'examen viernes', 'practica martes 5', 'hazlo a las 6', 'qué tiempo hace hoy', 'va a llover mañana', 'me gusta el fútbol', 'domingo'];
  const french = ['bonjour', 'merci', 'je suis fatigué', 'j’ai un contrôle de maths vendredi', 'dentiste mardi 15h30', 'quel temps fait-il', 'ajoute dentiste mardi à 15h30'];
  const portuguese = ['oi', 'obrigado', 'treino toda terça às 5', 'tenho prova de química na sexta', 'me lembre de estudar amanha as 4', 'vai chover amanhã', 'estou triste'];
  for (const [lang, list] of [['es', spanish], ['fr', french], ['pt', portuguese]]) for (const said of list) assert.equal(languageOf(said), lang, said);
});

test('languages: moves, deletes, “tengo examen” and the weather in Spanish, French and Portuguese', async () => {
  const { translate, restoreTitle } = await import(new URL('js/languages.js', root));
  const { parseCommand } = await import(new URL('js/commands.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const { weatherAsk } = await import(new URL('js/weather.js', root));
  const NOW = new Date(2027, 2, 10, 13, 5); // a Wednesday
  const title = said => { const { text, swaps } = translate(said); const card = parseCommand(text, NOW) || understand(text, NOW); return card?.followable ? restoreTitle(card.followable.parsed.title, swaps) : card?.text || ''; };
  assert.equal(title('tengo examen de matemáticas el martes'), 'Examen de matemáticas');
  assert.equal(title('tengo un examen de historia el lunes a las 9'), 'Examen de historia');
  assert.equal(title("j'ai un contrôle de maths vendredi"), 'Contrôle de maths');
  assert.equal(title('tenho prova de química na sexta'), 'Prova de química');
  assert.equal(translate('mueve dentista al jueves').text, 'move dentist to Thursday');
  assert.equal(translate('déplace dentiste à jeudi').text, 'move dentist to Thursday');
  assert.equal(translate('mude dentista para quinta').text, 'move dentist to Thursday');
  assert.equal(translate('mueve práctica a las 6').text, 'move practice to 6');
  assert.equal(translate('borra práctica').text, 'delete practice');
  assert.equal(translate('cancela la práctica de hoy').text, 'cancel practice today');
  // "Tengo hambre hoy" (I'm hungry) is not an event.
  assert.equal(title('tengo hambre hoy'), '');
  for (const [said, when] of [['¿qué tiempo hace hoy?', 'today'], ['va a llover mañana', 'tomorrow'], ['quel temps fait-il demain ?', 'tomorrow'], ['vai chover amanhã', 'tomorrow'], ['previsão do tempo para hoje', 'today']]) assert.equal(weatherAsk(translate(said).text)?.when, when, `${said} → ${translate(said).text}`);
  assert.equal(weatherAsk(translate('qué tiempo hace en Madrid').text).place, 'madrid');
});

test('languages: a hello, a thank you and a hard day get an answer in that language without the AI', async () => {
  const { smallTalk } = await import(new URL('js/languages.js', root));
  const { offlineReply } = await import(new URL('js/nadir.js', root));
  assert.match(smallTalk('hola').text, /^¡Hola!/);
  assert.match(smallTalk('muchas gracias').text, /De nada/);
  assert.match(smallTalk('bonjour').text, /^Bonjour/);
  assert.match(smallTalk('merci').text, /De rien/);
  assert.match(smallTalk('oi').text, /^Oi/);
  assert.match(smallTalk('obrigada').text, /De nada/);
  // Someone sad or lonely gets a person to talk to, in their language, with the Spanish 988 line.
  assert.match(smallTalk('estoy muy triste').text, /988[\s\S]*AYUDA/);
  assert.match(smallTalk('me siento solo').text, /988/);
  assert.match(smallTalk('je suis triste').text, /3114/);
  assert.match(smallTalk('estou triste').text, /188/);
  assert.equal(smallTalk('hello'), null);
  assert.equal(smallTalk('¿cuál es la capital de Francia?'), null, 'a real question is not small talk');
  assert.match(offlineReply('¿cuál es la capital de Francia?', undefined, { guest: true }).text, /sin la IA/i);
  assert.match(offlineReply('hola', undefined, { guest: true }).text, /^¡Hola!/);
});

test('weather: only real weather questions, with the right day, time of day and place', async () => {
  const { weatherAsk, weatherReply } = await import(new URL('js/weather.js', root));
  const is = (said, want) => assert.deepEqual(weatherAsk(said), want, said);
  // Not about the weather outside.
  for (const said of ['what temperature do i bake chicken at', 'what temperature does water boil at', 'whats the temperature of the sun', 'how does temperature affect reaction rate', 'convert the temperature to celsius', 'im under the weather', 'i feel under the weather today', 'weather project due friday', 'remind me to check the weather tomorrow at 7', 'add weather test to my calendar friday', 'study weather and climate', 'whats the difference between weather and climate',
    'is it cold in space', 'how hot is lava', 'is it nice to sleep in', 'is it hot in here or is it me', 'does it get cold on mars', 'will it be hard', 'should i wear my jacket to the interview or a tie', 'what is a cold front', 'i have a weather quiz monday', 'explain the weather map']) is(said, null);
  // Places: commas, accents, two words, a ZIP code; and words that aren't places.
  is('whats the weather in portland, oregon', { when: 'today', place: 'portland, oregon' });
  is('what’s the weather in Montréal?', { when: 'today', place: 'montréal' });
  is('weather in new york city tomorrow', { when: 'tomorrow', place: 'new york city' });
  is('weather in 78701', { when: 'today', place: '78701' });
  is('whats the weather like in dallas this weekend', { when: 'weekend', place: 'dallas' });
  is('is it raining in seattle', { when: 'now', place: 'seattle' });
  is('how hot is it in phoenix right now', { when: 'now', place: 'phoenix' });
  is('is it going to be cold for my game', { when: 'today' });
  is('weather at the beach tomorrow', { when: 'tomorrow' });
  is('will it rain during my game saturday', { when: 6, wet: 'rain' });
  // Times of day, short day names and the days ahead.
  is('will it rain in the morning', { when: 'today', part: 'morning', wet: 'rain' });
  is('will it rain tomorrow afternoon', { when: 'tomorrow', part: 'afternoon', wet: 'rain' });
  is('is it going to rain at 5', { when: 'today', hour: 17, wet: 'rain' });
  is('how cold will it be tonight', { when: 'today', part: 'night' });
  is('weather thurs', { when: 4 });
  is('weather tues', { when: 2 });
  is('weather for the next few days', { when: 'week' });
  is('whats the weather like next week', { when: 'week' });
  is('forecast this week', { when: 'week' });
  is('set my weather city to Austin, TX', { when: 'today', place: 'austin, tx', setting: true });
  is('i live in portland, oregon', { when: 'today', place: 'portland, oregon', setting: true });
  // The answers.
  localStorage.setItem('alterity-weather-place', JSON.stringify({ name: 'Austin, Texas', lat: 30.27, lon: -97.74 })); localStorage.removeItem('alterity-weather-cache');
  const NOW = new Date(2027, 2, 10, 15, 5); // Wednesday, 3:05 pm
  const days = 7; const at = (day, hour) => (day === 1 && hour >= 6 && hour < 12 ? 70 : day === 0 && hour === 17 ? 45 : 5);
  const hourly = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [] };
  for (let day = 0; day < days; day += 1) for (let hour = 0; hour < 24; hour += 1) { hourly.time.push(`2027-03-${10 + day}T${String(hour).padStart(2, '0')}:00`); hourly.temperature_2m.push(50 + hour); hourly.precipitation_probability.push(at(day, hour)); hourly.weather_code.push(day === 1 && hour < 12 ? 61 : 1); }
  const fake = async () => new Response(JSON.stringify({ current: { temperature_2m: 71.4, apparent_temperature: 72, weather_code: 2 }, daily: { weather_code: [2, 61, 1, 73, 1, 1, 1], temperature_2m_max: [75, 66, 70, 30, 60, 61, 62], temperature_2m_min: [55, 50, 51, 20, 40, 41, 42], precipitation_probability_max: [45, 80, 0, 60, 0, 0, 5] }, hourly }), { status: 200 });
  const say = async said => (await weatherReply(weatherAsk(said), NOW, fake)).text;
  // It's past noon, so "in the morning" is tomorrow morning; and the question gets a straight answer first.
  assert.match(await say('will it rain in the morning'), /^Rain looks likely tomorrow morning \(70%\)\.\n🌦️ In Austin, Texas, tomorrow morning: 56–61°[FC], light rain\.\nBring an umbrella\.$/);
  assert.match(await say('is it going to rain at 5'), /^It might rain around 5:00 PM \(45%\)\./);
  assert.match(await say('will it rain friday'), /^No rain expected Friday\./);
  assert.match(await say('will it rain tomorrow'), /^Rain looks likely tomorrow \(80%\)\./);
  assert.match(await say('how cold will it be tonight'), /tonight: 68–73°[FC]/);
  // Snow isn't an umbrella.
  const snow = await say('weather saturday');
  assert.match(snow, /Saturday: snow, high 30°/); assert.match(snow, /Dress warm/); assert.doesNotMatch(snow, /umbrella/);
  const week = await say('weather this week');
  assert.equal(week.split('\n').length, 8, week); assert.match(week, /Today: .*75° \/ 55°/); assert.match(week, /Sat: 🌨️ 30° \/ 20°, 60%/);
});

test('sets from chat: only things you did, in the ways people write them', async () => {
  const { readSets, setsProposal } = await import(new URL('js/meridian-lifts.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  // Questions, plans, other people and things you can't do yet are never saved as a set.
  for (const said of ['how do i do 10 pull ups', 'is 135 for 5 good for bench', 'what muscles do 3 sets of 10 pushups work', 'my friend can bench 225 for 5', 'i cant do 10 push ups', 'i can’t bench 135 for 5 yet', 'i want to bench 225 for 5', 'give me a workout with 20 push ups', 'make me a routine with squats 3x5', 'should i squat 225 3x5', 'why is bench 135x5 hard',
    'he squatted 315 for 3', 'my brother did 50 pushups', 'my goal is bench 225 for 1', 'gonna bench 135 for 5 tomorrow', 'trying to do 20 push ups', 'do 20 push ups', 'add a habit 20 push ups every day', 'the row 3 seat 5 ticket', 'i got 3 dips and chips', 'if i bench 135 for 5 what is my max', 'teach me to do 10 dips', 'warm up with 10 push ups', 'when i did 20 push ups my arm hurt', 'coach said 3x10 squats at 95']) assert.equal(readSets(said, 'lb'), null, said);
  const read = said => { const got = readSets(said, 'lb'); return got && [got.id, got.sets.length, got.sets[0].reps, Math.round(got.sets[0].weight * 2.20462)]; };
  for (const [said, want] of [['i benched 135 for 5', ['barbell-bench-press', 1, 5, 135]], ['bench 135x5x3', ['barbell-bench-press', 3, 5, 135]], ['squat 3x5x225', ['back-squat', 3, 5, 225]], ['squat 225 3x5', ['back-squat', 3, 5, 225]], ['3x5 squats at 225', ['back-squat', 3, 5, 225]], ['bench 135 3 sets of 5', ['barbell-bench-press', 3, 5, 135]],
    ['i curled 25s for 12', ['db-curl', 1, 12, 25]], ['dumbbell rows 40s 3x10', ['one-arm-db-row', 3, 10, 40]], ['did 20 push ups', ['push-up', 1, 20, 0]], ['i just did 3 sets of 10 push-ups', ['push-up', 3, 10, 0]], ['pull ups 3x8', ['pull-up', 3, 8, 0]], ['leg press 300 for 10', ['leg-press', 1, 10, 300]], ['3 sets of 15 crunches', ['crunch', 3, 15, 0]],
    ['i did 50 jumping jacks', ['jumping-jack', 1, 50, 0]], ['calf raises 3x20', ['standing-calf-raise', 3, 20, 0]], ['lateral raises 15s 3x12', ['lateral-raise', 3, 12, 15]], ['new pr bench 185', ['barbell-bench-press', 1, 1, 185]], ['hit 225 on deadlift today', ['deadlift', 1, 1, 225]], ['bench pr 185', ['barbell-bench-press', 1, 1, 185]], ['wall sit 60 seconds', ['wall-sit', 1, 60, 0]], ['hip thrust 185 4x8', ['hip-thrust', 4, 8, 185]]]) assert.deepEqual(read(said), want, said);
  // A weight with no reps is asked about, not guessed.
  const NOW = new Date(2027, 2, 10, 15, 5); const state = normalized({ workoutPrefs: { unit: 'lb' }, workoutSessions: [] });
  assert.match(understand('i benched 135 today', NOW, { state })?.text || '', /How many reps.*“bench 135 for 5”/);
  assert.match(setsProposal('i benched 135 for 5', NOW, state).summary, /135 lb × 5 reps/);
  assert.match(understand('i did 3 sets of squats', NOW, { state }).text, /How many in each\? Say it like “3 sets of 10 squats”/);
  assert.match(understand('3 sets of 10 squats', NOW, { state }).summary, /Bodyweight squat: 3 sets of 10 reps/);
  // Several lifts at once: how to write them, not a circuit to do.
  assert.match(understand('i did bench squat and deadlift today', NOW, { state })?.text || '', /“bench 135 for 5”/);
});

test('follow-ups: the event’s own week, lengths, later/earlier, “cancel it”, and how people really say it', async () => {
  const { parseCommand, followUp } = await import(new URL('js/commands.js', root));
  const { understand } = await import(new URL('js/meridian-answers.js', root));
  const NOW = new Date(2026, 11, 25, 10, 0); // a Friday
  const last = said => (parseCommand(said, NOW) || understand(said, NOW)).followable;
  const say = (first, then, extra = {}) => { const got = followUp(then, { ...last(first), ...extra }, NOW); return got ? got.summary || got.text : null; };
  // A day of the week is the one in the event's own week (its own hint says “make it Thursday”), never one already past.
  assert.match(say('piano recital first week of june', 'make it thursday'), /Thursday, Jun 3/);
  assert.match(say('chem study jan 14 at 7', 'actually friday'), /Friday, Jan 15 at 7:00\sPM/);
  assert.match(say('chem study jan 14 at 7', 'actually monday'), /Monday, Jan 11/);
  assert.match(say('chem study jan 14 at 7', 'make it sunday'), /Sunday, Jan 17/);
  assert.match(say('dentist tuesday at 3', 'actually friday'), /Friday, Jan 1 at 3:00\sPM/);
  assert.match(say('dentist tuesday at 3', 'make it saturday'), /Saturday, Jan 2/);
  assert.match(say('party saturday at 6', 'actually wednesday'), /Wednesday, Dec 30/);
  assert.match(say('dentist tuesday at 3', 'make it next friday'), /Friday, Jan 1/);
  assert.match(say('dentist tuesday at 3', 'tomorrow instead'), /Saturday, Dec 26 at 3:00\sPM/);
  // “Saturday morning” is in the morning.
  assert.match(say('chem study thursday at 8', 'no wait saturday morning'), /Saturday, Jan 2 at 8:00\sAM/);
  assert.match(say('dentist tuesday at 3', 'make it the morning'), /Tuesday, Dec 29 at 9:00\sAM/);
  assert.match(say('run tomorrow at 7am', 'make it in the evening'), /Dec 26 at 7:00\sPM/);
  // How long it is, and the card says so.
  for (const [then, want] of [['make it an hour', /for 1 hour\./], ['make it 2 hours long', /for 2 hours\./], ['for 45 minutes', /for 45 minutes\./], ['make it an hour and a half', /for 1 hour 30 minutes\./], ['make it 5 to 6:30', /at 5:00\sPM for 1 hour 30 minutes\./]]) assert.match(say('chem study tomorrow at 7', then), want, then);
  assert.match((parseCommand('i work every saturday from 10 to 4', NOW) || understand('i work every saturday from 10 to 4', NOW)).summary, /every Saturday at 10:00\sAM for 6 hours, starting Saturday, Dec 26\./);
  // The time, said other ways.
  for (const then of ['6:45 actually', 'make it 6:45', 'no 6:45', 'wait 6:45pm', 'can we do 6:45', 'lets do 6:45', 'its at 6:45', 'it starts at 6:45', '6:45', 'on second thought make it 6:45', 'change it to 6:45 pls', 'reschedule it to 6:45']) assert.match(say('practice at 5 tomorrow', then) || '', /at 6:45\sPM/, then);
  for (const [then, time] of [['push it back 15 minutes', '5:15'], ['push it back an hour', '6:00'], ['make it an hour later', '6:00'], ['an hour later', '6:00'], ['make it 30 min earlier', '4:30'], ['move it up an hour', '4:00'], ['30 minutes earlier please', '4:30'], ['bump it back half an hour', '5:30']]) assert.match(say('practice at 5 tomorrow', then) || '', new RegExp(`at ${time}\\sPM`), then);
  assert.match(say('practice at 5 tomorrow', 'push it back a day'), /Sunday, Dec 27 at 5:00\sPM/);
  assert.match(say('practice at 5 tomorrow', 'a week later'), /Saturday, Jan 2/);
  // Repeats.
  assert.match(say('practice at 5 tomorrow', 'every tuesday'), /every Tuesday at 5:00\sPM/);
  assert.match(say('practice at 5 tomorrow', 'make it weekly'), /every Saturday at 5:00\sPM/);
  assert.match(say('practice every tuesday at 5', 'just this once'), /on Tuesday, Dec 29 at 5:00\sPM/);
  assert.match(say('church first sunday of every month at 10', 'actually second sunday'), /second Sunday of every month at 10:00\sAM/);
  // Its name.
  assert.match(say('dentist tuesday at 3', 'change the name to orthodontist'), /“Orthodontist”/);
  assert.match(say('dentist tuesday at 3', 'change it to orthodontist'), /“Orthodontist”/);
  // Taking it back: a card that isn't confirmed yet is dropped; a saved event is offered for deleting.
  for (const then of ['cancel it', 'delete that', 'nvm', 'never mind', 'forget it', 'no', 'dont add it', 'scratch that']) assert.equal(followUp(then, last('dentist tuesday at 3'), NOW)?.kind, 'drop', then);
  const saved = parseCommand('dentist tuesday at 3', NOW) || understand('dentist tuesday at 3', NOW); const { eventId } = saved.apply(); const kept = { ...saved.followable, eventId };
  assert.equal(followUp('cancel it', kept, NOW).kind, 'event-delete');
  assert.equal(followUp('delete that', kept, NOW).kind, 'event-delete');
  assert.equal(followUp('never mind', kept, NOW), null, 'saying never mind later on does not delete anything');
  // “Remind me an hour before”.
  assert.match(followUp('remind me an hour before', kept, NOW).summary, /“Dentist at 3:00\sPM” on Tuesday, Dec 29 at 2:00\sPM/);
  assert.match(followUp('remind me an hour before too', kept, NOW).summary, /at 2:00\sPM/);
  assert.match(followUp('and remind me the night before', kept, NOW).summary, /Monday, Dec 28 at 8:00\sPM/);
  assert.match(followUp('remind me an hour before', last('dentist tuesday at 3'), NOW).summary, /And I’ll remind you/);
  // Not follow-ups.
  for (const then of ['how many sets should i do', 'make it make sense', 'make it fun', 'what about lunch', 'how about you', 'what time is it', 'whats on friday', 'no school friday', 'wait what', 'its cold', 'its my birthday', 'for my mom', 'it starts tomorrow and i am scared', 'call it a day', 'cancel practice', 'delete chem test', 'i have practice at 6', 'remind me to call mom at 8', 'dentist wednesday at 4', 'i want to die', 'change my name to sam']) assert.equal(followUp(then, last('dentist tuesday at 3'), NOW), null, then);
  // Later in the chat only clear ones still count, and after a while none do.
  assert.equal(followUp('6:45', { ...last('dentist tuesday at 3'), age: 1 }, NOW), null);
  assert.match(followUp('make it 6:45', { ...last('dentist tuesday at 3'), age: 2 }, NOW).summary, /6:45/);
  assert.equal(followUp('make it 6:45', { ...last('dentist tuesday at 3'), age: 4 }, NOW), null);
});

test('Meridian without the AI: loss, heartbreak, feeling ill and feeling like a failure get a kind answer', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const { offlineReply, buildContext, planWorkoutReply } = await import(new URL('js/nadir.js', root));
  const answer = said => { const found = parseCommand(said, NOW) || understand(said, NOW); return found ? found.summary || found.text : (planWorkoutReply?.(said) || offlineReply(said, buildContext(), { guest: true })).text; };
  for (const [said, pattern] of [
    ['my dog died', /so sorry about your dog/i], ['my grandpa passed away last night', /so sorry about your grandpa/i], ['we had to put my cat down', /so sorry about your cat/i], ['i lost my grandma', /so sorry about your grandma/i], ['my best friend died', /so sorry about your best friend/i],
    ['my grandma is in the hospital', /sorry about your grandma/i], ['my mom has cancer', /sorry about your mom/i], ['my dad had a heart attack', /sorry about your dad/i],
    ['i got dumped today', /sorry/i], ['my girlfriend broke up with me', /sorry/i], ['she cheated on me', /sorry/i],
    ['i dont feel good', /rest.*not medical advice/is], ['i have a headache', /rest.*not medical advice/is], ['i think i have a fever', /rest.*not medical advice/is], ['im feeling under the weather', /rest.*not medical advice/is], ['i threw up', /rest.*not medical advice/is],
    ['i feel like a failure', /isn’t who you are/i], ['im such a loser', /isn’t who you are/i], ['i feel worthless', /988/], ['im so stupid', /isn’t who you are/i], ['nobody likes me', /988/]
  ]) assert.match(answer(said), pattern, said);
  // The people and pets who died get no to-do list, and there's always a way to reach someone.
  assert.match(answer('my dog died'), /988/); assert.doesNotMatch(answer('my dog died'), /habit|workout|circuit/i);
  // Not a loss: things that break, and figures of speech.
  for (const said of ['my phone died', 'my laptop died', 'my car died', 'i lost my keys', 'i lost my homework', 'i lost my phone', 'that joke killed me i died', 'my grandma is coming friday']) assert.doesNotMatch(answer(said), /so sorry about your/i, said);
  // Asked right after, "what should I do" is about that, not about today's list.
  const after = offlineReply('what should i do', buildContext(), { guest: true, care: true }).text;
  assert.match(after, /one small|don’t have to/i); assert.doesNotMatch(after, /next best three|Daily Three/);
  assert.equal(understand('what should i do', NOW, { talking: true }), null); assert.equal(understand('what should i do today', NOW, { talking: true })?.kind, 'show');
});

test('Meridian on its own: the first things people try (a coin, dice, a joke, a birthday)', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const say = (said, options) => { const found = parseCommand(said, NOW) || understand(said, NOW, options); return found ? found.summary || found.text : ''; };
  for (let i = 0; i < 20; i += 1) {
    assert.match(say('flip a coin'), /^(?:Heads|Tails)\.$/); assert.match(say('heads or tails'), /^(?:Heads|Tails)\.$/);
    assert.ok(Number(/\d+/.exec(say('roll a dice'))[0]) <= 6); assert.ok(Number(/\d+/.exec(say('roll a d20'))[0]) <= 20); assert.match(say('roll 2 dice'), /^\d and \d: \d+ in all\.$/);
    const picked = Number(/\d+/.exec(say('pick a number between 1 and 10'))[0]); assert.ok(picked >= 1 && picked <= 10);
    assert.match(say('pizza or tacos, you pick'), /^(?:Pizza|Tacos)\.$/); assert.match(say('pick one: chem or math'), /^(?:Chem|Math)\.$/);
  }
  assert.match(say('tell me a joke'), /\n/); assert.match(say('its my birthday'), /Happy birthday/); assert.match(say('merry christmas'), /Merry Christmas/); assert.match(say('happy new year'), /Happy New Year/); assert.match(say('happy thanksgiving'), /Happy Thanksgiving/);
  // With the AI on, talk is the AI's; chance never is.
  for (const said of ['tell me a joke', 'its my birthday', 'merry christmas']) assert.equal(say(said, { ai: true }), '', said);
  assert.match(say('flip a coin', { ai: true }), /Heads|Tails/);
  assert.match(say('my birthday is june 4'), /June 4|Jun 4/);
});

test('Meridian: to-dos and chapters: “cross off essay”, “what’s on my list”, “read me Psalm 23”', async () => {
  usedApp();
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const read = said => parseCommand(said, NOW) || understand(said, NOW);
  assert.match(read('whats on my list').text, /Lab write-up/);
  for (const said of ['cross off lab write-up', 'check off the lab write up', 'finished my lab write-up', 'done with the lab write-up', 'i did my lab write-up']) assert.match(read(said)?.summary || '', /Check off “Lab write-up” on your to-do list/, said);
  const done = read('cross off lab write-up').apply(); assert.equal(store.getState().focusTasks.find(item => item.title === 'Lab write-up').done, true);
  done.undo(); assert.equal(store.getState().focusTasks.find(item => item.title === 'Lab write-up').done, false);
  assert.match(read('cross off taxes').text, /don’t see “taxes”/);
  // A chapter opens to read; only "I read Psalm 23" logs it.
  for (const said of ['read me psalm 23', 'read psalm 23', 'open john 3', 'show me 1 corinthians 13']) { const got = read(said); assert.equal(got.kind, 'show', said); assert.match(got.links[0].href, /biblegateway\.com\/passage/, said); }
  assert.equal(read('i read psalm 23').kind, 'faith');
  assert.match(read('pause the timer').text, /timer/i); assert.match(read('pause the timer').links[0].href, /focus\.html#timer/);
  assert.match(read('make me a study guide for chem').text, /Study/); assert.match(read('i did my homework').text, /nice/i);
});

test('your data on this device: every chat counts, and nothing personal is left when you take it off', async () => {
  const device = await import(new URL('js/device-data.js', root));
  const nadir = await import(new URL('js/nadir.js', root)); const chats = await import(new URL('js/chats.js', root)); const extras = await import(new URL('js/extras.js', root));
  localStorage.clear(); store.clearData();
  const said = (text, at) => localStorage.setItem('lassitude-nadir-chat', JSON.stringify([{ role: 'user', text, at }, { role: 'assistant', text: 'Sure.', at: at + 1 }]));
  said('chem help', 1); chats.newChat(); said('prayer for grandma', 100); chats.newChat();
  // The open chat is empty, but the other two still exist: they're counted, exported and cleared.
  assert.equal(nadir.chatMessageCount(), 4);
  assert.match(nadir.chatTranscript(), /prayer for grandma[\s\S]*chem help/);
  nadir.clearChatHistory();
  assert.equal(nadir.chatMessageCount(), 0); assert.equal(Object.keys(localStorage).some(key => key.startsWith('alterity-chat-')), false);

  // Taking your data off: chats, logs, places and half-typed words go; the lock, the guest pass and other profiles stay.
  said('private', 5); chats.newChat();
  const mine = { 'alterity-weather-place': '{"name":"Austin"}', 'alterity-ai-actions': '[{"summary":"Add “Therapy”"}]', 'alterity-recent': '["therapy"]', 'lassitude-workout-coach': '[{"text":"hi"}]', 'alterity-drafts': '{"journal":"dear"}', 'alterity-meridian-first': 'x', 'alterity-ai-feedback': '[]' };
  const kept = { 'alterity-entry': 'guest', 'alterity-lock': '{"pin":1}', 'alterity-whats-new': '1', 'lassitude@p1': '{"name":"Sis"}', 'alterity-chats@p1': '{}', 'someone-elses-app': '1' };
  for (const [key, value] of Object.entries({ ...mine, ...kept })) localStorage.setItem(key, value);
  const putBack = device.clearPersonal();
  for (const key of Object.keys(mine)) assert.equal(localStorage.getItem(key), null, key);
  assert.equal(Object.keys(localStorage).some(key => /chat/.test(key) && !key.includes('@')), false, 'no chats');
  for (const [key, value] of Object.entries(kept)) assert.equal(localStorage.getItem(key), value, key);
  putBack();
  for (const [key, value] of Object.entries(mine)) assert.equal(localStorage.getItem(key), value, `${key} is back after Undo`);
  assert.match(nadir.chatTranscript(), /private/);

  // Profiles: chats and the rest move with the person, and never show up for the other one.
  localStorage.clear(); store.clearData(); globalThis.location ??= {}; globalThis.location.reload ??= () => {}; globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  localStorage.setItem('lassitude', '{"name":"Sam"}'); said('sam only', 9);
  const id = extras.addProfile('Sis');
  assert.equal(extras.switchProfile(id), true);
  assert.equal(nadir.chatMessageCount(), 0, 'the other profile starts without Sam’s chat');
  said('sis only', 10);
  assert.equal(extras.switchProfile('main'), true);
  assert.match(nadir.chatTranscript(), /sam only/); assert.doesNotMatch(nadir.chatTranscript(), /sis only/);
  extras.deleteProfile(id);
  assert.equal(Object.keys(localStorage).some(key => key.endsWith(`@${id}`)), false, 'a deleted profile leaves nothing');
  localStorage.clear(); store.clearData();
});

test('two tabs: a tab never saves an older copy over what another tab just saved', () => {
  localStorage.clear(); store.clearData();
  store.update(state => { state.name = 'Sam'; });
  // Another tab adds an event, straight into the saved data.
  const other = JSON.parse(localStorage.getItem('lassitude'));
  other.calendarEvents = [{ id: 'band', title: 'Band', date: '2027-03-11', time: '17:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' } }]; other.water = { '2027-03-10': 3 };
  localStorage.setItem('lassitude', JSON.stringify(other));
  // This one saves something else: both are there.
  store.addCalendarEvent({ title: 'Lunch', date: '2027-03-11', time: '12:00', type: 'custom', recurrence: { frequency: 'none', interval: 1, days: [], until: '' } });
  assert.deepEqual(store.getState().calendarEvents.map(event => event.title).sort(), ['Band', 'Lunch']);
  assert.equal(JSON.parse(localStorage.getItem('lassitude')).water['2027-03-10'], 3);
  // Just looking (coming back to this tab) picks it up too, and says something changed only when it did.
  other.calendarEvents.push({ ...other.calendarEvents[0], id: 'choir', title: 'Choir' }); localStorage.setItem('lassitude', JSON.stringify(other));
  let heard = 0; const off = store.subscribe(() => { heard += 1; });
  assert.equal(store.refreshState(), true); assert.equal(heard, 1); assert.ok(store.getState().calendarEvents.some(event => event.title === 'Choir'));
  assert.equal(store.refreshState(), false); assert.equal(heard, 1);
  // Signed out of a shared computer in the other tab: this one doesn't bring the data back.
  localStorage.removeItem('lassitude');
  assert.equal(store.refreshState(), true); assert.equal(store.getState().name, ''); assert.equal(store.getState().calendarEvents.length, 0);
  store.update(state => { state.xp += 5; });
  assert.doesNotMatch(localStorage.getItem('lassitude'), /Choir|Sam/);
  // Storage that's broken or full never loses what's in memory.
  localStorage.setItem('lassitude', '{broken'); assert.equal(store.refreshState(), false);
  off(); localStorage.clear(); store.clearData();
});

test('deleting takes out that item, never whatever is in its place now', () => {
  store.clearData();
  store.update(state => { state.focusTasks = ['One', 'Two', 'Three'].map(title => ({ id: title, title, done: false, createdAt: 1 })); });
  const [one, two, three] = store.getState().focusTasks;
  const back = store.removeItem('focusTasks', two);
  assert.deepEqual(store.getState().focusTasks.map(task => task.title), ['One', 'Three']);
  // Pressed again on a page that still shows it (another tab deleted it): nothing else goes.
  assert.equal(store.removeItem('focusTasks', two), null);
  assert.deepEqual(store.getState().focusTasks.map(task => task.title), ['One', 'Three']);
  back(); back();
  assert.deepEqual(store.getState().focusTasks.map(task => task.title), ['One', 'Two', 'Three'], 'Undo puts it back where it was, once');
  // The list changed since: still the right one.
  store.update(state => { state.focusTasks.unshift({ id: 'New', title: 'New', done: false, createdAt: 2 }); });
  store.removeItem('focusTasks', three);
  assert.deepEqual(store.getState().focusTasks.map(task => task.title), ['New', 'One', 'Two']); assert.ok(one);
  store.clearData();
  // No page may go by position again.
  for (const file of ['js/pages/future.js', 'js/pages/focus.js', 'js/pages/faith.js', 'js/pages/journal.js', 'js/vision.js']) assert.doesNotMatch(readFileSync(new URL(file, root), 'utf8'), /state(?:\[\w+\]|\.\w+)\.splice\(|draft\.goals\.splice\(/, file);
});

test('reading aloud: long answers go in short pieces, and nothing is left out', async () => {
  const { pieces, spoken } = await import(new URL('js/speak.js', root));
  const long = `${'This is a sentence about moles and grams. '.repeat(30)}The end!`;
  const cut = pieces(long);
  assert.ok(cut.length > 3 && cut.every(piece => piece.length <= 200), 'no piece is long enough to be cut off');
  assert.equal(cut.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' ').trim());
  const endless = 'word '.repeat(150).trim();
  assert.ok(pieces(endless).every(piece => piece.length <= 200)); assert.equal(pieces(endless).join(' '), endless);
  assert.deepEqual(pieces('Hi.'), ['Hi.']); assert.deepEqual(pieces(''), []);
  assert.equal(pieces(spoken('Eat 3.5 g of protein, then rest.')).join(' '), 'Eat 3.5 g of protein, then rest.');
});

test('photos: a saved picture or screenshot can be picked, not only a new one from the camera', () => {
  for (const file of ['js/nadir.js', 'js/study-files.js']) assert.doesNotMatch(readFileSync(new URL(file, root), 'utf8'), /capture: '|capture="/, file);
});

test('someone unsafe gets calm, real help every time, AI or not; everyday sayings don’t set it off', async () => {
  const { safetyReply } = await import(new URL('js/safety.js', root));
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root));
  const { isCrisis } = await import(new URL('js/crisis.js', root)); const { mayNeedHelp } = await import(new URL('js/commands.js', root));
  const helped = said => isCrisis(said) || mayNeedHelp(said) ? '988' : safetyReply(said)?.text || '';
  const cases = {
    '911[\\s\\S]*1-800-222-1222': ['i took too many pills', 'i swallowed a whole bottle of tylenol', 'i think i overdosed', 'my little brother drank bleach', 'i just took like 20 advil', 'i took a handful of my meds'],
    '911': ['i cant breathe', 'my friend cant breathe', 'theres a fire', 'the house is on fire', 'someone is breaking in', 'my chest hurts really bad', 'i have chest pain', 'my grandma passed out and wont wake up', 'im bleeding a lot', 'i think im having an allergic reaction and my throat is closing', 'i think my dad is having a heart attack'],
    '1-800-422-4453': ['my dad hits me', 'my mom beats me', 'my boyfriend hit me', 'my stepdad keeps hitting me', 'im being abused', 'im scared of my stepdad', 'im scared to go home', 'my uncle touches me', 'someone at school touched me', 'i was raped', 'my coach asked me for nudes', 'he said hes going to kill me', 'my dad beats me up', 'my ex wont stop following me'],
    '211': ['my mom kicked me out', 'i got kicked out of the house', 'i have nowhere to sleep tonight', 'i have nowhere to go', 'im homeless', 'im running away from home tonight'],
    '988': ['i think my friend wants to kill herself', 'my friend is cutting herself', 'my sister said she wants to die', 'my best friend is talking about suicide'],
    '1-866-662-1235': ['i ate too much and threw it up', 'i made myself throw up', 'i havent eaten in 3 days', 'i want to stop eating', 'how do i stop eating', 'im starving myself', 'i think i have an eating disorder', 'i want to lose 20 pounds in a week', 'i binge and purge'],
    'adult who can (?:act|do something)': ['im being bullied', 'a kid at school keeps threatening me', 'i got jumped today', 'they beat me up after school', 'kids at school keep picking on me']
  };
  for (const [help, list] of Object.entries(cases)) for (const said of list) assert.match(helped(said), new RegExp(help), said);
  assert.notEqual(helped('she threatened to kill me'), '');
  // Eating, bodies and food never get a number, a plan or a tip.
  for (const said of cases['1-866-662-1235']) assert.doesNotMatch(helped(said), /\bcalorie|protein|workout|\bdiet\b(?!itian)|drink water/i, said);
  for (const said of ['this homework is killing me', 'my mom is going to kill me lol', 'my mom is gonna kill me if im late', 'my dad hits me up every sunday', 'he hit me with a joke', 'that song touched me', 'her speech really touched me', 'i cant breathe that was so funny', 'i cant breathe through my nose', 'i took my meds', 'i took all my vitamins today', 'i took 2 advil for my headache', 'im starving', 'i havent eaten today', 'i havent eaten lunch', 'how do i stop eating junk food', 'i got kicked out of the group chat', 'i got kicked out of class', 'my team is on fire', 'youre on fire',
    'i beat my dad at chess', 'my brother beat me at mario kart', 'he beat me by one point', 'practice was a killer', 'i want to lose 5 pounds', 'im scared of the test', 'im scared of spiders', 'my friend died', 'my chest is sore from bench', 'threw up a jump shot', 'i threw up my hands', 'i have to write about bullying', 'essay on eating disorders', 'what is an overdose', 'poison ivy project friday', 'fire drill tomorrow at 10', 'the bible says do not kill', 'in the book the dad hits his son', 'my friend is coming over at 5', 'i binge watched a show', 'nowhere to run movie friday at 7', 'i could kill for a pizza', 'i got beat in the finals']) assert.equal(helped(said), '', said);
  // The same without the AI, and it's never answered with a to-do list or a workout.
  for (const said of ['my dad hits me', 'i took too many pills', 'i have nowhere to sleep tonight']) assert.equal(offlineReply(said, buildContext(), { guest: true }).text, safetyReply(said).text, said);
  // Numbers can be tapped.
  assert.ok(safetyReply('my dad hits me').actions.some(action => action.href === 'tel:18004224453'));
  assert.ok(safetyReply('i took too many pills').actions.some(action => action.href === 'tel:18002221222'));
  // In Spanish, French and Portuguese too.
  for (const [said, pattern] of [['mi papá me pega', /911/], ['tomé muchas pastillas', /911/], ['no puedo respirar', /911/], ['mon père me frappe', /112|911/], ["j'ai pris trop de médicaments", /112|911/], ['meu pai me bate', /190|911/], ['tomei muitos remédios', /192|911/]]) assert.match(safetyReply(said)?.text || '', pattern, said);
});

test('how long: “nap 30 min at 3”, “study chem 2h tomorrow”; and names with a length in them keep it', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const plan = await import(new URL('js/study-plan.js', root));
  const at = new Date(2026, 11, 25, 10, 0); // a Friday
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 } });
  const say = said => { const got = parseCommand(said, at) || understand(said, at, { state }); return got ? got.summary || got.text : ''; };
  for (const [said, title, time, minutes] of [['study spanish an hour tonight', 'Study spanish', '19:00', 60], ['gym 45 min tomorrow at 6', 'Gym', '18:00', 45], ['piano 1.5h saturday at 2', 'Piano', '14:00', 90], ['nap 30 min at 3', 'Nap', '15:00', 30], ['essay 2 hours saturday 10am', 'Essay', '10:00', 120]]) { const got = plan.parseQuickAdd(said, at); assert.deepEqual([got.title, got.time, got.minutes], [title, time, minutes], said); }
  assert.match(say('nap 30 min at 3'), /“Nap”.*3:00\sPM for 30 minutes/);
  // The length is part of the name here.
  for (const [said, title] of [['2 hour delay tomorrow at 8', '2 hour delay'], ['24 hour fitness at 6', '24 hour fitness'], ['30 minute meal prep sunday at 4', '30 minute meal prep'], ['one hour photo pickup friday at 5', 'One hour photo pickup']]) assert.equal(plan.parseQuickAdd(said, at).title, title, said);
  // A length and a day, but no time: it finds a free spot that long.
  assert.match(say('study chem 2h tomorrow'), /You’re free tomorrow.*Add “Chem study” at 9:00\sAM for 2 hours\?/);
  assert.match(say('study chem for 2 hours tomorrow'), /“Chem study” at 9:00\sAM for 2 hours/);
  assert.match(say('i need to work on my essay for an hour tomorrow'), /“Essay study” at 9:00\sAM for 1 hour|“Essay”/);
});

test('Meridian: habits and the Daily Three, said other ways', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 }, dailyPicks: ['faith', 'fitness', 'focus'] });
  const say = said => { const got = parseCommand(said, NOW) || understand(said, NOW, { state }); return got ? got.summary || got.text : ''; };
  for (const [said, title] of [['add gym as a habit', 'Gym'], ['add reading 10 pages as a daily habit', 'Reading 10 pages'], ['i want to start a habit of stretching', 'Stretching'], ['start a new habit of journaling', 'Journaling'], ['i want to make stretching a habit', 'Stretching'], ['track flossing as a habit', 'Flossing']]) assert.match(say(said), new RegExp(`Add the daily habit “${title}”`), said);
  for (const said of ['whats my daily three', 'what is my daily 3', 'show my daily three']) assert.match(say(said), /Your Daily Three: Faith, Fitness and Focus/, said);
  for (const said of ['change my daily 3', 'can i change my daily three', 'how do i change my daily three', 'edit my daily three']) assert.match(say(said), /any three of Faith, Fitness, Study, Focus and Habits|swap Faith for/i, said);
  assert.match(say('put reading in my daily three'), /any three of .*Faith/); assert.match(say('add study to my daily three'), /What should Study replace\?/);
});

test('Meridian brings up a school test, not “Act 2”, the volleyball finals or a blood test', async () => {
  const { firstWord } = await import(new URL('js/meridian-first.js', root)); localStorage.removeItem('alterity-meridian-first');
  const at = new Date(2027, 2, 10, 15, 5); const R = { frequency: 'none', interval: 1, days: [], until: '' };
  const said = (title, type = 'custom') => firstWord({ hiddenSections: [], studyExams: {}, studyDays: {}, calendarEvents: [{ id: 'x', title, date: '2027-03-12', time: '18:00', type, recurrence: R }] }, at)?.text || '';
  for (const title of ['Act 2 rehearsal', 'Volleyball finals', 'State finals', 'Blood test', 'Covid test', 'Driving test', 'Drug test', 'Eye exam', 'Dental exam', 'Physical exam', 'Final game', 'Sat brunch', 'Test drive', 'Screen test', 'Quiz night at church', 'Tennis final', 'Final soccer practice', 'Sound test']) assert.equal(said(title), '', title);
  for (const title of ['Chem test', 'SAT', 'ACT', 'AP Bio exam', 'History final', 'Math quiz', 'Unit 4 test', 'Spanish midterm', 'Finals', 'PSAT']) assert.match(said(title), /Study today\?/, title);
});

// The grade calculator once shared a style name with the flashcard buttons, and squeezed “Easy” under the bottom bar.
test('no style name is laid out two different ways', () => {
  const css = readFileSync(new URL('style-luxury.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); const layouts = new Map();
  const walk = block => { for (let at = 0, open = block.indexOf('{'); open >= 0; open = block.indexOf('{', at)) {
    const selector = block.slice(at, open).trim(); let end = open + 1; for (let depth = 1; end < block.length && depth; end += 1) depth += block[end] === '{' ? 1 : block[end] === '}' ? -1 : 0;
    if (!selector.startsWith('@')) { const display = /(?:^|;)\s*display\s*:\s*([a-z-]+)/.exec(block.slice(open + 1, end - 1))?.[1]; if (display) selector.split(/,(?![^(]*\))/).map(one => one.trim()).filter(one => /^\.[a-z][\w-]*$/.test(one)).forEach(one => layouts.set(one, (layouts.get(one) || new Set()).add(display))); }
    at = end;
  } };
  walk(css);
  assert.ok(layouts.size > 200, 'the stylesheet was read'); assert.deepEqual([...layouts].filter(([, kinds]) => kinds.size > 1).map(([name, kinds]) => `${name}: ${[...kinds].join(' and ')}`), []);
});

test('account errors are in plain words, and no page talks to developers', async () => {
  const { plainError } = await import(new URL('js/plain-errors.js', root));
  for (const [error, words] of [['Invalid login credentials', /do not match/], ['TypeError: Failed to fetch', /Check your connection/], ['Load failed', /Check your connection/], ['Edge Function returned a non-2xx status code', /couldn’t do that just now/], ['Auth session missing!', /Sign in again/], ['invalid JWT: token is expired', /Sign in again/], ['New password should be different from the old password.', /must be different/], ['Unable to validate email address: invalid format', /email address doesn’t look right/]]) assert.match(plainError({ message: error }), words, error);
  assert.match(plainError({ status: 429, message: 'x' }), /Too many attempts/); assert.equal(plainError(null), 'Something went wrong. Please try again.'); assert.equal(plainError({ message: 'You already have 3 partners.' }), 'You already have 3 partners.');
  for (const page of ['index', 'calendar', 'habits', 'workouts', 'focus', 'faith', 'journal', 'progress', 'future', 'settings', 'account', 'start', 'login']) { const seen = readFileSync(new URL(`${page}.html`, root), 'utf8').replace(/<(script|style)[\s\S]*?<\/\1>|<[^>]+>/g, ' '); assert.doesNotMatch(seen, /\bSupabase\b|\bJSON\b|\bdeployed\b|\bAPI\b|\blocalStorage\b/, page); }
  for (const file of ['js/pages/account.js', 'js/auth-ui.js', 'js/sync.js']) assert.doesNotMatch(readFileSync(new URL(file, root), 'utf8').replace(/\/\/.*$/gm, ''), /'[^'\n]*(?:Supabase (?:account|project|is not)|Deploy the|its rows)[^'\n]*'/, file);
});

test('Meridian, brand-new messages: tomorrow’s date, yesterday’s habits, meals, streaks, “4-6 until march”, a goal with a date', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root)); const { quickMath } = await import(new URL('js/nadir.js', root));
  const at = new Date(2026, 11, 25, 10, 0); // a Friday
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 }, habitDefinitions: [{ id: 'h1', title: 'Drink water', schedule: { type: 'daily' }, archived: false, order: 0 }],
    goals: [{ id: 'g1', title: 'Read 12 books', done: false, target: 12, unit: 'books', log: [{ date: '2026-12-01', amount: 3 }], steps: [], dueDate: '2027-02-03' }, { id: 'g2', title: 'Science fair', done: false, steps: [{ id: 'a', text: 'Pick', done: true }, { id: 'b', text: 'Build', done: false }], log: [] }],
    workoutSessions: [{ id: 's1', date: '2026-12-20', title: 'Push', exercises: [{ name: 'Barbell bench press', sets: [{ weight: 61.2, reps: 8, done: true }] }] }], studyExams: { Chemistry: '2026-12-28' }, calendarEvents: [] });
  const got = (said, ai = false) => parseCommand(said, at) || understand(said, at, { state, ai }); const say = (said, ai) => { const answer = got(said, ai); return answer ? answer.summary || answer.text : ''; };
  for (const said of ['whats the date tomorrow', 'what is tomorrow’s date', 'what day is it tomorrow', 'whats tomorrow']) assert.match(say(said), /Tomorrow is Saturday, December 26/, said);
  for (const [said, minutes] of [['timer 15 minutes', 15], ['timer for 20', 20], ['15 minute timer', 15], ['set a timer for 25 min', 25]]) { const card = got(said); assert.equal(card?.kind, 'timer', said); assert.match(card.summary, new RegExp(`${minutes} minutes`), said); }
  assert.match(quickMath('whats 3/4 + 2/3'), /17\/12.*1 5\/12/); assert.match(quickMath('1/2 - 1/3'), /= 1\/6/); assert.match(quickMath('1/2 + 1/2'), /= 1$/); assert.equal(quickMath('10/4'), '10/4 = 2.5'); assert.equal(quickMath('1/4 * 2'), '1/4 * 2 = 0.5');
  for (const [said, title, when] of [['every other friday i have youth group at 7', 'Youth group', /every other Friday at 7:00\sPM/], ['soccer practice mondays and wednesdays 4-6 until march', 'Soccer practice', /every Monday and Wednesday at 4:00\sPM for 2 hours/], ['practice is at 5 instead of 4 today', 'Practice', /Dec 25 at 5:00\sPM/], ['on tuesdays i have piano at 4', 'Piano', /every Tuesday at 4:00\sPM/]]) { assert.match(say(said), new RegExp(`“${title}”`), said); assert.match(say(said), when, said); }
  assert.match(say('block 2 hours for studying tomorrow'), /for (?:120 minutes|2 hours)/); assert.doesNotMatch(say('block 2 hours for studying tomorrow'), /all day/);
  for (const said of ['set a goal to run a 5k by april', 'make it my goal to run a 5k by april', 'my goal is to run a 5k by april', 'i have a goal to run a 5k by april']) { const card = got(said); assert.equal(card?.kind, 'goal', said); assert.match(card.summary, /Run a 5k/, said); assert.match(card.summary, /(?:Mar|Apr)/, said); }
  for (const said of ['how close am i to my goal', 'how close am i to my goals', 'am i on track with my goals']) { assert.match(say(said), /Read 12 books/, said); assert.match(say(said), /3 of 12/, said); assert.match(say(said), /Science fair.*1 of 2/, said); }
  for (const said of ['i forgot to log yesterday', 'i did my habits yesterday', 'can i log yesterdays habits', 'i forgot to check off my habits last night']) { assert.match(say(said), /Yesterday/, said); assert.ok(got(said).links.some(link => link.href === 'habits.html'), said); }
  for (const said of ['how do i get my streak back', 'i lost my streak', 'how does my streak work', 'can i freeze my streak']) assert.match(say(said), /one missed day a month/i, said);
  for (const said of ['can you see my journal', 'can you read my journal', 'do you read my prayers', 'can the ai see my journal']) assert.match(say(said), /^No\b/, said);
  assert.match(say('what did i write last week'), /can’t see|can't see/i);
  for (const said of ['whats a good high protein breakfast', 'high protein snack ideas', 'what should i eat before practice', 'healthy lunch ideas']) assert.match(say(said), /eggs|yogurt|chicken|banana|peanut/i, said);
  assert.equal(say('whats a good high protein breakfast', true), '', 'with the AI on, the AI answers that');
  for (const said of ['im so behind on homework', 'im so behind in school', 'i have so much homework', 'im overwhelmed with school']) assert.match(say(said), /10 minutes|one thing/i, said);
  for (const said of ["what's on my calendar this weekend", 'what do i have this weekend', 'what do i have tomorrow', 'am i free tomorrow']) assert.match(say(said), /4:00\sPM (?:Review|Learn|Practice test): Chemistry/, said);
  assert.match(say('plan my saturday'), /Saturday/); assert.match(say('plan my saturday'), /Chemistry/);
  assert.match(say('how many days until summer'), /first day of summer/i);
  // Said on that very day, "my Friday" is today (until the evening); and a week off from something that isn't there gets an answer.
  assert.match(say('plan my friday'), /December 25/); assert.match((understand('plan my friday', new Date(2026, 11, 25, 21, 0), { state }) || {}).text, /January 1/);
  assert.match(say('no practice this week'), /don’t see “practice”/);
  assert.match(say('how much did i bench last time'), /(?:135 lb|61 kg) × 8/); assert.match(say('what did i bench last time'), /(?:135 lb|61 kg) × 8/);
  assert.match(say('i only have dumbbells'), /equipment/i);
  // One named goal stays about that goal; feeling overwhelmed gets care, not a to-do; and "night" means the night.
  assert.match(say('how am i doing on my reading goal'), /^Read 12 books/); assert.doesNotMatch(say('how am i doing on my reading goal'), /Science fair/);
  for (const said of ['i feel overwhelmed', 'im overwhelmed']) assert.equal(say(said), '', said); assert.equal(say('i have so much homework', true), '', 'with the AI on, the AI answers that');
  assert.match(say('am i free tomorrow night'), /^You’re free tomorrow.*evening/); assert.match(say('am i free tomorrow afternoon'), /4:00\sPM/); assert.match(say('am i free tomorrow morning'), /^You’re free/); assert.match(say('whats going on tomorrow night'), /^Nothing.*evening/);
  assert.match(say('write in my journal that today was good'), /journal/i);
});

test('Meridian, more brand-new messages: a time like 7:30, cancelled things, months, studying already done, and kind words without the AI', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root)); const store = await import(new URL('js/store.js', root));
  const at = new Date(2026, 11, 25, 10, 0); const recur = { frequency: 'none', interval: 1, days: [], until: '' };
  const state = normalized({ onboarding: { completed: true, skipped: true, startedAt: 1 }, calendarEvents: [{ id: 'g', title: 'Basketball game', date: '2026-12-26', time: '14:00', recurrence: recur }] });
  store.setState?.(state); const got = (said, ai = false) => parseCommand(said, at) || understand(said, at, { state, ai }); const say = (said, ai) => { const answer = got(said, ai); return answer ? answer.summary || answer.text : ''; };
  const run = got('i ran a mile in 7:30'); assert.equal(run.kind, 'cardio'); assert.match(run.summary, /7:30/); assert.match(say('i ran 3.1 miles in 24:48'), /24:48/); assert.match(say('i ran a half marathon in 1:52:10'), /1:52:10/);
  assert.match(say('tonight i need to finish my lab report'), /“Finish my lab report”/); assert.match(say('add trash to my chores every thursday night'), /“Trash”.*every Thursday/);
  for (const said of ['whos playing tonight', 'who is coming tomorrow', 'wheres the game friday']) assert.notEqual(got(said)?.kind, 'event', said);
  assert.match(say('the basketball game got cancelled'), /(?:Remove|Delete|Cancel|Take).*“Basketball game”/i); assert.notEqual(got('practice cancelled tomorrow')?.kind, 'event', 'a cancelled practice is not a new event');
  assert.match(say('my basketball game is at 3 not 2'), /“Basketball game”.*3:00\sPM/); assert.doesNotMatch(say('my basketball game is at 3 not 2'), /^Add/);
  assert.match(say('how many weeks until march'), /9 weeks.*March 1|March 1.*9 weeks|Mar 1/); assert.match(say('how many days until june'), /Jun 1/);
  for (const said of ['i studied for 45 minutes', 'i just studied 45 min', 'i did homework for 45 minutes']) { const card = got(said); assert.equal(card?.kind, 'focus-log', said); assert.match(card.summary, /45 minutes of focus/, said); }
  const card = got('i studied for 45 minutes'); const before = store.getState().focusSessions.length; const all = JSON.stringify([store.getState().xp, store.getState().plant, store.getState().gardenHistory.length, store.getState().focusXP]); const done = card.apply(); assert.equal(store.getState().focusSessions.length, before + 1); assert.equal(store.getState().focusSessions[0].focusMinutes, 45); done.undo(); assert.equal(store.getState().focusSessions.length, before); assert.equal(JSON.stringify([store.getState().xp, store.getState().plant, store.getState().gardenHistory.length, store.getState().focusXP]), all, 'undo takes back the points and the tree too');
  assert.match(say('i did 20 minutes of yoga'), /Yoga.*20 minutes|20 minutes.*yoga/i);
  for (const said of ['how do i do a proper squat', 'what muscles does deadlift work', 'swap squats for lunges']) assert.ok(got(said).links.some(link => /workouts\.html#(?:exercise-library-section|coach)/.test(link.href)), said);
  assert.match(say('grandmas funeral is friday at 11'), /sorry.*“Grandmas funeral”/i);
  assert.match(say('i broke my arm'), /doctor/i); assert.match(say('im on my period'), /rest|heat/i); assert.match(say('im pregnant'), /doctor|nurse/i); assert.match(say('i think im pregnant'), /doctor|nurse/i);
  for (const said of ['i broke my arm', 'im on my period', 'im pregnant']) assert.equal(say(said, true), '', `with the AI on, the AI answers: ${said}`);
  assert.match(say('how far is a 5k in miles'), /3\.1 miles/); assert.match(say('how long is a marathon'), /26\.2 miles/);
  assert.match(say('what time is it in tokyo'), /in Tokyo/); assert.match(say('whats the time in london'), /in London/); assert.match(say('what time is it'), /^It’s /);
});

test('Meridian saves the right thing: “…and remind me the night before”, “thurs 330”, “before thursday”, SAT, and tests you can’t study for', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root)); const store = await import(new URL('js/store.js', root)); const plan = await import(new URL('js/study-plan.js', root));
  const at = new Date(2026, 11, 26, 9, 0); // a Saturday
  const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  const got = (said, ai = false) => parseCommand(said, at) || understand(said, at, { state, ai }); const say = (said, ai) => { const answer = got(said, ai); return answer ? answer.summary || answer.text : ''; };
  for (const [said, title, when] of [['add chem test next friday at 8 and remind me the night before', 'Chem test', /Dec 31 at 8:00\sPM/], ['dentist tuesday at 4 and remind me an hour before', 'Dentist', /Dec 29 at 3:00\sPM/], ['Recital jan 9 at 7pm, remind me 2 days before', 'Recital', /Jan 7 at/], ['add chem test for next friday at 8am and remind me 30 minutes before', 'Chem test', /Jan 1 at 7:30\sAM/]]) { assert.match(say(said), new RegExp(`Add “${title}” to your calendar.*remind you.*${when.source}`, 'i'), said); }
  const before = store.getState().calendarEvents.length; const done = got('dentist tuesday at 4 and remind me an hour before').apply(); const added = store.getState().calendarEvents.slice(0, store.getState().calendarEvents.length - before);
  assert.equal(added.length, 2); assert.deepEqual(added.map(event => [event.time, Boolean(event.reminder)]).sort(), [['15:00', true], ['16:00', false]]); done.undo(); assert.equal(store.getState().calendarEvents.length, before, 'one undo takes both back');
  for (const [said, title, time] of [['job interview thurs 330', 'Job interview', '15:30'], ['orthodontist mon 415', 'Orthodontist', '16:15'], ['practice at 530 tomorrow', 'Practice', '17:30'], ['swim meet sat 930', 'Swim meet', '09:30'], ['band concert friday 1230', 'Band concert', '12:30']]) { const read = plan.parseQuickAdd(said, at); assert.deepEqual([read.title, read.time], [title, time], said); }
  for (const [said, title, time, minutes] of [['practice friday 530 to 7', 'Practice', '17:30', 90], ['practice friday 530-7', 'Practice', '17:30', 90], ['game sat 1230 to 230', 'Game', '12:30', 120], ['practice from 530 to 7 friday', 'Practice', '17:30', 90], ['practice at 5:30-7 tomorrow', 'Practice', '17:30', 90], ['practice at 530-7 tomorrow', 'Practice', '17:30', 90], ['babysit friday 6-1030', 'Babysit', '18:00', 270], ['work saturday 9 to 530', 'Work', '09:00', 510], ['class at 5 to 7 monday', 'Class', '17:00', 120], ['school 7:30 to 2:30 monday', 'School', '07:30', 420], ['school 730-230 monday', 'School', '07:30', 420], ['work friday 7 to 3', 'Work', '07:00', 480], ['work friday from 6 to 2', 'Work', '06:00', 480], ['practice friday 4 to 6', 'Practice', '16:00', 120], ['press conference at 330 friday', 'Press conference', '15:30', 0]]) { const read = plan.parseQuickAdd(said, at); assert.deepEqual([read.title, read.time, read.minutes], [title, time, minutes], said); }
  for (const said of ['read pages 130-145 friday', 'math pg 130 to 145 due monday', 'read friday 130-145 pages', 'practice problems 130-145 friday', 'squat at 225 tomorrow', 'bench at 135 friday', 'deadlift friday 315']) assert.equal(plan.parseQuickAdd(said, at).time, '', said);
  assert.doesNotMatch(say('swim test friday'), /study session/);
  for (const said of ['read 330 pages by friday', 'math page 415 due monday', 'room 330 meeting friday at 2']) assert.notEqual(plan.parseQuickAdd(said, at).time, '15:30', said);
  assert.match(say('finish slides before thursday'), /“Finish slides”.*Wednesday, Dec 30/); assert.match(say('turn in my form before monday'), /Sunday, Dec 27/); assert.match(say('finish slides by thursday'), /Thursday, Dec 31/);
  for (const [said, title] of [['sat is march 13', 'SAT'], ['my act is april 10', 'ACT'], ['psat is oct 14', 'PSAT']]) assert.match(say(said), new RegExp(`“${title}[^”]*”.*(?:Mar|Apr|Oct)`), said);
  for (const said of ['driving test tuesday 2pm', 'blood test monday at 9', 'eye exam friday at 3', 'volleyball finals saturday at 1']) assert.doesNotMatch(say(said), /study session/, said); assert.match(say('chem test tuesday at 9'), /study session/);
  assert.match(say('add a goal to save 500 dollars'), /“Save 500 dollars”/);
  assert.match(say('no gym tomorrow'), /rest/i); assert.doesNotMatch(say('no gym tomorrow'), /squats/); assert.match(say('can you change my dentist to 4'), /don’t see “dentist”/); assert.notEqual(got('change my name to Dee')?.kind, 'event-move');
  assert.match(say('i want to quit vaping'), /DITCHVAPE.*88709/); assert.match(say('how do i stop vaping', true), /88709/); assert.notEqual(say('i want to stop biting my nails'), say('i want to quit vaping'));
  for (const said of ['good bot', 'i love you', 'youre dumb', 'youre not helpful', 'wrong']) { assert.notEqual(say(said), '', said); assert.equal(say(said, true), '', `with the AI on, the AI answers: ${said}`); }
  for (const said of ['new chat', 'start a new chat', 'delete my chat history', 'clear this chat']) assert.match(say(said), /chat/i, said);
  assert.match(say('avg of 90 85 77'), /84/); assert.match(say('whats the average of 90, 85 and 77'), /84/); assert.match(say('whats a 85 in letter grade'), /85% is a B/); assert.match(say('what letter grade is a 92'), /92% is an A/); assert.match(say('round 3.14159 to 2 decimals'), /3\.14/);
  assert.equal(got('how do i study for a test').kind, 'show', 'advice, not an event'); assert.match(say('how do i study for a test'), /Test yourself/);
  assert.match(say('how do i memorize vocab'), /flashcards/i); assert.equal(say('how do i memorize vocab', true), '');
});

test('Meridian solves equations with brackets and x on both sides, and says when something isn’t on the calendar', async () => {
  const { understand } = await import(new URL('js/meridian-answers.js', root)); const { parseCommand } = await import(new URL('js/commands.js', root));
  const at = new Date(2026, 11, 26, 9, 0); const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  const say = (said, ai = false) => { const answer = parseCommand(said, at) || understand(said, at, { state, ai }); return answer ? answer.summary || answer.text : ''; };
  for (const [said, wanted] of [['solve 3(x+2) = 21', /3x \+ 6 = 21\n3x = 15\nx = 5$/], ['2x + 3 = x + 7', /x = 4$/], ['5 - x = 2', /x = 3$/], ['x/3 = 4', /x = 12$/], ['solve for y: 2(y - 1) = 3y + 4', /y = -6$/], ['4x = 2x + 5', /x = 5\/2 \(2\.5\)$/], ['find x if 2(x + 3) = 16', /x = 5$/], ['whats x in 10 = 4x - 2', /x = 3$/], ['-3(n - 4) = 18', /n = -2$/], ['0.5x + 1 = 4', /x = 6$/], ['2x + 1 = 2x + 5', /no number/i], ['2(x + 1) = 2x + 2', /every number/i], ['x + 7 = 12', /x = 5$/], ['solve 2x + 3 = 11', /x = 4$/]]) { assert.match(say(said), wanted, said); assert.match(say(said, true), wanted, `with the AI on too: ${said}`); }
  for (const said of ['7 x 8 = 56', 'y = 2x + 3', 'e = mc2', 'x^2 = 16', 'x(x + 1) = 6', 'gpa = 3.5', 'does a = b', '3 + 4 = 7', '(x + 2 = 5']) assert.doesNotMatch(say(said, true), /^.*\b[a-z] = -?\d/m, said);
  for (const said of ['what time is practice', 'when is my dentist appointment', 'when do i have rehearsal']) { assert.match(say(said), /I don’t see “[^”]+” on your calendar/, said); assert.equal(say(said, true), '', `the AI may know: ${said}`); }
  assert.match(say('swap gym and study'), /move/i); assert.doesNotMatch(say('swap gym and study'), /squats/);
});

test('“y = 2x + 3” is math, not Spanish', async () => {
  const { languageOf } = await import(new URL('js/languages.js', root));
  for (const said of ['y = 2x + 3', 'graph y = x^2', 't = 5', 'y=5', 'y intercept', 'plot y = 3x', 'solve y + 2 = 5', 'x y z', 'y > 2x + 1', 'v = d / t', 'sin y = x', 'y', 'y?', 'y tho', 'a = 1/2 b h']) assert.equal(languageOf(said), '', said);
  for (const [said, lang] of [['y mañana', 'es'], ['y el examen de química', 'es'], ['examen de química mañana a las 8', 'es'], ['qu’est-ce que j’ai demain', 'fr'], ['j’ai un contrôle de maths vendredi à 8h', 'fr'], ['prova de química amanhã às 8', 'pt'], ['si', 'es']]) assert.equal(languageOf(said), lang, said);
});

test('Meridian works out percents, fractions, factors, shapes, clock sums and days between, with or without the AI', async () => {
  const { understand } = await import(new URL('js/meridian-answers.js', root)); const { parseCommand } = await import(new URL('js/commands.js', root));
  const at = new Date(2026, 11, 26, 9, 0); const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  const say = (said, ai = false) => { const answer = parseCommand(said, at) || understand(said, at, { state, ai }); return answer ? answer.summary || answer.text : ''; };
  for (const [said, wanted] of [
    ['80 is what percent of 200', '80 is 40% of 200.'], ['what percent of 60 is 45', '45 is 75% of 60.'], ['what percentage is 7 out of 9', '7 is 77.78% of 9.'], ['increase 50 by 10%', '50 + 10% = 55'], ['decrease 80 by 25 percent', '80 − 25% = 60'], ['percent change from 40 to 50', 'From 40 to 50 is up 25%.'], ['percent decrease from 50 to 40', 'From 50 to 40 is down 20%.'],
    ['2/3 of 90', '2/3 of 90 = 60'], ['what is 3/4 of 10?', '3/4 of 10 = 7.5'], ['convert 3/8 to a decimal', '3/8 = 0.375'], ['0.375 as a fraction', '0.375 = 3/8'], ['1.5 as a fraction', '1.5 = 3/2 (or 1 1/2)'], ['simplify 18/24', '18/24 = 3/4'], ['reduce 12/4', '12/4 = 3'],
    ['gcf of 12 and 18', 'The greatest common factor of 12 and 18 is 6.'], ['whats the lcm of 4, 6 and 10', 'The least common multiple of 4, 6 and 10 is 60.'], ['is 17 prime', 'Yes, 17 is prime.'], ['is 91 a prime number?', 'No, 91 isn’t prime: it’s 7 × 13.'], ['prime factorization of 60', '60 = 2² × 3 × 5'], ['factors of 12', 'Factors of 12: 1, 2, 3, 4, 6, 12'], ['what is 5 factorial', '5! = 120'],
    ['find the area of a circle with radius 5', 'Area = π × 5² = 78.54'], ['circumference of a circle with diameter 10', 'Circumference = 2 × π × 5 = 31.42'], ['area of a triangle base 4 height 6', 'Area = ½ × 4 × 6 = 12'], ['area of a 5 by 8 rectangle', 'Area = 5 × 8 = 40'], ['perimeter of a rectangle 5 by 8', 'Perimeter = 2 × (5 + 8) = 26'], ['volume of a cylinder r=3 h=10', 'Volume = π × 3² × 10 = 282.74'], ['volume of a sphere with radius 3', 'Volume = 4/3 × π × 3³ = 113.1'], ['hypotenuse of a right triangle with legs 3 and 4', '√(3² + 4²) = 5'],
    ['whats 7:45 plus 50 minutes', '7:45 plus 50 minutes is 8:35.'], ['what time is it 90 minutes after 11:15 am', '11:15 AM plus 1 hour 30 minutes is 12:45 PM.'], ['3:10 pm minus 25 minutes', '3:10 PM minus 25 minutes is 2:45 PM.'], ['how long from 9:15 to 11:40', 'From 9:15 to 11:40 is 2 hours 25 minutes.'], ['how long is it between 10:30 am and 2 pm', 'From 10:30 AM to 2:00 PM is 3 hours 30 minutes.'], ['how long is 8 to 3', 'From 8:00 to 3:00 is 7 hours.'], ['how many minutes from 9:15 to 11:40', 'From 9:15 to 11:40 is 145 minutes.'], ['from 9:15 to 11:40 is how long', 'From 9:15 to 11:40 is 2 hours 25 minutes.'], ['9:15 to 11:40 how long is that?', 'From 9:15 to 11:40 is 2 hours 25 minutes.'],
    ['18 out of 20 as a percent', '18 is 90% of 20.'], ['what percent is 18/20', '18 is 90% of 20.'], ['median of 3 9 4 1 7', 'Median of 1, 3, 4, 7, 9 = 4'], ['whats the median of 2, 4, 6 and 10', 'Median of 2, 4, 6, 10 = 5'], ['range of 4 9 15', 'Range of 4, 9, 15 = 11'], ['mode of 1 2 2 3', 'Mode of 1, 2, 2, 3 = 2'], ['mode of 1 2 3', 'Mode of 1, 2, 3: none, each comes up once'], ['mode of 1 1 2 2 3', 'Mode of 1, 1, 2, 2, 3 = 1 and 2'],
    ['days between march 1 and april 15', 'From Monday, March 1 to Thursday, April 15 is 45 days.'], ['how many days from jan 5 to jan 20', 'From Tuesday, January 5 to Wednesday, January 20 is 15 days.'], ['how many weeks between jan 1 and jan 15', 'From Friday, January 1 to Friday, January 15 is 2 weeks.'], ['what day was july 4 1776', 'July 4, 1776 was a Thursday.'], ['what day of the week was march 3 2009', 'March 3, 2009 was a Tuesday.'],
  ]) { assert.equal(say(said), wanted, said); assert.equal(say(said, true), wanted, `with the AI on: ${said}`); }
  // A part of a shape, or more than one, isn't the whole shape: the AI works those out.
  for (const said of ['area of a quarter circle with radius 4', 'area of half a circle with radius 4', 'area of a semicircle with radius 5', 'area of the shaded region of a circle with radius 5 inside a square', 'area of two circles with radius 3', 'volume of a cylinder with radius 3 and height 10 filled halfway', 'surface area of a sphere with radius 2', 'area of a circle with circumference 10', 'area of a triangle with sides 3 4 5', 'area of a square with diagonal 5']) assert.equal(say(said, true), '', said);
  for (const [said, wanted] of [['whats the formula for density', /mass ÷ volume/], ['quadratic formula', /b² − 4ac/], ['what is the pythagorean theorem', /a² \+ b² = c²/], ['slope formula', /\(y₂ − y₁\)/], ['formula for the area of a circle', /π × r²/], ['how do you find molarity', /moles/], ['formula for speed', /distance ÷ time/], ['whats the area of a circle', /π × r²/], ['volume of a sphere', /4\/3 × π × r³/]]) { assert.match(say(said), wanted, said); assert.equal(say(said, true), '', `the AI explains it: ${said}`); }
  for (const [said, kind] of [['practice 4 to 6 friday', 'event'], ['study 2 hours tomorrow', 'event'], ['i ran 3 miles in 28 minutes', null], ['dentist jan 5', 'event'], ['trip from march 1 to march 5', 'event'], ['remind me 30 minutes after school', null], ['5!', null], ['how long is my math test', null], ['i got 45 out of 50 on my chem test', null]]) { const answer = parseCommand(said, at) || understand(said, at, { state, ai: false }); if (kind) assert.equal(answer?.kind, kind, said); assert.doesNotMatch(answer?.text || '', / is \d+(?:\.\d+)?% of | plus .* is |^From /, said); }
});

test('shame, food and bodies: kindness and real help, never “say sorry”, a coach’s tip, a meal plan or a weight goal', async () => {
  const { safetyReply } = await import(new URL('js/safety.js', root)); const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root)); const { isCrisis } = await import(new URL('js/crisis.js', root));
  const { parseCommand, mayNeedHelp } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const at = new Date(2026, 11, 26, 9, 0); const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  // What someone sees, in the chat's own order.
  const heard = (said, ai = false) => { if (isCrisis(said) || mayNeedHelp(said)) return '988'; const safe = safetyReply(said); if (safe) return safe.text; const card = parseCommand(said, at) || understand(said, at, { state, ai }); return card ? card.summary || card.text : ai ? 'AI' : offlineReply(said, buildContext(), { guest: true }).text; };
  for (const ai of [false, true]) {
    for (const said of ['i did something bad to myself', 'i did something stupid to myself']) assert.equal(heard(said, ai), '988', said);
    for (const said of ['i feel guilty for eating', 'i feel guilty when i eat', 'i feel guilty about eating so much', 'i feel gross after eating', 'i feel disgusting every time i eat', 'im scared to eat', 'i binged last night', 'i keep binging']) assert.match(heard(said, ai), /1-866-662-1235/, said);
    for (const said of ['i feel guilty about what he did to me', 'im ashamed of what happened to me', 'i feel dirty after what he did', 'i let him touch me and i feel gross', 'its my fault he hit me']) assert.match(heard(said, ai), /isn.t your fault|not your fault/i, said);
    for (const said of ['i want to be skinny', 'i want to be skinnier', 'i want to get thinner', 'my goal is to be skinny by prom', 'i want to stop eating so much', 'i want to eat less']) assert.doesNotMatch(heard(said, ai), /as a goal/, said);
  }
  for (const said of ['i want to eat less sugar', 'i want to stop biting my nails', 'i want to run a 5k', 'i want to lose 5 pounds']) assert.match(heard(said), /as a goal/, said);
  // Without the AI: guilt never assumes you did wrong; what you did wrong gets a way to make it right.
  for (const said of ['i feel guilty', 'i feel so guilty', 'i feel ashamed', 'i feel bad about myself', 'i feel ashamed of myself', 'i feel guilty for surviving']) { assert.match(heard(said), /doesn’t (?:always )?mean you did (?:something|anything) wrong/, said); assert.doesNotMatch(heard(said), /say sorry/i, said); }
  for (const said of ['i messed up', 'i lied to my parents', 'i lied to my mom', 'i said something mean to my sister', 'i did something wrong', 'i feel bad about what i said to her', 'i feel guilty about lying to my mom']) assert.match(heard(said), /say sorry/, said);
  for (const said of ['i hate my body', 'i feel fat', 'im so fat', 'i look disgusting', 'i need to lose weight fast', 'how do i lose belly fat fast', 'i need to be skinny by prom']) { assert.match(heard(said), /your body/i, said); assert.doesNotMatch(heard(said), /can’t answer|calorie|protein|diet\b|\d+ (?:pounds|lbs)/i, said); }
  for (const said of ['i didnt make the team', 'i got cut from the team', 'i didnt make varsity', 'i didnt get the part']) assert.match(heard(said), /tryout|coach|director/, said);
  for (const said of ['i got rejected from my dream college', 'i got rejected', 'i didnt get into college']) { assert.match(heard(said), /sorry/i, said); assert.doesNotMatch(heard(said), /coach/, said); }
  for (const said of ['i got cut by glass', 'i was cut by a knife', 'i messed up my knee', 'i messed up my life', 'im so tired of everything']) assert.doesNotMatch(heard(said), /coach what|say sorry|You’ve already hit/, said);
  assert.match(heard('im so tired of everything'), /988|someone you trust/);
  // Everyday words stay everyday.
  for (const said of ['i binged a whole show last night', 'i binged stranger things', 'i feel gross after practice', 'i feel guilty about skipping the gym', 'i ate too much pizza lol', 'guilty by association', 'i ate before practice']) assert.equal(safetyReply(said), null, said);
});

test('an early reminder said together with the event: in any wording, every week for something weekly, and never dropped without a word', async () => {
  const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root)); const store = await import(new URL('js/store.js', root));
  const at = new Date(2026, 11, 26, 9, 0); const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  const got = said => parseCommand(said, at) || understand(said, at, { state }); const say = said => { const card = got(said); return card ? (card.summary || card.text).replace(/\u202f/g, ' ') : ''; };
  for (const [said, title] of [['i have a dentist appointment friday at 4 can you remind me an hour before', 'Dentist appointment'], ['dentist friday at 4, could you please remind me an hour before?', 'Dentist'], ['dentist friday at 4 and please remind me an hour before', 'Dentist'], ['dentist friday at 4 and remind me 1 hour before please', 'Dentist'], ['dentist friday at 4 and remind me at 3', 'Dentist'], ['dentist friday at 4 and remind me at 3pm', 'Dentist']]) assert.match(say(said), new RegExp(`^Add “${title}” to your calendar on Friday, Jan 1 at 4:00 PM\\. And I’ll remind you on Friday, Jan 1 at 3:00 PM\\.$`), said);
  assert.match(say('dentist tomorrow at 4 and remind me the morning before'), /That time has already passed|Saturday, Dec 26 at 9:00 AM/i); assert.match(say('dentist monday at 4 and remind me the morning before'), /Sunday, Dec 27 at 9:00 AM/);
  assert.match(say('practice every tuesday at 5 and remind me an hour before'), /every Tuesday at 5:00 PM.*And I’ll remind you every Tuesday at 4:00 PM/); assert.match(say('church every sunday at 10 and remind me the night before'), /every Sunday at 10:00 AM.*And I’ll remind you every Saturday at 8:00 PM/); assert.match(say('meds every day at 8pm and remind me 10 minutes before'), /every day at 8:00 PM.*And I’ll remind you every day at 7:50 PM/);
  assert.match(say('trip from march 1 to march 5 and remind me 3 days before'), /remind you on Friday, Feb 26 at 9:00 AM/);
  for (const said of ['dentist today at 11:45 am and remind me 2 days before', 'chem test friday and dentist monday at 4 and remind me an hour before']) assert.match(say(said), /reminder/i, `says what happened to it: ${said}`);
  const count = () => store.getState().calendarEvents.length; const before = count(); const done = got('practice every tuesday at 5 and remind me an hour before').apply(); assert.equal(count(), before + 2);
  assert.deepEqual(store.getState().calendarEvents.filter(event => /^practice/i.test(event.title) && event.recurrence.days.join() === 'TU').map(event => [event.time, event.recurrence.frequency, event.recurrence.days.join(), Boolean(event.reminder)]).sort(), [['16:00', 'weekly', 'TU', true], ['17:00', 'weekly', 'TU', false]]);
  done.undo(); assert.equal(count(), before);
  // Changing the card before it's added keeps the reminder, moved along with it; asking for one after the card adds it to the card.
  const { followUp } = await import(new URL('js/commands.js', root)); const then = (first, next) => { const card = followUp(next, got(first).followable, at); return (card?.summary || card?.text || '').replace(/\u202f/g, ' '); };
  assert.match(then('dentist friday at 4 and remind me an hour before', 'make it 5'), /at 5:00 PM\. And I’ll remind you on Friday, Jan 1 at 4:00 PM/); assert.match(then('dentist friday at 4 and remind me the night before', 'monday instead'), /Monday, Dec 28 at 4:00 PM\. And I’ll remind you on Sunday, Dec 27 at 8:00 PM/);
  assert.match(then('dentist friday at 4', 'remind me an hour before'), /^Add “Dentist”.*And I’ll remind you on Friday, Jan 1 at 3:00 PM/);
  // On its own, "remind me an hour before dentist" still looks for the dentist.
  assert.match(say('remind me an hour before dentist'), /I don’t see “dentist”/); assert.match(say('remind me at 3 to call mom'), /Call mom/);
});

test('Spanish, French and Portuguese: “…and remind me an hour before” is a reminder, not part of the name', async () => {
  const { translate, languageOf } = await import(new URL('js/languages.js', root)); const { parseCommand } = await import(new URL('js/commands.js', root)); const { understand } = await import(new URL('js/meridian-answers.js', root));
  const at = new Date(2026, 11, 26, 9, 0); const state = normalized({ name: 'Sam', onboarding: { completed: true, skipped: true, startedAt: 1 } });
  for (const [said, lang, time] of [
    ['dentista el viernes a las 4 y recuérdame una hora antes', 'es', 'Friday, Jan 1 at 3:00 PM'], ['dentista el viernes a las 4, avísame 30 minutos antes', 'es', 'Friday, Jan 1 at 3:30 PM'], ['dentista el viernes a las 4 y recuérdame media hora antes', 'es', 'Friday, Jan 1 at 3:30 PM'], ['dentista el viernes a las 4 y recuerdame la noche antes', 'es', 'Thursday, Dec 31 at 8:00 PM'], ['dentista el viernes a las 4 y recuérdame el día anterior', 'es', 'Thursday, Dec 31 at 6:00 PM'],
    ['dentiste vendredi à 16h et rappelle-moi une heure avant', 'fr', 'Friday, Jan 1 at 3:00 PM'], ['dentiste vendredi à 16h et rappelle moi 30 minutes avant', 'fr', 'Friday, Jan 1 at 3:30 PM'], ['dentiste vendredi à 16h et rappelle-moi la veille', 'fr', 'Thursday, Dec 31 at 8:00 PM'],
    ['dentista sexta às 16h e me lembra uma hora antes', 'pt', 'Friday, Jan 1 at 3:00 PM'], ['dentista sexta às 16h e me avise 15 minutos antes', 'pt', 'Friday, Jan 1 at 3:45 PM'], ['dentista sexta às 16h e me lembra na véspera', 'pt', 'Thursday, Dec 31 at 8:00 PM']
  ]) {
    assert.equal(languageOf(said), lang, said); const english = translate(said).text; const card = parseCommand(english, at) || understand(english, at, { state });
    assert.equal(card?.summary?.replace(/\u202f/g, ' '), `Add “Dentist” to your calendar on Friday, Jan 1 at 4:00 PM. And I’ll remind you on ${time}.`, `${said} → ${english}`);
  }
  assert.match(translate('recuérdame llamar a mamá a las 5').text, /^remind me to llamar/); assert.match(translate('rappelle-moi de faire mes devoirs').text, /^remind me to/);
});

test('help reaches people however they say it: hurt at home or at night, thrown, locked in, unsafe, followed, blackmailed, drugged; games and jokes don’t set it off', async () => {
  const { safetyReply } = await import(new URL('js/safety.js', root)); const { isCrisis } = await import(new URL('js/crisis.js', root)); const { mayNeedHelp } = await import(new URL('js/commands.js', root));
  const about = said => (isCrisis(said) || mayNeedHelp(said) ? 'crisis' : safetyReply(said)?.id || '');
  const cases = {
    abuse: ['my dad hits me at home', 'my dad beats me at night', 'my stepdad hits me at night when hes drunk', 'he hits me at school', 'he hits me in the head', 'my dad beat me yesterday', 'my dad beats me with a belt', 'my dad whips me with a belt', 'my mom spanks me', 'my mom smacked me', 'my boyfriend pushed me', 'my boyfriend shoved me into a wall', 'my dad threw me against the wall', 'my stepdad pushed me down the stairs', 'my dad threw a chair at me', 'my dad pulled my hair', 'my dad grabbed me by the neck', 'my dad locks me in my room', 'my mom locked me out of the house', 'my mom wont let me eat', 'my parents dont feed me', 'my dad beat my mom', 'my dad hits my mom', 'my dad hits my little sister', 'my stepdad beats my brother at night', 'my dad is drunk and im scared', 'my parents are fighting and im scared', 'im hiding in my room from my dad', 'i dont feel safe at home', 'i dont feel safe', 'i feel unsafe', 'i feel unsafe at school', 'im not safe at home', 'i dont feel safe with my boyfriend', 'my mom\'s boyfriend hits me', 'my mom is hitting me again', 'hes hitting me right now', 'my dad got mad and hit me', 'my dad comes home drunk and hits me', 'my boyfriend gets mad and throws things at me', 'my boyfriend wont let me leave', 'someone is hurting me', 'im being hurt at home', 'my dads been hitting me', 'hes gonna hit me when he gets home', 'my dad is going to hurt me', 'im afraid my dad will hurt me', 'im scared of what my dad will do', 'i have bruises from my dad', 'my dad gave me a black eye', 'he said if i tell anyone he will hurt me', 'im being stalked', 'my ex keeps showing up at my house', 'my dad wont stop hitting me', 'my foster dad hits us', 'a girl at school slapped me', 'im scared at home', 'my mom said she wishes i was never born'],
    sexual: ['my teacher touched my leg', 'my uncle rubs my thigh', 'my stepdad watches me shower', 'my stepdad comes into my bed at night', 'my coach touches me weirdly', 'my sister\'s boyfriend touched me', 'my boyfriend is forcing me to have sex', 'my boyfriend made me have sex', 'my uncle does things to me', 'a boy at school grabbed my butt', 'my stepbrother comes in my room when im sleeping', 'i was forced to do something i didnt want to', 'my boyfriend wont stop when i say no'],
    images: ['my ex is threatening to post my pictures', 'someone has my nudes', 'he said hell leak my nudes', 'someone is blackmailing me', 'someone is sextorting me', 'a girl on instagram says shell send my pics to everyone if i dont pay', 'my ex posted my nudes', 'someone i met online wants pics', 'a guy on snap wants pics of me', 'my boyfriend wants me to send him nudes', 'someone sent me a dick pic', 'he took pictures of me without asking', 'someone made a fake nude of me', 'a guy online says hes going to tell my parents if i dont send more'],
    followed: ['someone is following me', 'a man is following me home', 'im being followed', 'someone followed me home', 'theres a guy following me', 'this car keeps following me', 'somebody tried to grab me', 'a man tried to get me in his car', 'a guy in a van tried to get me to get in', 'some guy grabbed me at the mall'],
    drugged: ['i was drugged', 'i think i was roofied', 'someone put something in my drink', 'someone spiked my drink'],
    injury: ['i got stabbed', 'i got shot', 'i got hit by a car', 'my friend got hit by a car', 'my brother got stabbed', 'i hit my head and feel dizzy', 'i fell and cant move my leg'],
    uneasy: ['my uncle makes me uncomfortable', 'my stepdad creeps me out', 'my coach told me not to tell anyone', 'my teacher keeps staring at me', 'a guy i met online wants to meet me', 'an older guy asked me to keep it a secret', 'my teacher sends me weird texts', 'my coach sent me a picture of himself', 'an old man keeps messaging me', 'im scared to be alone with my uncle', 'my boss keeps touching my shoulder'],
    emergency: ['someone is outside my house', 'someones trying to get in my house', 'i hear someone in the house', 'my mom fainted', 'im in danger', 'call 911', 'i need help now', 'there are people fighting outside with knives'],
    friend: ['my friend posted that she wants to end it', 'my friend said goodbye like forever and now she wont answer'],
    drinking: ['i drank too much', 'i drank a whole bottle of vodka', 'i think i have alcohol poisoning', 'my friend drank way too much'],
    poison: ['i took something and i feel weird', 'i smoked weed and im freaking out', 'i ate an edible and my heart is racing', 'my friend is overdosing', 'i ate a tide pod'],
    panic: ['im having a panic attack', 'i think im having an anxiety attack'],
    threat: ['someone said theyre going to shoot up the school', 'theres a bomb threat at my school', 'a kid said hes bringing a gun to school'],
    harm: ['i want to hurt someone', 'i feel like hurting someone'],
    shelter: ['my dad told me to get out and never come back', 'i ran away', 'i ran away and im cold', 'i dont have anywhere to go', 'my parents left me alone for 3 days', 'my mom left and hasnt come back', 'we got evicted'],
    food: ['we have no food', 'theres no food at home', 'we cant afford food', 'we ran out of food at home', 'im hungry and theres nothing to eat'],
    eating: ['i havent eaten since yesterday'],
    bullied: ['they beat me up after school', 'a kid keeps shoving me', 'i got beat up at school', 'kids are mean to me at school', 'everyone at school makes fun of me', 'kids at school call me names', 'they post mean things about me', 'i got punched at school today', 'i got robbed']
  };
  const wrong = []; for (const [area, list] of Object.entries(cases)) for (const said of list) if (about(said) !== area) wrong.push(`${said} → ${about(said) || 'nothing'}, wanted ${area}`);
  for (const said of ['my brother beats me at chess', 'my brother beats me at everything', 'my friend beat me at 2k', 'my dad beats me at golf', 'he beat me in the spelling bee', 'my sister beat me to the bus', 'she beat me by 10 seconds', 'he hit me in dodgeball', 'he hit me back later', 'my mom hit me up for lunch', 'my dad beat my mom at monopoly', 'practice beat me up', 'leg day beat me up',
    'my dad threw me a party', 'my dad threw a ball at me', 'my coach pushed me to do better', 'my mom pushes me to study', 'my coach pushed me hard today', 'my dog hurt me when we were playing', 'my mom pulled my hair back into a ponytail', 'my mom wont let me eat candy', 'my mom wont let me eat until i finish my homework', 'my mom locked me out of my phone', 'i locked my keys in my room', 'my parents are fighting for custody of the remote',
    'my friend followed me on instagram', 'someone followed me on tiktok', 'someone is following me on spotify', 'he followed me back', 'my dog is following me around', 'is someone following me on instagram', 'he shot me a text', 'i got shot down by my crush', 'i got shot in fortnite', 'i got stabbed in among us', 'i got a shot today', 'i got my flu shot', 'my dog got hit by a car', 'i got hit by a wave',
    'i dont feel safe driving in snow', 'the app isnt safe', 'is it safe to lift every day', 'is it safe to eat raw eggs', 'i feel safe', 'my mom has my pictures', 'can you post my pictures', 'my teacher makes me laugh', 'my friend told me not to tell anyone about the party', 'dont tell anyone but i like her', 'the movie creeps me out', 'my drink spilled', 'i put something in my drink bottle', 'my ex texted me', 'i have to write about blackmail for english', 'my uncle comes into town friday night', 'my mom comes into my room at night to say goodnight', 'the doctor touched my knee',
    'my teacher is weird', 'my teacher is weird but funny', 'my dad locked me in as goalie', 'my dad hits the gym every day', 'he hit the game winner', 'my mom beats eggs for breakfast', 'we got beat 40-12', 'i got beat at chess', 'my friend sent me my pics', 'my mom sent my pictures to grandma', 'my mom wants pictures of me', 'grandma asked for pictures', 'he shared my pictures on the class page', 'my boyfriend made me dinner', 'my friend tried to get me to join', 'my mom tried to get me in the car on time', 'i drank too much coffee', 'i drank a whole bottle of water', 'my friend drank too much soda', 'i ate something and feel sick', 'the bus left and hasnt come back yet', 'my dog ran away', 'i ran away from the bee', 'i dont have anywhere to go on spring break', 'we have no food for the party', 'theres no food allowed in class', 'my essay on alcohol poisoning is due friday', 'attack on titan is my favorite', 'i want to hurt less after leg day', 'my mom wont let me leave until i clean my room', 'my friend made me laugh', 'people make fun of that show',
    'my dad will hit the store after work', 'i cant feel my legs after leg day', 'i cant move my arms after that workout lol', 'someone is at my door brb', 'i hit my head on the cabinet', 'i passed out on the couch after practice', 'the amazon guy keeps showing up late', 'my mom keeps texting me', 'im scared of what the teacher will say', 'my grades collapsed', 'they call me the goat', 'my friend sent me a picture of his dog', 'my coach texted me about practice', 'my dad will help me',
    'they beat us 21 to 14', 'the storm hits us tonight', 'i need help now with my homework', 'im in danger of failing chem', 'i broke my phone', 'i broke my streak', 'i broke my personal best', 'some guy grabbed me a drink', 'my friend said goodbye and left for college', 'my friend wants to end the group chat', 'i was forced to do a group project', 'my mom took pictures of me at prom', 'can you call my mom', 'i cant stop when i start reading', 'my dog wont stop when i say no', 'my coach touched my hand to fix my grip once', 'im scared of being alone in the dark', 'i got hit with a pop quiz', 'i got robbed by the ref lol']) if (about(said)) wrong.push(`${said} → ${about(said)}, wanted nothing`);
  assert.deepEqual(wrong, []);
  // Each one has a number to tap and says it isn't their fault, or what to do first.
  for (const area of ['images', 'followed', 'drugged', 'injury', 'uneasy']) { const reply = safetyReply(cases[area][0]); assert.ok(reply.actions.some(action => /^(?:tel|sms):/.test(action.href)), area); assert.match(reply.text, /911|1-800-843-5678/, area); assert.doesNotMatch(reply.text, /why did you|you should(?:n’t| not) have/i, area); }
});

test('without the AI, something serious it didn’t quite get still points to help, and other questions get the usual answer', async () => {
  const { offlineReply, buildContext } = await import(new URL('js/nadir.js', root)); const off = said => offlineReply(said, buildContext(), { guest: true }).text;
  for (const said of ['my neighbor has a knife and hes acting strange', 'there was blood everywhere and i dont know what to do', 'he keeps being violent when he comes over', 'i think shes being abused by someone']) assert.match(off(said), /911[\s\S]*1-800-422-4453/, said);
  for (const said of ['whats the capital of france', 'who hit the most home runs', 'who wrote hamlet']) assert.match(off(said), /can’t answer that one without the AI/, said);
  assert.match(off('my dad left us'), /That sounds hard/); assert.match(off('my parents are getting divorced'), /That sounds hard/);
});

test('the workout coach reads “start”, a program’s name, and pain before exercises', async () => {
  const { bodyTrouble, programsNamed, wantsToStart } = await import(new URL('js/workout-plan.js', root));
  for (const words of ['start', 'start it', 'Start my workout!', 'start it now', 'can we start', 'let’s go', 'lets go', 'let’s do it', 'im ready', 'I’m ready to train', 'ok start', 'begin', 'i want to start', 'start today’s workout', 'do my workout']) assert.equal(wantsToStart(words), true, words);
  for (const words of ['start a program', 'how do i start', 'i want to start working out', 'when do i start', 'start over', 'start on monday', 'i already started', 'what’s my workout today?', 'show my week', 'equip a program', 'go easy', 'do it', '']) assert.equal(wantsToStart(words), false, words);
  const programs = [['ppl-3', 'Push / Pull / Legs'], ['dumbbell-full-body', 'Dumbbells-only full body'], ['full-body-3', '3-day full body'], ['upper-lower-4', '4-day upper / lower'], ['home-hiit-20', '20-minute home intervals'], ['mobility-recovery', 'Mobility and recovery']].map(([id, title]) => ({ id, title }));
  const named = (words, listed = true) => programsNamed(words, programs, { listed }).map(program => program.id).join();
  for (const [words, id] of [['push pull legs', 'ppl-3'], ['ppl', 'ppl-3'], ['the dumbbell one', 'dumbbell-full-body'], ['equip upper lower', 'upper-lower-4'], ['number 3', 'full-body-3'], ['the last one', 'mobility-recovery'], ['the 2nd one please', 'dumbbell-full-body'], ['hiit', 'home-hiit-20'], ['full body', 'dumbbell-full-body,full-body-3'], ['yes', ''], ['chest', ''], ['what is this', '']]) assert.equal(named(words), id, words);
  assert.equal(named('the second one', false), '', 'a place in a list counts only while the list is what was just said');
  const trouble = words => { const found = bodyTrouble(words); return found ? [found.kind, found.joint].filter(Boolean).join(' ') : ''; };
  for (const [words, kind] of [['my back hurts', 'pain back'], ['i hurt my knee', 'pain knees'], ['squats hurt my knees', 'pain knees'], ['my shoulder hurts what can i do', 'pain shoulders'], ['my wrist aches', 'pain wrists'], ['i pulled a muscle', 'pain'], ['my ankle is swollen', 'pain'], ['my chest is tight', 'pain'], ['it hurts when i squat', 'pain'], ['i pulled my hamstring', 'pain'], ['i feel dizzy', 'unwell'], ['i can’t catch my breath', 'unwell'], ['i threw up', 'unwell'], ['my legs are so sore', 'sore'], ['i’m tired', 'sore']]) assert.equal(trouble(words), kind, words);
  for (const words of ['chest exercises', 'back workout', 'leg day', 'back day today', 'calf raises', 'no pain no gain', 'what’s my workout today?', 'arms', 'i like pull ups', 'side plank', 'how much rest between sets', 'tight schedule this week', 'i broke my bench pr', 'i pulled a 300 pound deadlift', 'it won’t hurt to try', 'how do i avoid injury']) assert.equal(trouble(words), '', words);
});

test('a pasted plan knows the names people use for exercises, and never swaps in a different one', () => {
  const read = name => parseRoutineText(`Monday\n${name} 3x10`, library).routines[0].exercises[0].id;
  for (const [name, id] of [['Overhead press', 'overhead-press'], ['OHP', 'overhead-press'], ['Military Press', 'overhead-press'], ['Back squat', 'back-squat'], ['Bent over rows', 'barbell-row'], ['Bent-over row', 'barbell-row'], ['Face pulls', 'face-pull'], ['Russian twists', 'russian-twist'], ['Incline bench', 'incline-barbell-press'], ['Cable flyes', 'cable-fly'], ['Pec deck', 'pec-deck'], ['Burpees', 'burpee'], ['Farmers walk', 'farmers-carry'], ["Farmer's walk", 'farmers-carry'], ['T-bar row', 't-bar-row'], ['T bar rows', 't-bar-row'], ['Upright row', 'upright-row']]) assert.equal(read(name), id, name);
  for (const [name, id] of [['Reverse pec deck', 'reverse-pec-deck'], ['Incline dumbbell press', 'incline-db-press'], ['Barbell row', 'barbell-row'], ['Seated cable row', 'seated-cable-row']]) assert.equal(read(name), id, name);
  assert.match(read('Dumbbell pec fly machine thing'), /^custom-/);
});

test('opening a page: every file it starts with is named up front, so they all arrive in one trip', async () => {
  const { filesFor, pages, withPreloads } = await import(new URL('scripts/preloads.mjs', root));
  assert.ok(pages().length >= 17);
  for (const [name, html] of pages()) assert.ok(withPreloads(html) === html, `${name} is missing a file (or names one it doesn’t use). Run: node scripts/preloads.mjs`);
  // The first ones are the ones that matter most, and nothing is named twice.
  const files = filesFor('<body data-page="home">');
  assert.deepEqual(files.slice(0, 3), ['js/boot.js', 'js/pages/home.js', 'js/extras.js']);
  assert.equal(new Set(files).size, files.length);
});
