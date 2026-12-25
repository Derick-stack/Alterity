// An app that's been used for a while: something saved on every page, so tests can look at real lists,
// dates and charts instead of empty screens. Dates are counted from today.
const day = shift => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + shift); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ago = days => Date.now() - days * 864e5;

module.exports = () => {
  const once = { frequency: 'none', interval: 1, days: [], until: '' };
  const lifts = back => ({ id: `session-${back}`, title: 'Full body A', date: day(-back), startedAt: ago(back) - 27e5, finishedAt: ago(back), durationSeconds: 2700, volume: 2400, prs: back === 2 ? ['Goblet squat'] : [], exercises: [{ id: 'goblet-squat', name: 'Goblet squat', muscle: 'Quadriceps', unit: 'reps', sets: [{ reps: 10, weight: 40 + 5 * (10 - back), unit: 'reps' }, { reps: 10, weight: 40, unit: 'reps' }] }, { id: 'push-up', name: 'Push-up', muscle: 'Chest', unit: 'reps', sets: [{ reps: 12, weight: 0, unit: 'reps' }] }] });
  return {
    name: 'Sam', xp: 640, onboarding: { completed: true, skipped: true, startedAt: 1 }, workoutPrefs: { unit: 'lb', unitSet: true, equipment: 'dumbbells', warmUp: false },
    habitDefinitions: [{ id: 'water', title: 'Drink 8 glasses of water', schedule: { type: 'daily', days: [], target: 3 }, archived: false, order: 0 }, { id: 'pages', title: 'Read 10 pages', schedule: { type: 'weekly', days: [], target: 3 }, archived: false, order: 1 }],
    habitLogs: Object.fromEntries([0, 1, 2, 4, 5, 8, 9, 12].map(back => [day(-back), { water: { status: 'yes', note: back === 1 ? 'Felt good' : '', updatedAt: ago(back) }, pages: { status: back % 2 ? 'no' : 'yes', note: '', updatedAt: ago(back) } }])),
    dailyChecks: Object.fromEntries([1, 2, 4].map(back => [day(-back), { faith: true, fitness: true, focus: true }])), dailyDone: { [day(-1)]: true, [day(-2)]: true },
    goals: [{ id: 'goal-1', title: 'Read 12 books', target: 12, unit: 'books', progress: 3, dueDate: day(40), createdAt: day(-30), date: day(-30), steps: [], done: false }, { id: 'goal-2', title: 'Finish the science fair project', dueDate: day(20), date: day(-10), steps: [{ id: 's1', text: 'Pick a question', done: true }, { id: 's2', text: 'Run the experiment', done: false }], done: false }, { id: 'goal-3', title: 'Learn 50 verbs', dueDate: day(-3), date: day(-60), steps: [], done: true, doneAt: day(-5) }],
    miles: [{ id: 'mile-1', title: 'Ran a 5K', date: day(-14) }, { id: 'mile-2', title: 'Finished Mark', date: day(-400) }],
    vision: [{ id: 'vision-1', title: 'Run a half marathon', committed: true, why: 'To prove I can', trade: 'Late nights', target: day(300).slice(0, 7), area: 'fitness', steps: [{ when: 'This month', text: 'Run three times a week' }], habit: { title: 'Run 20 minutes', floor: 'Walk 5 minutes' }, habitId: '', reviews: { [day(-7)]: 1 } }],
    futureLetters: [{ id: 'letter-1', text: 'Dear me, keep going.', written: day(-30), opens: day(60), opened: false }, { id: 'letter-2', text: 'You did it.', written: day(-90), opens: day(-1), opened: false }],
    calendarEvents: [{ id: 'event-1', title: 'Chemistry test', date: day(3), type: 'deadline', time: '10:00', recurrence: once, reminder: true }, { id: 'event-2', title: 'Youth group', date: day(-7), type: 'faith', time: '18:30', recurrence: { frequency: 'weekly', interval: 1, days: [], until: day(60) }, reminder: false }, { id: 'event-3', title: 'Science fair', date: day(12), type: 'custom', time: '', recurrence: once, reminder: false }],
    workoutLogs: [{ date: day(-6), title: 'Pickup basketball' }], workoutSessions: [2, 5, 9].map(lifts), cardioLogs: [{ id: 'cardio-1', type: 'Run', minutes: 28, distanceKm: 5, date: day(-3) }, { id: 'cardio-2', type: 'Run', minutes: 31, distanceKm: 5, date: day(-10) }],
    workoutRoutines: [{ id: 'routine-1', title: 'Full body A', days: [0, 1, 2, 3, 4, 5, 6], active: true, exercises: [{ id: 'goblet-squat', sets: 3, reps: 10, unit: 'reps', weight: 45, rest: 60, notes: '' }, { id: 'push-up', sets: 3, reps: 12, unit: 'reps', weight: 0, rest: 60, notes: '' }] }],
    workoutPosts: [{ id: 'post-1', date: day(-2), text: 'Squats felt light.', mood: 'strong', energy: 8, exercises: [{ name: 'Goblet squat', sets: [{ reps: 10, weight: 45, unit: 'reps' }] }] }],
    journal: [{ id: 'journal-1', date: day(-1), type: 'reflection', text: 'A good day at school.', at: ago(1) }, { id: 'journal-2', date: day(-380), type: 'reflection', text: 'Older thoughts.', at: ago(380) }],
    gratitude: [{ id: 'gratitude-1', date: day(-1), text: 'My sister', at: ago(1) }], prayerEntries: [{ id: 'prayer-1', date: day(-2), text: 'For the test', at: ago(2) }], prayerRequests: [{ id: 'request-1', text: 'Grandma’s knee', date: day(-9), answered: false }, { id: 'request-2', text: 'A new friend', date: day(-40), answered: true, answeredAt: day(-4) }],
    scriptureCards: [{ id: 'verse-1', reference: 'Joshua 1:9', text: 'Be strong and courageous.', due: day(0), createdAt: day(-9), interval: 1 }],
    biblePlan: { id: 'gospels-30', startDate: day(-4), done: { 1: day(-4), 2: day(-3) } }, faithPlan: { planId: '', startDate: '', completedDays: [] },
    focusSessions: [0, 1, 3, 6].map(back => ({ id: `focus-${back}`, type: 'focus', date: day(-back), focusMinutes: 25, task: 'Chemistry notes', at: ago(back) })), focusTasks: [{ id: 'task-1', title: 'Lab write-up', done: false, minutes: 25 }],
    studyNotebooks: ['General', 'Chemistry'], studyNotes: [{ id: 'note-1', title: 'Moles', body: 'Mole = 6.022 × 10^23 particles\nMolar mass = grams in one mole\nLimiting reactant = the one that runs out first', notebook: 'Chemistry', unit: 'Stoichiometry', createdAt: ago(20), updatedAt: ago(3) }],
    studyExams: { Chemistry: day(3) }, studyWeights: { Chemistry: 'test' }, studyDays: { [day(-1)]: 12, [day(-3)]: 8 },
    studyTests: [{ id: 'test-1', title: 'Moles practice', deck: 'Chemistry', difficulty: 'mixed', source: 'cards', createdAt: ago(4), best: 80, attempts: 2, questions: [{ id: 'q1', q: 'How many particles are in a mole?', choices: ['6.022 × 10^23', '3.14', '100', '22.4'], answer: 0, explain: 'Avogadro’s number.', topic: 'Moles', level: 'easy' }] }],
    studyMissed: [{ id: 'miss-1', deck: 'Chemistry', topic: 'Moles', question: 'What is molar mass?', choices: ['Grams per mole', 'Liters', 'Atoms', 'Joules'], answer: 0, explanations: ['', '', '', ''], misses: 2, stage: 0, lastMissed: ago(2), due: ago(1) }],
    studyGrades: { Chemistry: { weights: { tests: 55, quizzes: 35, homework: 10 }, scores: { tests: [88, 91], quizzes: [79], homework: [100] }, target: 90 } }, studyMemory: [{ id: 'mem-1', text: 'I mix up moles and grams', at: ago(5) }],
    tomorrowPlan: { date: day(0), text: 'Finish the lab write-up' }, reminders: { enabled: true, time: '18:00' }
  };
};
module.exports.day = day;
