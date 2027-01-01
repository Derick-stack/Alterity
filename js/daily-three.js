// The Daily Three: one action from each of the three areas a person picked.
// An area counts as done automatically when the matching thing happens anywhere in the app
// (a devotional, a logged workout, a focus session, a study review), or by a manual check-off.
// What counts as done, and the streak, live in js/streak.js.
import { getDayKey, getState } from './store.js';
import { daysUntilTest, dueCount } from './study-cards.js';
import { weeklyPlan } from './workout-plan.js';
import { formatRanges, planStatus } from './bible-plans.js';
import { isScheduled } from './habit-utils.js';

export { autoDone, doneCount, isDone, isRestDay, streakInfo, threeStreak } from './streak.js';

export const AREA_INFO = {
  faith: { label: 'Faith', icon: 'faith', hint: 'A verse, a prayer or a devotional', one: 'one faith action' },
  fitness: { label: 'Fitness', icon: 'workouts', hint: 'A workout, a walk or a stretch', one: 'one fitness action' },
  focus: { label: 'Focus', icon: 'focus', hint: 'One focus session on one task', one: 'one focus session' },
  study: { label: 'Study', icon: 'study', hint: 'Flashcards, notes or homework', one: 'one study action' },
  habits: { label: 'Habits', icon: 'habits', hint: 'Any habit you’re building', one: 'one habit' }
};

function nextTest(state) {
  const decks = Object.keys(state.studyExams || {})
    .map(deck => ({ deck, days: daysUntilTest(deck, state) }))
    .filter(item => item.days !== null && item.days >= 0)
    .sort((a, b) => a.days - b.days);
  return decks[0] || null;
}

/** What to do for each area today: a title, a one-line detail and where the button goes. */
export function suggestion(area, state = getState(), now = new Date()) {
  if (area === 'faith') {
    const bible = planStatus(state.biblePlan, getDayKey(now));
    if (bible && !bible.complete) return { title: `Day ${bible.next}: ${formatRanges(bible.ranges)}`, detail: `${bible.plan.title} · about ${bible.plan.minutes} minutes.`, href: 'faith.html#bible-plan', action: 'Read' };
    const plan = state.faithPlan;
    const length = Number(plan.planId) || 0;
    if (length && plan.completedDays.length < length) return { title: `Reading plan · day ${plan.completedDays.length + 1} of ${length}`, detail: 'About 5 minutes of Scripture and a short prayer.', href: 'faith.html', action: 'Read today' };
    return { title: 'Today’s verse and prayer', detail: 'A verse, one question to reflect on, and a prayer prompt.', href: '#devotional', action: 'Read & pray' };
  }
  if (area === 'fitness') {
    const today = weeklyPlan(state.workoutRoutines).find(entry => entry.day === now.getDay());
    // A workout skipped for today on the calendar doesn't show here.
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const routine = today?.type === 'train' ? today.sessions.find(session => !(session.skip || []).includes(todayKey)) : null;
    if (routine) {
      return { title: routine.title, detail: `${routine.exercises.length} exercise${routine.exercises.length === 1 ? '' : 's'}`, href: 'workouts.html#plan', action: 'Start workout' };
    }
    if (today?.type === 'recovery') return { title: 'Active recovery', detail: 'A 15-minute walk or stretch counts today.', href: 'workouts.html#plan', action: 'See ideas' };
    return { title: '10-minute movement', detail: 'Any workout, walk or stretch you log counts.', href: '#workout', action: 'Pick a workout' };
  }
  if (area === 'focus') {
    const minutes = state.focusPrefs.focusMinutes || 25;
    return { title: `${minutes}-minute focus session`, detail: 'Pick one task and work on only that until the timer ends.', href: 'focus.html', action: 'Start timer' };
  }
  if (area === 'habits') {
    const logs = state.habitLogs[getDayKey(now)] || {};
    const active = state.habitDefinitions.filter(habit => !habit.archived).sort((a, b) => a.order - b.order);
    if (!active.length) return { title: 'Add your first habit', detail: 'Something small you want to do most days.', href: 'habits.html#habit-form-heading', action: 'Add one' };
    const open = active.find(habit => isScheduled(habit, now, state.habitLogs) && !logs[habit.id]);
    return { title: open ? open.title : 'Check off any habit', detail: 'Any one habit you check off counts.', href: 'habits.html', action: 'Check in' };
  }
  const due = dueCount(state);
  const test = nextTest(state);
  const testLine = test ? (test.days === 0 ? `${test.deck} test is today.` : `${test.deck} test in ${test.days} day${test.days === 1 ? '' : 's'}.`) : '';
  if (due) return { title: `Review ${due} flashcard${due === 1 ? '' : 's'}`, detail: testLine || 'Spaced review: cards come back right before you’d forget them.', href: 'focus.html#study', action: 'Study now' };
  return { title: 'Turn today’s notes into cards', detail: testLine || 'Write or paste class notes; the app makes the flashcards.', href: 'focus.html#notes', action: 'Open notes' };
}
