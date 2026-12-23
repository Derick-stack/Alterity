// A readable export (Markdown) of the things you write and build: notes, glossary, goals and projects,
// vision, a progress summary and, only if you choose, reflections and prayers. The JSON backup in
// Settings stays the way to restore everything.
const line = text => String(text ?? '').replace(/\r/g, '').trim();
const list = items => items.filter(Boolean).map(item => `- ${item}`).join('\n');

export function readableExport(state, { reflections = false, now = new Date() } = {}) {
  const out = [`# Alterity export`, `Exported ${now.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}${state.name ? ` · ${line(state.name)}` : ''}`];
  const section = (title, body) => { if (body && body.trim()) out.push(`\n## ${title}\n\n${body.trim()}`); };

  const goals = state.goals || [];
  section('Goals and projects', [
    goals.filter(goal => !goal.done).length ? `### In progress\n\n${goals.filter(goal => !goal.done).map(goal => `- **${line(goal.title)}**${goal.dueDate ? ` (due ${goal.dueDate})` : ''}${(goal.steps || []).length ? `\n${goal.steps.map(step => `  - [${step.done ? 'x' : ' '}] ${line(step.title || step.text)}`).join('\n')}` : ''}`).join('\n')}` : '',
    goals.filter(goal => goal.done).length ? `### Finished\n\n${list(goals.filter(goal => goal.done).map(goal => `${line(goal.title)}${goal.doneAt ? ` (${goal.doneAt})` : ''}`))}` : ''
  ].filter(Boolean).join('\n\n'));

  section('Vision', list((state.vision || []).map(item => `${item.done ? '✓ ' : ''}${line(item.title)}${item.why ? ` — ${line(item.why)}` : ''}`)));

  const notes = [...(state.studyNotes || [])].sort((a, b) => String(a.notebook || '').localeCompare(String(b.notebook || '')));
  section('Notes', notes.map(note => `### ${line(note.title) || 'Untitled'}${note.notebook ? ` · ${line(note.notebook)}` : ''}\n\n${line(note.body || note.text)}`).join('\n\n'));

  section('Glossary', [...(state.glossary || [])].sort((a, b) => a.term.localeCompare(b.term)).map(entry => `**${line(entry.term)}**${entry.deck ? ` (${line(entry.deck)})` : ''}: ${line(entry.definition)}`).join('\n\n'));

  const manual = Object.values(state.studyCards || {}).filter(card => card?.manual);
  section('Flashcards you made', manual.map(card => `- **${line(card.front)}** — ${line(card.back)}${card.deck ? ` (${line(card.deck)})` : ''}`).join('\n'));

  const exams = Object.entries(state.studyExams || {});
  const tests = state.studyTests || [];
  const focus = (state.focusSessions || []).filter(item => item.type === 'focus' && !item.withered);
  const minutes = focus.reduce((sum, item) => sum + (item.focusMinutes || 0), 0);
  const doneDays = Object.values(state.habitLogs || {}).filter(day => Object.values(day || {}).some(entry => entry?.status === 'yes')).length;
  section('Progress', list([
    `${(state.habitDefinitions || []).filter(habit => !habit.archived).length} habits, checked off on ${doneDays} day${doneDays === 1 ? '' : 's'}`,
    `${focus.length} focus sessions (${Math.round(minutes / 60 * 10) / 10} hours)`,
    `${(state.workoutLogs || []).length} workouts logged`,
    tests.length && `${tests.length} practice tests${tests.some(test => test.best != null) ? `, best scores: ${tests.filter(test => test.best != null).slice(0, 8).map(test => `${line(test.title || test.deck)} ${test.best}%`).join(', ')}` : ''}`,
    exams.length && `Test dates: ${exams.map(([name, date]) => `${name} ${date}`).join(', ')}`,
    `${(state.miles || []).length} milestones`,
    state.xp && `${state.xp} XP`
  ]));
  section('Milestones', list((state.miles || []).map(mile => `${mile.date ? `${mile.date}: ` : ''}${line(mile.title)}`)));

  if (reflections) {
    section('Reflections', (state.journal || []).map(entry => `**${entry.date || ''}**${entry.type ? ` (${entry.type})` : ''}\n\n${line(entry.text)}`).join('\n\n'));
    section('Gratitude', list((state.gratitude || []).map(entry => `${entry.date || ''}: ${line(entry.text)}`)));
    section('Prayers', list((state.prayerEntries || []).map(entry => `${entry.date || ''}: ${line(entry.text || entry.note)}`)));
  }
  return `${out.join('\n')}\n`;
}
