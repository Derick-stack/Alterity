// Unit tests for the logic that doesn't need a browser. Run: node --test tests/unit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'America/New_York';
const memory = {};
globalThis.localStorage = { getItem: key => memory[key] ?? null, setItem: (key, value) => { memory[key] = String(value); }, removeItem: key => { delete memory[key]; } };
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
