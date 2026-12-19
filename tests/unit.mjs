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
  store.setDailyPicks(['faith', 'faith', 'nonsense']);
  assert.deepEqual(store.getState().dailyPicks, ['faith', 'fitness', 'focus']);
  store.setDailyPicks(['faith', 'study', 'focus']);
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
