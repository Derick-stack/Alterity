import { getState, subscribe } from '../store.js';
import { $, h } from '../ui.js';

export function initStart() {
  const checklist = [
    ['habitAdded', 'Add a habit', 'habits.html'],
    ['focusSession', 'Finish a focus session', 'focus.html'],
    ['workoutLogged', 'Log a workout', 'index.html#workout'],
    ['journalWritten', 'Write a reflection', 'journal.html'],
    ['calendarEvent', 'Add a calendar event', 'calendar.html#quick-add'],
    ['devotionalRead', 'Read today’s devotional', 'index.html#devotional']
  ];
  const render = () => {
    const completed = getState().firstWeek;
    const count = checklist.filter(([key]) => completed[key]).length;
    const percent = Math.round(count / checklist.length * 100);
    $('#week-progress-wrap').style.setProperty('--ring-progress', `${percent}%`);
    $('#week-progress-wrap').setAttribute('aria-valuenow', String(percent));
    $('#week-percent').textContent = `${percent}%`;
    $('#week-count').textContent = `${count} of ${checklist.length} first-week steps complete`;
    // Only one of them is next.
    const next = checklist.find(([key]) => !completed[key])?.[0];
    $('#steps').replaceChildren(...checklist.map(([key, label, href]) => h('li', {},
      h('span', { class: completed[key] ? 'step-done' : key === next ? 'step-next' : 'step-pending' }, completed[key] ? 'Done' : key === next ? 'Next' : 'To do'),
      h('a', { href }, label))));
  };
  render();
  subscribe(render);
}
